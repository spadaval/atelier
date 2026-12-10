//! What every planning command shares, and a mission's `drop`. A planning
//! command reads and writes records in the checkout it runs in, validates
//! what it writes, and commits nothing: the agent commits with Git, on the
//! branch the change belongs on, and the change reaches the base when that
//! branch merges. Nothing is written in the base's own checkout.

use crate::actions::{Action, Facts, STARTED};
use crate::model::{
    Finding, Item, Mission, MissionStatus, Named, PlanResponse, ReviewName, Thread, Verdict,
};
use crate::records::{put_first, validate, validate_id, ItemDir, MissionDir, Problem, ReviewFile};
use crate::repo::{is_planning, item_dir, item_path, mission_dir, mission_path};
use crate::skip::Refused;
use crate::{git, say, Located, Repo};
use anyhow::{anyhow, Result};
use std::path::PathBuf;

/// What an action did: the paths it wrote, the commit it made, if it made
/// one, and what it says.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Done {
    /// The action result without instructions to commit its paths.
    pub summary: String,
    pub text: String,
    pub paths: Vec<String>,
    pub commit: Option<String>,
}

/// The paths of mission `id`'s plan, its directory less its reviews and
/// the directories of its items then or now, that differ in this checkout
/// from `commit`; `None` when this clone lacks that commit.
pub fn plan_changed(repo: &mut Repo, id: &str, commit: &str) -> Result<Option<Vec<String>>> {
    if !git::has_commit(&repo.root, commit)? {
        return Ok(None);
    }
    let dirs = [".atelier/missions", ".atelier/items"];
    let paths = git::changed_since(&repo.root, commit, &dirs)?;
    // An item whose record here does not read is judged by the commit.
    let store = repo.store();
    let now = |_: &mut Repo, item: &str| {
        store
            .item(item)
            .is_ok_and(|dir| dir.item.mission.as_deref() == Some(id))
    };
    in_plan(repo, id, commit, paths, now).map(Some)
}

/// [`plan_changed`] read from commits only: the paths of mission `id`'s
/// plan that differ between the commits `commit` and `tip`, with the
/// items of the mission now as `tip` holds them; `None` when this clone
/// lacks `commit`.
pub fn plan_changed_at(
    repo: &mut Repo,
    id: &str,
    commit: &str,
    tip: &str,
) -> Result<Option<Vec<String>>> {
    if !git::has_commit(&repo.root, commit)? {
        return Ok(None);
    }
    let paths = git::changed(&repo.root, commit, tip)?;
    let paths = paths.into_iter().filter(|path| is_planning(path)).collect();
    // An item whose record at `tip` does not read is judged by `commit`.
    let now = |repo: &mut Repo, item: &str| {
        repo.item_at(tip, item)
            .is_ok_and(|dir| dir.is_some_and(|d| d.item.mission.as_deref() == Some(id)))
    };
    in_plan(repo, id, commit, paths, now).map(Some)
}

/// Those of `paths`, changed since `commit`, that are in mission `id`'s
/// plan: in its directory but not its reviews, or in the directory of an
/// item of the mission now, as `now` says, or at `commit`.
fn in_plan(
    repo: &mut Repo,
    id: &str,
    commit: &str,
    paths: Vec<String>,
    mut now: impl FnMut(&mut Repo, &str) -> bool,
) -> Result<Vec<String>> {
    let own = format!("{}/", mission_dir(id));
    let reviews = format!("{own}reviews/");
    let mut changed = Vec::new();
    for path in paths {
        let item = path
            .strip_prefix(".atelier/items/")
            .and_then(|rest| rest.split('/').next());
        let in_plan = match item {
            None => path.starts_with(&own) && !path.starts_with(&reviews),
            // An item that left the mission since, or was deleted, counts;
            // one whose record then does not read is counted too.
            Some(item) => {
                now(repo, item)
                    || repo.item_at(commit, item).map_or(true, |then| {
                        then.is_some_and(|d| d.item.mission.as_deref() == Some(id))
                    })
            }
        };
        if in_plan {
            changed.push(path);
        }
    }
    Ok(changed)
}

