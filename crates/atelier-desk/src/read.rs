//! Each response, built from `atelier-core`'s views of a repository opened
//! for reading from commits, local branches and the forge's
//! remote-tracking branches. Nothing here decides what an item's status,
//! holder or conditions are, or which copy of a record counts: that is the
//! views'.

use crate::api::*;
use anyhow::Result;
use atelier_core::actions::{approval, unsettled, STARTED};
use atelier_core::model::{
    is_deferred, is_open, Decision, Finding, FindingName, MissionStatus as Stored, Named,
    Outcome as Settled, PlanResponse, Recommendation as Rec, Thread, Time,
};
use atelier_core::plan::{plan_changed_at, plan_diff, NotCounted, PlanChange};
use atelier_core::records::{CommitReader, ItemDir, MissionDir, ReadError, ReviewFile};
use atelier_core::repo::mission_dir;
use atelier_core::say::condition_text;
use atelier_core::{
    annotate, annotate_all, disputes, entries, git, history_until, in_progress, item_view,
    items_of, list, mission_view, Entry, Filter, Judged, Located, Record, Repo, Skip, LIFECYCLE,
};
use chrono::{DateTime, SecondsFormat, Utc};
use std::collections::{BTreeMap, BTreeSet};
use std::path::Path;
use std::time::Instant;

/// Opens the repository at `dir` for reading from commits, for `caller`,
/// from the checkout that has its base branch out where one does, since
/// `config.toml` is read at that checkout's `HEAD`.
pub fn open<'s>(dir: &Path, caller: &str, skip: &'s Skip) -> Result<Repo<'s>> {
    let thread = || Thread(caller.to_string());
    let repo = Repo::open_committed(dir, thread(), skip)?;
    match git::checkout_of(&repo.root, &repo.base)? {
        Some(checkout) if checkout != repo.root => Repo::open_committed(&checkout, thread(), skip),
        _ => Ok(repo),
    }
}

/// What a response read from `repo` depends on: the checkout opened and
/// its `HEAD`, the base's tip, and the tip of every local and
/// remote-tracking branch, so a commit or a fetch builds it again.
pub fn commits(repo: &Repo) -> Result<Vec<String>> {
    let mut key = vec![
        repo.root.display().to_string(),
        git::head(&repo.root)?,
        repo.base_tip.clone(),
    ];
    let refs = git::run(
        &repo.root,
        &[
            "for-each-ref",
            "--format=%(refname) %(objectname)",
            "refs/heads",
            "refs/remotes",
        ],
    )?;
    key.extend(refs.lines().map(str::to_string));
    Ok(key)
}

/// Every item and mission, as `list` reads them, and what `status` shows
/// of each item.
struct Records {
    items: Vec<Located>,
    located: Vec<Located<MissionDir>>,
    /// Each mission's record that counts, with a stop on the forge's base
    /// marked.
    missions: Vec<MissionDir>,
    /// The IDs of the proposed missions.
    proposed: Vec<String>,
    entries: Vec<Entry>,
}

impl Records {
    fn read(repo: &mut Repo) -> Result<Records> {
        let items = repo.everything()?;
        let located = repo.all_missions()?;
        let mut missions: Vec<MissionDir> =
            located.iter().filter_map(|l| l.record().cloned()).collect();
        repo.published_stops(&located, &mut missions)?;
        let proposed = (located.iter())
            .filter(|l| l.proposed())
            .map(|l| l.id.clone())
            .collect();
        let mut entries = entries(&items, &missions, &repo.caller)?;
        // A plan dropped on its branch proposes nothing, its items
        // included, as `list` has it.
        let dropped = |id: &String| {
            let found = missions.iter().find(|m| m.mission.id == *id);
            found.is_some_and(|m| m.mission.status == Stored::Dropped)
        };
        entries.retain(|e| !(e.proposed && e.mission.as_ref().is_some_and(dropped)));
        Ok(Records {
            items,
            located,
            missions,
            proposed,
            entries,
        })
    }

    fn located(&self, id: &str) -> Option<&Located> {
        self.items.iter().find(|located| located.id == id)
    }

    fn mission(&self, id: &str) -> Option<(&Located<MissionDir>, &MissionDir)> {
        let located = self.located.iter().find(|l| l.id == id)?;
        let dir = self.missions.iter().find(|m| m.mission.id == id)?;
        Some((located, dir))
    }

    fn row(&self, repo: &Repo, dir: &MissionDir) -> Result<MissionRow> {
        let id = &dir.mission.id;
        let items = items_of(id, &self.entries);
        let located = self.located.iter().find(|l| l.id == *id);
        let in_progress = in_progress(dir, &self.entries);
        let state = located.map_or(Ok(raw_state(dir, None)), |l| state_of(repo, l, dir))?;
        let branch = located.and_then(Located::source).map(|b| b.name.clone());
        mission_row(dir, &items, in_progress, state, branch)
    }

    fn rows(&self, repo: &Repo, keep: impl Fn(&MissionRow) -> bool) -> Result<Vec<MissionRow>> {
        let mut rows = Vec::new();
        for dir in &self.missions {
            let row = self.row(repo, dir)?;
            if keep(&row) {
                rows.push(row);
            }
        }
        rows.sort_by(|a, b| a.id.cmp(&b.id));
        Ok(rows)
    }
}

/// Where mission `dir`, read from `located`, stands. An agreed mission's
/// stop counts once it merges, wherever it is written, its own branch too.
/// A plan stopped on its branch is shown stopped here once the stop is on
/// the forge's copy of the branch; [`settle_state`] keeps it pending while
/// its pull request is open or not known.
fn state_of(repo: &Repo, located: &Located<MissionDir>, dir: &MissionDir) -> Result<MissionState> {
    let stop_on = stop_on(located);
    let base_open = (located.base.as_ref()).is_some_and(|b| b.mission.status != Stored::Dropped);
    let read_dropped = located
        .record()
        .is_some_and(|r| r.mission.status == Stored::Dropped);
    if dir.mission.status == Stored::Dropped && base_open && read_dropped {
        // Dropped on a branch of an agreed mission, not merged yet. One the
        // forge's base holds was marked by `published_stops`, and its
        // record that counts is not dropped.
        return Ok(MissionState::StopPending);
    }
    if dir.mission.status == Stored::Dropped && located.base.is_none() {
        if let Some(branch) = located.source() {
            // Dropped on the plan's own branch: published once the
            // forge's copy holds it.
            let published = match (branch.remote, repo.remote()) {
                (true, _) => true,
                (false, Some(remote)) => {
                    let name = repo.branch_of(&located.id);
                    git::remote_tip(&repo.root, remote, &name)? == Some(branch.tip.clone())
                }
                (false, None) => true,
            };
            if !published {
                return Ok(MissionState::StopPending);
            }
        }
    }
    if located.proposed() {
        return Ok(MissionState::Proposed);
    }
    Ok(raw_state(dir, stop_on))
}

fn raw_state(dir: &MissionDir, stop_on: Option<String>) -> MissionState {
    match dir.mission.status {
        Stored::Done => MissionState::Done,
        Stored::Dropped => MissionState::Stopped,
        Stored::Draft => MissionState::Proposed,
        Stored::Open if stop_on.is_some() => MissionState::StopPending,
        Stored::Open => MissionState::Open,
    }
}

