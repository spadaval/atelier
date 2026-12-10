//! `status`, `start` and `submit`, and what the commands share.

use crate::{git, merge, output, plan, setup, view_output};
use anyhow::{anyhow, Context, Result};
use atelier_core::actions::{check, row, Action, MissionFacts, STARTED};
use atelier_core::components::{self, Forecast};
use atelier_core::forge::Github;
use atelier_core::model::{validate_slug, Config, Forge, MissionStatus, Named, Status};
use atelier_core::plan::{PlanChange, PlanStanding};
use atelier_core::records::{
    parse_config, render_item, render_mission, validate_id, CommitReader, Problem, ReadError,
    CONFIG,
};
use atelier_core::repo::{
    facts, item_dir, item_path, mission_path, on_base, planning, write_and_commit,
};
use atelier_core::say::short;
use atelier_core::{
    annotate, annotate_all, entry, overview, refused, Done, Located, Refused, Repo,
};
use std::path::Path;

pub enum Outcome {
    Written(Done),
    Done(String),
    Refused(String),
    Rule(Refused),
    /// Nothing is wrong and the action cannot finish yet, as when CI has not
    /// finished; the same command run later goes on.
    NotYet(String),
    /// The forge specifically requires this branch to incorporate the base.
    Behind(String),
    /// Refused by a rule that a skip passes only where its reason names
    /// it, as a merge check that failed: the text says how to pass it,
    /// with a reason given or without one.
    Unnamed(String),
}

/// A refusal as the command prints it: its text, its way out, and, when it
/// is a rule's, the skip after the way out.
impl From<Refused> for Outcome {
    fn from(refused: Refused) -> Outcome {
        Outcome::Rule(refused)
    }
}

pub(crate) fn refusal_text(refused: Refused) -> String {
    let mut text = refused.text;
    if let Some(next) = refused.next {
        text += &format!("{next}\n");
    }
    if !refused.rules.is_empty() {
        text += &output::skip_offer();
    }
    text
}

impl From<Result<Done, Refused>> for Outcome {
    fn from(acted: Result<Done, Refused>) -> Outcome {
        match acted {
            Ok(done) => Outcome::Written(done),
            Err(refused) => refused.into(),
        }
    }
}

pub fn status(repo: &mut Repo) -> Result<String> {
    let hooks = match setup::installed(&repo.root)? {
        true => String::new(),
        false => output::no_hooks(),
    };
    Ok(hooks + &orientation(repo)?)
}

/// Which merge checks `merge` would run for the branch at `head` merged
/// into the base as it now stands, as `merge` selects them; or why that
/// cannot be told, which `merge` refuses on.
fn forecast_checks(repo: &Repo, config: &Config, head: &str) -> Result<Forecast, String> {
    let mut reader = CommitReader::new(&repo.root);
    components::forecast(&repo.root, &mut reader, config, &repo.base_tip, head)
        .map_err(|error| format!("{error:#}"))
}

/// `affected`: which components and merge checks a change touches, as
/// `merge` selects them, by the one selection `merge` and `status` use.
///
/// With no revision, the forecast `status` gives (`components::forecast`):
/// `HEAD` merged virtually into the base's tip, read by the base tip's
/// config and components, with components the merge adds; where it
/// conflicts, its changes since it forked. `HEAD` already in the base, or a
/// branch of record changes alone as `merge` tells one
/// ([`records_branch`]), whose merge runs no check, has nothing to
/// forecast, which is said rather than refused.
///
/// With `base` (and `head`, `HEAD` unless given), `components::select` on
/// those two commits: `git diff --no-renames <base> <head>`, read by
/// `base`'s config and components, with components `head` adds. A revision
/// that names no commit, a missing config, descriptors that do not
/// validate and a diff that fails each refuse, never an empty answer.
pub fn affected(repo: &mut Repo, base: Option<&str>, head: Option<&str>) -> Result<Outcome> {
    let Some(base) = base else {
        return forecast_affected(repo);
    };
    let head = head.unwrap_or("HEAD");
    let refused = |why: String| {
        Ok(Outcome::Refused(format!(
            "`atelier affected` refused: {why}\n"
        )))
    };
    let mut commits = Vec::new();
    for rev in [base, head] {
        let object = format!("{rev}^{{commit}}");
        match git::run(&repo.root, &["rev-parse", "--verify", "--quiet", &object]) {
            Ok(commit) => commits.push(commit),
            Err(_) => return refused(format!("`{rev}` names no commit in this clone.")),
        }
    }
    let (base_commit, head_commit) = (&commits[0], &commits[1]);
    let mut reader = CommitReader::new(&repo.root);
    let config = match reader.text(base_commit, CONFIG) {
        Ok(text) => parse_config(Path::new(&format!("{base}:{CONFIG}")), &text)?,
        Err(ReadError::Missing { .. }) => {
            let why = format!("`{base}` holds no {CONFIG}, so it has no merge checks or components to select from.");
            return refused(why);
        }
        Err(error) => return Err(error.into()),
    };
    let selection = components::select(&repo.root, &mut reader, &config, base_commit, head_commit)?;
    let selection = match selection {
        Ok(selection) => selection,
        Err(invalid) => return refused(output::invalid_components(base, &invalid)),
    };
    let compared = view_output::Compared::Range {
        base: (base, base_commit),
        head: (head, head_commit),
    };
    Ok(Outcome::Done(view_output::affected(
        &compared, &config, &selection,
    )))
}

