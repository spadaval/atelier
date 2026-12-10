//! `merge`, the one command that merges into the base
//! (docs/design.md, Merge and The forge). With a forge it has the forge
//! merge the branch's pull request and never pushes the base; without one
//! it moves the local base to its merge commit.
//!
//! Copied from `crates/atelier-cli/src/commands/merge.rs` and trimmed to
//! what this command calls: the merged-tree checkout (`MergedCheckout` and
//! its sweep of checkouts a killed merge left, without the lock file each
//! held, since the merge lock covers everything after the wait); the merge
//! commit on the merged tree (`git::commit_tree`); the fast-forward of the
//! base's checkout; and the confirmation, after the checks and before any
//! write, that the branch tip, the base tip and the checkouts are the ones
//! the checks ran on. From `merge_push.rs`: pushing the branch, and finding
//! or opening its pull request. From
//! `crates/atelier-records/src/mutation_lock.rs`: the exclusive lock,
//! without its shared form and re-entry, which nothing here needs.
//! `committed_snapshot.rs`'s checks of file modes and index flags are not
//! carried over. The wait for CI before the lock, and which runs count for
//! the head, are new. Only an item's branch waits for CI: a branch that
//! changes records alone merges on `atelier check` of the merged tree,
//! which runs here, and on whatever the forge's own protection requires.

use crate::cleanup;
use crate::commands::{self, hold, Outcome};
use crate::git;
use crate::output::{self, CheckOutcome, Failure, Ran};
use anyhow::{Context, Result};
use atelier_core::actions::{approval, check, Action, Condition, MissionFacts, Refusal, STARTED};
use atelier_core::components::{self, Check, Selection};
use atelier_core::forge::{CiRun, ForgeError, Github, MergeState, PullRequest};
use atelier_core::model::{Config, Forge, MissionStatus, Named, Status, Thread};
use atelier_core::plan::{plan_diff, PlanChange};
use atelier_core::records::{is_record, load, render_item, CommitReader, ItemDir, CONFIG};
use atelier_core::repo::{facts, item_of_record, item_path, on_base, write_and_commit};
use atelier_core::{refused, Located, Repo, Skip};
use std::collections::{BTreeSet, HashMap};
use std::fs::{File, OpenOptions, TryLockError};
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};

/// When a question put to the forge under the lock is ended: `LOCKED`
/// from now, and never later than the wait. `review` bounds its look for
/// the pull request the same way.
pub(crate) fn locked_until() -> Instant {
    Instant::now() + LOCKED.min(wait_times().0)
}

/// How long `merge` waits for CI: under the 10 minutes a harness such as
/// Claude Code allows a command in the foreground.
pub(crate) const WAIT: Duration = Duration::from_secs(9 * 60);
/// How often it asks the forge while it waits.
const POLL: Duration = Duration::from_secs(15);
/// How long it gives the forge to answer under the lock, where it holds up
/// every other merge, and never longer than the wait.
const LOCKED: Duration = Duration::from_secs(60);

/// Merges the checked-out branch into the base once its checks pass: with
/// a forge, through the forge's merge of its pull request; without one, by
/// moving the local base to a merge commit. With `trivial`, an item nobody
/// reviewed merges on that reason. Run again, it picks up where the facts
/// now stand. `caller` is who merges, and `skip` the invocation's, whose
/// rules it prints after the last repository it opens.
pub fn merge(root: &Path, caller: Thread, trivial: Option<String>, skip: &Skip) -> Result<Outcome> {
    if trivial.as_ref().is_some_and(|why| why.trim().is_empty()) {
        return Ok(Outcome::Refused(output::no_reason()));
    }
    if let Some(why) = &trivial {
        if let Some(refused) = record_trivial(root, caller.clone(), why, skip)? {
            return Ok(refused);
        }
    }
    // Until CI passes nothing is locked and nothing in the clone written,
    // so a merge interrupted then leaves it as it was; everything read
    // before is read again under the lock.
    let (judged, pull) = match before_lock(root, caller.clone(), trivial.is_some(), skip)? {
        Ok(judged) => judged,
        Err(outcome) => return Ok(outcome),
    };
    // Everything is read under the lock, so a merge that waited for
    // another reads the base that one left.
    let _lock = lock(root)?;
    let repo = &mut Repo::open(root, caller, skip)?;
    // The branch it waited for is the one it merges.
    if repo.branch.as_deref() != Some(&judged) {
        let moved = Moved::Checkout(repo.root.clone());
        return Ok(Outcome::Refused(output::moved(&moved, &judged, &repo.base)));
    }
    let Judged {
        head,
        id,
        branch,
        records,
        plan_summary,
        config,
        merged,
        uncommitted,
        ..
    } = match read(repo, trivial.is_some())? {
        Ok(read) => read,
        Err(outcome) => return Ok(outcome),
    };
    if merged {
        // Run again, as after a catch-up that failed, it finishes the
        // cleanup, but leaves a branch someone is still writing on.
        let mut said = output::already_merged(&id, &repo.base);
        if cleanup::unsaved(repo)? {
            return Ok(Outcome::Done(said + &output::branch_attached(&branch)));
        }
        if records && !crate::prune::merge_parents(repo)?.contains(&head) {
            return Ok(Outcome::Done(format!(
                "Kept {branch}: its tip has no record merge on {}.\n",
                repo.base
            )));
        }
        if let Some(forge) = &config.forge {
            said += &catch_up(&repo.root, &forge.remote, &repo.base)?;
        }
        said += &cleanup::delete_merged(repo, config.forge.as_ref(), &branch, &head);
        return Ok(Outcome::Done(said));
    }

    // What the checks run on, confirmed unchanged before anything is
    // written.
    hold("ATELIER_TEST_HOLD_AFTER_READ");
    let root = repo.root.clone();
    let base = repo.base.clone();
    let base_tip = repo.base_tip.clone();
    // With a forge the base's checkout is not merged into, and is only
    // brought up to date afterwards where nothing in it is uncommitted.
    let base_checkout = match &config.forge {
        None => git::checkout_of(&root, &base)?,
        Some(_) => None,
    };
    let mut base_dirt = None;
    if let Some(path) = &base_checkout {
        let dirty = git::uncommitted(path)?;
        if !dirty.is_empty() {
            let text = output::base_dirty(&base, path, &dirty);
            let rule = output::rule_base_dirty(&base, path, &dirty);
            if let Some(refused) = skip.refuse([rule], text) {
                return Ok(refused.into());
            }
        }
        base_dirt = Some(Dirt::read(path, dirty)?);
    }

    let merged_tree = atelier_core::git::merge_tree(&root, &base_tip, &head)?;
    if let Some(conflicts) = merged_tree.conflicts {
        return Ok(Outcome::Refused(output::conflicts(&id, &base, &conflicts)));
    }
    let item = if records {
        None
    } else {
        repo.item_at(&head, &id)?
    };
    if let Some(branch_item) = &item {
        if let Some(refused) =
            merged_requirements(repo, branch_item, &merged_tree.tree, trivial.is_some())?
        {
            return Ok(refused);
        }
    }
    // A passing run must still count for the head as it now is.
    if let Some((forge, workflow)) = waited_for(&config, records) {
        let github = match Github::open(&root, forge) {
            Ok(github) => github.until(locked_until()),
            Err(error) => return Ok(Outcome::Refused(output::forge_failed(&error, false))),
        };
        let now = ci(
            &github,
            workflow,
            &root,
            &branch,
            &head,
            &mut HashMap::new(),
        )?;
        if let Some(stopped) = ci_stops(now, workflow, &head, skip) {
            return Ok(stopped);
        }
    }
    let changes = item
        .as_ref()
        .and_then(|dir| atelier_core::post_approval(repo, dir, Some(&head)));
    say(&crate::view_output::post_approval(changes.as_ref()));
    say(&plan_summary);
    let title = item.map(|dir| dir.item.title).unwrap_or_default();
    let message = |selection: &Selection, outcomes: &[CheckOutcome]| match records {
        true => output::records_merge_message(&branch, &base, &plan_summary),
        false => output::merge_message(&id, &title, &base, selection, outcomes),
    };
    let merged = match checked_merge(
        &root,
        &merged_tree.tree,
        (&base_tip, &head),
        (&id, &branch, &base),
        &config,
        records,
        &message,
        skip,
    )? {
        Ok(merged) => merged,
        Err(outcome) => return Ok(outcome),
    };
    let base_read = (base_checkout.as_deref(), base_dirt.as_ref());
    finish(
        repo,
        (&head, &base_tip),
        &uncommitted,
        base_read,
        &id,
        merged,
        &config,
        records,
        pull.as_ref(),
    )
}