/// The unmerged branch that drops an agreed mission whose base copy is
/// not dropped: a stop written and not merged.
fn stop_on(located: &Located<MissionDir>) -> Option<String> {
    let base = located.base.as_ref()?;
    if base.mission.status == Stored::Dropped {
        return None;
    }
    let dropped = |dir: &MissionDir| dir.mission.status == Stored::Dropped;
    let mut on = (located.elsewhere.iter()).chain(located.branch.as_ref().filter(|b| !b.merged));
    on.find(|b| b.record.as_ref().is_some_and(dropped))
        .map(|b| b.name.clone())
}

/// What the forge says of a branch's pull request.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum PrState {
    /// The forge's list was read: the branch's pull request, or none.
    Known(Option<PrMark>),
    /// The list has not been read.
    Unknown,
}

impl PrState {
    pub fn mark(&self) -> Option<PrMark> {
        match self {
            PrState::Known(pr) => pr.clone(),
            PrState::Unknown => None,
        }
    }
}

/// `row`'s state once its pull request is known: a plan stopped on its
/// branch is pending while its pull request is open, or while the forge's
/// list has never been read, since closing it is not confirmed.
pub fn settle_state(row: &mut MissionRow, pr: &PrState) {
    let unconfirmed = match pr {
        PrState::Known(pr) => pr.as_ref().is_some_and(|pr| pr.state == "OPEN"),
        PrState::Unknown => true,
    };
    if row.state == MissionState::Stopped && row.branch.is_some() && unconfirmed {
        row.state = MissionState::StopPending;
    }
}

/// The branch name `shown`, a ref as the reader shows it, has on the
/// remote: `<remote>/<branch>` loses its remote.
pub fn local_name(repo: &Repo, shown: &str) -> String {
    match repo.remote() {
        Some(remote) => (shown.strip_prefix(&format!("{remote}/")))
            .unwrap_or(shown)
            .to_string(),
        None => shown.to_string(),
    }
}

/// Every mission, as the news compares them.
pub fn plans(repo: &mut Repo) -> Result<Vec<crate::news::Seen>> {
    let located = repo.all_missions()?;
    Ok((located.iter())
        .filter_map(|l| {
            Some(crate::news::Seen {
                id: l.id.clone(),
                title: l.record()?.mission.title.clone(),
                proposed: l.proposed(),
                agreed: l.base.is_some(),
            })
        })
        .collect())
}

fn needing_human() -> Filter {
    Filter {
        needs_human: true,
        ..Filter::default()
    }
}

pub fn summary(repo: &mut Repo, name: &str) -> Result<Option<RepoSummary>> {
    let records = Records::read(repo)?;
    let waiting = list(
        &records.entries,
        &records.missions,
        &records.proposed,
        &repo.caller,
        &needing_human(),
    );
    let missions = records.missions.iter();
    Ok(Some(RepoSummary {
        name: name.to_string(),
        path: repo.root.display().to_string(),
        identity: None,
        base: Some(repo.base.clone()),
        base_tip: Some(repo.base_tip.clone()),
        in_progress: (missions.clone())
            .filter(|m| in_progress(m, &records.entries))
            .count(),
        proposed: (records.rows(repo, |row| row.state == MissionState::Proposed)?).len(),
        waiting: waiting.iter().map(|group| group.items.len()).sum(),
        error: None,
        fetched: FetchMark::default(),
    }))
}

/// Every mission, by ID, for the server to keep those not finished,
/// proposed ones among them, or with `done` the finished ones once their
/// state is settled; and the count of items in no mission that `list`
/// keeps with the same flag.
pub fn missions(repo: &mut Repo, done: bool) -> Result<Option<MissionsResponse>> {
    let records = Records::read(repo)?;
    let filter = Filter {
        done,
        ..Filter::default()
    };
    let groups = list(
        &records.entries,
        &records.missions,
        &records.proposed,
        &repo.caller,
        &filter,
    );
    let loose = groups.iter().find(|group| group.id.is_none());
    Ok(Some(MissionsResponse {
        commit: repo.base_tip.clone(),
        // Every mission: the server settles each one's state with its pull
        // request, and then keeps the finished or the unfinished.
        missions: records.rows(repo, |_| true)?,
        loose: loose.map_or(0, |group| group.items.len()),
        fetched: FetchMark::default(),
    }))
}

const SECTIONS: [&str; 6] = [
    "Why",
    "Outcome",
    "Success criteria",
    "Scope",
    "Authority",
    "Result",
];

pub fn mission(repo: &mut Repo, id: &str) -> Result<Option<MissionPage>> {
    let Some(view) = mission_view(repo, id)? else {
        return Ok(None);
    };
    let mut dirs = vec![view.dir.clone()];
    repo.published_stops(std::slice::from_ref(&view.mission), &mut dirs)?;
    let dir = &dirs[0];
    let items: Vec<&Entry> = view.items.iter().collect();
    let sections = SECTIONS.iter().filter_map(|heading| {
        let markdown = dir.section(heading)?.trim();
        (!markdown.is_empty()).then(|| Section {
            heading: heading.to_string(),
            markdown: markdown.to_string(),
        })
    });
    let source = view.mission.source();
    let read_at = source.map_or(repo.base_tip.clone(), |b| b.tip.clone());
    let findings = dir.findings()?;
    let answers = dir.responses();
    let mut plan_reviews = Vec::new();
    for file in &dir.reviews {
        let changed = plan_changed_at(repo, id, &file.review.commit, &read_at)?;
        plan_reviews.push(review(file, &findings, &[], &[], &answers, changed)?);
    }
    // A branch may change this plan through an item the mission does not
    // hold on the base, so every item's branches are looked at.
    let everything = repo.everything()?;
    let of_mission = std::slice::from_ref(&view.mission);
    let plan_changes = plan_changes(repo, &everything, of_mission, Some(id))?;
    // A finding the planner owes an answer, for the merge of the plan
    // read here, is open until it is answered by name, whatever a later
    // round or an answer to a later finding says of it: the plan's own
    // rule, where an item's finding is closed by the one that carries it.
    let read_from = source.map(|branch| branch.name.as_str());
    let here = (plan_changes.iter()).filter(|c| Some(c.standing.branch.as_str()) == read_from);
    let owed: Vec<&str> = here
        .flat_map(|change| change.standing.unanswered.iter())
        .map(|finding| finding.name.as_str())
        .collect();
    for finding in plan_reviews.iter_mut().flat_map(|r| r.findings.iter_mut()) {
        finding.open |= owed.contains(&finding.name.as_str());
    }
    let rows = items.iter().map(|entry| item_row(entry, &view.located));
    let mut threads = agents(named_in_mission(dir), None);
    for entry in &items {
        let record = view.located.iter().find(|l| l.id == entry.id);
        if let Some(record) = record.and_then(Located::record) {
            threads.extend(agents(named_in_item(record)?, Some(&entry.id)));
        }
    }
    let state = state_of(repo, &view.mission, dir)?;
    let branch = source.map(|b| b.name.clone());
    let stop_on = stop_on(&view.mission).filter(|_| state == MissionState::StopPending);
    let row = mission_row(dir, &items, view.in_progress, state, branch)?;
    let stop_commands = match state {
        MissionState::Open => stop_commands(id),
        _ => Vec::new(),
    };
    Ok(Some(MissionPage {
        commit: repo.base_tip.clone(),
        sections: sections.collect(),
        dropped: dir.dropped().map(str::to_string),
        documents: documents(&repo.root, &read_at, id)?,
        read_at,
        pull_request: None,
        round: round(dir),
        stop_on,
        can_stop: state == MissionState::Proposed && repo.remote().is_some(),
        stop_commands,
        items: rows.collect::<Result<_>>()?,
        plan_reviews,
        plan_changes: plan_changes.into_iter().map(|c| c.standing).collect(),
        threads,
        t3: T3State::default(),
        fetched: FetchMark::default(),
        mission: row,
    }))
}

