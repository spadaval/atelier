//! `show`, `list` and `lead`. They read items and missions as `status`
//! does: the base's record from its last commit, a started item's from its
//! branch. `lead` writes its mission in the checkout it runs in, a backlog
//! branch's, and commits nothing.

use crate::commands::Outcome;
use crate::view_output;
use anyhow::{anyhow, Result};
use atelier_core::actions::{check_mission, unsettled, Action, MissionFacts, Refusal};
use atelier_core::components::Touch;
use atelier_core::footprint::{Merges, Work};
use atelier_core::model::{MissionStatus, Named};
use atelier_core::plan::{misplaced, save, Belongs};
use atelier_core::records::{validate_id, ItemDir, MissionDir};
use atelier_core::repo::{mission_path, on_base};
use atelier_core::say::status_name;
use atelier_core::{
    disputes, entries, git, history, item_view, items_of, list as groups, mission_view,
    narrows_item, narrows_mission, Entry, Filter, Located, Logged, Record, Repo,
};
use std::collections::HashSet;
use view_output::{Change, Whence};

pub fn show(repo: &mut Repo, id: &str) -> Result<Outcome> {
    validate_id(id).map_err(|message| anyhow!(message))?;
    if let Some(mut view) = mission_view(repo, id)? {
        // A stop the fetched forge's base holds is published.
        let located = std::slice::from_ref(&view.mission);
        repo.published_stops(located, std::slice::from_mut(&mut view.dir))?;
        let items: Vec<&Entry> = view.items.iter().collect();
        let mut whence = whence(repo, &view.mission, mission_status)?;
        whence.unpublished = unpublished_stop(repo, &view.mission)?;
        let passed = passed(repo, id)?;
        return Ok(Outcome::Done(view_output::mission(
            &view.dir,
            &whence,
            view.in_progress,
            &items,
            &view.disputes,
            &passed,
            &view.dir.reviews,
        )));
    }
    let Some(view) = item_view(repo, id)? else {
        return Ok(Outcome::Refused(view_output::unknown(id, &repo.base)));
    };
    let whence = whence(repo, &view.located, |dir| status_name(dir.item.status))?;
    let components = components(repo, &view.located)?;
    let mut text = view_output::item(
        view.record(),
        &whence,
        &view.entry,
        view.links.mission.as_ref(),
        &view.findings,
        &view.open,
        &view.discharged,
        &components,
    );
    text += &view_output::post_approval(view.post_approval.as_ref());
    Ok(Outcome::Done(text))
}

/// `show`'s `Components:` line for the item `located`, or nothing where
/// the base's tip does not set `components = true` or the item has no
/// change in Git ([`Work::of`]). A merged item's merge diff is read
/// against the base tip's components alone; a started item's branch diff
/// since it forked against the base tip's and its branch's, by the
/// identity ruling A, as its review brief reads it.
fn components(repo: &mut Repo, located: &Located) -> Result<String> {
    if !repo.base_config()?.components {
        return Ok(String::new());
    }
    let merges = Merges::read(&repo.root, &repo.base_tip)?;
    let Some(work) = Work::of(located, &merges) else {
        return Ok(String::new());
    };
    let head = work.head(&repo.base_tip);
    let Some(touch) = Touch::read(&repo.root, &repo.base_tip, head)? else {
        return Ok(String::new());
    };
    let touched = touch.touched(&work.paths(&repo.root, &repo.base_tip)?);
    Ok(view_output::components_line(&repo.base, &touch, &touched))
}

/// Each rule a commit of mission `id` or of its items passed, oldest
/// first, once for each record it is on: the actions of the mission's log
/// that carry one.
fn passed(repo: &mut Repo, id: &str) -> Result<Vec<Logged>> {
    let actions = history(repo, Some(id), None)?.map_or(Vec::new(), |found| found.actions);
    let mut seen = HashSet::new();
    Ok(actions
        .into_iter()
        .filter(|logged| !logged.skips.is_empty())
        .filter(|logged| seen.insert((logged.commit.clone(), logged.id.clone())))
        .collect())
}