/// The base can change an item's requirements after its branch was reviewed.
fn merged_requirements(
    repo: &mut Repo,
    branch_item: &ItemDir,
    tree: &str,
    trivial: bool,
) -> Result<Option<Outcome>> {
    let id = &branch_item.item.id;
    let merged = repo
        .item_at(tree, id)?
        .with_context(|| format!("The merged tree has no item {id}"))?;
    if merged.item.body == branch_item.item.body {
        return Ok(None); // Already checked at the branch head.
    }
    let (unmet, next) = if trivial {
        let unchecked = merged
            .done_when()
            .into_iter()
            .filter_map(|(ticked, text)| (!ticked).then_some(Condition::Unticked(text)))
            .collect();
        (unchecked, "complete its checklist")
    } else if let Some(review) = approval(branch_item) {
        (
            repo.reviewed_requirements(&merged, review)?,
            "run `atelier submit` for a new review",
        )
    } else {
        return Ok(None); // The caller skipped the head's approval rule.
    };
    if unmet.is_empty() {
        return Ok(None);
    }
    let rules: Vec<_> = unmet
        .iter()
        .map(|c| output::condition_text(id, c))
        .collect();
    let text = format!("The merged record of {id} does not meet its requirements:\n  {}\nSync this branch with {} and {next}.\n", rules.join("\n  "), repo.base);
    Ok(repo.skip.refuse(rules, text).map(Outcome::from))
}

/// Step 1 of `merge --trivial`: once the merge's conditions hold, writes
/// `why` into the item's `trivial` field and commits `item.md` alone on
/// the branch, unless the head holds that reason already. The head then
/// differs from the one before only inside the item's directory, so a CI
/// run on the earlier commit still counts. The outcome is a refusal.
fn record_trivial(root: &Path, caller: Thread, why: &str, skip: &Skip) -> Result<Option<Outcome>> {
    let repo = &mut Repo::open(root, caller, skip)?;
    let judged = match read(repo, true)? {
        Ok(judged) => judged,
        Err(outcome) => return Ok(Some(outcome)),
    };
    if judged.merged || judged.records {
        return Ok(None);
    }
    let Some(dir) = repo.item_at(&judged.head, &judged.id)? else {
        return Ok(None);
    };
    let mut item = dir.item;
    if item.trivial.as_deref() == Some(why) {
        return Ok(None);
    }
    let path = item_path(&judged.id);
    // Its uncommitted changes, which a skip let stay, are not committed
    // with the reason.
    if git::uncommitted(&repo.root)?.contains(&path) {
        return Ok(Some(Outcome::Refused(output::trivial_uncommitted(&path))));
    }
    item.trivial = Some(why.to_string());
    let message = output::trivial_message(&judged.id, why);
    write_and_commit(
        repo,
        &[(path.clone(), render_item(&item))],
        &[&path],
        &message,
    )?;
    Ok(None)
}

/// The merge commit of `branch`, item `id`'s or a records branch, at
/// `head` into the base at `base_tip`, whose merged tree is `tree`, with
/// the message `message` writes, once the merge checks pass on it:
/// `atelier check` and the validation of the merged tree's component
/// descriptors always, and for an item the merge checks of `config` and of
/// its components that the merge's changed paths select. Also those
/// checks, and what became of each: passed, failed and passed by a skip
/// whose reason named it, or not run because its setup failed; the message
/// lists them apart, and those skipped. With a forge the commit is not
/// written anywhere; the forge makes its own with the same message.
#[allow(clippy::too_many_arguments)]
fn checked_merge(
    root: &Path,
    tree: &str,
    (base_tip, head): (&str, &str),
    (id, branch, base): (&str, &str, &str),
    config: &Config,
    records: bool,
    message: &dyn Fn(&Selection, &[CheckOutcome]) -> String,
    skip: &Skip,
) -> Result<Result<Merged, Outcome>> {
    // What runs is told before anything runs, and a failure to tell
    // refuses: no check is skipped for want of a diff.
    let mut reader = CommitReader::new(root);
    let selection = match components::select(root, &mut reader, config, base_tip, tree) {
        Ok(Ok(selection)) => selection,
        Ok(Err(invalid)) => {
            return Ok(Err(Outcome::Refused(output::components_invalid(
                base, &invalid,
            ))))
        }
        Err(error) => {
            return Ok(Err(Outcome::Refused(output::checks_unknown(
                branch, base, &error,
            ))))
        }
    };
    // Its message carries each rule skipped so far. Until the checks run,
    // it says each selected one passed, as the merge goes ahead only then.
    let commit_merge = |outcomes: &[CheckOutcome]| {
        git::commit_tree(
            root,
            tree,
            &[base_tip, head],
            &message(&selection, outcomes),
            skip,
        )
    };
    let hoped: Vec<CheckOutcome> = match records {
        true => Vec::new(),
        false => (selection.selected().into_iter())
            .map(|id| CheckOutcome {
                id: id.to_string(),
                setup: false,
                result: Ran::Passed,
            })
            .collect(),
    };
    let mut commit = commit_merge(&hoped)?;
    let problems = records_at(root, &commit)?;
    if !problems.is_empty() {
        return Ok(Err(Outcome::Refused(output::records_invalid(
            branch, base, &problems,
        ))));
    }
    let mut outcomes = Vec::new();
    // With no check selected, the merged tree is not checked out at all.
    if !records && !selection.selected().is_empty() {
        let checkout = MergedCheckout::add(root, &commit)?;
        // What the reason names is read once, against every identity of
        // this merge, since which one a place in it names depends on all.
        let named = skip.naming(&selection.identities);
        let run = |check: &Check, setup: bool| {
            run_named(&checkout.path, check, setup, (id, base), (skip, &named))
        };
        for check in &selection.root {
            match run(check, false)? {
                Ok(outcome) => outcomes.push(outcome),
                Err(refused) => return Ok(Err(refused)),
            }
        }
        for component in &selection.components {
            // Setup runs once, in the component's directory, before the
            // first of its checks; a setup that fails stops them.
            let mut failed_setup = None;
            for command in &component.setup {
                let setup = Check {
                    id: component.setup_id(),
                    run: command.clone(),
                    cwd: component.dir.clone(),
                };
                match run(&setup, true)? {
                    Ok(outcome) if matches!(outcome.result, Ran::Passed) => {}
                    Ok(outcome) => {
                        outcomes.push(outcome);
                        failed_setup = Some(component.setup_id());
                        break;
                    }
                    Err(refused) => return Ok(Err(refused)),
                }
            }
            for check in &component.checks {
                if let Some(setup) = &failed_setup {
                    outcomes.push(CheckOutcome {
                        id: check.id.clone(),
                        setup: false,
                        result: Ran::NotRun(setup.clone()),
                    });
                    continue;
                }
                match run(check, false)? {
                    Ok(outcome) => outcomes.push(outcome),
                    Err(refused) => return Ok(Err(refused)),
                }
            }
        }
        // The same merge, its message saying what became of each check
        // and carrying the skip of each that failed.
        if outcomes.iter().any(|o| !matches!(o.result, Ran::Passed)) {
            commit = commit_merge(&outcomes)?;
        }
    }
    Ok(Ok(Merged {
        commit,
        selection,
        outcomes,
    }))
}

