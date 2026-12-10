//! The planner's commands: `new`,
//! `set`, `drop` and `close`. Each reads and writes records in the checkout
//! it runs in, on the branch the change belongs on, validates what it
//! writes (`atelier_core::plan`), commits nothing, and ends with the Git
//! command that commits what it wrote.

use crate::commands::Outcome;
use crate::output;
use anyhow::{anyhow, Result};
use atelier_core::actions::{
    check, settle_refusals, Action, MissionFacts, Refusal, STARTED, UNFINISHED,
};
use atelier_core::model::{
    Finding, FindingName, Item, ItemSchema, Mission, MissionSchema, MissionStatus, Priority,
    SchemaVersion, Settlement, Status, Thread, Threads,
};
use atelier_core::plan::{
    agreed, drop_mission_noting, is_mission, misplaced, planned_facts, save, save_new, save_with,
    Belongs,
};
use atelier_core::records::{put_first, validate_id, ItemDir, ReviewFile};
use atelier_core::repo::{item_dir, item_path, mission_path, on_base};
use atelier_core::{refused as refused_action, Located, Refused, Repo};
use std::collections::BTreeMap;

const ITEM_BODY: &str = "\n## Goal\n\n## Ready for review\n\n## Scope\n";
const MISSION_BODY: &str =
    "\n## Why\n\n## Outcome\n\n## Success criteria\n\n## Scope\n\n## Authority\n\n## Result\n";

/// The commit message of the new item `id`, as `new` and `drop` print it.
fn filing(id: &str) -> String {
    format!("Plan {id}")
}

/// A new open item with empty Goal, Ready for review and Scope sections.
pub fn open_item(id: &str, title: &str, mission: Option<String>) -> Item {
    Item {
        schema: ItemSchema::Item,
        schema_version: SchemaVersion,
        id: id.to_string(),
        title: title.to_string(),
        status: Status::Open,
        mission,
        labels: Vec::new(),
        priority: Priority::Medium,
        blocked_by: Vec::new(),
        implementers: Threads::default(),
        ready: None,
        trivial: None,
        caused_by: None,
        created_at: chrono::Utc::now().into(),
        body: ITEM_BODY.to_string(),
    }
}

pub fn new(
    repo: &mut Repo,
    title: &str,
    into: Option<String>,
    mission: bool,
    from: Option<&str>,
) -> Result<Outcome> {
    if mission {
        return Ok(Outcome::Refused(output::new_mission(title)));
    }
    let command = match from {
        Some(_) => "new --from",
        None => "new",
    };
    if let Some(refused) = misplaced(repo, command, Belongs::ItemUpdate)? {
        return Ok(refused.into());
    }
    let id = repo.new_id()?;
    if let Some(mission) = into.as_deref() {
        if !repo.root.join(mission_path(mission)).exists() {
            return Ok(Outcome::Refused(output::no_mission(mission)));
        }
    }
    if let Some(name) = from {
        let take = Settle::Take { id, title, into };
        return settle(repo, "new --from", name, take);
    }
    let item = open_item(&id, title, into);
    let said = output::created_item(&id);
    Ok(save_new(repo, "new", item, &said, &filing(&id))?.into())
}

/// A new mission `id` titled `title`, open, planned by `planner`, with its
/// sections empty, which `start --mission` creates on its branch, where it
/// is proposed until that branch merges.
pub fn new_mission(id: &str, title: &str, planner: Thread) -> Mission {
    Mission {
        schema: MissionSchema::Mission,
        schema_version: SchemaVersion,
        id: id.to_string(),
        title: title.to_string(),
        status: MissionStatus::Open,
        labels: Vec::new(),
        lead: None,
        planners: Threads(vec![planner]),
        ready: None,
        created_at: chrono::Utc::now().into(),
        body: MISSION_BODY.to_string(),
    }
}