/// What a planner's action on the item `located`, whose record is `record`,
/// is checked against: its record and branch, and nothing it waits for.
pub fn planned_facts<'a>(repo: &'a Repo, located: &Located, record: &'a ItemDir) -> Facts<'a> {
    Facts {
        item: record,
        branch: located.branch.is_some(),
        blockers: &[],
        mission: None,
        lead: None,
        caller: &repo.caller,
        checkout: None,
        worktree: None,
    }
}

/// Whether mission `id` is agreed: the base's last commit has it, and not
/// as an old `draft`. A mission only on a branch is proposed.
pub fn agreed(repo: &mut Repo, id: &str) -> Result<bool> {
    let base = repo.base_tip.clone();
    let found = repo.mission_at(&base, id)?;
    Ok(found.is_some_and(|dir| dir.mission.status != MissionStatus::Draft))
}

/// `drop` of mission `id`, in this checkout, with `reason`, a line the
/// caller has checked is not empty: writes it dropped, with `Dropped:
/// <reason>` first in its Result, and commits nothing. An agreed mission
/// is dropped on a backlog branch and the stop counts once that merges; a
/// proposed plan on its own branch, and the stop counts once the branch is
/// pushed and its pull request closed. The `atelier drop` command and the
/// Desk's stop both write a stop through this.
pub fn drop_mission(repo: &mut Repo, id: &str, reason: &str) -> Result<Result<Done, Refused>> {
    drop_mission_noting(repo, id, reason, "")
}

/// [`drop_mission`], saying `left` after what it wrote: what the dropped
/// plan's branch holds that is not the plan's, which that branch then
/// never brings to the base.
pub fn drop_mission_noting(
    repo: &mut Repo,
    id: &str,
    reason: &str,
    left: &str,
) -> Result<Result<Done, Refused>> {
    if let Some(refused) = misplaced(repo, "drop", Belongs::Backlog)? {
        return Ok(Err(refused));
    }
    let dir = repo.store().mission(id)?;
    let facts = crate::actions::MissionFacts {
        mission: &dir,
        caller: &repo.caller,
        items: &[],
        review: None,
    };
    if let Some(refused) = repo.skip.mission_gate(Action::Drop, id, &facts)? {
        return Ok(Err(refused));
    }
    let mut mission = dir.mission;
    mission.status = MissionStatus::Dropped;
    mission.body = put_first(&mission.body, "Result", &format!("Dropped: {reason}"));
    let branch = repo.branch.clone().unwrap_or_default();
    let message = format!("Drop {id}");
    if agreed(repo, id)? {
        let said = say::dropped_mission(id, &branch, reason) + left;
        return save(repo, "drop", Vec::new(), vec![mission], &said, &message);
    }
    let said = say::dropped_plan(id, &branch, reason, repo.remote()) + left;
    save_own(repo, "drop", vec![mission], &said, &message)
}

/// Whether `id` names a mission in this checkout.
pub fn is_mission(repo: &Repo, id: &str) -> bool {
    validate_id(id).is_ok() && repo.root.join(mission_path(id)).exists()
}

/// The kind of branch a record change belongs on, by the action table.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Belongs<'a> {
    /// A backlog branch, or a mission's branch for its plan.
    Backlog,
    /// An item record that will reach the base with this branch: a
    /// backlog branch, a started item's branch, or a mission's branch
    /// unless that mission is dropped.
    ItemUpdate,
    /// The drop of this started item: its own branch, or as `ItemUpdate`.
    Item(&'a str),
    /// A review's checkout: as `Backlog`, or detached at the commit it
    /// reviews.
    Review,
}