/// What [`checked_merge`] made: the merge commit, the checks it chose, and
/// what became of each that it ran or meant to.
struct Merged {
    commit: String,
    selection: Selection,
    outcomes: Vec<CheckOutcome>,
}

/// Runs `check`, a component's setup where `setup`, in the merged checkout
/// at `checkout`, for item `id` merged into `base`, in its directory,
/// which must resolve inside the checkout. Where it fails, the failure,
/// when `named`, what the skip's reason names among every identity of the
/// merge, holds its identity, else the refusal.
fn run_named(
    checkout: &Path,
    check: &Check,
    setup: bool,
    (id, base): (&str, &str),
    (skip, named): (&Skip, &BTreeSet<String>),
) -> Result<Result<CheckOutcome, Outcome>> {
    let outcome = |result| CheckOutcome {
        id: check.id.clone(),
        setup,
        result,
    };
    // A symbolic link in the tree may lead out of it: the check runs only
    // where its directory resolves inside the checkout.
    let inside = checkout.canonicalize()?;
    let (how, tail) = match checkout.join(&check.cwd).canonicalize() {
        Ok(dir) if dir.is_dir() && dir.starts_with(&inside) => match run_check(&dir, &check.run)? {
            None => return Ok(Ok(outcome(Ran::Passed))),
            Some((code, tail)) => (Failure::Exit(code), tail),
        },
        Ok(dir) if dir.is_dir() => (Failure::Outside(check.cwd.clone()), String::new()),
        _ => (Failure::NoDir(check.cwd.clone()), String::new()),
    };
    // A reason passes a failed check only where it names it, so one given
    // for another rule does not carry it.
    let rule = output::rule_check(&check.id, &how);
    if !skip.pass_named(named, &check.id, rule) {
        let text = output::check_failed(id, base, (&check.id, &check.run), &how, &tail);
        let given = skip.reason().is_some();
        return Ok(Err(Outcome::Unnamed(
            text + &output::check_unnamed(&check.id, given),
        )));
    }
    Ok(Ok(outcome(Ran::Failed(how))))
}

/// Merges `commit`, the merge of the branch whose `head` the checks ran
/// on with the base at `base_tip`, once nothing they read has moved: with
/// a forge, by its merge of the pull request `pull`; without one, by
/// moving the local base. Then it cleans up after the merge.
#[allow(clippy::too_many_arguments)]
fn finish(
    repo: &mut Repo,
    (head, base_tip): (&str, &str),
    uncommitted: &Dirt,
    (base_checkout, base_dirt): (Option<&Path>, Option<&Dirt>),
    id: &str,
    merged: Merged,
    config: &Config,
    records: bool,
    pull: Option<&PullRequest>,
) -> Result<Outcome> {
    let Merged {
        commit,
        selection,
        outcomes,
    } = merged;
    let commit = commit.as_str();
    let (root, base) = (repo.root.clone(), repo.base.clone());
    let branch = repo.branch.clone().context("merge runs on a branch")?;
    // What the branch drops is told against the base it merges into.
    let dropped = match &config.forge {
        Some(_) => cleanup::dropped_here(repo, base_tip, head)?,
        None => Vec::new(),
    };
    let read = (head, base_tip, uncommitted);
    let base_read = match &config.forge {
        None => Some(base_checkout.zip(base_dirt)),
        Some(_) => None,
    };
    if let Some(moved) = moved(repo, (id, records), read, base_read)? {
        return Ok(Outcome::Refused(output::moved(&moved, id, &base)));
    }
    // `start` does not wait for this lock in another clone, so an item this
    // branch closes may have been claimed while the checks ran; the owner
    // branches are read again, as the forge has them, just before landing.
    if let Some(refused) = started_since_read(
        repo,
        &branch,
        (base_tip, head),
        (!records).then_some(id),
        config.forge.as_ref(),
    )? {
        return Ok(refused);
    }
    // A check a skip passed failed, and its skip's line says so, as does
    // the last line.
    let mut said = match records {
        true => output::records_checked(&base),
        false => output::checks_ran(&base, &selection, &outcomes),
    };
    let past = match outcomes.iter().all(|o| matches!(o.result, Ran::Passed)) {
        true => String::new(),
        false => output::merged_past(&outcomes),
    };
    let Some(forge) = &config.forge else {
        match base_checkout {
            Some(path) => fast_forward(path, commit),
            None => git::run(
                &root,
                &[
                    "update-ref",
                    &format!("refs/heads/{base}"),
                    commit,
                    base_tip,
                ],
            ),
        }
        .with_context(|| output::not_merged(&base))?;
        said += &match records {
            true => output::records_merged(id, &base, commit),
            false => output::merged(id, &base, commit),
        };
        said += &cleanup::delete_merged(repo, None, &branch, head);
        return Ok(Outcome::Done(said + &past));
    };
    // With a forge the base moves only by its merge of the pull request,
    // which the wait before the lock found or opened.
    let pull = pull.context("no pull request was found or opened for the forge to merge")?;
    let github = match Github::open(&root, forge) {
        Ok(github) => github,
        Err(error) => return Ok(Outcome::Refused(output::forge_failed(&error, false))),
    };
    // The forge writes its own merge commit of the same head onto its
    // base, with this one's message, trailers included.
    let message = git::run(&root, &["show", "-s", "--format=%B", commit])?;
    let (subject, body) = message.split_once("\n\n").unwrap_or((&message, ""));
    let asked = (github.until(locked_until())).merge_pull_request(
        pull.number,
        head,
        subject.trim(),
        body.trim(),
    );
    if let Err(error) = asked {
        // Why it would not, as the forge now says; it may have merged
        // after all, as when its answer came too late.
        match github.until(locked_until()).merge_state(pull.number) {
            Ok(state) if state.state == "MERGED" => {}
            Ok(state) => return Ok(forge_refused(&error, &state, id, head, &base, forge, pull)),
            Err(_) => {
                return Ok(Outcome::Refused(output::forge_merge_failed(
                    id, &base, pull, &error,
                )))
            }
        }
    }
    said += &output::forge_merged(id, &base, pull);
    said += &catch_up(&root, &forge.remote, &base)?;
    said += &cleanup::close_pull_requests(repo, forge, &dropped, &branch);
    said += &cleanup::delete_merged(repo, Some(forge), &branch, head);
    Ok(Outcome::Done(said + &past))
}