/// The actions on mission `id` and its items, as `atelier log <id>` finds
/// them, or an error once `deadline` has passed; `None` where `id` is no
/// mission, an item's ID included.
pub fn mission_history(
    repo: &mut Repo,
    id: &str,
    deadline: Instant,
) -> Result<Option<MissionHistoryResponse>> {
    // The log takes an item's ID too, and this route does not.
    if repo.find_mission(id)?.record().is_none() {
        return Ok(None);
    }
    let Some(found) = history_until(repo, Some(id), None, Some(deadline))? else {
        return Ok(None);
    };
    let timestamp = |at: &DateTime<Utc>| at.to_rfc3339_opts(SecondsFormat::Secs, true);
    let actions = (found.actions.into_iter())
        .map(|logged| MissionAction {
            timestamp: timestamp(&logged.time),
            detail: logged.action.changed(),
            action: logged.action.name().to_string(),
            commit: logged.commit,
            id: logged.id,
            thread: logged.thread.map(|thread| thread.0),
            skips: logged.skips,
            skipped_by: logged.skipped_by.map(|thread| thread.0),
        })
        .collect();
    let passed_over = (found.passed_over.into_iter())
        .map(|passed| PassedOverVersion {
            timestamp: timestamp(&passed.time),
            commit: passed.commit,
            id: passed.id,
            path: passed.path,
            problem: passed.problem,
        })
        .collect();
    Ok(Some(MissionHistoryResponse {
        commit: repo.base_tip.clone(),
        actions,
        passed_over,
        fetched: FetchMark::default(),
    }))
}

/// The commands that stop agreed mission `id` by the record-only path,
/// run in a checkout of the repository.
fn stop_commands(id: &str) -> Vec<String> {
    vec![
        format!("atelier start --backlog stop-{id}"),
        format!("atelier drop {id} --reason \"<why>\""),
        format!("git commit -m \"Drop {id}\" .atelier/missions/{id}/mission.md"),
        "atelier submit".to_string(),
        "atelier merge".to_string(),
    ]
}

/// One unmerged change to a mission's plan.
struct PlanChanged {
    /// The mission as the branch that makes the change holds it.
    record: MissionDir,
    standing: PlanStanding,
}

/// Each unmerged change to a mission's plan, with where its review stands
/// as `merge` judges it ([`PlanChange`]); with `only`, that mission's
/// alone. The branches are every unmerged named one that touches a record:
/// those of `items` and `missions`, which between them hold every item and
/// each mission asked about.
///
/// Which missions a branch changes is `plans_changed` of `atelier merge`,
/// step for step, since that function is private to the CLI
/// (atelier-lmwb moves it into core): the missions whose directory the
/// branch touches and those of each item it touches, as its fork from the
/// base and its tip hold the item; a mission the fork holds, and not as an
/// old `draft`, is agreed, and the branch amends it when it changes its
/// plan ([`plan_diff`]); until then the branch proposes it, its items part
/// of its plan. A branch that removes the mission, where `merge` refuses,
/// or holds it dropped, where `status` shows no standing, is no plan
/// change here. A branch `merge` takes for an item's, or for no record's,
/// changes no plan: its standing says so ([`branch_refusal`]).
fn plan_changes(
    repo: &mut Repo,
    items: &[Located],
    missions: &[Located<MissionDir>],
    only: Option<&str>,
) -> Result<Vec<PlanChanged>> {
    fn unmerged<R>(located: &Located<R>) -> impl Iterator<Item = (&str, &str)> {
        let own = located.branch.iter().filter(|branch| !branch.merged);
        (own.chain(&located.elsewhere)).map(|branch| (branch.name.as_str(), branch.tip.as_str()))
    }
    let mut branches: BTreeMap<&str, &str> = items.iter().flat_map(unmerged).collect();
    branches.extend(missions.iter().flat_map(unmerged));
    let agreed = |dir: &MissionDir| dir.mission.status != Stored::Draft;
    let mut found = Vec::new();
    for (name, head) in branches {
        let fork = git::run(&repo.root, &["merge-base", &repo.base_tip, head])?;
        let changed = git::changed_records(&repo.root, &repo.base_tip, head)?;
        let mut ids: Vec<String> = Vec::new();
        for path in &changed {
            if let Some(rest) = path.strip_prefix(".atelier/missions/") {
                ids.extend(rest.split_once('/').map(|(id, _)| id.to_string()));
            }
            let item = path
                .strip_prefix(".atelier/items/")
                .and_then(|rest| rest.split('/').next());
            if let Some(item) = item {
                for at in [fork.as_str(), head] {
                    let found = repo.item_at(at, item).ok().flatten();
                    ids.extend(found.and_then(|dir| dir.item.mission));
                }
            }
        }
        ids.sort();
        ids.dedup();
        ids.retain(|id| only.is_none_or(|only| id == only));
        let mut refusal = None;
        for id in ids {
            let base = repo.mission_at(&fork, &id)?;
            let on_base = base.as_ref().is_some_and(agreed);
            let diff = plan_diff(repo, &id, (&fork, head), !on_base)?;
            let record = repo.mission_at(head, &id)?;
            // An old draft on the base written open is its plan's first
            // agreement, whatever else changed.
            let agrees = !on_base && base.is_some() && record.as_ref().is_some_and(agreed);
            if diff.is_empty() && !agrees {
                continue;
            }
            let Some(record) = record.filter(|dir| dir.mission.status != Stored::Dropped) else {
                continue;
            };
            let change = PlanChange::read(repo, record.clone(), on_base)?;
            let mut standing = plan_standing(name, change.standing(repo, head)?);
            if refusal.is_none() {
                refusal = Some(branch_refusal(repo, name, head, items)?);
            }
            if let Some(Some(why)) = &refusal {
                let instead = match on_base {
                    true => "An amendment goes on a backlog branch.",
                    false => "A mission is planned on its own branch or a backlog branch.",
                };
                standing.ready = false;
                standing.refused = Some(format!("{why} {instead}"));
            }
            found.push(PlanChanged { record, standing });
        }
    }
    Ok(found)
}

/// Why `merge` refuses any plan change on the branch shown as `name`, at
/// `head`, whatever its reviews; `None` for a branch whose records it
/// merges, a backlog branch or a mission's. It tells them apart as
/// `merge` does (`records_branch` and `Repo::current`): a branch named
/// for an ID is the item's when the base or that branch holds the item,
/// and else the mission's when the branch or the base holds the mission.
fn branch_refusal(
    repo: &mut Repo,
    name: &str,
    head: &str,
    items: &[Located],
) -> Result<Option<String>> {
    let Some(Named::Record(id)) = repo.config.named(&local_name(repo, name)) else {
        return Ok(None);
    };
    let own = |item: &Located| {
        let on_branch = item.branch.as_ref().filter(|branch| !branch.merged);
        item.base.is_some() || on_branch.is_some_and(|branch| branch.record.is_some())
    };
    if items.iter().any(|item| item.id == id && own(item)) {
        return Ok(Some(format!(
            "It is on the branch of item {id}, and an item's branch changes no plan: `atelier merge` refuses it there, whatever its reviews."
        )));
    }
    let base = repo.base_tip.clone();
    if repo.mission_at(head, &id)?.is_some() || repo.mission_at(&base, &id)?.is_some() {
        return Ok(None);
    }
    Ok(Some(format!(
        "It is on a branch named for {id}, which is no item or mission here: `atelier merge` refuses it there, whatever its reviews."
    )))
}