/// `affected` with no revision: the forecast of merging `HEAD`.
fn forecast_affected(repo: &mut Repo) -> Result<Outcome> {
    let base = repo.base.clone();
    // The branch's kind is `merge`'s own answer (`records_branch`), so the
    // two cannot disagree: on a records branch it runs no merge check.
    if let Some(branch) = records_branch(repo)? {
        return Ok(Outcome::Done(format!("Nothing to forecast: {branch} holds record changes alone, which `atelier merge` lands with its records checked and no merge check run. `atelier affected <base> [<head>]` compares two revisions.\n")));
    }
    let head = git::head(&repo.root)?;
    // As `merge` judges a records branch already merged.
    if atelier_core::git::is_ancestor(&repo.root, &head, &repo.base_tip)? {
        return Ok(Outcome::Done(format!("Nothing to forecast: HEAD ({}) is already in {base}, so merging it changes nothing. `atelier affected <base> [<head>]` compares two revisions.\n", short(&head))));
    }
    let config = repo.base_config()?;
    let mut reader = CommitReader::new(&repo.root);
    let forecast = components::forecast(&repo.root, &mut reader, &config, &repo.base_tip, &head)?;
    let selection = match forecast.selection {
        Ok(selection) => selection,
        Err(invalid) => {
            return Ok(Outcome::Refused(format!(
                "`atelier affected` refused: {}",
                output::invalid_components(&base, &invalid)
            )))
        }
    };
    let compared = view_output::Compared::Forecast {
        base: &base,
        base_tip: &repo.base_tip,
        head: &head,
        conflicts: forecast.conflicts,
    };
    Ok(Outcome::Done(view_output::affected(
        &compared, &config, &selection,
    )))
}

/// What `status` says to the caller about where it stands.
fn orientation(repo: &mut Repo) -> Result<String> {
    if let Some(located) = repo.current()? {
        let record = located.record().expect("the current item has a record");
        let links = repo.links(record)?;
        let head = git::head(&repo.root)?;
        let checkout = repo.checkout(record, &head)?;
        let facts = facts(repo, &located, &links, Some(&checkout));
        let mut entry = entry(&facts)?;
        annotate(repo, &mut entry, &located)?;
        let config = repo.base_config()?;
        // Which merge checks `merge` runs, forecast where it is next.
        let checks =
            (entry.next == Some(Action::Merge)).then(|| forecast_checks(repo, &config, &head));
        let dropped = record.dropped();
        let leads = match (&links.mission, &links.lead) {
            (Some((mission, _)), Some(lead)) if *lead == repo.caller => Some(mission.as_str()),
            _ => None,
        };
        let unsaved = unsaved(repo)?;
        // Dropped on this branch, with the base's copy not dropped yet.
        let unreached = !atelier_core::unreached(std::slice::from_ref(&located)).is_empty();
        return Ok(output::item(
            &repo.caller,
            &entry,
            &config,
            checks.as_ref(),
            dropped,
            leads,
            &unsaved,
            unreached,
        ));
    }
    let items = repo.everything()?;
    let missions = repo.missions()?;
    let mut overview = overview(&items, &missions, &repo.caller)?;
    annotate_all(repo, &mut overview.held, &items)?;
    annotate_all(repo, &mut overview.started, &items)?;
    let mut paces = Vec::new();
    for (dir, entries, _) in &mut overview.led {
        annotate_all(repo, entries.iter_mut(), &items)?;
        paces.push(atelier_core::pace(repo, &items, &dir.mission.id)?);
    }
    // An item dropped on the base while its branch is there.
    let dropped: Vec<(String, Option<String>)> = items
        .iter()
        .filter_map(|located| Some((located, located.record()?)))
        .filter(|(located, record)| {
            record.item.status == Status::Dropped && located.branch.is_some()
        })
        .map(|(located, record)| (located.id.clone(), record.dropped().map(str::to_string)))
        .collect();
    // An item dropped on its branch whose drop the base has not taken.
    let unreached: Vec<(String, Option<String>)> = atelier_core::unreached(&items)
        .into_iter()
        .map(|(id, _, why)| (id, why))
        .collect();
    let kind = match repo.named() {
        Some(Named::Backlog(_)) => Some("a backlog branch for record changes"),
        Some(Named::Record(id)) if repo.root.join(mission_path(&id)).exists() => {
            Some("the branch of a mission's plan")
        }
        _ => None,
    };
    let reviewing = plan_reviews(repo)?;
    let mut unsaved = unsaved(repo)?;
    unsaved += &output::unattached(&git::unattached(&repo.root)?);
    let piled = piled_up(repo)?;
    // A stop of a mission this checkout holds dropped, until published.
    for id in repo.store().ids("missions")? {
        let dropped =
            |dir: &atelier_core::records::MissionDir| dir.mission.status == MissionStatus::Dropped;
        let base = repo.base_tip.clone();
        if !dropped(&repo.store().mission(&id)?)
            || repo.mission_at(&base, &id)?.is_some_and(|d| dropped(&d))
        {
            continue;
        }
        let located = repo.find_mission(&id)?;
        unsaved += &crate::views::unpublished_stop(repo, &located)?.unwrap_or_default();
    }
    let there = match overview.held.first() {
        Some(held) if repo.branch.as_deref() == Some(repo.base.as_str()) => {
            Some(way_to(repo, &held.id)?)
        }
        _ => None,
    };
    Ok(output::overview(
        &repo.caller,
        repo.branch.as_deref(),
        &repo.base,
        kind,
        &overview,
        &paces,
        &reviewing,
        &dropped,
        &unreached,
        &unsaved,
        &piled,
        there.as_deref(),
    ))
}