/// Why the forge refused to merge pull request `pull` with `error`, from
/// where it says the pull request stands: exit status 3 where a review or
/// a check its protection requires is missing, or the branch must first
/// be brought up to date with the base, since run again later it merges;
/// a refusal where the head moved, the branch conflicts, or for any other
/// reason.
fn forge_refused(
    error: &ForgeError,
    state: &MergeState,
    id: &str,
    head: &str,
    base: &str,
    forge: &Forge,
    pull: &PullRequest,
) -> Outcome {
    if !state.head.is_empty() && state.head != head {
        return Outcome::Refused(output::moved(&Moved::Branch, id, base));
    }
    let remote = &forge.remote;
    match state.merge_state_status.as_str() {
        "UNKNOWN" if state.state == "OPEN" => Outcome::NotYet(format!(
            "The forge is still computing mergeability for {}. Run `atelier merge` again.\n",
            pull.url
        )),
        "DIRTY" => Outcome::Refused(output::forge_conflicts(id, base, remote, pull)),
        "BEHIND" => Outcome::Behind(output::forge_behind(id, base, remote, pull)),
        _ if state.merge_state_status == "BLOCKED"
            || ["REVIEW_REQUIRED", "CHANGES_REQUESTED"]
                .contains(&state.review_decision.as_str()) =>
        {
            Outcome::NotYet(output::forge_blocked(pull, state))
        }
        _ => Outcome::Refused(output::forge_merge_failed(id, base, pull, error)),
    }
}

/// Brings this clone up to date with the merge the forge made: fetches
/// `base` from `remote`, then fast-forwards the local base, in its checkout
/// where one has it out with nothing uncommitted, else by moving the ref.
/// Says what it could not do; the merge is made either way.
fn catch_up(root: &Path, remote: &str, base: &str) -> Result<String> {
    let tracking = format!("refs/remotes/{remote}/{base}");
    if let Err(error) = git::fetch_branch(root, remote, base) {
        return Ok(output::not_fetched(remote, base, &error));
    }
    let merged = git::run(root, &["rev-parse", &tracking])?;
    let local = git::branch_tip(root, base)?;
    if local.as_deref() == Some(merged.as_str()) {
        return Ok(String::new());
    }
    if let Some(local) = &local {
        if !git::is_ancestor(root, local, &merged)? {
            return Ok(output::base_diverged(remote, base));
        }
    }
    match git::checkout_of(root, base)? {
        Some(path) => {
            let dirty = git::uncommitted(&path)?;
            if !dirty.is_empty() {
                return Ok(output::base_left(remote, base, &path));
            }
            if let Err(error) = fast_forward(&path, &merged) {
                return Ok(output::base_not_moved(remote, base, &error));
            }
        }
        None => {
            let to = format!("refs/heads/{base}");
            let mut args = vec!["update-ref", to.as_str(), merged.as_str()];
            args.extend(local.as_deref());
            git::run(root, &args)?;
        }
    }
    Ok(String::new())
}

/// Fast-forwards the checkout at `path` to `commit`, with no hook run and
/// no file Git ignores overwritten, since a local file is still someone's
/// work.
fn fast_forward(path: &Path, commit: &str) -> Result<String> {
    git::run(
        path,
        &[
            "-c",
            "core.hooksPath=/dev/null",
            "merge",
            "--ff-only",
            "--no-overwrite-ignore",
            "--quiet",
            commit,
        ],
    )
}

/// What `merge` judges, read from the clone as it now stands.
struct Judged {
    /// The commit every later step is checked against.
    head: String,
    /// The item's ID, or for a records branch the branch.
    id: String,
    /// The branch merged.
    branch: String,
    /// Only records changed. Plan changes also require independent verdicts.
    records: bool,
    /// Review verdicts and planner answers for the merge commit.
    plan_summary: String,
    /// Its pull request's title and body.
    text: (String, String),
    /// The base's.
    config: Config,
    /// The branch is merged into the base, so the item is done.
    merged: bool,
    /// What the checkout holds that no commit does, which a skip let stay.
    uncommitted: Dirt,
}

/// What a checkout holds that no commit does, as `merge` read it: its
/// HEAD, the paths, their index entries, and each one as it is there, so
/// that a change to what a skip let stay uncommitted is seen as a move.
#[derive(PartialEq)]
struct Dirt {
    head: String,
    paths: Vec<String>,
    index: String,
    entries: Vec<Entry>,
}

#[derive(PartialEq)]
enum Entry {
    Gone,
    /// A file's mode and contents; a symbolic link's are its target.
    File(u32, Vec<u8>),
    /// A directory, which is a submodule, read as a checkout of its own.
    Submodule(Dirt),
}

impl Dirt {
    /// The checkout at `root`, whose `paths` hold what no commit does.
    fn read(root: &Path, paths: Vec<String>) -> Result<Dirt> {
        use std::os::unix::ffi::OsStringExt;
        use std::os::unix::fs::MetadataExt;
        let mut args = vec!["ls-files", "--stage", "-z", "--"];
        args.extend(paths.iter().map(String::as_str));
        // With no path, ls-files would list the whole index.
        let index = match paths.is_empty() {
            true => String::new(),
            false => git::run(root, &args)?,
        };
        let entry = |path: &String| -> Result<Entry> {
            let path = root.join(path);
            let meta = match std::fs::symlink_metadata(&path) {
                Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
                    return Ok(Entry::Gone)
                }
                meta => meta?,
            };
            let kind = meta.file_type();
            Ok(if kind.is_symlink() {
                Entry::File(
                    meta.mode(),
                    std::fs::read_link(&path)?.into_os_string().into_vec(),
                )
            } else if kind.is_dir() {
                let mut paths = git::uncommitted(&path)?;
                paths.extend(git::untracked(&path, ".")?);
                Entry::Submodule(Dirt::read(&path, paths)?)
            } else {
                Entry::File(meta.mode(), std::fs::read(&path)?)
            })
        };
        Ok(Dirt {
            head: git::head(root)?,
            entries: paths.iter().map(entry).collect::<Result<_>>()?,
            paths,
            index,
        })
    }
}