/// The fields `set` changes; `None` leaves a field as it is. Lists are
/// comma-separated, and an empty value clears a list or an optional field.
pub struct Fields {
    pub title: Option<String>,
    pub priority: Option<Priority>,
    pub labels: Option<String>,
    pub mission: Option<String>,
    pub blocked_by: Option<String>,
    pub caused_by: Option<String>,
}

impl Fields {
    /// The flags given that only an item has.
    fn item_only(&self) -> Vec<&'static str> {
        let given = [
            ("--priority", self.priority.is_some()),
            ("--mission", self.mission.is_some()),
            ("--blocked-by", self.blocked_by.is_some()),
            ("--caused-by", self.caused_by.is_some()),
        ];
        given
            .into_iter()
            .filter(|(_, g)| *g)
            .map(|(f, _)| f)
            .collect()
    }
}

fn list(text: &str) -> Vec<String> {
    let values = text.split(',').map(str::trim).filter(|v| !v.is_empty());
    values.map(str::to_string).collect()
}

fn optional(text: &str) -> Option<String> {
    Some(text.trim().to_string()).filter(|v| !v.is_empty())
}

pub fn set(repo: &mut Repo, id: &str, fields: Fields) -> Result<Outcome> {
    validate_id(id).map_err(|message| anyhow!(message))?;
    let mission = is_mission(repo, id);
    let placement = if mission {
        Belongs::Backlog
    } else {
        Belongs::ItemUpdate
    };
    if let Some(refused) = misplaced(repo, "set", placement)? {
        return Ok(refused.into());
    }
    if mission {
        return set_mission(repo, id, fields);
    }
    let located = repo.locate(id)?;
    let owner = repo.branch_of(id);
    let own = repo.branch.as_deref() == Some(&owner);
    let source = located.source();
    if let Some(remote) = source.filter(|branch| own && branch.remote) {
        return Ok(Outcome::Refused(output::behind(
            id,
            &owner,
            repo.remote()
                .expect("a remote branch has a configured remote"),
            &remote.tip,
        )));
    }
    let foreign = source
        .and_then(|branch| branch.record.as_ref())
        .filter(|record| !own && STARTED.contains(&record.item.status));
    if foreign.is_some() && located.base.is_none() {
        return Ok(Outcome::Refused(format!(
            "`atelier set {id}` refused. {id} exists only on its owner branch {owner}. Run this command there.\n"
        )));
    }
    let local = repo
        .checkout_item(id)?
        .map(|record| if own { record } else { on_base(record) });
    let terminal = [located.status(), local.as_ref().map(|dir| dir.item.status)]
        .into_iter()
        .flatten()
        .find(|s| matches!(s, Status::Dropped | Status::Done));
    if let Some(status) = terminal {
        let rule = output::rule_from(id, &[Status::Open], status);
        if let Some(refused) = repo
            .skip
            .refuse([rule], output::not_planned(id, output::status_name(status)))
        {
            return Ok(refused.into());
        }
    }
    let Some(local) = local else {
        let text = if located.base.is_some() {
            format!("Item {id} exists on the base but is missing from this checkout. Sync this branch with {} and retry.\n", repo.base)
        } else {
            output::set_unknown(id)
        };
        return Ok(Outcome::Refused(text));
    };
    let mut item = local.item;
    let Fields {
        title,
        priority,
        labels,
        mission,
        blocked_by,
        caused_by,
    } = fields;
    item.title = title.unwrap_or(item.title);
    item.priority = priority.unwrap_or(item.priority);
    if let Some(labels) = labels {
        item.labels = list(&labels);
    }
    if let Some(mission) = mission {
        let next = optional(&mission);
        if item.mission != next && repo.current()?.is_some() {
            if let Some(refused) = proposed_membership(repo, item.mission.iter().chain(&next))? {
                return Ok(refused.into());
            }
        }
        item.mission = next;
    }
    if let Some(blocked_by) = blocked_by {
        item.blocked_by = list(&blocked_by);
    }
    if let Some(caused_by) = caused_by {
        item.caused_by = optional(&caused_by);
    }
    let mut said = format!("Set the fields of item {id}.\n");
    if let Some(record) = foreign {
        said += &output::set_foreign(id, &owner, record.item.implementers.holder());
    }
    if !own && repo.current()?.is_none() {
        if let Some(branch) = &repo.branch {
            said += &format!("This change reaches the base when {branch} merges.\n");
        }
    }
    let message = format!("Set fields of {id}");
    Ok(save(repo, "set", vec![item], Vec::new(), &said, &message)?.into())
}