/// Keep status quiet for small clones. The counts come from the same dry run
/// as prune, so following the suggestion can actually clear the pile-up.
fn piled_up(repo: &mut Repo) -> Result<String> {
    let counts = crate::prune::count(repo)?;
    Ok(if counts.branches >= 20 || counts.worktrees >= 10 {
        format!("Piled up in this clone: {} landed local branches and {} clean worktrees eligible for removal. Inspect them with `atelier prune`.\n", counts.branches, counts.worktrees)
    } else {
        String::new()
    })
}

/// How the base's checkout, which `start` never switches, sends the holder
/// of item `id` to its branch: the checkout that has it, else a new one.
fn way_to(repo: &Repo, id: &str) -> Result<String> {
    let branch = repo.branch_of(id);
    Ok(match git::checkout_of(&repo.root, &branch)? {
        Some(path) if path.exists() => output::work_in(id, &path),
        found => {
            let path = worktree_path(repo, &branch);
            output::work_in_new(id, &branch, &path, found.is_some())
        }
    })
}

/// [`plans_standing`], or the record a commit holds that does not read:
/// `status` says it and goes on, since it is where the fix is found.
fn plan_reviews(repo: &mut Repo) -> Result<Result<Vec<PlanStanding>, Problem>> {
    match plans_standing(repo) {
        Ok(plans) => Ok(Ok(plans)),
        Err(error) => match error.downcast::<ReadError>() {
            Ok(ReadError::Record(problem)) => Ok(Err(problem)),
            Ok(other) => Err(other.into()),
            Err(error) => error.downcast::<Problem>().map(Err),
        },
    }
}

/// Where the review stands of each plan the checked-out records branch
/// proposes or changes, as its HEAD holds them; a dropped one has none.
fn plans_standing(repo: &mut Repo) -> Result<Vec<PlanStanding>> {
    if records_branch(repo)?.is_none() {
        return Ok(Vec::new());
    }
    let head = git::head(&repo.root)?;
    let mut found = Vec::new();
    for (id, on_base) in plans_here(repo, &head)?.0 {
        let Some(dir) = repo.mission_at(&head, &id)? else {
            return Err(Problem {
                file: mission_path(&id).into(),
                field: String::new(),
                message: "the branch deletes this mission; restore it before merging".into(),
            }
            .into());
        };
        if dir.mission.status != MissionStatus::Dropped {
            found.push(PlanChange::read(repo, dir, on_base)?.standing(repo, &head)?);
        }
    }
    Ok(found)
}

/// The record changes the checkout has not committed, as `check` lists
/// them: `config.toml`, and the changed and new files under the missions
/// and items.
fn record_changes(repo: &Repo) -> Result<Vec<String>> {
    let mut records = planning(&repo.root)?;
    let config = atelier_core::records::CONFIG;
    if git::uncommitted(&repo.root)?
        .iter()
        .any(|path| path == config)
        || !git::untracked(&repo.root, config)?.is_empty()
    {
        records.insert(0, config.to_string());
    }
    Ok(records)
}

/// What `status` says the checkout has not saved: its record changes not
/// committed, and its branch's commits not pushed to the remote.
fn unsaved(repo: &Repo) -> Result<String> {
    let records = record_changes(repo)?;
    let remote = repo.remote();
    let unpushed: Vec<String> = match (&repo.branch, remote) {
        (Some(branch), Some(remote)) => {
            let since = match atelier_core::git::remote_tip(&repo.root, remote, branch)? {
                Some(tip) => tip,
                None => repo.base_tip.clone(),
            };
            let range = format!("{since}..HEAD");
            let listed = git::run(&repo.root, &["log", "--reverse", "--format=%h %s", &range])?;
            listed.lines().map(str::to_string).collect()
        }
        _ => Vec::new(),
    };
    Ok(output::unsaved(
        repo.git_at(),
        &records,
        repo.branch.as_deref(),
        remote,
        &unpushed,
    ))
}

pub fn start(repo: &mut Repo, id: &str) -> Result<Outcome> {
    validate_id(id).map_err(|message| anyhow!(message))?;
    // A merged branch is deleted, and a drop can be the base's alone, so
    // only the base as it is now says the item can still be claimed.
    if let Err(error) = fetch_base(repo) {
        let remote = repo.remote().unwrap_or("the remote");
        let text = output::base_unread(id, &repo.base, remote, &error);
        return Ok(Outcome::Refused(text));
    }
    let located = repo.locate(id)?;
    let Some(record) = located.record() else {
        return Ok(output::no_item(id, &repo.base).into());
    };
    let links = repo.links(record)?;
    let facts = facts(repo, &located, &links, None);
    // `start` takes over an item someone holds, and starts any other.
    let action = if STARTED.contains(&record.item.status) {
        Action::TakeOver
    } else {
        Action::Start
    };
    let to = match check(action, &facts) {
        Ok(to) => to,
        Err(refusal) => match repo
            .skip
            .gated(action, &facts, refused(action, &refusal, &facts)?)
        {
            Some(refused) => return Ok(refused.into()),
            None => row(action).to,
        },
    };
    let branch = repo.branch_of(id);
    if action == Action::Start {
        let mut item = record.item.clone();
        item.status = to.expect("start sets a status");
        item.implementers.take(repo.caller.clone());
        let claim = Claim {
            branch,
            record: Some((item_path(id), render_item(&item), format!("Start {id}"))),
            item: Some(id),
            existing: true,
        };
        return begin(repo, claim, output::started(id, &repo.branch_of(id)));
    }
    take_over(repo, id, &branch, &located)
}