/// Where `show` read `located`'s record from, and the other branches that
/// add or change it; `status` gives a copy's status.
fn whence<R: Record>(
    repo: &Repo,
    located: &Located<R>,
    status: impl Fn(&R) -> &'static str,
) -> Result<Whence> {
    let source = located.source();
    let fetched = match source.is_some_and(|branch| branch.remote) {
        true => Some(git::fetched_at(&repo.root)?),
        false => None,
    };
    let names = |branches: Vec<&atelier_core::Branch<R>>| {
        branches.iter().map(|b| b.name.clone()).collect::<Vec<_>>()
    };
    Ok(Whence {
        from: source.map_or(repo.base.clone(), |branch| branch.name.clone()),
        fetched,
        proposed: located.proposed(),
        diverged: source.is_some_and(|branch| branch.diverged),
        also_added: names(located.also_added()),
        changes: located
            .changes()
            .into_iter()
            .map(|branch| (branch.name.clone(), branch.record.as_ref().map(&status)))
            .collect(),
        unpublished: None,
    })
}

/// A mission's stored status, by name.
fn mission_status(dir: &MissionDir) -> &'static str {
    dir.mission.status.name()
}

/// What `show` says of a stop of the mission `located` that is written and
/// not published, which stops nothing yet: on a branch that changes the
/// agreed mission and has not merged, or on the proposed plan's own branch
/// while the forge's copy of it, or with no forge its last commit, is not
/// dropped.
pub(crate) fn unpublished_stop(
    repo: &mut Repo,
    located: &Located<MissionDir>,
) -> Result<Option<String>> {
    let id = &located.id;
    let dropped = |dir: &MissionDir| dir.mission.status == MissionStatus::Dropped;
    // On the forge's base as this clone fetched it, a stop is published.
    if located.base.is_some() && repo.dropped_on_forge(id)? {
        return Ok(None);
    }
    if located.base.as_ref().is_some_and(|base| !dropped(base)) {
        let on: Vec<String> = (located.elsewhere.iter())
            .chain(located.branch.as_ref().filter(|b| !b.merged))
            .filter(|b| b.record.as_ref().is_some_and(dropped))
            .map(|b| b.name.clone())
            .collect();
        return Ok((!on.is_empty()).then(|| view_output::stop_waits(id, &on)));
    }
    let Some(branch) = located
        .branch
        .as_ref()
        .filter(|b| !b.merged && located.base.is_none())
    else {
        return Ok(None);
    };
    if !branch.record.as_ref().is_some_and(dropped) {
        return Ok(None);
    }
    let name = repo.branch_of(id);
    let published = match repo.remote().map(str::to_string) {
        Some(remote) => match git::remote_tip(&repo.root, &remote, &name)? {
            Some(tip) => repo.mission_at(&tip, id)?.is_some_and(|dir| dropped(&dir)),
            None => false,
        },
        None => match git::branch_tip(&repo.root, &name)? {
            Some(tip) => repo.mission_at(&tip, id)?.is_some_and(|dir| dropped(&dir)),
            None => false,
        },
    };
    Ok((!published).then(|| view_output::plan_stop_unpublished(id, &name, repo.remote())))
}