/// Core's standing of a plan change on `branch`, as the app shows it.
fn plan_standing(branch: &str, standing: atelier_core::plan::PlanStanding) -> PlanStanding {
    let (counted, required, ready) = (standing.counted(), standing.required(), standing.ready());
    let reviews = (standing.reviews.iter()).map(|review| StandingReview {
        name: review.name.to_string(),
        reviewer: review.by.as_ref().map(Thread::to_string),
        verdict: review.verdict.map(Into::into),
        not_counted: review.not.as_ref().map(|why| not_counted(why).to_string()),
    });
    let reviews = reviews.collect();
    let (mut fixed, mut declined, mut unanswered) = (0, Vec::new(), Vec::new());
    for (finding, answer) in standing.findings {
        let (name, title) = (finding.name.to_string(), finding.title);
        match answer {
            Some(PlanResponse::Fixed { .. }) => fixed += 1,
            Some(PlanResponse::Declined { reason, .. }) => declined.push(DeclinedFinding {
                name,
                title,
                reason,
            }),
            None => unanswered.push(FindingMark { name, title }),
        }
    }
    PlanStanding {
        branch: branch.to_string(),
        amendment: standing.amendment,
        round: standing.round,
        reviews,
        counted,
        required,
        fixed,
        declined,
        unanswered,
        changed: standing.changed,
        ready,
        refused: None,
    }
}

/// Why a review's verdict does not count toward a plan change's merge, in
/// the Desk's words. The reason is core's; `atelier` words it in its own
/// output.
fn not_counted(why: &NotCounted) -> &'static str {
    match why {
        NotCounted::NoVerdict => "it has no verdict yet",
        NotCounted::Conditional => "a plan cannot be approved on conditions",
        NotCounted::NoReviewer => "it has no reviewer",
        NotCounted::Planner => "its reviewer is a planner of the mission",
        NotCounted::SameReviewer => "its reviewer's other verdict counts already",
        NotCounted::Unknown => "this clone lacks the commit it reviewed",
        NotCounted::NotAncestor => "the commit it reviewed is outside the branch's history",
        NotCounted::NoMission => "the commit it reviewed does not hold the mission",
        NotCounted::NoAmendment => "the commit it reviewed does not hold the amendment",
    }
}

/// The verdicts of `dir`'s last round of plan review.
fn round(dir: &MissionDir) -> Option<RoundMark> {
    let last = dir.reviews.iter().map(|r| r.name.round).max()?;
    let reviews = (dir.reviews.iter())
        .filter(|r| r.name.round == last)
        .map(|r| RoundReview {
            name: r.name.to_string(),
            reviewer: r.review.reviewers.holder().map(Thread::to_string),
            model: r.review.model.clone(),
            verdict: r.review.verdict.map(Into::into),
        });
    Some(RoundMark {
        round: last,
        reviews: reviews.collect(),
    })
}

/// Each identity `dir` names, with its role, once per role: its planners,
/// its lead and the reviewers of its plan reviews.
fn named_in_mission(dir: &MissionDir) -> Vec<(String, Role)> {
    let planners = (dir.mission.planners.0.iter()).map(|t| (t.0.clone(), Role::Planner));
    let lead = dir
        .mission
        .lead
        .iter()
        .map(|lead| (lead.0.clone(), Role::Lead));
    let reviewers = dir.reviews.iter().flat_map(|file| &file.review.reviewers.0);
    let reviewers = reviewers.map(|reviewer| (reviewer.0.clone(), Role::Reviewer));
    once_each(planners.chain(lead).chain(reviewers))
}

/// Each identity `record` names, with its role, once per role: its
/// implementers, the reviewers of its reviews and the deciders of its
/// answers.
fn named_in_item(record: &ItemDir) -> Result<Vec<(String, Role)>> {
    let implementers = record.item.implementers.0.iter();
    let implementers = implementers.map(|thread| (thread.0.clone(), Role::Implementer));
    let reviewers = record
        .reviews
        .iter()
        .flat_map(|file| &file.review.reviewers.0);
    let reviewers = reviewers.map(|reviewer| (reviewer.0.clone(), Role::Reviewer));
    let decisions = record.decisions()?;
    let answers = decisions.iter().filter_map(|d| d.answer.as_ref());
    let deciders = answers.map(|answer| (answer.by.0.clone(), Role::Decider));
    Ok(once_each(implementers.chain(reviewers).chain(deciders)))
}

fn once_each(named: impl Iterator<Item = (String, Role)>) -> Vec<(String, Role)> {
    let mut seen = Vec::new();
    for pair in named {
        if !seen.contains(&pair) {
            seen.push(pair);
        }
    }
    seen
}

/// Agents for `named`, on `item`, before T3 Code's threads are joined.
fn agents(named: Vec<(String, Role)>, item: Option<&str>) -> Vec<Agent> {
    let agents = named
        .into_iter()
        .map(|(identity, role)| agent(identity, role, item));
    agents.collect()
}

fn agent(identity: String, role: Role, item: Option<&str>) -> Agent {
    Agent {
        identity,
        role,
        item: item.map(str::to_string),
        thread: None,
    }
}

/// What each identity holds in the records of the repository served as
/// `name`: every item, by the record the cross-branch rule picks, and
/// every mission.
pub fn holds(repo: &mut Repo, name: &str) -> Result<Option<Vec<(String, Hold)>>> {
    let records = Records::read(repo)?;
    let hold = |kind, id: &str, (identity, role)| {
        let id = id.to_string();
        let repo = name.to_string();
        (
            identity,
            Hold {
                repo,
                kind,
                id,
                role,
            },
        )
    };
    let mut holds = Vec::new();
    for record in records.items.iter().filter_map(Located::record) {
        let named = named_in_item(record)?.into_iter();
        holds.extend(named.map(|named| hold(HoldKind::Item, &record.item.id, named)));
    }
    for dir in &records.missions {
        let named = named_in_mission(dir).into_iter();
        holds.extend(named.map(|named| hold(HoldKind::Mission, &dir.mission.id, named)));
    }
    Ok(Some(holds))
}

/// Every record of one repository, by the record that counts, and each
/// identity's ties to them, for `/api/records/{id}` and `/api/ties`.
#[derive(Debug, Clone, Default)]
pub struct Index {
    pub records: Vec<RecordName>,
    /// By identity.
    pub ties: Vec<(String, Tie)>,
}