/// `start` on an item someone holds: the caller takes it over on its
/// branch, which it switches to, creating the local branch from the
/// forge's where only that exists. In the base's own checkout the record
/// is committed on the branch without switching.
fn take_over(repo: &mut Repo, id: &str, branch: &str, located: &Located) -> Result<Outcome> {
    let root = repo.root.clone();
    let on_base = repo.branch.as_deref() == Some(repo.base.as_str());
    let found = located
        .branch
        .as_ref()
        .expect("a started item has a branch");
    let tip = found.tip.clone();
    // A branch another worktree has out is neither moved nor switched to:
    // its checkout's index and files would no longer match it.
    if repo.branch.as_deref() != Some(branch) {
        if let Some(path) = git::checkout_of(&root, branch)? {
            return Ok(Outcome::Refused(output::checked_out_elsewhere(
                id, branch, &path,
            )));
        }
    }
    if let Some(refused) = stranding(repo)? {
        return Ok(refused);
    }
    let local = git::branch_tip(&root, branch)?;
    // Bring the local branch to the forge's tip where the forge is ahead,
    // so the take-over builds on what the forge has.
    match &local {
        None => {
            git::create_branch(&root, branch, &tip)?;
        }
        // Only forward, and not under a checkout, which merges it below.
        Some(local)
            if found.remote
                && *local != tip
                && repo.branch.as_deref() != Some(branch)
                && git::is_ancestor(&root, local, &tip)? =>
        {
            git::move_branch(&root, branch, &tip, local)?;
        }
        _ => {}
    }
    if !on_base && repo.branch.as_deref() != Some(branch) {
        git::switch(&root, branch).with_context(|| output::switch_failed(id, branch))?;
    }
    if !on_base && found.remote && git::head(&root)? != tip {
        git::run(&root, &["merge", "--ff-only", "--quiet", &tip])
            .with_context(|| output::switch_failed(id, branch))?;
    }
    let mut item = found
        .record
        .clone()
        .or_else(|| located.record().cloned())
        .expect("a started item has a record")
        .item;
    let before = item.implementers.holder().cloned();
    let said = if before.as_ref() == Some(&repo.caller) {
        output::already_held(id, branch)
    } else {
        item.implementers.take(repo.caller.clone());
        let message = match &before {
            Some(thread) => format!("Take over {id} from {thread}"),
            None => format!("Take over {id}"),
        };
        let path = item_path(id);
        let text = render_item(&item);
        let parent = match on_base {
            true => tip.clone(),
            false => git::head(&root)?,
        };
        if on_base {
            let commit = git::commit_file(
                &root,
                &parent,
                &[&parent],
                &path,
                &text,
                &message,
                repo.skip,
            )?;
            git::move_branch(&root, branch, &commit, &parent)?;
        } else {
            let file = [(path.clone(), text)];
            write_and_commit(repo, &file, &[&path], &message)?;
        }
        if let Some(remote) = repo.remote().map(str::to_string) {
            let head = git::branch_tip(&root, branch)?.expect("the branch was just made");
            if let Err(error) = merge::push(&root, &remote, &head, branch, repo.skip) {
                return Ok(Outcome::Refused(output::take_over_not_pushed(
                    id, branch, &remote, &error,
                )));
            }
            if let Err(error) = fetch_base(repo) {
                let text = output::claim_unconfirmed(id, branch, &repo.base, &remote, &error);
                return Ok(Outcome::Refused(text));
            }
            // A losing take-over deletes nothing: the branch holds the
            // earlier implementer's work.
            if let Some(status) = finished(repo, id)? {
                let here = (!on_base).then_some(branch);
                let text =
                    output::take_over_finished(id, branch, &repo.base, &remote, status, here);
                return Ok(Outcome::Refused(text));
            }
        }
        output::taken_over(id, before.as_ref())
    };
    let tail = match on_base {
        true => output::worktree(branch, &worktree_path(repo, branch)),
        false => String::new(),
    };
    let mut repo = crate::open(&repo.dir, repo.skip)?;
    Ok(Outcome::Done(format!(
        "{said}{tail}\n{}",
        status(&mut repo)?
    )))
}

/// `start --new`: an item created already building, held by the caller,
/// on a new branch named for it.
pub fn start_new(repo: &mut Repo, title: &str) -> Result<Outcome> {
    let id = repo.new_id()?;
    let mut item = plan::open_item(&id, title, None);
    item.status = row(Action::StartNew).to.expect("start --new sets a status");
    item.implementers.take(repo.caller.clone());
    let claim = Claim {
        branch: repo.branch_of(&id),
        record: Some((item_path(&id), render_item(&item), format!("Start {id}"))),
        item: Some(&id),
        existing: false,
    };
    begin(repo, claim, output::started_new(&id, &repo.branch_of(&id)))
}