/// Reads the head, then the item as the head holds it and the base's
/// config, and checks the action's conditions on them. The outcome is a
/// refusal.
fn read(repo: &mut Repo, trivial: bool) -> Result<Result<Judged, Outcome>> {
    // Read first: a commit made after this is caught before anything is
    // written.
    let head = git::head(&repo.root)?;
    if let Some(branch) = commands::records_branch(repo)? {
        if trivial {
            return Ok(Err(Outcome::Refused(output::trivial_records(&branch))));
        }
        return read_records(repo, head, branch);
    }
    let Some(mut located) = repo.current()? else {
        return Ok(Err(Outcome::Refused(output::not_on_item(
            "merge",
            repo.branch.as_deref(),
        ))));
    };
    let action = if trivial {
        Action::MergeTrivial
    } else {
        Action::Merge
    };
    // A reviewer is known by the review file it holds, which it may not
    // have committed, so its role is told from the checkout, as every
    // command tells it.
    let links = repo.links(located.record().expect("the current item has a record"))?;
    let seen = facts(repo, &located, &links, None);
    if let Err(role @ Refusal::Role(_)) = check(action, &seen) {
        let text = refused(action, &role, &seen)?;
        if let Some(refused) = repo.skip.gate(action, &located.id, &[role], text) {
            return Ok(Err(refused.into()));
        }
    }
    // What merges is the head, so the item is judged as it holds it, not
    // as the checkout does, whose uncommitted changes are a condition of
    // their own. A terminal status on the base wins, so then the head's
    // record is not read.
    let terminal = located.base.as_ref().is_some_and(Located::terminal);
    if let Some(branch) = located.branch.as_mut().filter(|_| !terminal) {
        // The forge's copy is ahead: a drop there stops the merge, and
        // anything else there must be pulled first.
        if branch.remote {
            let dropped =
                (branch.record.as_ref()).is_some_and(|r| r.item.status == Status::Dropped);
            if !dropped {
                let remote = repo.remote().unwrap_or("the remote").to_string();
                let name = repo.branch.clone().unwrap_or_default();
                return Ok(Err(Outcome::Refused(output::behind(
                    &located.id,
                    &name,
                    &remote,
                    &branch.tip,
                ))));
            }
        } else {
            branch.record = repo.item_at(&head, &located.id)?;
        }
    }
    let config = repo.base_config()?;
    let Some(record) = located.record() else {
        // Its record is in the checkout and in no commit.
        return Ok(Err(Outcome::Refused(output::not_on_item(
            "merge",
            repo.branch.as_deref(),
        ))));
    };
    let id = record.item.id.clone();
    let title = record.item.title.clone();
    let merged = record.item.status == Status::Done
        && located.branch.as_ref().is_some_and(|branch| branch.merged);
    let uncommitted = Dirt::read(&repo.root, repo.uncommitted(&id)?)?;
    if !merged {
        let checkout = repo.checkout(record, &head)?;
        let facts = facts(repo, &located, &links, Some(&checkout));
        if let Some(refused) = repo.skip.refusal(action, &facts)? {
            return Ok(Err(refused.into()));
        }
        // Its reviewer judges the change against the plan, so an item's
        // branch changes no plan and adds no mission: those go through
        // their own plan reviews.
        let fork = git::run(&repo.root, &["merge-base", &repo.base_tip, &head])?;
        let changed = git::changed_from_base(&repo.root, &repo.base_tip, &head)?;
        let planned = plans_changed(repo, (&fork, &head), &changed)?;
        if !planned.is_empty() {
            for (mission, _, _) in &planned {
                if repo.mission_at(&head, mission)?.is_none() {
                    return Ok(Err(Outcome::Refused(output::deleted_plan(mission))));
                }
            }
            let planned: Vec<(String, String)> = planned
                .into_iter()
                .map(|(id, what, _)| (id, what))
                .collect();
            let text = output::item_changes_plan(&id, &planned);
            if let Some(refused) = repo
                .skip
                .refuse([output::rule_item_changes_plan(&id)], text)
            {
                return Ok(Err(refused.into()));
            }
        }
        let branch = repo.branch_of(&id);
        if let Some(refused) = started(repo, &branch, (&fork, &head), &changed, Some(&id))? {
            return Ok(Err(refused));
        }
    }
    Ok(Ok(Judged {
        head,
        branch: repo.branch_of(&id),
        text: output::pull_request_text(&id, &title, &repo.base),
        records: false,
        plan_summary: String::new(),
        id,
        config,
        merged,
        uncommitted,
    }))
}

/// [`read`] on `branch`, a backlog or mission branch at `head`: every path
/// it changes against the base is under `.atelier/`, any plans it changes
/// satisfy their review requirements, and nothing is uncommitted.
fn read_records(repo: &mut Repo, head: String, branch: String) -> Result<Result<Judged, Outcome>> {
    let root = repo.root.clone();
    let config = repo.base_config()?;
    let merged = git::is_ancestor(&root, &head, &repo.base_tip)?;
    let mut uncommitted = git::uncommitted(&root)?;
    uncommitted.extend(atelier_core::repo::planning(&root)?);
    uncommitted.sort();
    uncommitted.dedup();
    let text = output::records_pull_request_text(&branch, &repo.base);
    let judged = |uncommitted, plan_summary| Judged {
        plan_summary,
        text: text.clone(),
        head: head.clone(),
        id: branch.clone(),
        branch: branch.clone(),
        records: true,
        config: config.clone(),
        merged,
        uncommitted,
    };
    if merged {
        return Ok(Ok(judged(Dirt::read(&root, uncommitted)?, String::new())));
    }
    let changed = git::changed_from_base(&root, &repo.base_tip, &head)?;
    let code: Vec<String> = (changed.iter())
        .filter(|path| !path.starts_with(".atelier/") || *path == CONFIG)
        .cloned()
        .collect();
    if !code.is_empty() {
        return Ok(Err(Outcome::Refused(output::records_code(
            &branch, &repo.base, &code,
        ))));
    }
    // The branch of a proposed plan: one of its planners merges it, and a
    // plan dropped there never merges.
    let fork = git::run(&root, &["merge-base", &repo.base_tip, &head])?;
    if let Some(Named::Record(id)) = repo.named() {
        let agreed = (repo.mission_at(&fork, &id)?)
            .is_some_and(|dir| dir.mission.status != MissionStatus::Draft);
        if let Some(dir) = repo.mission_at(&head, &id)?.filter(|_| !agreed) {
            let facts = MissionFacts {
                mission: &dir,
                caller: &repo.caller,
                items: &[],
                review: None,
            };
            if let Some(refused) = repo.skip.mission_gate(Action::MergeMission, &id, &facts)? {
                return Ok(Err(refused.into()));
            }
        }
    }
    if let Some(refused) = started(repo, &branch, (&fork, &head), &changed, None)? {
        return Ok(Err(refused));
    }
    let mut summary = String::new();
    let mut unapproved = Vec::new();
    let mut rules = Vec::new();
    for (id, what, amendment) in plans_changed(repo, (&fork, &head), &changed)? {
        let Some(dir) = repo.mission_at(&head, &id)? else {
            return Ok(Err(Outcome::Refused(output::deleted_plan(&id))));
        };
        let plan = PlanChange::read(repo, dir, amendment)?.standing(repo, &head)?;
        summary += &output::plan_summary(&plan);
        if plan.missing() != 0 {
            rules.push(format!(
                "Mission {id} has all required independent plan verdicts"
            ));
        }
        for (finding, _) in plan.findings.iter().filter(|(_, a)| a.is_none()) {
            rules.push(format!(
                "Mission {id} has a planner answer to {}",
                finding.name
            ));
        }
        if !plan.ready() {
            unapproved.push((what, plan));
        }
    }
    if !unapproved.is_empty() {
        let text = output::plan_unapproved(&branch, &unapproved, repo.remote());
        if let Some(refused) = repo.skip.refuse(rules, text) {
            return Ok(Err(refused.into()));
        }
    }
    if !uncommitted.is_empty() {
        let text = output::records_dirty(&branch, &uncommitted);
        let rule = output::rule_records_dirty(&branch);
        if let Some(refused) = repo.skip.refuse([rule], text) {
            return Ok(Err(refused.into()));
        }
    }
    Ok(Ok(judged(Dirt::read(&root, uncommitted)?, summary)))
}