fn set_mission(repo: &mut Repo, id: &str, fields: Fields) -> Result<Outcome> {
    let item_only = fields.item_only();
    if !item_only.is_empty() {
        return Ok(Outcome::Refused(output::item_only(id, &item_only)));
    }
    let mut mission = repo.store().mission(id)?.mission;
    let status = mission.status;
    if !UNFINISHED.contains(&status) {
        let text = output::not_planned(id, status.name());
        let rule = output::rule_mission_from(id, UNFINISHED, status);
        if let Some(refused) = repo.skip.refuse([rule], text) {
            return Ok(refused.into());
        }
    }
    if let Some(title) = fields.title {
        mission.title = title;
    }
    if let Some(labels) = &fields.labels {
        mission.labels = list(labels);
    }
    let said = format!("Set the fields of mission {id}.\n");
    let message = format!("Set fields of {id}");
    Ok(save(repo, "set", Vec::new(), vec![mission], &said, &message)?.into())
}

/// Item merges judge mission membership by the plans agreed at the fork.
fn proposed_membership<'a>(
    repo: &mut Repo,
    memberships: impl Iterator<Item = &'a String>,
) -> Result<Option<Refused>> {
    let fork = atelier_core::git::run(&repo.root, &["merge-base", &repo.base_tip, "HEAD"])?;
    for mission in memberships {
        if validate_id(mission).is_err() {
            continue; // Record validation reports invalid membership IDs.
        }
        if repo
            .mission_at(&fork, mission)?
            .is_none_or(|dir| dir.mission.status == MissionStatus::Draft)
            && (is_mission(repo, mission) || repo.locate_mission(mission)?.record().is_some())
        {
            let rule =
                format!("An item branch cannot change proposed mission {mission}'s membership");
            let text = if agreed(repo, mission)? {
                format!("Mission {mission} was agreed after this branch forked. Sync with {} and retry.\n", repo.base)
            } else {
                format!(
                    "{rule}. Make this change on its mission branch {}.\n",
                    repo.branch_of(mission)
                )
            };
            if let Some(refused) = repo.skip.refuse([rule], text) {
                return Ok(Some(refused));
            }
        }
    }
    Ok(None)
}