/// The index of the repository served as `name`: each item, by the record
/// the cross-branch rule picks, and each mission, as [`holds`] reads them.
pub fn index(repo: &mut Repo, name: &str) -> Result<Option<Index>> {
    let records = Records::read(repo)?;
    let mut index = Index::default();
    let mut add = |kind, id: &str, title: &str, status, ties: Vec<(String, Role, bool)>| {
        let record = RecordName {
            repo: name.to_string(),
            kind,
            id: id.to_string(),
            title: title.to_string(),
            status,
        };
        for (identity, role, current) in ties {
            let tie = Tie {
                repo: record.repo.clone(),
                kind,
                id: record.id.clone(),
                title: record.title.clone(),
                status,
                role,
                current,
            };
            index.ties.push((identity, tie));
        }
        index.records.push(record);
    };
    for record in records.items.iter().filter_map(Located::record) {
        let item = &record.item;
        let status = RecordStatus::Item(item.status.into());
        add(
            HoldKind::Item,
            &item.id,
            &item.title,
            status,
            item_ties(record)?,
        );
    }
    for dir in &records.missions {
        let mission = &dir.mission;
        let status = RecordStatus::Mission(mission.status.into());
        let ties = mission_ties(dir);
        add(HoldKind::Mission, &mission.id, &mission.title, status, ties);
    }
    Ok(Some(index))
}

/// The holders of the reviews of `reviews`' latest round, while that round
/// is open: while no review of it has a verdict when `any_ends` is set, as
/// an item's round ends, else while one has none, as a plan's does.
fn open_round(reviews: &[ReviewFile], any_ends: bool) -> Vec<&Thread> {
    let Some(latest) = reviews.iter().map(|r| r.name.round).max() else {
        return Vec::new();
    };
    let round: Vec<&ReviewFile> = reviews.iter().filter(|r| r.name.round == latest).collect();
    let judged = |r: &&ReviewFile| r.review.verdict.is_some();
    let open = match any_ends {
        true => !round.iter().any(judged),
        false => !round.iter().all(judged),
    };
    match open {
        true => round
            .iter()
            .filter_map(|r| r.review.reviewers.holder())
            .collect(),
        false => Vec::new(),
    }
}

/// Each identity `record` names, with its role, as [`named_in_item`]
/// gives them, and whether the tie is current: for its last implementer
/// while it is started, and for the holder of its open round's review
/// while it is in review.
fn item_ties(record: &ItemDir) -> Result<Vec<(String, Role, bool)>> {
    let status = record.item.status;
    let holder = record.item.implementers.holder();
    let reviewing = match status {
        atelier_core::model::Status::InReview => open_round(&record.reviews, true),
        _ => Vec::new(),
    };
    let current = |identity: &str, role| match role {
        Role::Implementer => STARTED.contains(&status) && holder.is_some_and(|h| h.0 == identity),
        Role::Reviewer => reviewing.iter().any(|r| r.0 == identity),
        _ => false,
    };
    let named = named_in_item(record)?.into_iter();
    Ok(named
        .map(|(identity, role)| {
            let current = current(&identity, role);
            (identity, role, current)
        })
        .collect())
}

/// Each identity `dir` names, with its role, as [`named_in_mission`] gives
/// them, and whether the tie is current: for its lead and planners, and the
/// holders of its plan's open round's reviews, while it is not done or
/// dropped.
fn mission_ties(dir: &MissionDir) -> Vec<(String, Role, bool)> {
    let finished = matches!(dir.mission.status, Stored::Done | Stored::Dropped);
    let reviewing = open_round(&dir.reviews, false);
    let current = |identity: &str, role| match role {
        _ if finished => false,
        Role::Lead | Role::Planner => true,
        Role::Reviewer => reviewing.iter().any(|r| r.0 == identity),
        _ => false,
    };
    let named = named_in_mission(dir).into_iter();
    named
        .map(|(identity, role)| {
            let current = current(&identity, role);
            (identity, role, current)
        })
        .collect()
}

/// Each document of mission `id` at `commit`, titled by its first `# `
/// heading, else by its file name.
fn documents(root: &Path, commit: &str, id: &str) -> Result<Vec<Document>> {
    let mut reader = CommitReader::new(root);
    let mut documents = Vec::new();
    for path in reader.mission_documents(commit, id)? {
        let name = path.rsplit('/').next().unwrap_or(&path).to_string();
        let heading = match path.ends_with(".md") {
            true => reader.text(commit, &path).ok().and_then(|text| {
                let line = text.lines().find_map(|line| line.strip_prefix("# "));
                line.map(|line| line.trim().to_string())
            }),
            false => None,
        };
        documents.push(Document {
            title: heading.unwrap_or(name),
            path,
        });
    }
    Ok(documents)
}

fn mission_row(
    dir: &MissionDir,
    items: &[&Entry],
    in_progress: bool,
    state: MissionState,
    branch: Option<String>,
) -> Result<MissionRow> {
    let mission = &dir.mission;
    let counts = LIFECYCLE.iter().filter_map(|status| {
        let count = items.iter().filter(|e| e.status == *status).count();
        (count > 0).then(|| StatusCount {
            status: (*status).into(),
            count,
        })
    });
    let waiting = (items.iter())
        .filter(|entry| !entry.finished() && entry.needs_human())
        .map(|entry| entry.id.clone());
    Ok(MissionRow {
        id: mission.id.clone(),
        title: mission.title.clone(),
        status: mission.status.into(),
        state,
        labels: mission.labels.clone(),
        lead: mission.lead.as_ref().map(Thread::to_string),
        created_at: time(&mission.created_at),
        in_progress,
        counts: counts.collect(),
        waiting: waiting.collect(),
        branch,
    })
}

fn approval_note(entry: &Entry) -> Option<String> {
    atelier_core::say::fixes(entry)
        .strip_prefix(", ")
        .map(str::to_owned)
}

/// An item's row, from its entry and its records, found among `located`.
fn item_row(entry: &Entry, located: &[Located]) -> Result<ItemRow> {
    let located = located.iter().find(|l| l.id == entry.id);
    let record = located.and_then(Located::record);
    let conditions = |conditions: &[atelier_core::actions::Condition]| {
        let texts = conditions.iter().map(|c| condition_text(&entry.id, c));
        texts.collect::<Vec<_>>()
    };
    Ok(ItemRow {
        id: entry.id.clone(),
        title: entry.title.clone(),
        status: entry.status.into(),
        approval_note: approval_note(entry),
        priority: entry.priority.into(),
        labels: entry.labels.clone(),
        needs_human: entry.needs_human(),
        startable: entry.startable(),
        blockers: (entry.blockers.iter())
            .map(|(id, status)| Blocker {
                id: id.clone(),
                status: status.map(Into::into),
            })
            .collect(),
        waiting_on: entry
            .waiting_on()
            .iter()
            .map(|(id, _)| id.clone())
            .collect(),
        holder: entry.holder.as_ref().map(Thread::to_string),
        reviewer: entry.reviewer.as_ref().map(Thread::to_string),
        cannot_start: match entry.status {
            atelier_core::model::Status::Open => conditions(&entry.unmet),
            _ => Vec::new(),
        },
        needs: conditions(&entry.needs),
        branch: (located.and_then(|l| l.source().or(l.branch.as_ref()))).map(|branch| BranchMark {
            merged: branch.merged,
            name: branch.name.clone(),
        }),
        report_written: record.is_some_and(ItemDir::report_written),
        dropped: record.and_then(ItemDir::dropped).map(str::to_string),
        approved_at: entry.approved.clone(),
    })
}

fn question_of(item: &str, decision: &Decision) -> Question {
    Question {
        item: item.to_string(),
        question: decision.question.clone(),
        finding: decision.finding.as_ref().map(ToString::to_string),
        answer: decision.answer.as_ref().map(|answer| AnswerMark {
            by: answer.by.to_string(),
            text: answer.text.clone(),
        }),
        outcome: decision.outcome.map(Into::into),
    }
}