/// Only an item's own merge may bring it to the base started. A foreign
/// edit of its open record must also arrive before the item finishes, and
/// a foreign close, which the branch forked from `fork` makes, before it
/// starts.
fn started(
    repo: &mut Repo,
    branch: &str,
    (fork, head): (&str, &str),
    changed: &[String],
    own: Option<&str>,
) -> Result<Option<Outcome>> {
    let base = repo.base_tip.clone();
    let closing = foreign_closes(repo, (fork, head), changed, own)?;
    let mut foreign_started = Vec::new();
    for id in changed
        .iter()
        .filter_map(|path| item_of_record(path))
        .filter(|id| Some(*id) != own)
    {
        let Some(dir) = repo.item_at(head, id)? else {
            continue;
        };
        let status = dir.item.status;
        if STARTED.contains(&status) {
            foreign_started.push((id.to_string(), status));
            continue;
        }
        let closes = closing.iter().any(|closed| closed == id);
        if status != Status::Open && !closes {
            continue;
        }
        let finished = (repo.item_at(&base, id)?)
            .map(on_base)
            .filter(Located::terminal)
            .map(|dir| output::status_name(dir.item.status));
        let (rule, text) = if let Some(now) = finished {
            let edit = match closes {
                true => "closes",
                false => "edits the open copy of",
            };
            (
                format!("Item {id} is still open on the base (it is {now})"),
                format!("Branch {branch} {edit} {id}, which is already {now} on {}. Sync and remove the stale edit before merging.\n", repo.base),
            )
        } else if closes {
            let located = repo.locate(id)?;
            let Some(live) = (located.branch.as_ref())
                .filter(|live| !live.merged)
                .filter(|live| {
                    (live.record.as_ref()).is_some_and(|r| STARTED.contains(&r.item.status))
                })
            else {
                continue;
            };
            (
                format!("Item {id} is not started"),
                format!("Branch {branch} closes {id}, which has started since on branch {}. Sync, and remove the close or drop the item instead, before merging.\n", live.name),
            )
        } else {
            continue;
        };
        if let Some(refused) = repo.skip.refuse([rule], text) {
            return Ok(Some(refused.into()));
        }
    }
    if foreign_started.is_empty() {
        return Ok(None);
    }
    let text = output::records_started(branch, &foreign_started);
    Ok(repo
        .skip
        .refuse([output::rule_records_started(branch)], text)
        .map(Outcome::from))
}

/// [`started`] once more, after the merge checks ran: an item the branch at
/// `head` closes may have started since [`read`], so its owner branch is
/// fetched from the `forge`, where there is one, and read again.
fn started_since_read(
    repo: &mut Repo,
    branch: &str,
    (base_tip, head): (&str, &str),
    own: Option<&str>,
    forge: Option<&Forge>,
) -> Result<Option<Outcome>> {
    let root = repo.root.clone();
    let fork = git::run(&root, &["merge-base", base_tip, head])?;
    let changed = git::changed_from_base(&root, base_tip, head)?;
    if let Some(forge) = forge {
        let remote = &forge.remote;
        for id in foreign_closes(repo, (&fork, head), &changed, own)? {
            let owner = repo.branch_of(&id);
            let Err(error) = git::fetch_branch(&root, remote, &owner) else {
                continue;
            };
            // Only a branch the forge says it lacks is no claim; one it has,
            // or cannot say, may hold the item started.
            if let Ok(None) = git::remote_tip(&root, remote, &owner) {
                continue;
            }
            let rule = format!("Owner branch {owner} of {id} is read from {remote}");
            let text = format!(
                "Branch {branch} closes {id}, and its owner branch {owner} could not be read from {remote}, so this merge cannot tell whether {id} has started since: {error:#}\nFetch {owner} from {remote} and run `atelier merge` again.\n"
            );
            if let Some(refused) = repo.skip.refuse([rule], text) {
                return Ok(Some(refused.into()));
            }
        }
    }
    started(repo, branch, (&fork, head), &changed, own)
}

/// The items other than `own` that the branch at `head`, forked at `fork`,
/// closes: open at the fork and done at its head.
fn foreign_closes(
    repo: &mut Repo,
    (fork, head): (&str, &str),
    changed: &[String],
    own: Option<&str>,
) -> Result<Vec<String>> {
    let mut closes = Vec::new();
    for id in changed
        .iter()
        .filter_map(|path| item_of_record(path))
        .filter(|id| Some(*id) != own)
    {
        let done = (repo.item_at(head, id)?).is_some_and(|dir| dir.item.status == Status::Done);
        if done && (repo.item_at(fork, id)?).is_some_and(|then| then.item.status == Status::Open) {
            closes.push(id.to_string());
        }
    }
    Ok(closes)
}

/// The missions whose plan a branch changes, from `fork`, where it forked
/// from the base, to its `head`, given the paths it changes: each with
/// what of the plan it changes, and whether the mission is on the base,
/// agreed. A mission is on the base when `fork` holds it and not as the
/// old `draft`, which is proposed; until then its items are part of its
/// plan, so an item a branch changes, adds, removes or moves into or out
/// of it counts. What the base changed since `fork` is not the branch's.
pub(crate) fn plans_changed(
    repo: &mut Repo,
    (fork, head): (&str, &str),
    changed: &[String],
) -> Result<Vec<(String, String, bool)>> {
    let mut ids: Vec<String> = Vec::new();
    for path in changed {
        if let Some(rest) = path.strip_prefix(".atelier/missions/") {
            ids.extend(rest.split_once('/').map(|(id, _)| id.to_string()));
        }
        let item = path
            .strip_prefix(".atelier/items/")
            .and_then(|rest| rest.split('/').next());
        if let Some(item) = item {
            for at in [fork, head] {
                let found = repo.item_at(at, item).ok().flatten();
                ids.extend(found.and_then(|dir| dir.item.mission));
            }
        }
    }
    ids.sort();
    ids.dedup();
    let mut found = Vec::new();
    for id in ids {
        let base = repo.mission_at(fork, &id)?;
        let on_base = base
            .as_ref()
            .is_some_and(|dir| dir.mission.status != MissionStatus::Draft);
        let diff = plan_diff(repo, &id, (fork, head), !on_base)?;
        // An old draft on the base written open is its plan's first
        // agreement, whatever else changed.
        let agrees = !on_base
            && base.is_some()
            && (repo.mission_at(head, &id)?)
                .is_some_and(|dir| dir.mission.status != MissionStatus::Draft);
        if diff.is_empty() && !agrees {
            continue;
        }
        let what = match &base {
            None => "adds the mission".to_string(),
            Some(_) if agrees && diff.is_empty() => {
                "agrees the mission, whose record on the base is an old draft".to_string()
            }
            Some(_) if !on_base => format!("changes the proposed plan: {}", diff.join(", ")),
            Some(_) => format!("changes its plan: {}", diff.join(", ")),
        };
        found.push((id, what, on_base));
    }
    Ok(found)
}

/// The problems of the records the commit `commit` holds, as `atelier
/// check` finds them.
fn records_at(root: &Path, commit: &str) -> Result<Vec<String>> {
    let mut reader = CommitReader::new(root);
    let mut files = Vec::new();
    for path in git::files_at(root, commit, ".atelier")? {
        if is_record(&path) {
            let text = reader.text(commit, &path)?;
            files.push((path, text.into_bytes()));
        }
    }
    let loaded = load(files);
    let problems = loaded.unread.iter().chain(&loaded.invalid);
    Ok(problems.map(output::problem_line).collect())
}