/// Refuses `command`, whose change belongs on a branch of kind `belongs`,
/// where it runs: always in the base's own checkout, on a detached HEAD,
/// where only a review is written, since a commit there is on no branch,
/// and on a branch of another kind. Each is a rule.
pub fn misplaced(repo: &mut Repo, command: &str, belongs: Belongs) -> Result<Option<Refused>> {
    let base = repo.base.clone();
    if repo.branch.as_deref() == Some(base.as_str()) {
        let text = say::on_base_checkout(command, &base);
        return Ok(repo.skip.refuse([say::rule_on_base(&base)], text));
    }
    if repo.branch.is_none() && belongs != Belongs::Review {
        let text = say::on_detached_head(command, &base);
        let rule = say::rule_on_detached_head(command);
        let refused = repo.skip.refuse([rule], text);
        if refused.is_some() || belongs == Belongs::ItemUpdate {
            return Ok(refused);
        }
    }
    let branch = repo.branch.clone().unwrap_or_default();
    if let Belongs::Item(id) = belongs {
        let own = repo.branch_of(id);
        if branch == own {
            return Ok(None);
        }
        let Some(reason) = unmerging(repo, &branch)? else {
            return Ok(None);
        };
        let checkout = git::checkout_of(&repo.root, &own)?;
        let text = say::drop_off_branch(id, &own, &reason, checkout.as_deref());
        return Ok(repo
            .skip
            .refuse([say::rule_files_on_unmerging(command, &branch)], text));
    }
    if belongs == Belongs::ItemUpdate {
        let Some(reason) = unmerging(repo, &branch)? else {
            return Ok(None);
        };
        let text = say::unmerging_branch(command, &reason);
        return Ok(repo
            .skip
            .refuse([say::rule_files_on_unmerging(command, &branch)], text));
    }
    let Some(current) = repo.current()? else {
        return Ok(None);
    };
    let text = say::belongs_on_backlog(command, &current.id, &branch);
    Ok(repo
        .skip
        .refuse([say::rule_belongs_on_backlog(command, &branch)], text))
}

/// Why the checked-out `branch` will not merge, so that a record written
/// on it would not reach the base; `None` for a branch that will.
fn unmerging(repo: &mut Repo, branch: &str) -> Result<Option<String>> {
    let reason = match repo.named() {
        Some(Named::Backlog(_)) => return Ok(None),
        Some(Named::Record(id)) => {
            if let Some(status) = repo.locate(&id)?.status() {
                if STARTED.contains(&status) {
                    return Ok(None);
                }
                format!("Item {id} is {}.", say::status_name(status))
            } else if is_mission(repo, &id) {
                let dropped = MissionStatus::Dropped;
                let located = repo.locate_mission(&id)?;
                if repo.store().mission(&id)?.mission.status != dropped
                    && located
                        .record()
                        .is_none_or(|dir| dir.mission.status != dropped)
                {
                    return Ok(None);
                }
                format!("Mission {id} is dropped.")
            } else {
                format!("Branch {branch} holds no item or mission of its own.")
            }
        }
        None => format!("Atelier cannot merge branch {branch}."),
    };
    Ok(Some(reason))
}

/// Writes `items` and `missions` into the checkout, once each validates
/// against every record of the checkout, and says what it wrote and the
/// Git command that commits it; or, when one has a problem, writes nothing
/// and says why. `said` opens what it says, and `message` is the commit's
/// the Git command gives.
pub fn save(
    repo: &Repo,
    command: &str,
    items: Vec<Item>,
    missions: Vec<Mission>,
    said: &str,
    message: &str,
) -> Result<Result<Done, Refused>> {
    save_with(
        repo,
        command,
        items,
        missions,
        Vec::new(),
        said,
        message,
        None,
    )
}

/// [`save`] of `item`, a new one, which on an item's branch reaches the
/// base in that item's merge and makes no approval of it stale.
pub fn save_new(
    repo: &mut Repo,
    command: &str,
    item: Item,
    said: &str,
    message: &str,
) -> Result<Result<Done, Refused>> {
    let reaches = repo.current()?.map(|on| say::Guidance::Filed(on.id));
    save_with(
        repo,
        command,
        vec![item],
        Vec::new(),
        Vec::new(),
        said,
        message,
        reaches,
    )
}