/// `start --mission`: a new mission, created open on a new branch named
/// for it, where its plan is written, with the caller as its planner.
pub fn start_mission(repo: &mut Repo, title: &str) -> Result<Outcome> {
    let id = repo.new_id()?;
    let mission = plan::new_mission(&id, title, repo.caller.clone());
    let branch = repo.branch_of(&id);
    let claim = Claim {
        branch: branch.clone(),
        record: Some((
            mission_path(&id),
            render_mission(&mission),
            format!("Plan mission {id}"),
        )),
        item: None,
        existing: false,
    };
    begin(repo, claim, output::started_mission(&id, &branch))
}

/// `start --backlog <slug>`: a branch `backlog/<slug>` at the base's tip,
/// for record changes tied to no item or mission.
pub fn start_backlog(repo: &mut Repo, slug: &str) -> Result<Outcome> {
    if let Err(message) = validate_slug(slug) {
        return Ok(Outcome::Refused(output::bad_backlog_slug(slug, &message)));
    }
    let branch = repo.config.backlog_branch(slug);
    let remote = match repo.remote() {
        Some(remote) => match git::remote_tip(&repo.root, remote, &branch) {
            Ok(tip) => tip.map(|_| remote.to_string()),
            Err(error) => {
                let remote = remote.to_string();
                return Ok(Outcome::Refused(output::unreachable(
                    &branch, &remote, &error,
                )));
            }
        },
        None => None,
    };
    let local = git::branch_tip(&repo.root, &branch)?.is_some();
    if local || remote.is_some() {
        let text = output::backlog_exists(&branch, remote.as_deref());
        let rule = output::rule_backlog_exists(&branch);
        if let Some(refused) = repo.skip.refuse([rule], text) {
            return Ok(refused.into());
        }
    }
    let claim = Claim {
        branch: branch.clone(),
        record: None,
        item: None,
        existing: false,
    };
    begin(repo, claim, output::started_backlog(&branch))
}

/// What `start` makes: the branch, and the one record change that is the
/// claim, with its commit message, where there is one. `item` is the item
/// whose claim it is, whose holder a lost claim names.
struct Claim<'a> {
    branch: String,
    record: Option<(String, String, String)>,
    item: Option<&'a str>,
    /// The item had a record before the claim, which can be ended on the
    /// base while the claim is made.
    existing: bool,
}

/// Makes `claim`: commits its record on the base's tip, then creates its
/// branch at that commit, so an interrupted run leaves no branch, pushes
/// it where a remote is configured, and switches this checkout to it,
/// except in the base's own checkout, where it prints the `git worktree
/// add` that gives the branch a checkout of its own.
fn begin(repo: &mut Repo, claim: Claim, said: String) -> Result<Outcome> {
    if let Some(refused) = stranding(repo)? {
        return Ok(refused);
    }
    let root = repo.root.clone();
    let branch = &claim.branch;
    let commit = match &claim.record {
        Some((path, text, message)) => git::commit_file(
            &root,
            &repo.base_tip,
            &[&repo.base_tip],
            path,
            text,
            message,
            repo.skip,
        )?,
        None => repo.base_tip.clone(),
    };
    hold("ATELIER_TEST_HOLD_BEFORE_BRANCH");
    // A merge in this clone that ends the item holds this lock from its
    // last read to its landing, so the claim waits for it and then sees
    // it; one that merges later reads the branch made under the lock.
    let merging = match claim.item.filter(|_| claim.existing) {
        Some(id) => {
            let lock = merge::lock(&root)?;
            if let Some(status) = ended_locally(repo, id)? {
                return Ok(Outcome::Refused(output::start_ended(
                    id, &repo.base, status,
                )));
            }
            Some(lock)
        }
        None => None,
    };
    let created = git::create_branch(&root, branch, &commit)?;
    drop(merging);
    if !created {
        let holder = match claim.item {
            Some(id) => repo
                .locate(id)?
                .record()
                .and_then(|r| r.item.implementers.holder().cloned()),
            None => None,
        };
        let id = claim.item.unwrap_or(branch);
        return Ok(Outcome::Refused(output::lost_race(id, holder.as_ref())));
    }
    if let Some(remote) = repo.remote().map(str::to_string) {
        if let Err(error) = claim_push(&root, &remote, &commit, branch, repo.skip) {
            // The claim is the remote's branch: this clone keeps none.
            git::delete_branch(&root, branch, &commit)?;
            return Ok(Outcome::Refused(lost_claim(repo, &claim, &remote, &error)?));
        }
        if let Some(id) = claim.item.filter(|_| claim.existing) {
            if let Err(error) = fetch_base(repo) {
                let text = output::claim_unconfirmed(id, branch, &repo.base, &remote, &error);
                return Ok(Outcome::Refused(text));
            }
            if let Some(status) = finished(repo, id)? {
                // Only the local branch goes: a remote one is deleted by
                // `merge` alone, and the base's record wins over this one.
                git::delete_branch(&root, branch, &commit)?;
                let text = output::start_finished(id, branch, &repo.base, &remote, status);
                return Ok(Outcome::Refused(text));
            }
        }
    }
    if repo.branch.as_deref() == Some(repo.base.as_str()) {
        let path = worktree_path(repo, branch);
        let mut repo = crate::open(&repo.dir, repo.skip)?;
        return Ok(Outcome::Done(format!(
            "{said}{}\n{}",
            output::worktree(branch, &path),
            status(&mut repo)?
        )));
    }
    git::switch(&root, branch).with_context(|| output::not_switched(branch))?;
    let mut repo = crate::open(&repo.dir, repo.skip)?;
    Ok(Outcome::Done(format!("{said}\n{}", status(&mut repo)?)))
}