/// `drop`: ends an item or a mission that will not be done, with the
/// reason as the first line of its Report or Result, in this checkout. An
/// item, started or not, is dropped on any branch that will merge, which is
/// all it takes; a started one also on its own branch, with the base's copy
/// of it then on a branch that will merge. A mission is dropped on a
/// backlog branch, or a proposed plan on its own branch.
pub fn drop(repo: &mut Repo, id: &str, reason: Option<&str>) -> Result<Outcome> {
    let finding = id.contains('/');
    let Some(reason) = reason
        .map(str::trim)
        .filter(|r| !r.is_empty() && !r.contains(['\n', '\r']))
    else {
        return Ok(Outcome::Refused(output::no_drop_reason(id)));
    };
    if finding {
        if let Some(refused) = misplaced(repo, "drop", Belongs::ItemUpdate)? {
            return Ok(refused.into());
        }
        return settle(repo, "drop", id, Settle::Drop(reason));
    }
    let line = format!("Dropped: {reason}");
    if is_mission(repo, id) {
        // A proposed plan's branch never merges.
        let left = match agreed(repo, id)? {
            true => String::new(),
            false => left_behind(repo, Dropping::Plan(id))?,
        };
        return Ok(drop_mission_noting(repo, id, reason, &left)?.into());
    }
    validate_id(id).map_err(|message| anyhow!(message))?;
    let located = repo.locate_planned(id)?;
    let Some(record) = located.record() else {
        return Ok(Outcome::Refused(output::unknown_refused("drop", id)));
    };
    let branch = located.branch.as_ref();
    // Merged, as the base or the forge's copy of it holds it, whatever
    // this clone's base says.
    if let Some(branch) = branch {
        if record.item.status != Status::Dropped && repo.merged_anywhere(&branch.tip)? {
            return Ok(Outcome::Refused(output::drop_merged(id)));
        }
    }
    // Merged and its branch deleted, which this checkout's copy, from
    // before that merge, cannot say.
    if !matches!(record.item.status, Status::Done | Status::Dropped) {
        let tip = repo.base_tip.clone();
        let there = repo.item_at(&tip, id)?.map(|dir| on_base(dir).item.status);
        if there == Some(Status::Done) {
            return Ok(Outcome::Refused(output::drop_done(id, &repo.base)));
        }
    }
    let on_branch = branch.filter(|b| !b.merged).and_then(|b| b.record.as_ref());
    match on_branch.map(|r| r.item.status) {
        // Dropped on its branch: what is left is the base's copy, which
        // this checkout holds unless the item is only on its branch.
        Some(Status::Dropped) => carry_drop(repo, id, &located, reason),
        Some(status) if STARTED.contains(&status) => {
            if let Some(refused) = misplaced(repo, "drop", Belongs::Item(id))? {
                return Ok(refused.into());
            }
            match repo.branch.as_deref() == Some(&repo.branch_of(id)) {
                true => drop_started(repo, id, &located, &line, reason),
                false => drop_on_carrier(repo, id, &located, reason),
            }
        }
        _ => {
            if let Some(refused) = misplaced(repo, "drop", Belongs::ItemUpdate)? {
                return Ok(refused.into());
            }
            let facts = planned_facts(repo, &located, record);
            if let Some(refused) = repo.skip.refusal(Action::Drop, &facts)? {
                return Ok(refused.into());
            }
            let mut item = record.item.clone();
            item.status = Status::Dropped;
            item.body = put_first(&item.body, "Report", &line);
            let said = output::dropped(id, "item", reason);
            let message = format!("Drop {id}");
            Ok(save(repo, "drop", vec![item], Vec::new(), &said, &message)?.into())
        }
    }
}

/// `drop` of a started item, in a checkout of its branch: its record there
/// is dropped, and the agent commits and pushes it.
fn drop_started(
    repo: &mut Repo,
    id: &str,
    located: &Located,
    line: &str,
    reason: &str,
) -> Result<Outcome> {
    let record = located.record().expect("a started item has a record");
    let facts = planned_facts(repo, located, record);
    if let Some(refused) = repo.skip.refusal(Action::Drop, &facts)? {
        return Ok(refused.into());
    }
    let mut item = record.item.clone();
    item.status = Status::Dropped;
    item.body = put_first(&item.body, "Report", line);
    let message = format!("Drop {id}");
    let said = output::dropped_started(id, &repo.branch_of(id), reason, repo.remote())
        + &left_behind(repo, Dropping::Item(id))?;
    Ok(save(repo, "drop", vec![item], Vec::new(), &said, &message)?.into())
}

/// `drop` of a started item on another branch that will merge: a backlog
/// branch, another item's or a mission's. The base's copy is dropped, and
/// once that merges the base's record wins over the item's branch, which
/// is left as it is, and its pull request is closed.
fn drop_on_carrier(repo: &mut Repo, id: &str, located: &Located, reason: &str) -> Result<Outcome> {
    let record = located.record().expect("a started item has a record");
    let facts = planned_facts(repo, located, record);
    if let Some(refused) = repo.skip.refusal(Action::Drop, &facts)? {
        return Ok(refused.into());
    }
    let item = dropped_copy(located, reason);
    let said = output::dropped_on_carrier(id, &repo.branch_of(id), reason, repo.remote())
        + &left_behind(repo, Dropping::Item(id))?;
    let message = format!("Drop {id}");
    Ok(save(repo, "drop", vec![item], Vec::new(), &said, &message)?.into())
}