/// [`save`] of a record change whose `said` already says how it reaches
/// the base, as the drop of a proposed plan, which is pushed and never
/// merged.
pub fn save_own(
    repo: &Repo,
    command: &str,
    missions: Vec<Mission>,
    said: &str,
    message: &str,
) -> Result<Result<Done, Refused>> {
    let (items, reviews) = (Vec::new(), Vec::new());
    let reaches = Some(say::Guidance::Own);
    save_with(
        repo, command, items, missions, reviews, said, message, reaches,
    )
}

/// [`save`] without the commit, with `reviews` written too, and the Git
/// command that commits what it wrote; `reaches`, where given, is how the
/// change reaches the base, which the branch it is on says otherwise. A
/// new item it creates is removed again when a later write fails, so a
/// finding is never left untaken beside the item that took it.
#[allow(clippy::too_many_arguments)]
pub fn save_with(
    repo: &Repo,
    command: &str,
    items: Vec<Item>,
    missions: Vec<Mission>,
    reviews: Vec<ReviewFile>,
    said: &str,
    message: &str,
    reaches: Option<say::Guidance>,
) -> Result<Result<Done, Refused>> {
    let paths = match checked(repo, command, &items, &missions, &reviews)? {
        Ok(paths) => paths,
        Err(refused) => return Ok(Err(refused)),
    };
    let store = repo.store();
    let created: Vec<PathBuf> = (items.iter())
        .map(|item| repo.root.join(item_dir(&item.id)))
        .filter(|dir| !dir.exists())
        .collect();
    let writes = || -> std::io::Result<()> {
        for item in &items {
            store.write_item(item)?;
        }
        for mission in &missions {
            store.write_mission(mission)?;
        }
        reviews.iter().try_for_each(ReviewFile::write)
    };
    if let Err(error) = writes() {
        let left: Vec<String> = (created.iter())
            .filter(|dir| std::fs::remove_dir_all(dir).is_err())
            .map(|dir| {
                dir.strip_prefix(&repo.root)
                    .unwrap_or(dir)
                    .display()
                    .to_string()
            })
            .collect();
        let said = say::write_failed(command, !created.is_empty(), &left);
        return Err(anyhow!(error).context(said));
    }
    let at = repo.git_at();
    let guidance = reaches.unwrap_or_else(|| guidance_for(repo, &paths));
    Ok(Ok(Done {
        summary: said.to_owned(),
        text: say::planned(said, &guidance, at, &paths, message, &repo.skip.trailers()),
        paths,
        commit: None,
    }))
}

/// How the files a record command wrote reach the base from this checkout.
pub fn guidance_for(repo: &Repo, paths: &[String]) -> say::Guidance {
    match repo.named() {
        Some(Named::Backlog(_)) => say::Guidance::Backlog,
        Some(Named::Record(id)) if repo.root.join(item_path(&id)).exists() => {
            let own = format!("{}/", item_dir(&id));
            if paths.iter().all(|path| path.starts_with(&own)) {
                say::Guidance::Own
            } else {
                say::Guidance::Settle(id)
            }
        }
        Some(Named::Record(id)) if repo.root.join(mission_path(&id)).exists() => {
            say::Guidance::Mission
        }
        _ => say::Guidance::Own,
    }
}