/// Fetches the base from the remote, where one is configured, and judges
/// by it from then on.
fn fetch_base(repo: &mut Repo) -> Result<()> {
    let Some(remote) = repo.remote().map(str::to_string) else {
        return Ok(());
    };
    git::fetch_branch(&repo.root, &remote, &repo.base)?;
    repo.reread_base()
}

/// The status that ends item `id` on this clone's own base branch, which a
/// merge here may have moved since this command read it, if one does.
fn ended_locally(repo: &mut Repo, id: &str) -> Result<Option<Status>> {
    let Some(tip) = git::branch_tip(&repo.root, &repo.base)? else {
        return Ok(None);
    };
    let found = repo.item_at(&tip, id)?.map(|dir| on_base(dir).item.status);
    Ok(found.filter(|status| matches!(status, Status::Done | Status::Dropped)))
}

/// The status that ends item `id` on the base, if one does.
fn finished(repo: &mut Repo, id: &str) -> Result<Option<Status>> {
    let tip = repo.base_tip.clone();
    let found = repo.item_at(&tip, id)?.map(|dir| on_base(dir).item.status);
    Ok(found.filter(|status| matches!(status, Status::Done | Status::Dropped)))
}

/// `start` refused where switching away from a detached HEAD would leave
/// commits on no branch. A rule, checked before anything is written.
fn stranding(repo: &Repo) -> Result<Option<Outcome>> {
    let commits = git::unattached(&repo.root)?;
    if commits.is_empty() {
        return Ok(None);
    }
    let text = output::start_strands(&commits);
    let rule = output::rule_start_strands();
    Ok(repo.skip.refuse([rule], text).map(Outcome::from))
}

/// Pushes `commit` to `remote` as the new branch `branch`, which the remote
/// must not have. Git reports a push of a commit the remote already holds
/// there as up to date, and succeeds; only a ref the push created is a
/// claim, so of two claims of one commit one wins.
fn claim_push(
    root: &std::path::Path,
    remote: &str,
    commit: &str,
    branch: &str,
    skip: &atelier_core::Skip,
) -> Result<()> {
    let to = format!("{commit}:refs/heads/{branch}");
    let lease = format!("--force-with-lease=refs/heads/{branch}:");
    let mut command = atelier_core::git::git(root);
    command
        .args(["push", "--porcelain", &lease, remote, &to])
        .stdin(std::process::Stdio::null());
    match skip.reason() {
        Some(reason) => command.env(atelier_core::SKIP_VARIABLE, reason),
        None => command.env_remove(atelier_core::SKIP_VARIABLE),
    };
    let output = command.output().context("cannot start git push")?;
    let stdout = String::from_utf8_lossy(&output.stdout);
    // Each ref is `<flag>\t<from>:<to>\t<summary>`; `*` is a new ref.
    let created = stdout
        .lines()
        .any(|line| line.starts_with("*\t") && line.contains(&format!(":refs/heads/{branch}\t")));
    let stderr = String::from_utf8_lossy(&output.stderr);
    if !output.status.success() {
        anyhow::bail!("git push failed: {}", stderr.trim());
    }
    if !created {
        anyhow::bail!("{remote} already has branch {branch}");
    }
    // What the hooks printed, as the rules a hook skipped.
    eprint!("{stderr}");
    Ok(())
}

/// Why the push of `claim`'s branch to `remote` failed with `error`: the
/// remote has the branch, whose holder is fetched and named; or it cannot
/// be reached; or it refused the push.
fn lost_claim(
    repo: &mut Repo,
    claim: &Claim,
    remote: &str,
    error: &anyhow::Error,
) -> Result<String> {
    let branch = &claim.branch;
    let tip = match git::remote_tip(&repo.root, remote, branch) {
        Ok(tip) => tip,
        Err(_) => return Ok(output::unreachable(branch, remote, error)),
    };
    let Some(_) = tip else {
        return Ok(output::claim_push_refused(branch, remote, error));
    };
    let fetched = format!("refs/heads/{branch}:refs/remotes/{remote}/{branch}");
    let _ = git::run(&repo.root, &["fetch", "--quiet", remote, &fetched]);
    let holder = match claim.item {
        Some(id) => repo
            .locate(id)?
            .record()
            .and_then(|r| r.item.implementers.holder().cloned()),
        None => None,
    };
    Ok(output::lost_claim(
        claim.item.unwrap_or(branch),
        branch,
        remote,
        holder.as_ref(),
    ))
}

/// Where the checkout of `branch` goes, beside the repository's root.
fn worktree_path(repo: &Repo, branch: &str) -> std::path::PathBuf {
    let name = repo
        .root
        .file_name()
        .map(|name| name.to_string_lossy().into_owned())
        .unwrap_or_else(|| repo.slug.clone());
    let leaf = branch.replace('/', "-");
    repo.root
        .parent()
        .unwrap_or(&repo.root)
        .join(format!("{name}-{leaf}"))
}