/// `drop` of an item dropped on its branch: writes the base's copy, as
/// this checkout holds it, dropped, for the branch it runs on to carry to
/// the base.
fn carry_drop(repo: &mut Repo, id: &str, located: &Located, reason: &str) -> Result<Outcome> {
    if let Some(refused) = misplaced(repo, "drop", Belongs::ItemUpdate)? {
        return Ok(refused.into());
    }
    let branch = located.record().expect("a dropped item has a record");
    if (located.base.as_ref()).is_some_and(|base| base.item.status == Status::Dropped) {
        return Ok(Outcome::Refused(output::drop_reached_base(id)));
    }
    let why = branch.dropped().unwrap_or(reason).to_string();
    let item = dropped_copy(located, &why);
    let said = output::dropped(id, "item", &why) + &left_behind(repo, Dropping::Item(id))?;
    let message = format!("Drop {id}");
    Ok(save(repo, "drop", vec![item], Vec::new(), &said, &message)?.into())
}

/// The base's copy of a started item, as this checkout holds it, dropped
/// for `why`. An item only on its branch, as after `start --new`, gets its
/// branch's front matter and its Goal, Ready for review and Scope; its Report,
/// any Decisions and its reviews stay on the branch, so nothing on the
/// base names a review the base lacks.
fn dropped_copy(located: &Located, why: &str) -> Item {
    let mut item = match &located.base {
        Some(base) => base.item.clone(),
        None => {
            let branch = located.record().expect("a started item has a record");
            let mut item = branch.item.clone();
            item.body = [
                branch.section("Goal").map(|text| ("Goal", text)),
                branch.checklist_section(),
                branch.section("Scope").map(|text| ("Scope", text)),
            ]
            .into_iter()
            .flatten()
            .map(|(heading, text)| match text.trim() {
                "" => format!("\n## {heading}\n"),
                text => format!("\n## {heading}\n\n{text}\n"),
            })
            .collect();
            item
        }
    };
    item.status = Status::Dropped;
    item.body = put_first(&item.body, "Report", &format!("Dropped: {why}"));
    item
}

/// What a drop ends, whose branch will then never merge.
#[derive(Clone, Copy)]
enum Dropping<'a> {
    /// A started item.
    Item(&'a str),
    /// A proposed mission's plan, on its own branch.
    Plan(&'a str),
}

impl Dropping<'_> {
    fn id(&self) -> &str {
        match self {
            Self::Item(id) | Self::Plan(id) => id,
        }
    }

    /// Whether `other`, as `dir` holds it, is part of what is dropped.
    fn owns(&self, other: &str, dir: Option<&ItemDir>) -> bool {
        match self {
            Self::Item(id) => other == *id,
            Self::Plan(id) => dir.is_some_and(|d| d.item.mission.as_deref() == Some(*id)),
        }
    }
}

/// The item whose directory `path`, from the root, is in.
fn item_in(path: &str) -> Option<&str> {
    let id = path.strip_prefix(".atelier/items/")?.split('/').next()?;
    (!id.is_empty()).then_some(id)
}