pub fn list(repo: &mut Repo, filter: &Filter) -> Result<Outcome> {
    let items = repo.everything()?;
    let located = repo.all_missions()?;
    let mut missions: Vec<MissionDir> =
        located.iter().filter_map(|l| l.record().cloned()).collect();
    repo.published_stops(&located, &mut missions)?;
    let proposed: Vec<String> = (located.iter())
        .filter(|l| l.proposed())
        .map(|l| l.id.clone())
        .collect();
    let mut entries = entries(&items, &missions, &repo.caller)?;
    // A plan dropped on its branch proposes nothing, its items included.
    let dropped = |id: &String| {
        let found = missions.iter().find(|m| m.mission.id == *id);
        found.is_some_and(|m| m.mission.status == MissionStatus::Dropped)
    };
    entries.retain(|e| !(e.proposed && e.mission.as_ref().is_some_and(dropped)));
    let mut text = match repo.remote() {
        Some(remote) => view_output::fetched(remote, git::fetched_at(&repo.root)?),
        None => String::new(),
    };
    let on = |id: &str| {
        let found = located.iter().find(|l| l.id == id && l.proposed());
        found.and_then(|l| l.source()).map(|b| b.name.clone())
    };
    let narrowed =
        filter.done || filter.startable || filter.blocked || filter.needs_human || filter.mine;
    let mut base = String::new();
    let mut nothing = false;
    if !filter.proposed {
        let groups = groups(&entries, &missions, &proposed, &repo.caller, filter);
        nothing = groups.is_empty();
        base = view_output::list(&groups, filter, &on);
    }
    let mut elsewhere = String::new();
    if filter.proposed || !narrowed {
        let only = Filter {
            proposed: true,
            mission: filter.mission.clone(),
            label: filter.label.clone(),
            ..*filter
        };
        let groups = groups(&entries, &missions, &proposed, &repo.caller, &only);
        // A change is kept as the flags would keep its record.
        let mut changes = Vec::new();
        for item in &items {
            let entry = entries.iter().find(|e| e.id == item.id);
            let kept = entry.is_some_and(|e| narrows_item(e, &missions, &repo.caller, filter));
            if let Some(record) = item.record().filter(|_| kept) {
                changes.extend(change(item, record, |dir: &ItemDir| {
                    status_name(dir.item.status)
                }));
            }
        }
        for mission in &located {
            let kept = |r: &&MissionDir| narrows_mission(r, &repo.caller, filter);
            if let Some(record) = mission.record().filter(kept) {
                changes.extend(change(mission, record, mission_status));
            }
        }
        elsewhere = view_output::proposed(&groups, &changes, filter.proposed, &on);
    }
    // Nothing open on the base is worth saying only when nothing is
    // proposed either.
    if !nothing || elsewhere.is_empty() {
        text += &base;
    }
    text += elsewhere.trim_start_matches(|c| nothing && c == '\n');
    // A drop that has not reached the base is shown as the flags narrow
    // the rest: it can start nobody, block nothing, nor be anyone's now.
    if !narrowed && !filter.proposed {
        let record = |id: &str| {
            let found = items.iter().find(|located| located.id == id);
            found.and_then(|located| located.record())
        };
        let unreached: Vec<_> = atelier_core::unreached(&items)
            .into_iter()
            .filter(|(id, _, _)| {
                let Some(record) = record(id) else {
                    return false;
                };
                let item = &record.item;
                let mission = (filter.mission.as_ref())
                    .is_none_or(|mission| item.mission.as_ref() == Some(mission));
                let label = (filter.label.as_ref()).is_none_or(|label| item.labels.contains(label));
                mission && label
            })
            .collect();
        text += &view_output::unreached(&unreached);
        let dropped: Vec<_> = atelier_core::unreached(&located)
            .into_iter()
            .filter(|(id, _, _)| filter.mission.as_ref().is_none_or(|m| m == id))
            .filter(|(id, _, _)| {
                let found = located.iter().find(|l| l.id == *id);
                let labels = found.and_then(|l| l.record()).map(|r| &r.mission.labels);
                (filter.label.as_ref()).is_none_or(|l| labels.is_some_and(|ls| ls.contains(l)))
            })
            .map(|(id, title, why)| {
                let found = located.iter().find(|l| l.id == id);
                let on = found
                    .and_then(|l| l.branch.as_ref())
                    .map(|b| b.name.clone());
                (id, title, why, on.unwrap_or_default())
            })
            .collect();
        text += &view_output::dropped_missions(&dropped);
    }
    Ok(Outcome::Done(text))
}