/// A review, its findings judged against `all`, every finding of its
/// record, and the record's `decisions`. A finding is closed, too, by the
/// fix its merge accepted, among `discharged`, and, in a plan review, by
/// the planner's answer to it, among `answers`.
fn review(
    file: &ReviewFile,
    all: &[Finding],
    decisions: &[Decision],
    discharged: &[(FindingName, String)],
    answers: &[PlanResponse],
    changed_since: Option<Vec<String>>,
) -> Result<Review> {
    let findings = file.findings()?.into_iter().map(|f| {
        let discharged_in = discharged
            .iter()
            .find(|(name, _)| name == &f.name)
            .map(|(_, commit)| commit.clone());
        let answer = answers.iter().find(|answer| *answer.finding() == f.name);
        let answer = answer.map(|answer| match answer {
            PlanResponse::Fixed { commit, .. } => PlanAnswer::Fixed {
                commit: commit.clone(),
            },
            PlanResponse::Declined { reason, .. } => PlanAnswer::Declined {
                reason: reason.clone(),
            },
        });
        FindingRow {
            name: f.name.to_string(),
            title: f.title.clone(),
            recommendation: f.recommendation.into(),
            was: f.was.as_ref().map(ToString::to_string),
            now: f.now.map(Into::into),
            decided: f.decided.map(Into::into),
            settlement: f.settlement.as_ref().map(|settlement| match settlement {
                atelier_core::model::Settlement::Taken { item, by } => Settlement::Taken {
                    item: item.clone(),
                    by: by.to_string(),
                },
                atelier_core::model::Settlement::Dropped { by, reason } => Settlement::Dropped {
                    by: by.to_string(),
                    reason: reason.clone(),
                },
            }),
            text: file
                .finding_text(f.name.number)
                .map(|text| text.trim().to_string()),
            open: discharged_in.is_none() && answer.is_none() && is_open(&f, all, decisions),
            discharged_in,
            answer,
            deferred: is_deferred(&f, all, decisions),
        }
    });
    let review = &file.review;
    Ok(Review {
        name: file.name.to_string(),
        round: file.name.round,
        commit: review.commit.clone(),
        reviewers: review.reviewers.0.iter().map(Thread::to_string).collect(),
        model: review.model.clone(),
        verdict: review.verdict.map(Into::into),
        created_at: time(&review.created_at),
        findings: findings.collect(),
        changed_since,
        comparison_conflicts: None,
        comparison_error: None,
    })
}

pub fn item(repo: &mut Repo, id: &str) -> Result<Option<ItemPage>> {
    let Some(view) = item_view(repo, id)? else {
        return Ok(None);
    };
    let record = view.record();
    let item = &record.item;
    let decisions = record.decisions()?;
    let section = |heading| record.section(heading).map(|s| s.trim().to_string());
    let approving = approval(record).map(|file| &file.name);
    let mut reviews = Vec::new();
    for file in &record.reviews {
        let discharged = &view.discharged;
        let mut row = review(file, &view.findings, &decisions, discharged, &[], None)?;
        if Some(&file.name) == approving {
            match &view.post_approval {
                Some(atelier_core::PostApproval::Compared {
                    changed, conflicts, ..
                }) => {
                    row.changed_since = Some(changed.clone());
                    if !conflicts.is_empty() {
                        row.comparison_conflicts = Some(conflicts.clone());
                    }
                }
                Some(atelier_core::PostApproval::Unavailable(why)) => {
                    row.comparison_error = Some(why.clone())
                }
                None => {}
            }
        }
        reviews.push(row);
    }
    let responses = record
        .responses()
        .into_iter()
        .map(|response| match response {
            atelier_core::model::Response::Fixed { finding, commit } => ResponseLine::Fixed {
                finding: finding.to_string(),
                commit,
            },
            atelier_core::model::Response::Rebutted { finding, fact } => ResponseLine::Rebutted {
                finding: finding.to_string(),
                fact,
            },
            atelier_core::model::Response::NotBuilt { finding, reason } => ResponseLine::NotBuilt {
                finding: finding.to_string(),
                reason,
            },
        });
    Ok(Some(ItemPage {
        commit: repo.base_tip.clone(),
        row: item_row(&view.entry, std::slice::from_ref(&view.located))?,
        mission: item.mission.clone(),
        blocked_by: item.blocked_by.clone(),
        implementers: item.implementers.0.iter().map(Thread::to_string).collect(),
        ready: item.ready.as_ref().map(|ready| ReadyMark {
            by: ready.by.clone(),
            at: time(&ready.at),
        }),
        trivial: item.trivial.clone(),
        caused_by: item.caused_by.clone(),
        created_at: time(&item.created_at),
        read_from: view.read_from.into(),
        body: item.body.clone(),
        goal: section("Goal"),
        scope: section("Scope"),
        report: section("Report"),
        done_when: (record.done_when().into_iter())
            .map(|(ticked, text)| DoneWhen { ticked, text })
            .collect(),
        decisions: decisions.iter().map(|d| question_of(id, d)).collect(),
        responses: responses.collect(),
        reviews,
        unsettled: unsettled(record)?
            .iter()
            .map(|f| f.name.to_string())
            .collect(),
        threads: agents(named_in_item(record)?, None),
        t3: T3State::default(),
        fetched: FetchMark::default(),
        pull_request: None,
    }))
}

/// The markdown file at `path`, from the root, at `at`, a commit, or at
/// the base's tip.
pub fn doc(repo: &mut Repo, path: &str, at: Option<&str>) -> Result<Option<DocResponse>> {
    let commit = at.unwrap_or(&repo.base_tip).to_string();
    if !git::has_commit(&repo.root, &commit)? {
        return Ok(None);
    }
    let mut reader = CommitReader::new(&repo.root);
    match reader.text(&commit, path) {
        Err(ReadError::Missing { .. } | ReadError::NotAFile { .. }) => Ok(None),
        Err(error) => Err(error.into()),
        Ok(markdown) => Ok(Some(DocResponse {
            commit,
            path: path.to_string(),
            markdown,
        })),
    }
}

/// What waits on the human in one repository.
pub fn inbox(repo: &mut Repo, name: &str) -> Result<Option<InboxRepo>> {
    let records = Records::read(repo)?;
    let mut needs_human = Vec::new();
    for group in list(
        &records.entries,
        &records.missions,
        &records.proposed,
        &repo.caller,
        &needing_human(),
    ) {
        let mut items = Vec::new();
        for entry in group.items {
            let mut entry = entry.clone();
            if let Some(located) = records.located(&entry.id) {
                annotate(repo, &mut entry, located)?;
            }
            items.push(item_row(&entry, &records.items)?);
        }
        needs_human.push(NeedsHuman {
            mission_title: group.mission.map(|dir| dir.mission.title.clone()),
            mission: group.id,
            items,
        });
    }
    let proposed = records.rows(repo, |row| row.state == MissionState::Proposed)?;
    Ok(Some(InboxRepo {
        repo: name.to_string(),
        commit: Some(repo.base_tip.clone()),
        error: None,
        needs_human,
        proposed,
        threads: Vec::new(),
        fetched: FetchMark::default(),
    }))
}