/// Names each other item that the branch of what `dropping` ends, here or
/// on the remote as fetched, adds or changes, since that branch will not
/// merge: an item the base lacks, a change to the record of one it holds,
/// and a finding settled in one's review. The branch's checkout counts
/// with what it has not committed. One on both refs is named from the copy
/// the reader reads: the remote's where it is strictly ahead, else the
/// local one.
fn left_behind(repo: &mut Repo, dropping: Dropping) -> Result<String> {
    let (root, base_tip) = (repo.root.clone(), repo.base_tip.clone());
    let branch = repo.branch_of(dropping.id());
    let mut tips = Vec::new();
    if let Some(tip) = crate::git::branch_tip(&root, &branch)? {
        tips.push((branch.clone(), tip));
    }
    if let Some(remote) = repo.remote() {
        if let Some(tip) = atelier_core::git::remote_tip(&root, remote, &branch)? {
            let ahead = match tips.first() {
                Some((_, local)) => *local != tip && crate::git::is_ancestor(&root, local, &tip)?,
                None => false,
            };
            let at = if ahead { 0 } else { tips.len() };
            tips.insert(at, (format!("{remote}/{branch}"), tip));
        }
    }
    // An item whose base copy does not read is taken as held.
    let held = |repo: &mut Repo, other: &str| !matches!(repo.item_at(&base_tip, other), Ok(None));
    let mut found: BTreeMap<String, output::LeftBehind> = BTreeMap::new();
    for (name, tip) in &tips {
        let fork = atelier_core::git::run(&root, &["merge-base", &base_tip, tip])?;
        let mut paths: BTreeMap<String, Vec<String>> = BTreeMap::new();
        for path in atelier_core::git::changed_records(&root, &base_tip, tip)? {
            if let Some(other) = item_in(&path) {
                let other = other.to_string();
                paths.entry(other).or_default().push(path);
            }
        }
        for (other, paths) in paths {
            if found.contains_key(&other) {
                continue;
            }
            // One that does not read is still named.
            let (title, dir) = match repo.item_at(tip, &other) {
                Ok(None) => continue,
                Ok(Some(dir)) => (dir.item.title.clone(), Some(dir)),
                Err(_) => ("its record does not read".to_string(), None),
            };
            if dropping.owns(&other, dir.as_ref()) {
                continue;
            }
            let changed = held(repo, &other).then(|| output::Changed {
                fork: short(&root, &fork),
                what: changes(&other, &paths),
            });
            let left = output::LeftBehind {
                id: other.clone(),
                title,
                on: name.clone(),
                commit_first: None,
                changed,
            };
            found.insert(other, left);
        }
    }
    // `new`, `set`, `drop` and `new --from` commit nothing, so the
    // branch's checkout can hold one more change, or a newer one.
    if let Some(at) = crate::git::checkout_of(&root, &branch)?.filter(|at| at.exists()) {
        let mut paths: BTreeMap<String, Vec<String>> = BTreeMap::new();
        for path in atelier_core::repo::planning(&at)? {
            if let Some(other) = item_in(&path) {
                let other = other.to_string();
                paths.entry(other).or_default().push(path);
            }
        }
        let store = atelier_core::records::Store::new(at.join(".atelier"));
        let fork = atelier_core::git::run(&at, &["merge-base", &base_tip, "HEAD"])?;
        for (other, paths) in paths {
            if !at.join(item_path(&other)).exists() {
                continue;
            }
            let (title, dir) = match store.item(&other) {
                Ok(dir) => (dir.item.title.clone(), Some(dir)),
                Err(_) => ("its record does not read".to_string(), None),
            };
            if dropping.owns(&other, dir.as_ref()) {
                continue;
            }
            let held = held(repo, &other);
            let message = match held {
                true => format!("Change {other}"),
                false => filing(&other),
            };
            let commit = output::commit_line(Some(&at), &paths, &message, &[]);
            let mut what = changes(&other, &paths);
            if let Some(Some(changed)) = found.get(&other).map(|left| left.changed.as_ref()) {
                what.extend(changed.what.iter().cloned());
                what.sort();
                what.dedup();
            }
            let left = output::LeftBehind {
                id: other.clone(),
                title,
                on: branch.clone(),
                commit_first: Some(commit),
                changed: held.then(|| output::Changed {
                    fork: short(&root, &fork),
                    what,
                }),
            };
            found.insert(other, left);
        }
    }
    let found: Vec<_> = found.into_values().collect();
    Ok(output::dropped_adds(
        dropping.id(),
        &branch,
        &repo.base,
        &found,
    ))
}