pub fn submit(repo: &mut Repo) -> Result<Outcome> {
    if records_branch(repo)?.is_some() {
        return submit_records(repo);
    }
    let mut unfetched = String::new();
    if let Some(Named::Record(id)) = repo.named() {
        // Unreached, the last fetch judges, and `merge` judges again.
        if let Err(error) = fetch_base(repo) {
            let remote = repo.remote().unwrap_or("the remote");
            unfetched = output::submit_base_unread(&id, &repo.base, remote, &error);
        }
    }
    let Some(located) = repo.current()? else {
        return Ok(Outcome::Refused(output::not_on_item(
            "submit",
            repo.branch.as_deref(),
        )));
    };
    let record = located.record().expect("the current item has a record");
    // The forge's copy is ahead, as after another clone's drop or
    // take-over: a submit from here would build on what it lacks.
    if let Some(branch) = located.branch.as_ref().filter(|b| b.remote) {
        if record.item.status != Status::Dropped {
            let remote = repo.remote().unwrap_or("the remote").to_string();
            let refused = output::behind(
                &located.id,
                repo.branch.as_deref().unwrap_or(""),
                &remote,
                &branch.tip,
            );
            return Ok(Outcome::Refused(refused));
        }
    }
    let links = repo.links(record)?;
    let facts = facts(repo, &located, &links, None);
    if let Some(refused) = repo.skip.refusal(Action::Submit, &facts)? {
        return Ok(refused.into());
    }
    let config = repo.base_config()?;
    let mut item = record.item.clone();
    item.status = Status::InReview;
    let message = format!("Submit {} for review", item.id);
    let file = vec![(item_path(&item.id), render_item(&item))];
    crate::submission::commit(repo, file, Some(&item_dir(&item.id)), &message)?;
    let left = repo.uncommitted(&item.id)?;
    let branch = repo.branch_of(&item.id);
    let shared = match &config.forge {
        Some(forge) => {
            let text = output::pull_request_text(&item.id, &item.title, &repo.base);
            share(repo, forge, &branch, text)?
        }
        None => String::new(),
    };
    Ok(Outcome::Done(output::submitted(
        &item.id,
        &repo.root,
        &left,
        &(unfetched + &shared),
    )))
}

/// The checked-out branch, when it holds record changes alone by the
/// convention: a backlog branch, or a mission's branch.
pub fn records_branch(repo: &mut Repo) -> Result<Option<String>> {
    let branch = repo.branch.clone();
    Ok(match repo.named() {
        Some(Named::Backlog(_)) => branch,
        Some(Named::Record(id))
            if repo.root.join(mission_path(&id)).exists()
                || repo.mission_at(&repo.base_tip.clone(), &id)?.is_some() =>
        {
            match repo.current()? {
                Some(_) => None,
                None => branch,
            }
        }
        _ => None,
    })
}

/// `submit` on a backlog or mission branch: refused while a record the
/// branch changes is not committed; else, where a forge is configured, the
/// branch is pushed and its pull request opened.
fn submit_records(repo: &mut Repo) -> Result<Outcome> {
    let branch = records_branch(repo)?.expect("on a records branch");
    let uncommitted = record_changes(repo)?;
    if !uncommitted.is_empty() {
        let line = output::commit_line(repo.git_at(), &uncommitted, "<what they change>", &[]);
        return Ok(Outcome::Refused(output::records_uncommitted(
            &branch,
            &uncommitted,
            &line,
        )));
    }
    // The forge's copy is ahead, as after a reviewer pushed its file: a
    // submit from here would publish a branch without it.
    if let Some(remote) = repo.remote().map(str::to_string) {
        let fetched = atelier_core::git::remote_tip(&repo.root, &remote, &branch)?;
        let head = git::head(&repo.root)?;
        if let Some(tip) = fetched.filter(|tip| *tip != head) {
            if !git::is_ancestor(&repo.root, &tip, &head)? {
                let refused = output::records_behind(&branch, &remote, &tip);
                return Ok(Outcome::Refused(refused));
            }
        }
    }
    // The plans the branch proposes or changes: the caller becomes a
    // planner of each, so that none of its reviewers is.
    let plans = match planned_here(repo)? {
        Ok(plans) => plans,
        Err(refused) => return Ok(refused),
    };
    let config = repo.base_config()?;
    let mut text = match plans.is_empty() {
        true => output::records_pull_request_text(&branch, &repo.base),
        false => output::plan_pull_request_text(&branch, &plans, &repo.base),
    };
    if let [plan] = plans.as_slice() {
        let id = &plan.id;
        let title = repo.store().mission(id)?.mission.title;
        text.0 = format!("{id}: {title}");
    }
    let shared = match &config.forge {
        Some(forge) => share(repo, forge, &branch, text)?,
        None => String::new(),
    };
    if plans.is_empty() {
        return Ok(Outcome::Done(output::records_submitted(&branch, &shared)));
    }
    let head = git::head(&repo.root)?;
    Ok(Outcome::Done(output::plan_submitted(
        &branch, &plans, &head, &shared,
    )))
}