/// What is proposed in one repository: each plan proposed and each
/// amendment of an agreed one, and the record changes on every other
/// unmerged branch but a started item's own.
pub fn proposed(repo: &mut Repo, name: &str) -> Result<Option<ProposedRepo>> {
    let records = Records::read(repo)?;
    let mut plans = Vec::new();
    let mut plan_branches = Vec::new();
    // Each change to a plan on a branch not merged, as `merge` reads it:
    // a mission's plan not yet agreed, and each amendment of an agreed
    // one, whichever branch it is on. An old `draft` on the base that no
    // branch proposes is listed too, with no review to stand.
    // Records on a branch beside its mission's, each as a change of that
    // branch: an agreed mission's own branch that drops it, or changes it
    // and none of its plan.
    let mut beside: Vec<(String, ChangedRecord)> = Vec::new();
    let plan_changes = plan_changes(repo, &records.items, &records.located, None)?;
    for dir in &records.missions {
        let row = records.row(repo, dir)?;
        let Some((located, _)) = records.mission(&dir.mission.id) else {
            continue;
        };
        let source = located.source().map(|b| b.name.clone());
        let agreed = located.base.as_ref();
        // A plan's own branch holds the plan, its items too, whether it is
        // proposed or stopped there: none of it is a change of its own.
        // An agreed mission's branch is a change like any branch's.
        if agreed.is_none() {
            plan_branches.extend(source.clone());
        }
        let of = |change: &&PlanChanged| change.record.mission.id == dir.mission.id;
        let changes: Vec<&PlanChanged> = plan_changes.iter().filter(of).collect();
        // An agreed mission's own unmerged branch is no branch of
        // `Located::changes`, so what it does beside amending is noted
        // here.
        let own = (located.branch.as_ref()).filter(|b| !b.merged && agreed.is_some());
        let own = own.and_then(|b| Some((b, b.record.as_ref()?)));
        if let (Some(base), Some((branch, record))) = (agreed, own) {
            let dropped = |dir: &MissionDir| dir.mission.status == Stored::Dropped;
            let amends = changes.iter().any(|c| c.standing.branch == branch.name);
            let change = if dropped(record) && !dropped(base) {
                Some(Change::Dropped)
            } else if !amends && !dropped(record) {
                let within = format!("{}/", mission_dir(&dir.mission.id));
                let paths = git::changed_records(&repo.root, &repo.base_tip, &branch.tip)?;
                (paths.iter().any(|path| path.starts_with(&within))).then_some(Change::Changed)
            } else {
                None
            };
            if let Some(change) = change {
                let change = ChangedRecord {
                    kind: HoldKind::Mission,
                    id: dir.mission.id.clone(),
                    title: record.mission.title.clone(),
                    change,
                };
                beside.push((branch.name.clone(), change));
            }
        }
        if changes.is_empty() && row.state == MissionState::Proposed {
            plans.push(ProposedPlan {
                mission: row.clone(),
                amends: false,
                pull_request: None,
                round: round(dir),
                standing: None,
            });
        }
        // Each is the mission as its branch holds it: its title there,
        // and that branch.
        for PlanChanged { record, standing } in changes {
            let items = items_of(&dir.mission.id, &records.entries);
            let branch = Some(standing.branch.clone());
            plans.push(ProposedPlan {
                mission: mission_row(record, &items, row.in_progress, row.state, branch)?,
                amends: standing.amendment,
                pull_request: None,
                round: round(record),
                standing: Some(standing.clone()),
            });
        }
    }
    let branch = |plan: &ProposedPlan| plan.standing.as_ref().map(|s| s.branch.clone());
    plans.sort_by_key(|plan| (plan.mission.id.clone(), branch(plan)));
    let own_item = |shown: &str| match repo.config.named(&local_name(repo, shown)) {
        // A started item's branch; a branch named for a mission has a
        // `Located` among the items too, with no record.
        Some(Named::Record(id)) => {
            (records.items.iter()).any(|l| l.id == id && l.record().is_some())
        }
        _ => false,
    };
    let mut by_branch: BTreeMap<String, Vec<ChangedRecord>> = BTreeMap::new();
    let mut note = |branch: &str, record: ChangedRecord| {
        if !plan_branches.iter().any(|b| b == branch) && !own_item(branch) {
            by_branch
                .entry(branch.to_string())
                .or_default()
                .push(record);
        }
    };
    for located in &records.items {
        changes_of(located, HoldKind::Item, &mut note);
    }
    for located in &records.located {
        changes_of(located, HoldKind::Mission, &mut note);
    }
    for (branch, record) in beside {
        note(&branch, record);
    }
    let changes = by_branch
        .into_iter()
        .map(|(branch, records)| RecordChanges {
            branch,
            pull_request: None,
            records,
        })
        .collect();
    Ok(Some(ProposedRepo {
        repo: name.to_string(),
        commit: Some(repo.base_tip.clone()),
        error: None,
        fetched: FetchMark::default(),
        plans,
        changes,
    }))
}

/// Each change an unmerged branch proposes to `located`: a record it adds,
/// where the base has none, and each change to the base's copy.
fn changes_of<R: Record>(
    located: &Located<R>,
    kind: HoldKind,
    note: &mut impl FnMut(&str, ChangedRecord),
) {
    let changed = |change, title: &str| ChangedRecord {
        kind,
        id: located.id.clone(),
        title: title.to_string(),
        change,
    };
    match &located.base {
        None => {
            if !located.proposed() {
                return;
            }
            let adding = located.source().into_iter().chain(located.also_added());
            for branch in adding {
                if let Some(record) = &branch.record {
                    note(&branch.name, changed(Change::Added, record.title()));
                }
            }
        }
        Some(base) => {
            for branch in located.changes() {
                let change = match &branch.record {
                    None => Change::Removed,
                    Some(r) if r.is_dropped() && !base.is_dropped() => Change::Dropped,
                    Some(_) => Change::Changed,
                };
                let title = branch.record.as_ref().map_or(base.title(), R::title);
                note(&branch.name, changed(change, title));
            }
        }
    }
}

/// Work in motion in one repository: each started item, read from its
/// branch, with its holder and reviewer, and each agreed mission with a
/// started item, with its lead.
pub fn motion(repo: &mut Repo, name: &str) -> Result<Option<MotionRepo>> {
    let mut records = Records::read(repo)?;
    let approved = records
        .entries
        .iter_mut()
        .filter(|e| e.status == atelier_core::model::Status::Approved);
    annotate_all(repo, approved, &records.items)?;
    let mut items = Vec::new();
    for entry in records.entries.iter() {
        if !STARTED.contains(&entry.status) {
            continue;
        }
        let located = records.located(&entry.id);
        let branch = located.and_then(|l| l.source().or(l.branch.as_ref()));
        let id = Some(entry.id.as_str());
        items.push(MotionItem {
            id: entry.id.clone(),
            title: entry.title.clone(),
            status: entry.status.into(),
            approval_note: approval_note(entry),
            mission: entry.mission.clone(),
            branch: branch.map(|b| b.name.clone()),
            holder: (entry.holder.as_ref()).map(|t| agent(t.to_string(), Role::Implementer, id)),
            reviewer: (entry.reviewer.as_ref()).map(|t| agent(t.to_string(), Role::Reviewer, id)),
            changed_at: None,
        });
    }
    items.sort_by(|a, b| (&a.mission, &a.id).cmp(&(&b.mission, &b.id)));
    let mut missions = Vec::new();
    for dir in &records.missions {
        if in_progress(dir, &records.entries) {
            let lead = dir.mission.lead.as_ref();
            missions.push(MotionMission {
                mission: records.row(repo, dir)?,
                lead: lead.map(|t| agent(t.to_string(), Role::Lead, None)),
            });
        }
    }
    missions.sort_by(|a, b| a.mission.id.cmp(&b.mission.id));
    // The open items that can start now, highest priority first.
    let mut startable: Vec<&Entry> = (records.entries.iter()).filter(|e| e.startable()).collect();
    startable.sort_by(|a, b| a.priority.cmp(&b.priority).then(a.id.cmp(&b.id)));
    let mut ready = Vec::new();
    for entry in startable.into_iter().take(5) {
        ready.push(item_row(entry, &records.items)?);
    }
    Ok(Some(MotionRepo {
        repo: name.to_string(),
        commit: Some(repo.base_tip.clone()),
        error: None,
        fetched: FetchMark::default(),
        items,
        missions,
        ready,
    }))
}