/// What `paths`, in item `id`'s directory, are, as a drop names them.
fn changes(id: &str, paths: &[String]) -> Vec<String> {
    let dir = format!("{}/", item_dir(id));
    let mut what: Vec<String> = (paths.iter())
        .map(|path| {
            let rest = path.strip_prefix(&dir).unwrap_or(path);
            match rest
                .strip_prefix("reviews/")
                .and_then(|r| r.strip_suffix(".md"))
            {
                _ if rest == "item.md" => "its record".to_string(),
                Some(review) => format!("findings settled in review {review}"),
                None => rest.to_string(),
            }
        })
        .collect();
    what.sort();
    what.dedup();
    what
}

/// `commit`, abbreviated as Git abbreviates it here.
fn short(root: &std::path::Path, commit: &str) -> String {
    atelier_core::git::run(root, &["rev-parse", "--short=12", commit])
        .unwrap_or_else(|_| commit.to_string())
}

/// `close`: ends an agreed mission whose items are all done or dropped and
/// whose Result is written, on a backlog branch, or, with its result, an
/// open item that has no branch, on any branch that will merge.
pub fn close(repo: &mut Repo, id: &str, result: Option<&str>) -> Result<Outcome> {
    let mission = is_mission(repo, id);
    let belongs = match mission {
        true => Belongs::Backlog,
        false => Belongs::ItemUpdate,
    };
    if let Some(refused) = misplaced(repo, "close", belongs)? {
        return Ok(refused.into());
    }
    if mission {
        if result.is_some() {
            return Ok(Outcome::Refused(output::close_mission_text(id)));
        }
        if let Some(refused) = not_agreed(repo, "close", id)? {
            return Ok(refused.into());
        }
        let dir = repo.store().mission(id)?;
        let mut items = Vec::new();
        for located in repo.planned()? {
            if let Some(record) = located.record() {
                if record.item.mission.as_deref() == Some(id) {
                    items.push((located.id.clone(), record.item.status));
                }
            }
        }
        let facts = MissionFacts {
            mission: &dir,
            caller: &repo.caller,
            items: &items,
            review: None,
        };
        if let Some(refused) = repo.skip.mission_gate(Action::CloseMission, id, &facts)? {
            return Ok(refused.into());
        }
        let mut mission = dir.mission;
        mission.status = MissionStatus::Done;
        let said = output::closed(id, "mission");
        let message = format!("Close {id}");
        return Ok(save(repo, "close", Vec::new(), vec![mission], &said, &message)?.into());
    }
    validate_id(id).map_err(|message| anyhow!(message))?;
    let Some(result) = result.map(str::trim).filter(|r| !r.is_empty()) else {
        return Ok(Outcome::Refused(output::no_result(id)));
    };
    let located = repo.locate_planned(id)?;
    let Some(record) = located.record() else {
        return Ok(Outcome::Refused(output::unknown_refused("close", id)));
    };
    let facts = planned_facts(repo, &located, record);
    if let Err(refusal) = check(Action::Close, &facts) {
        // An item with a branch ends by its merge, or by `drop`.
        let text: Refused =
            match facts.branch && !matches!(record.item.status, Status::Done | Status::Dropped) {
                true => output::close_started(id).into(),
                false => refused_action(Action::Close, &refusal, &facts)?,
            };
        if let Some(refused) = repo.skip.gated(Action::Close, &facts, text) {
            return Ok(refused.into());
        }
    }
    let mut item = record.item.clone();
    item.status = Status::Done;
    item.body = put_first(&item.body, "Report", result);
    let said = output::closed(id, "item");
    let message = format!("Close {id}");
    Ok(save(repo, "close", vec![item], Vec::new(), &said, &message)?.into())
}