/// What comes before the lock where a forge is configured: the branch
/// pushed and its pull request opened, each only when missing, then, for
/// an item's branch, the wait for CI. It prints as it goes, since the wait
/// is long. It returns the branch it judged, with its pull request where a
/// forge is configured, or the outcome when `merge` stops here.
fn before_lock(
    root: &Path,
    caller: Thread,
    trivial: bool,
    skip: &Skip,
) -> Result<Result<(String, Option<PullRequest>), Outcome>> {
    let repo = &mut Repo::open(root, caller, skip)?;
    let judged = match read(repo, trivial)? {
        Ok(judged) => judged,
        Err(outcome) => return Ok(Err(outcome)),
    };
    let Some(forge) = judged.config.forge.as_ref().filter(|_| !judged.merged) else {
        return Ok(Ok((judged.branch, None)));
    };
    let (root, base) = (&repo.root, &repo.base);
    let Judged { head, id, .. } = &judged;
    let branch = &judged.branch;
    // CI does not run on a pull request that conflicts.
    let conflicts = atelier_core::git::merge_tree(root, &repo.base_tip, head)?.conflicts;
    if let Some(conflicts) = conflicts {
        return Ok(Err(Outcome::Refused(output::conflicts(
            id, base, &conflicts,
        ))));
    }
    let github = match Github::open(root, forge).and_then(|g| g.signed_in().map(|()| g)) {
        Ok(github) => github,
        Err(error) => return Ok(Err(Outcome::Refused(output::forge_failed(&error, false)))),
    };
    // The forge merges the pull request's head, which must be the commit
    // checked here: this is how a reviewer's verdict commit, made in this
    // checkout, reaches it.
    let pushed = match git::remote_tip(root, &forge.remote, branch)? {
        Some(tip) if tip == *head => false,
        _ => {
            if let Err(error) = push(root, &forge.remote, head, branch, skip) {
                let failed = output::branch_push_failed(branch, &forge.remote, &error);
                return Ok(Err(Outcome::Refused(failed)));
            }
            true
        }
    };
    let pull = match pull_request(&github, branch, judged.text.clone(), base) {
        Ok(pull) => pull,
        Err(error) => return Ok(Err(Outcome::Refused(output::forge_failed(&error, pushed)))),
    };
    say(&output::pull_request(branch, &forge.remote, &pull, pushed));
    let Some((_, workflow)) = waited_for(&judged.config, judged.records) else {
        return Ok(Ok((judged.branch.clone(), Some(pull))));
    };
    // A run on an earlier commit still counts where the head differs from
    // it only in records.
    let mut known = HashMap::new();
    let (wait, poll) = wait_times();
    let deadline = Instant::now() + wait;
    let github = github.until(deadline);
    // Said before the first poll, which may itself take the whole bound.
    say(&output::waiting_for_ci(workflow, &pull, wait));
    let mut last = None;
    loop {
        let now = match ci(&github, workflow, root, branch, head, &mut known)? {
            // A skip passes a run that has not finished without waiting
            // for it; a forge that does not answer is waited for.
            Ci::Pending(now) if now.is_err() || skip.reason().is_none() => now,
            now => {
                return Ok(match ci_stops(now, workflow, head, skip) {
                    Some(stopped) => Err(stopped),
                    None => Ok((judged.branch.clone(), Some(pull))),
                })
            }
        };
        // A poll that fails, or that the bound ends, does not replace what
        // an earlier one said: the last answer, or until one comes, the
        // first failure.
        let pending = match (last.take(), now) {
            (Some(kept), Err(_)) => kept,
            (_, now) => now,
        };
        let left = deadline.saturating_duration_since(Instant::now());
        std::thread::sleep(poll.min(left));
        if left <= poll {
            let pending = output::ci_pending(workflow, head, &pending);
            return Ok(Err(Outcome::NotYet(pending)));
        }
        last = Some(pending);
    }
}

/// The forge and its workflow whose run `merge` waits for, if any: the
/// one `config` names, for an item's branch. A branch that changes
/// `records` alone waits for none: `atelier check` on its merged tree runs
/// here, and a check the forge's protection requires stops the forge's
/// merge, which [`forge_refused`] answers "not yet".
fn waited_for(config: &Config, records: bool) -> Option<(&Forge, &str)> {
    let forge = config.forge.as_ref().filter(|_| !records)?;
    Some((forge, forge.ci_workflow.as_deref()?))
}

/// What stops `merge` where CI stands `now`: nothing once it passed, or
/// once `ATELIER_SKIP` passed the rule that it pass; else a refusal when it
/// failed, and "not yet" when it has not finished or the forge did not
/// answer, which is no rule.
fn ci_stops(now: Ci, workflow: &str, head: &str, skip: &Skip) -> Option<Outcome> {
    let pending = |now| Some(Outcome::NotYet(output::ci_pending(workflow, head, &now)));
    match now {
        Ci::Passed => None,
        Ci::Failed(run) => {
            let rule = output::rule_ci(workflow, Some(&run));
            skip.refuse([rule], output::ci_failed(workflow, &run))
                .map(Outcome::from)
        }
        Ci::Pending(Ok(run)) if skip.pass([output::rule_ci(workflow, run.as_ref())]) => None,
        Ci::Pending(now) => pending(now),
    }
}

/// Prints `text` at once, while `merge` goes on.
pub(crate) fn say(text: &str) {
    let mut stdout = std::io::stdout();
    let _ = stdout.write_all(text.as_bytes());
    let _ = stdout.flush();
}

/// The bound of the wait and the time between polls. Tests shorten them
/// through `ATELIER_TEST_CI_WAIT`, `<wait ms>,<poll ms>`, which only debug
/// builds read.
fn wait_times() -> (Duration, Duration) {
    #[cfg(debug_assertions)]
    if let Some((wait, poll)) = std::env::var("ATELIER_TEST_CI_WAIT")
        .ok()
        .as_deref()
        .and_then(|times| times.split_once(','))
        .and_then(|(wait, poll)| Some((wait.parse().ok()?, poll.parse().ok()?)))
    {
        return (Duration::from_millis(wait), Duration::from_millis(poll));
    }
    (WAIT, POLL)
}

/// Where CI stands for the head.
enum Ci {
    Passed,
    Failed(CiRun),
    /// No run that counts has finished, or the latest finished one failed
    /// and a newer one is running: the newest that counts. Or the forge did
    /// not answer, and why.
    Pending(Result<Option<CiRun>, ForgeError>),
}

/// Where CI stands for `head`, on the item's branch `branch`, from the
/// runs that count for it: the latest finished one decides, unless it
/// failed and a newer one is running. `known` keeps what [`counts`] found
/// for each commit.
fn ci(
    github: &Github,
    workflow: &str,
    root: &Path,
    branch: &str,
    head: &str,
    known: &mut HashMap<String, bool>,
) -> Result<Ci> {
    let runs = match github.branch_runs(workflow, branch) {
        Ok(runs) => runs,
        Err(error) => return Ok(Ci::Pending(Err(error))),
    };
    let mut counting = Vec::new();
    for run in runs {
        if counts(root, head, &run.head_sha, known)? {
            counting.push(run);
        }
    }
    counting.sort_by(|a, b| (&a.created_at, a.id).cmp(&(&b.created_at, b.id)));
    let latest = counting.iter().rposition(CiRun::finished);
    Ok(match latest {
        Some(at) if counting[at].passed() => Ci::Passed,
        Some(at) if !counting[at + 1..].iter().any(CiRun::running) => {
            Ci::Failed(counting.swap_remove(at))
        }
        _ => Ci::Pending(Ok(counting.pop())),
    })
}

/// Where the records are that a CI run need not see again: every item's
/// and every mission's files. `config.toml` is beside them and is code.
const RECORD_DIRS: [&str; 2] = [".atelier/items/", ".atelier/missions/"];

/// Whether a run on `commit` counts for `head`, the head of an item's
/// branch: `commit` is `head`, or an earlier commit of it from which
/// `head` differs only under [`RECORD_DIRS`], as when `verdict approve`
/// committed after CI started, or an item was filed on the branch after
/// CI passed. `atelier check` on the merged tree reads those records; a
/// change anywhere else, `.atelier/config.toml` included, needs a run of
/// its own.
fn counts(
    root: &Path,
    head: &str,
    commit: &str,
    known: &mut HashMap<String, bool>,
) -> Result<bool> {
    if let Some(counts) = known.get(commit) {
        return Ok(*counts);
    }
    let record = |path: &String| RECORD_DIRS.iter().any(|dir| path.starts_with(dir));
    let counts = commit == head
        || (git::has_commit(root, commit)?
            && git::is_ancestor(root, commit, head)?
            && git::changed(root, commit, head)?.iter().all(record));
    known.insert(commit.to_string(), counts);
    Ok(counts)
}