/// Each change an unmerged branch proposes to `located`'s base copy,
/// where `record` is its copy that counts.
fn change<R: Record>(
    located: &Located<R>,
    record: &R,
    status: impl Fn(&R) -> &'static str,
) -> Vec<Change> {
    let Some(base) = located.base.as_ref() else {
        return Vec::new();
    };
    located
        .changes()
        .into_iter()
        .map(|branch| Change {
            id: located.id.clone(),
            title: record.title().to_string(),
            on: branch.name.clone(),
            before: status(base),
            after: branch.record.as_ref().map(&status),
        })
        .collect()
}

/// `list --deferred`: the deferred findings of done items that nobody has
/// settled. It reads the items of this checkout, committed or not, as
/// `new --from` and `drop` do, so it lists what they would settle here.
pub fn deferred(repo: &mut Repo) -> Result<Outcome> {
    let mut found = Vec::new();
    let own = match repo.named() {
        Some(Named::Record(id)) if repo.on_unmerged_branch_of(&id)? => Some(id),
        _ => None,
    };
    for dir in repo.store().items()? {
        // A started item here came with the merge of its branch, unless
        // this is that branch, not merged yet.
        let dir = match own.as_deref() == Some(dir.item.id.as_str()) {
            true => dir,
            false => on_base(dir),
        };
        let unsettled = unsettled(&dir)?.into_iter();
        found.extend(unsettled.map(|finding| (dir.item.id.clone(), finding)));
    }
    Ok(Outcome::Done(view_output::deferred(&found)))
}

/// `list --disputed`: each rebuttal of an open or done item, with what the
/// next round made of it, and each plan-review round whose reviewers'
/// verdicts differ; with `mission`, only that mission's. It reads as
/// `status` does, a started item from its branch.
pub fn disputed(repo: &mut Repo, mission: Option<&str>) -> Result<Outcome> {
    let items = repo.everything()?;
    let missions = repo.missions()?;
    let found = disputes(&items, &missions, mission)?;
    Ok(Outcome::Done(view_output::disputed(&found, mission)))
}

/// Makes the caller the lead of an agreed mission in this checkout, without
/// committing it, and says where each of its items stands.
pub fn lead(repo: &mut Repo, id: &str) -> Result<Outcome> {
    if let Some(refused) = misplaced(repo, "lead", Belongs::Backlog)? {
        return Ok(refused.into());
    }
    validate_id(id).map_err(|message| anyhow!(message))?;
    if !repo.root.join(mission_path(id)).exists() {
        return Ok(Outcome::Refused(view_output::lead_unknown(id)));
    }
    if let Some(refused) = crate::plan::not_agreed(repo, "lead", id)? {
        return Ok(refused.into());
    }
    let mut dir = repo.store().mission(id)?;
    let facts = MissionFacts {
        mission: &dir,
        caller: &repo.caller,
        items: &[],
        review: None,
    };
    if let Err(refusal) = check_mission(Action::Lead, &facts) {
        let Refusal::FromMission { status, .. } = refusal else {
            unreachable!("lead has no conditions: {refusal:?}")
        };
        let text = view_output::lead_not_open(id, status);
        if let Some(refused) = repo.skip.gate(Action::Lead, id, &[refusal], text) {
            return Ok(refused.into());
        }
    }
    let before = dir.mission.lead.replace(repo.caller.clone());
    // Its items as `start` will find them, so what can start now can.
    let items = repo.everything()?;
    let entries = entries(&items, &repo.missions()?, &repo.caller)?;
    let said = view_output::lead(
        &dir.mission,
        before.as_ref(),
        &repo.caller,
        &items_of(id, &entries),
    );
    // A thread that already leads it changes nothing, so writes nothing.
    if before.as_ref() == Some(&repo.caller) {
        return Ok(Outcome::Done(said));
    }
    let message = format!("Lead {id}");
    Ok(save(repo, "lead", Vec::new(), vec![dir.mission], &said, &message)?.into())
}