/// `command` on mission `id` refused while it is proposed, not agreed: it
/// runs once the mission's plan has merged. A rule.
pub fn not_agreed(repo: &mut Repo, command: &str, id: &str) -> Result<Option<Refused>> {
    if agreed(repo, id)? {
        return Ok(None);
    }
    let text = output::mission_proposed(command, id, &repo.base);
    Ok(repo.skip.refuse([output::rule_agreed(command, id)], text))
}

/// How `new --from` or `drop` settles a deferred finding.
enum Settle<'a> {
    /// Into a new open item with this ID and title, in this mission if
    /// any.
    Take {
        id: String,
        title: &'a str,
        into: Option<String>,
    },
    /// With this reason.
    Drop(&'a str),
}

/// Settles the deferred finding `name`, `<item>/<finding>`, in this
/// checkout: writes its `Taken:` or `Dropped by` line, and for `Take` the
/// new item, both or neither.
fn settle(repo: &mut Repo, command: &str, name: &str, how: Settle) -> Result<Outcome> {
    let parsed = name.split_once('/').and_then(|(id, finding)| {
        validate_id(id).ok()?;
        Some((id, finding.parse::<FindingName>().ok()?))
    });
    let Some((id, finding)) = parsed else {
        return Ok(Outcome::Refused(output::not_a_finding(command, name)));
    };
    let located = repo.locate_planned(id)?;
    let Some(record) = located.record() else {
        let none = Refusal::Unmet(vec![atelier_core::actions::Condition::NoFinding(finding)]);
        return Ok(Outcome::Refused(output::settle_refused(
            command,
            name,
            id,
            &[none],
        )));
    };
    let facts = planned_facts(repo, &located, record);
    let all = settle_refusals(&facts, &finding)?;
    if !all.is_empty() {
        let text = output::settle_refused(command, name, id, &all);
        if let Some(refused) = repo.skip.gate(Action::Settle, id, &all, text) {
            return Ok(refused.into());
        }
    }
    let found = (record.findings()?.into_iter())
        .find(|f| f.name == finding)
        .expect("a finding to settle exists");
    let mut review = (record.reviews.iter())
        .find(|r| r.name == finding.review)
        .expect("a finding is in one of its item's reviews")
        .clone();
    let by = repo.caller.clone();
    let (items, settlement, said, message) = match how {
        Settle::Drop(reason) => {
            let settlement = Settlement::Dropped {
                by,
                reason: reason.to_string(),
            };
            let said = output::finding_dropped(name, reason);
            (Vec::new(), settlement, said, format!("Drop finding {name}"))
        }
        Settle::Take {
            id: new,
            title,
            into,
        } => {
            let mut item = open_item(&new, title, into);
            item.body = taken_body(name, &review, &found);
            let said = output::finding_taken(name, &new);
            let message = format!("Take finding {name} into {new}");
            let settlement = Settlement::Taken { item: new, by };
            (vec![item], settlement, said, message)
        }
    };
    assert!(review.settle(finding.number, &settlement));
    let command = format!("{command} {name}");
    let saved = save_with(
        repo,
        &command,
        items,
        Vec::new(),
        vec![review],
        &said,
        &message,
        None,
    )?;
    Ok(saved.into())
}

/// The body of an item taken from finding `name`: its Goal names the
/// finding and its review file and quotes the finding as written.
fn taken_body(name: &str, review: &ReviewFile, finding: &Finding) -> String {
    let number = finding.name.number;
    let text = review.finding_text(number).unwrap_or_default().trim_end();
    let heading = format!("Finding {number}: {}\n{text}", finding.title);
    let quoted: String = (heading.lines())
        .map(|line| match line.is_empty() {
            true => ">\n".to_string(),
            false => format!("> {line}\n"),
        })
        .collect();
    let id = name.split('/').next().unwrap_or_default();
    let from = format!(
        "Taken from deferred finding {name}, in {}/reviews/{}.md:",
        item_dir(id),
        review.name
    );
    ITEM_BODY.replacen("## Goal\n", &format!("## Goal\n\n{from}\n\n{quoted}"), 1)
}