/// What moved while the checks ran.
pub enum Moved {
    Branch,
    Base,
    Checkout(PathBuf),
}

/// The first input of the merge that is no longer what the checks ran on:
/// the branch's tip, the base's tip, or a checkout of either.
/// The base's checkout is judged where `base_checkout` is given, as read:
/// with a forge it is not merged into.
fn moved(
    repo: &Repo,
    (id, records): (&str, bool),
    (head, base_tip, uncommitted): (&str, &str, &Dirt),
    base_checkout: Option<Option<(&Path, &Dirt)>>,
) -> Result<Option<Moved>> {
    let root = &repo.root;
    let branch = repo.branch.as_deref().expect("merge runs on a branch");
    if git::branch_tip(root, branch)?.as_deref() != Some(head) {
        return Ok(Some(Moved::Branch));
    }
    if atelier_core::repo::base_tip(root, &repo.config)? != base_tip {
        return Ok(Some(Moved::Base));
    }
    let unchanged = |path: &Path, branch: &str, tip: &str| -> Result<bool> {
        Ok(git::current_branch(path)?.as_deref() == Some(branch) && git::head(path)? == tip)
    };
    // What a skip let the checkout keep uncommitted stays as it was read.
    if !unchanged(root, branch, head)?
        || Dirt::read(root, now_uncommitted(repo, id, records)?)? != *uncommitted
    {
        return Ok(Some(Moved::Checkout(root.clone())));
    }
    let Some(base_checkout) = base_checkout else {
        return Ok(None);
    };
    let now = git::checkout_of(root, &repo.base)?;
    if now.as_deref() != base_checkout.map(|(path, _)| path) {
        let path = now.or_else(|| base_checkout.map(|(path, _)| path.to_path_buf()));
        return Ok(Some(Moved::Checkout(path.expect("one of them is a path"))));
    }
    match base_checkout {
        Some((path, dirt))
            if !unchanged(path, &repo.base, base_tip)?
                || Dirt::read(path, git::uncommitted(path)?)? != *dirt =>
        {
            Ok(Some(Moved::Checkout(path.to_path_buf())))
        }
        _ => Ok(None),
    }
}

/// What the checkout holds that no commit does, as [`read`] gathers it:
/// for the item `id`, or for a records branch.
fn now_uncommitted(repo: &Repo, id: &str, records: bool) -> Result<Vec<String>> {
    if !records {
        return repo.uncommitted(id);
    }
    let mut paths = git::uncommitted(&repo.root)?;
    paths.extend(atelier_core::repo::planning(&repo.root)?);
    paths.sort();
    paths.dedup();
    Ok(paths)
}

/// Pushes `commit` to the branch `branch` of `remote`, never forcing, with
/// the pre-push hook given `skip`'s reason.
pub(crate) fn push(
    root: &Path,
    remote: &str,
    commit: &str,
    branch: &str,
    skip: &Skip,
) -> Result<()> {
    let to = format!("{commit}:refs/heads/{branch}");
    git::relayed(root, &["push", "--quiet", remote, &to], skip)
}

/// The open pull request from `branch` into `base`, opened with `text`,
/// its title and body, when there is none.
pub(crate) fn pull_request(
    github: &Github,
    branch: &str,
    text: (String, String),
    base: &str,
) -> Result<PullRequest, ForgeError> {
    if let Some(pull) = github.open_pull_request(branch, base)? {
        return Ok(pull);
    }
    let (title, body) = text;
    github.create_pull_request(branch, base, &title, &body)
}

/// Runs one merge check in `dir`. When it fails, returns its exit code and
/// the end of its output.
fn run_check(dir: &Path, run: &str) -> Result<Option<(Option<i32>, String)>> {
    let (mut reader, writer) = std::io::pipe()?;
    let mut child = Command::new("sh")
        .args(["-c", run])
        .current_dir(dir)
        .stdin(Stdio::null())
        .stdout(writer.try_clone()?)
        .stderr(writer)
        .spawn()
        .with_context(|| format!("cannot start the merge check `{run}`"))?;
    let mut text = Vec::new();
    // The command and its writers hold the pipe's other end; reading ends
    // when the last of them exits.
    reader.read_to_end(&mut text)?;
    let status = child.wait()?;
    if status.success() {
        return Ok(None);
    }
    let text = String::from_utf8_lossy(&text);
    let lines: Vec<&str> = text.lines().collect();
    let tail = lines[lines.len().saturating_sub(20)..].join("\n");
    Ok(Some((status.code(), tail)))
}

/// The lock that serialises merges in a clone: an exclusive lock on a file
/// in the Git directory all its worktrees share, held from the read after
/// the wait for CI to the end of the merge.
/// A second merge waits for it; the operating system releases it when a
/// merge ends, killed or not.
pub(crate) fn lock(root: &Path) -> Result<File> {
    let path = git::common_dir(root)?.join("atelier-merge.lock");
    let file = OpenOptions::new()
        .read(true)
        .write(true)
        .create(true)
        .truncate(false)
        .open(&path)
        .with_context(|| format!("cannot open {}", path.display()))?;
    match file.try_lock() {
        Ok(()) => return Ok(file),
        Err(TryLockError::WouldBlock) => eprint!("{}", output::waiting()),
        Err(TryLockError::Error(error)) => return Err(error.into()),
    }
    file.lock()
        .with_context(|| format!("cannot lock {}", path.display()))?;
    Ok(file)
}

const MERGE_DIR_PREFIX: &str = "atelier-merge-";

/// A detached checkout of the merge commit in the Git directory, outside
/// every working tree, so the merge checks run on exactly the tree merging
/// puts on the base. `Drop` removes it; a killed merge cannot, and the next
/// merge, which holds the lock, removes what it left.
struct MergedCheckout {
    repo: PathBuf,
    path: PathBuf,
}

impl MergedCheckout {
    fn add(repo: &Path, commit: &str) -> Result<Self> {
        let common = git::common_dir(repo)?;
        Self::sweep(repo, &common)?;
        let path = common.join(format!("{MERGE_DIR_PREFIX}{}", std::process::id()));
        let shown = path.to_string_lossy();
        git::run(
            repo,
            &[
                "-c",
                "core.hooksPath=/dev/null",
                "worktree",
                "add",
                "--quiet",
                "--detach",
                &shown,
                commit,
            ],
        )
        .context("cannot check out the merged tree for the merge checks")?;
        Ok(Self {
            repo: repo.to_path_buf(),
            path,
        })
    }

    /// Removes the checkouts earlier merges left when they were killed
    /// during their checks. Under the lock, none belongs to a live merge.
    fn sweep(repo: &Path, common: &Path) -> Result<()> {
        for checkout in crate::prune::worktrees(repo)? {
            let path = checkout.path;
            if path.parent() == Some(common)
                && path
                    .file_name()
                    .and_then(|s| s.to_str())
                    .and_then(|s| s.strip_prefix(MERGE_DIR_PREFIX))
                    .is_some_and(|pid| pid.parse::<u32>().is_ok())
                && checkout.branch.is_none()
                && !checkout.locked
            {
                Self::remove(repo, &path)?;
            }
        }
        Ok(())
    }

    fn remove(repo: &Path, path: &Path) -> Result<()> {
        git::run(
            repo,
            &[
                "worktree",
                "remove",
                "--force",
                "--",
                path.to_str().context("non-UTF-8 merge checkout")?,
            ],
        )
        .map(drop)
    }
}

impl Drop for MergedCheckout {
    fn drop(&mut self) {
        let _ = Self::remove(&self.repo, &self.path);
    }
}