/// The paths, from the root, that `command` would write `items`,
/// `missions` and `reviews` to, once each validates against every record
/// of the checkout; or, when one has a problem, the refusal saying why.
fn checked(
    repo: &Repo,
    command: &str,
    items: &[Item],
    missions: &[Mission],
    reviews: &[ReviewFile],
) -> Result<Result<Vec<String>, Refused>> {
    let store = repo.store();
    let mut all_items = store.items()?;
    let mut all_missions = store.missions()?;
    let mut written = Vec::new();
    for item in items {
        let path = repo.root.join(item_path(&item.id));
        written.push((path.clone(), item_path(&item.id)));
        match all_items.iter_mut().find(|dir| dir.item.id == item.id) {
            Some(dir) => dir.item = item.clone(),
            None => all_items.push(ItemDir {
                path,
                item: item.clone(),
                reviews: Vec::new(),
            }),
        }
    }
    for mission in missions {
        let path = repo.root.join(mission_path(&mission.id));
        written.push((path.clone(), mission_path(&mission.id)));
        match all_missions
            .iter_mut()
            .find(|dir| dir.mission.id == mission.id)
        {
            Some(dir) => dir.mission = mission.clone(),
            None => all_missions.push(MissionDir {
                path,
                mission: mission.clone(),
                reviews: Vec::new(),
            }),
        }
    }
    for review in reviews {
        let shown = review.path.strip_prefix(&repo.root).unwrap_or(&review.path);
        written.push((review.path.clone(), shown.display().to_string()));
        let found = all_items.iter_mut().flat_map(|dir| dir.reviews.iter_mut());
        if let Some(file) = found.into_iter().find(|file| file.path == review.path) {
            *file = review.clone();
        }
    }
    let problems: Vec<Problem> = validate(&all_items, &all_missions)
        .into_iter()
        .filter(|problem| written.iter().any(|(path, _)| *path == problem.file))
        .collect();
    if !problems.is_empty() {
        let text = say::invalid(command, &repo.root, &problems);
        let rules = problems
            .iter()
            .map(|problem| say::valid(&say::from_root(&repo.root, problem)));
        if let Some(refused) = repo.skip.refuse(rules, text) {
            return Ok(Err(refused));
        }
    }
    Ok(Ok(written.into_iter().map(|(_, shown)| shown).collect()))
}

/// The sections of `mission.md` that are part of a mission's plan. Its
/// Result and its front matter are not.
pub const PLAN_SECTIONS: [&str; 5] = ["Why", "Outcome", "Success criteria", "Scope", "Authority"];

/// What of mission `id`'s plan differs between the commits `from` and
/// `to`: each section of `mission.md` in [`PLAN_SECTIONS`], each other
/// file of its directory but `notes.md` and its reviews, and, with
/// `items`, as while the mission is not on the base, each path in the
/// directory of an item of the mission at either commit. Each is named as
/// a reader is told it: "its Why", or the path.
pub fn plan_diff(
    repo: &mut Repo,
    id: &str,
    (from, to): (&str, &str),
    items: bool,
) -> Result<Vec<String>> {
    let mut found = Vec::new();
    let (before, after) = (repo.mission_at(from, id)?, repo.mission_at(to, id)?);
    match (&before, &after) {
        (None, None) => {}
        (None, Some(_)) => found.push(format!("{} is added", mission_path(id))),
        (Some(_), None) => found.push(format!("{} is removed", mission_path(id))),
        (Some(before), Some(after)) => {
            let changed = changed_sections(before, after);
            found.extend(changed.into_iter().map(|heading| format!("its {heading}")));
        }
    }
    for path in git::changed(&repo.root, from, to)? {
        if let Some(rest) = path.strip_prefix(".atelier/items/") {
            let Some(item) = rest.split('/').next().filter(|_| items) else {
                continue;
            };
            if of_mission(repo, id, item, (from, to)) {
                found.push(path);
            }
            continue;
        }
        if is_plan_file(id, &path) {
            found.push(path);
        }
    }
    Ok(found)
}

/// The [`PLAN_SECTIONS`] that differ between a mission's versions.
pub(crate) fn changed_sections(before: &MissionDir, after: &MissionDir) -> Vec<&'static str> {
    let normalized = |section: &str| crate::records::normalize_markdown(section.trim());
    let differs = |heading: &&str| {
        before.section(heading).map(normalized) != after.section(heading).map(normalized)
    };
    PLAN_SECTIONS.into_iter().filter(differs).collect()
}