/// The missions whose plan the checked-out records branch proposes or
/// changes, each with the round of plan review its submit opens, once the
/// caller is written as a planner of each and that is committed; or the
/// refusal of a plan dropped on its branch. A proposed plan's old `draft` is written `open`.
fn planned_here(repo: &mut Repo) -> Result<Result<Vec<PlanStanding>, Outcome>> {
    let head = git::head(&repo.root)?;
    let (ids, own) = plans_here(repo, &head)?;
    let mut written = Vec::new();
    let mut messages = Vec::new();
    for (id, _) in &ids {
        if !repo.root.join(mission_path(id)).exists() {
            return Ok(Err(Outcome::Refused(output::deleted_plan(id))));
        }
        let dir = repo.store().mission(id)?;
        if own.as_deref() == Some(id.as_str()) {
            let facts = MissionFacts {
                mission: &dir,
                caller: &repo.caller,
                items: &[],
                review: None,
            };
            if let Some(refused) = repo.skip.mission_gate(Action::SubmitMission, id, &facts)? {
                return Ok(Err(refused.into()));
            }
        }
        let mut mission = dir.mission;
        let mut changed = false;
        if mission.status == MissionStatus::Draft && own.as_deref() == Some(id.as_str()) {
            mission.status = MissionStatus::Open;
            changed = true;
        }
        if !mission.planners.0.contains(&repo.caller) {
            messages.push(match mission.planners.holder() {
                Some(before) => format!("Take over the plan of {id} from {before}"),
                None => format!("Plan {id}"),
            });
            mission.planners.take(repo.caller.clone());
            changed = true;
        }
        if changed {
            written.push((mission_path(id), render_mission(&mission)));
        }
    }
    let message = match messages.as_slice() {
        [] if written.is_empty() => "Trim whitespace in submitted records".to_string(),
        [] => format!("Submit the plan of {}", ids[0].0),
        _ => messages.join("; "),
    };
    crate::submission::commit(repo, written, None, &message)?;
    let head = git::head(&repo.root)?;
    let mut plans = Vec::new();
    for (id, amendment) in ids {
        let dir = repo.store().mission(&id)?;
        plans.push(PlanChange::read(repo, dir, amendment)?.standing(repo, &head)?);
    }
    Ok(Ok(plans))
}

/// Missions whose plan a branch proposes or changes, each with whether it
/// is agreed.
type Plans = Vec<(String, bool)>;

/// The missions whose plan the checked-out records branch at `head`
/// proposes or changes, each with whether it is agreed, and the one whose
/// own branch this is, while proposed.
fn plans_here(repo: &mut Repo, head: &str) -> Result<(Plans, Option<String>)> {
    let fork = git::run(&repo.root, &["merge-base", &repo.base_tip, head])?;
    let changed = git::changed_from_base(&repo.root, &repo.base_tip, head)?;
    let mut ids: Vec<(String, bool)> = merge::plans_changed(repo, (&fork, head), &changed)?
        .into_iter()
        .map(|(id, _, on_base)| (id, on_base))
        .collect();
    // A plan on its own branch is submitted with nothing changed yet, as
    // after `start --mission`.
    let own = match repo.named() {
        Some(Named::Record(id)) if !atelier_core::plan::agreed(repo, &id)? => Some(id),
        _ => None,
    };
    if let Some(id) = own.as_ref() {
        if !ids.iter().any(|(listed, _)| listed == id) {
            ids.insert(0, (id.clone(), false));
        }
    }
    Ok((ids, own))
}

/// Pushes `branch` and opens its pull request, titled and described by
/// `text`, so CI runs during the review, and says what it did. A failure
/// is only a warning: `merge` pushes and opens what is missing.
fn share(repo: &Repo, forge: &Forge, branch: &str, text: (String, String)) -> Result<String> {
    let github = match Github::open(&repo.root, forge).and_then(|g| g.signed_in().map(|()| g)) {
        Ok(github) => github,
        Err(error) => return Ok(output::submit_no_pull_request(branch, &error, false)),
    };
    let head = git::head(&repo.root)?;
    if let Err(error) = merge::push(&repo.root, &forge.remote, &head, branch, repo.skip) {
        return Ok(output::submit_not_pushed(branch, &forge.remote, &error));
    }
    Ok(
        match merge::pull_request(&github, branch, text, &repo.base) {
            Ok(pull) => output::pull_request(branch, &forge.remote, &pull, true),
            Err(error) => output::submit_no_pull_request(branch, &error, true),
        },
    )
}

/// Tests stop a command at a point between two of its steps by naming a
/// file in `variable`: the command creates `<file>.held` and waits until
/// `<file>` exists. `start` stops between its commit and its branch
/// (`ATELIER_TEST_HOLD_BEFORE_BRANCH`), and `merge` after reading what it
/// checks (`ATELIER_TEST_HOLD_AFTER_READ`). Only debug builds have it.
#[cfg_attr(not(debug_assertions), allow(unused_variables))]
pub(crate) fn hold(variable: &str) {
    #[cfg(debug_assertions)]
    if let Some(release) = std::env::var_os(variable) {
        let release = std::path::PathBuf::from(release);
        let _ = std::fs::write(release.with_extension("held"), "");
        for _ in 0..3000 {
            if release.exists() {
                break;
            }
            std::thread::sleep(std::time::Duration::from_millis(20));
        }
    }
}