/// What `atelier list --disputed` gives in one repository, with the
/// thread on each side and the model its review records: each rebuttal,
/// each split round of a plan's review, and each plan finding declined.
pub fn disputed(repo: &mut Repo, name: &str) -> Result<Option<DisputedRepo>> {
    let records = Records::read(repo)?;
    // Each mission's base record, then what each unmerged branch (the
    // mission's own or another) adds to it: a round of review or a decline
    // on a branch is a dispute before the branch merges. A branch adds what
    // its copy holds and the copy at its fork from the base does not, so a
    // stale branch brings back nothing the base has since changed. Each is
    // kept with the record that supplies it, whose reviewer and planner are
    // its sides, and what a later copy repeats is listed once, from the first.
    let found = disputes(&records.items, &[], None)?;
    let key = |round: &atelier_core::SplitRound| {
        let names: Vec<String> = round.reviews.iter().map(|r| r.0.to_string()).collect();
        (round.mission.clone(), round.round, names)
    };
    let (mut split, mut declines) = (Vec::new(), Vec::new());
    let (mut seen_split, mut seen_declines) = (BTreeSet::new(), BTreeSet::new());
    for dir in records.located.iter().filter_map(|l| l.base.as_ref()) {
        let own = disputes(&[], std::slice::from_ref(dir), None)?;
        for round in own.plans {
            if seen_split.insert(key(&round)) {
                split.push(round);
            }
        }
        for (_, finding, reason) in own.declined {
            if seen_declines.insert((dir.mission.id.clone(), finding.to_string(), reason.clone())) {
                declines.push((dir, finding, reason));
            }
        }
    }
    for located in &records.located {
        let own = located.branch.iter().filter(|branch| !branch.merged);
        for branch in own.chain(&located.elsewhere) {
            let Some(dir) = (branch.record.as_ref()).filter(|dir| !dir.is_dropped()) else {
                continue;
            };
            let fork = git::run(&repo.root, &["merge-base", &repo.base_tip, &branch.tip])?;
            let before = repo.mission_at(&fork, &located.id)?;
            let before = disputes(&[], before.as_slice(), None)?;
            let here = disputes(&[], std::slice::from_ref(dir), None)?;
            for round in here.plans {
                let new = !before.plans.iter().any(|b| key(b) == key(&round));
                if new && seen_split.insert(key(&round)) {
                    split.push(round);
                }
            }
            for (id, finding, reason) in here.declined {
                let new = !(before.declined.iter()).any(|b| b.1 == finding && b.2 == reason);
                if new && seen_declines.insert((id, finding.to_string(), reason.clone())) {
                    declines.push((dir, finding, reason));
                }
            }
        }
    }
    let reviewer_of = |item: &ItemDir, review: &atelier_core::model::ReviewName| {
        let file = item.reviews.iter().find(|r| r.name == *review)?;
        let identity = file.review.reviewers.holder()?.to_string();
        Some(side(identity, file.review.model.clone()))
    };
    let mut rebuttals = Vec::new();
    for rebuttal in found.rebuttals {
        let record = records.located(&rebuttal.item).and_then(Located::record);
        let Some(record) = record else {
            continue;
        };
        let implementer = record.item.implementers.holder();
        rebuttals.push(RebuttalRow {
            implementer: implementer.map(|t| side(t.to_string(), None)),
            raised_by: reviewer_of(record, &rebuttal.finding.review),
            judged: (rebuttal.judged.iter())
                .map(|(finding, judged)| JudgedRow {
                    finding: finding.to_string(),
                    judged: judged_words(*judged),
                    reviewer: reviewer_of(record, &finding.review),
                })
                .collect(),
            item: rebuttal.item,
            mission: rebuttal.mission,
            finding: rebuttal.finding.to_string(),
            title: rebuttal.title,
            fact: rebuttal.fact,
        });
    }
    let plans = (split.into_iter())
        .map(|split| SplitRoundRow {
            mission: split.mission,
            round: split.round,
            reviews: (split.reviews.into_iter())
                .map(|(review, reviewer, model, verdict)| SplitReview {
                    name: review.to_string(),
                    reviewer: reviewer.map(|t| side(t.to_string(), model)),
                    verdict: verdict.into(),
                })
                .collect(),
        })
        .collect();
    let mut declined = Vec::new();
    for (dir, finding, reason) in declines {
        let file = dir.reviews.iter().find(|r| r.name == finding.review);
        let raised = file.and_then(|file| {
            let identity = file.review.reviewers.holder()?.to_string();
            Some(side(identity, file.review.model.clone()))
        });
        let findings = file.map(ReviewFile::findings).transpose()?;
        let title = (findings.into_iter().flatten()).find(|f| f.name == finding);
        let planner = dir.mission.planners.holder();
        declined.push(DeclinedRow {
            mission: dir.mission.id.clone(),
            finding: finding.to_string(),
            title: title.map_or(String::new(), |f| f.title),
            reason,
            raised_by: raised,
            planner: planner.map(|t| side(t.to_string(), None)),
        });
    }
    Ok(Some(DisputedRepo {
        repo: name.to_string(),
        commit: Some(repo.base_tip.clone()),
        error: None,
        fetched: FetchMark::default(),
        rebuttals,
        plans,
        declined,
    }))
}

fn side(identity: String, model: Option<String>) -> Side {
    Side {
        identity,
        model,
        provider: None,
        link: None,
    }
}

fn judged_words(judged: Judged) -> String {
    let settled = |outcome| match outcome {
        Settled::Defer => "defer",
        Settled::NoAction => "no action",
    };
    match judged {
        Judged::Kept => "kept".into(),
        Judged::Withdrawn => "withdrawn".into(),
        Judged::Fixed => "fixed".into(),
        Judged::Lowered(Rec::Defer) => "lowered to defer".into(),
        Judged::Lowered(Rec::NoAction) => "lowered to no action".into(),
        Judged::Lowered(Rec::FixNow) => "kept".into(),
        Judged::Decided(outcome) => format!("decided: {}", settled(outcome)),
    }
}

fn time(time: &Time) -> String {
    time.to_rfc3339()
}

/// The items in no mission that are not done or dropped, for
/// `/api/roadmap`.
pub fn loose(repo: &mut Repo) -> Result<Option<Vec<ItemRow>>> {
    use atelier_core::model::Status as S;
    let mut records = Records::read(repo)?;
    let approved = records
        .entries
        .iter_mut()
        .filter(|e| e.mission.is_none() && e.status == S::Approved);
    annotate_all(repo, approved, &records.items)?;
    let mut rows = Vec::new();
    for entry in &records.entries {
        if entry.mission.is_none() && !matches!(entry.status, S::Done | S::Dropped) {
            rows.push(item_row(entry, &records.items)?);
        }
    }
    Ok(Some(rows))
}