/// Whether `path` is a file of mission `id`'s plan beside its `mission.md`:
/// any other in its directory but `notes.md`, `architecture.md`,
/// `decisions.md`, and its reviews.
pub(crate) fn is_plan_file(id: &str, path: &str) -> bool {
    let rest = path.strip_prefix(&format!("{}/", mission_dir(id)));
    rest.is_some_and(|rest| {
        rest != "mission.md"
            && rest != "notes.md"
            && rest != "architecture.md"
            && rest != "decisions.md"
            && !rest.starts_with("reviews/")
    })
}

/// Whether `item` is of mission `id` at the commit `from` or `to`. An item
/// whose record at either does not read is counted.
fn of_mission(repo: &mut Repo, id: &str, item: &str, (from, to): (&str, &str)) -> bool {
    [from, to].into_iter().any(|at| {
        repo.item_at(at, item).map_or(true, |dir| {
            dir.is_some_and(|d| d.item.mission.as_deref() == Some(id))
        })
    })
}

/// What a round of plan review has to check beside the findings it carries.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PlanDelta {
    /// The completed round before it, or `None` for an amendment's first
    /// review (which diffs from the fork off the base branch).
    pub round: Option<u32>,
    /// The commit to diff from: the prior round's reviewed commit, or the
    /// merge-base with the base branch for an amendment's first review.
    pub from: String,
    /// The plan's paths changed since; none when the plan is unchanged.
    pub paths: Vec<String>,
}

/// The [`PlanDelta`] of the round opening at the `standing` of `mission`, at the
/// commit `head`: for an amendment's first review, the diff from the
/// merge-base of the base tip and `head`; for a later round, the diff since
/// the last completed round reviewed one commit in the history of `head`;
/// `None` for a review of the whole plan (a proposal's first round, or a
/// later round whose prior reviews do not share one ancestor commit).
pub fn plan_delta(
    repo: &mut Repo,
    mission: &MissionDir,
    standing: &PlanStanding,
    head: &str,
) -> Result<Option<PlanDelta>> {
    let round = standing.next_round;
    if round <= standing.round {
        if !standing.amendment {
            return Ok(None);
        }
        let fork = git::run(&repo.root, &["merge-base", &repo.base_tip, head])?;
        let paths = plan_paths(repo, &mission.mission.id, (&fork, head))?;
        if paths.is_empty() {
            return Ok(None);
        }
        return Ok(Some(PlanDelta {
            round: None,
            from: fork,
            paths,
        }));
    }
    let last = mission
        .reviews
        .iter()
        .map(|file| file.name.round)
        .filter(|r| *r > standing.round && *r < round && completed(mission, *r))
        .max()
        .unwrap_or(standing.round);
    let mut commits: Vec<&str> = if last == standing.round {
        standing
            .reviews
            .iter()
            .filter(|r| r.not.is_none())
            .map(|r| r.commit.as_str())
            .collect()
    } else {
        mission
            .reviews
            .iter()
            .filter(|f| f.name.round == last)
            .map(|f| f.review.commit.as_str())
            .collect()
    };
    commits.dedup();
    let [from] = commits.as_slice() else {
        return Ok(None);
    };
    if !git::has_commit(&repo.root, from)? || !git::is_ancestor(&repo.root, from, head)? {
        return Ok(None);
    }
    Ok(Some(PlanDelta {
        round: Some(last),
        from: from.to_string(),
        paths: plan_paths(repo, &mission.mission.id, (from, head))?,
    }))
}

/// Whether every review of round `round` of `mission`'s plan has a verdict.
fn completed(mission: &MissionDir, round: u32) -> bool {
    (mission.reviews.iter())
        .filter(|file| file.name.round == round)
        .all(|file| file.review.verdict.is_some())
}

/// The paths that differ between the commits `from` and `to` and are mission
/// `id`'s plan's own: its directory but its reviews and `notes.md`, and the
/// directories, but their reviews, of its items at either commit. Once it is
/// agreed, of the items only the paths the amendment itself changes against
/// the base at either commit, so what it took back is among them and what
/// the base merged is not. [`plan_changed_at`] is wider, and no diff to read.
fn plan_paths(repo: &mut Repo, id: &str, (from, to): (&str, &str)) -> Result<Vec<String>> {
    let amended = match agreed(repo, id)? {
        true => Some(git::changed_on_branch(
            &repo.root,
            &repo.base_tip,
            (from, to),
        )?),
        false => None,
    };
    let record = mission_path(id);
    let mut paths = git::changed(&repo.root, from, to)?;
    paths.retain(|path| {
        if *path == record || is_plan_file(id, path) {
            return true;
        }
        let in_item = path.strip_prefix(".atelier/items/");
        let Some((item, file)) = in_item.and_then(|rest| rest.split_once('/')) else {
            return false;
        };
        !file.starts_with("reviews/")
            && amended.as_ref().is_none_or(|paths| paths.contains(path))
            && of_mission(repo, id, item, (from, to))
    });
    Ok(paths)
}

/// Why a review cannot supply an independent verdict for this plan.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum NotCounted {
    NoVerdict,
    Conditional,
    NoReviewer,
    Planner,
    SameReviewer,
    Unknown,
    NotAncestor,
    NoMission,
    NoAmendment,
}

pub struct Counted {
    pub name: ReviewName,
    pub by: Option<Thread>,
    pub commit: String,
    pub verdict: Option<Verdict>,
    pub not: Option<NotCounted>,
}

/// Review evidence for one proposal or one amendment. Later rounds can
/// inform the planner, but cannot change which findings need an answer.
pub struct PlanStanding {
    pub id: String,
    pub amendment: bool,
    pub round: u32,
    pub reviews: Vec<Counted>,
    pub findings: Vec<(Finding, Option<PlanResponse>)>,
    pub next_round: u32,
    pub changed: Vec<String>,
}

impl PlanStanding {
    pub fn counted(&self) -> usize {
        self.reviews.iter().filter(|r| r.not.is_none()).count()
    }

    pub fn required(&self) -> usize {
        if self.amendment {
            1
        } else {
            2
        }
    }

    pub fn missing(&self) -> usize {
        self.required().saturating_sub(self.counted())
    }

    pub fn ready(&self) -> bool {
        self.missing() == 0 && self.findings.iter().all(|(_, answer)| answer.is_some())
    }

    /// A missing blind reviewer starts where the first reviewer started,
    /// even when the branch has gained review files and plan edits since.
    pub fn blind_snapshot(&self) -> Option<&str> {
        if self.amendment || self.missing() == 0 {
            return None;
        }
        self.reviews
            .iter()
            .find(|r| r.not.is_none())
            .map(|r| r.commit.as_str())
    }
}

fn reviewer(file: &ReviewFile, mission: &MissionDir, prior: &[Counted]) -> Option<NotCounted> {
    match file.review.verdict {
        None => return Some(NotCounted::NoVerdict),
        Some(Verdict::Conditional) => return Some(NotCounted::Conditional),
        _ => {}
    }
    let threads = &file.review.reviewers;
    let Some(by) = threads.holder().filter(|t| !t.0.trim().is_empty()) else {
        return Some(NotCounted::NoReviewer);
    };
    if threads
        .0
        .iter()
        .any(|t| mission.mission.planners.0.contains(t))
    {
        return Some(NotCounted::Planner);
    }
    prior
        .iter()
        .any(|r| r.not.is_none() && r.by.as_ref() == Some(by))
        .then_some(NotCounted::SameReviewer)
}

fn snapshot(
    repo: &mut Repo,
    id: &str,
    commit: &str,
    head: &str,
    amendment: bool,
) -> Result<Option<NotCounted>> {
    if git::resolve_commit(&repo.root, commit)?.is_none() {
        return Ok(Some(NotCounted::Unknown));
    }
    if !git::is_ancestor(&repo.root, commit, head)? {
        return Ok(Some(NotCounted::NotAncestor));
    }
    if repo.mission_at(commit, id)?.is_none() {
        return Ok(Some(NotCounted::NoMission));
    }
    if amendment {
        let fork = git::run(&repo.root, &["merge-base", &repo.base_tip, commit])?;
        if plan_diff(repo, id, (&fork, commit), false)?.is_empty() {
            return Ok(Some(NotCounted::NoAmendment));
        }
    }
    Ok(None)
}

/// The proposal or amendment under review. Historical reviews on the base
/// set the next available round number but contribute neither verdicts nor
/// findings to a new amendment.
pub struct PlanChange {
    pub mission: MissionDir,
    amendment: bool,
    first_round: u32,
}

impl PlanChange {
    pub fn read(repo: &mut Repo, mut mission: MissionDir, amendment: bool) -> Result<Self> {
        let mut first_round = 1;
        if amendment {
            let base = repo.base_tip.clone();
            if let Some(agreed) = repo.mission_at(&base, &mission.mission.id)? {
                mission
                    .reviews
                    .retain(|file| !agreed.reviews.iter().any(|r| r.name == file.name));
                first_round = mission
                    .reviews
                    .iter()
                    .map(|f| f.name.round)
                    .min()
                    .unwrap_or_else(|| {
                        agreed
                            .reviews
                            .iter()
                            .map(|f| f.name.round)
                            .max()
                            .unwrap_or(0)
                            + 1
                    });
            }
        }
        Ok(Self {
            mission,
            amendment,
            first_round,
        })
    }

    /// A proposal always needs round one. For an amendment, an unfinished
    /// or invalid file from an earlier round cannot disqualify a later
    /// independent verdict reviewing the amendment.
    fn required_reviews(&self, repo: &mut Repo, head: &str) -> Result<(u32, Vec<Counted>)> {
        let mut round = self.first_round;
        let mut reviews: Vec<Counted> = Vec::new();
        for file in &self.mission.reviews {
            if file.name.round != round {
                if !self.amendment || reviews.iter().any(|r| r.not.is_none()) {
                    break;
                }
                round = file.name.round;
                reviews.clear();
            }
            let commit = &file.review.commit;
            let not = match reviewer(file, &self.mission, &reviews) {
                Some(why) => Some(why),
                None => snapshot(repo, &self.mission.mission.id, commit, head, self.amendment)?,
            };
            reviews.push(Counted {
                name: file.name.clone(),
                by: file.review.reviewers.holder().cloned(),
                commit: commit.clone(),
                verdict: file.review.verdict,
                not,
            });
        }
        Ok((round, reviews))
    }

    /// Count the required round against Git history, retaining each original
    /// finding independently of the advice in later rounds.
    pub fn standing(&self, repo: &mut Repo, head: &str) -> Result<PlanStanding> {
        let mission = &self.mission;
        let own = &mission.reviews;
        let id = &mission.mission.id;
        let amendment = self.amendment;
        let (round, reviews) = self.required_reviews(repo, head)?;
        let mut findings = Vec::new();
        let responses = mission.responses();
        for file in own.iter().filter(|f| f.name.round == round) {
            if amendment
                && !reviews
                    .iter()
                    .any(|r| r.name == file.name && r.not.is_none())
            {
                continue;
            }
            for finding in file
                .findings()?
                .into_iter()
                .filter(Finding::needs_plan_response)
            {
                let response = responses
                    .iter()
                    .find(|r| *r.finding() == finding.name)
                    .cloned();
                findings.push((finding, response));
            }
        }
        let mut standing = PlanStanding {
            id: id.clone(),
            amendment,
            round,
            reviews,
            findings,
            next_round: round,
            changed: Vec::new(),
        };
        if standing.missing() == 0 {
            let latest = own.iter().map(|f| f.name.round).max().unwrap_or(round);
            let unfinished = latest > round
                && own
                    .iter()
                    .any(|f| f.name.round == latest && f.review.verdict.is_none());
            standing.next_round = if unfinished { latest } else { latest + 1 };
            if let Some(first) = standing.reviews.iter().find(|r| r.not.is_none()) {
                standing.changed = plan_diff(repo, id, (&first.commit, head), !amendment)?;
            }
        }
        Ok(standing)
    }
}
