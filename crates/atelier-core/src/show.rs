//! What `show` shows of a mission and of an item, as data, read as
//! `status` reads: the base's record from its last commit, a started
//! item's from its branch.

use crate::actions::{approval, Condition};
use crate::disputed::{disputes, Disputes};
use crate::model::{Finding, FindingName, Status};
use crate::records::{ItemDir, MissionDir};
use crate::repo::{facts, item_dir, Links};
use crate::view::{entries, entry, mark, Entry, Located, ReadFrom};
use crate::work::{in_progress, items_of};
use crate::{git, Repo};
use anyhow::Result;

/// A mission as `show <mission>` shows it.
pub struct MissionView {
    /// The mission's record, with its plan reviews in `reviews`: the copy
    /// that counts, so a proposed mission's reviews are its branch's.
    pub dir: MissionDir,
    /// Its copies, on the base and on branches, and where `dir` was read.
    pub mission: Located<MissionDir>,
    /// Whether it is open with a started item ([`in_progress`]).
    pub in_progress: bool,
    /// Its items, as [`items_of`] orders them, each [`annotate`]d.
    pub items: Vec<Entry>,
    /// Its items' rebuttals and its plan's split rounds.
    pub disputes: Disputes,
    /// The records of each of its items, base and branch, in item ID
    /// order, for what a caller shows beside an entry.
    pub located: Vec<Located>,
}

/// The mission `id` wherever it is, or `None` when no record of it is
/// found.
pub fn mission_view(repo: &mut Repo, id: &str) -> Result<Option<MissionView>> {
    let mission = repo.find_mission(id)?;
    let Some(dir) = mission.record().cloned() else {
        return Ok(None);
    };
    let missions = repo.missions()?;
    let dir = &dir;
    let items = repo.everything()?;
    let entries = entries(&items, &missions, &repo.caller)?;
    let mut of_mission: Vec<Entry> = items_of(id, &entries).into_iter().cloned().collect();
    annotate_all(repo, &mut of_mission, &items)?;
    let disputes = disputes(&items, std::slice::from_ref(dir), Some(id))?;
    let in_progress = in_progress(dir, &entries);
    let dir = dir.clone();
    let of =
        |located: &Located| located.record().and_then(|r| r.item.mission.as_deref()) == Some(id);
    Ok(Some(MissionView {
        in_progress,
        dir,
        items: of_mission,
        disputes,
        located: items.into_iter().filter(of).collect(),
        mission,
    }))
}

/// An item as `show <item>` shows it.
pub struct ItemView {
    /// The item's records; [`ItemView::record`] is the one shown.
    pub located: Located,
    /// Whether the record shown is the base's or its branch's.
    pub read_from: ReadFrom,
    /// What its start depends on.
    pub links: Links,
    /// What `status` shows of it to the caller, [`annotate`]d.
    pub entry: Entry,
    /// The findings of its reviews, with any settlement this checkout
    /// holds uncommitted (see [`item_view`]).
    pub findings: Vec<Finding>,
    /// Its open findings, as its record holds them.
    pub open: Vec<Finding>,
    /// The findings its merge met as conditions of a conditional
    /// approval, each with the commit its Responses name: closed, though
    /// no reviewer looked at the fix.
    pub discharged: Vec<(FindingName, String)>,
    /// The committed branch changes since its approving review, when it has one.
    pub post_approval: Option<crate::PostApproval>,
}

impl ItemView {
    /// The record shown.
    pub fn record(&self) -> &ItemDir {
        self.located.record().expect("an item view has a record")
    }
}

/// The item `id`, or `None` when no record of it is found. A settlement
/// is written in the checkout it is run in, on the base or on an
/// implementer's branch, so for a done item one this checkout holds is
/// shown too, unless the repository was opened with
/// [`Repo::open_committed`]. The item's own branch holds none, merged or
/// not, and its record there is not read, so one that does not parse
/// cannot hide the base's.
pub fn item_view(repo: &mut Repo, id: &str) -> Result<Option<ItemView>> {
    let located = repo.find(id)?;
    let (Some(record), Some(read_from)) = (located.record(), located.read_from()) else {
        return Ok(None);
    };
    let links = repo.links(record)?;
    let mut entry = entry(&facts(repo, &located, &links, None))?;
    mark(&mut entry, &located);
    annotate(repo, &mut entry, &located)?;
    let own_branch = repo.branch.as_deref() == Some(id);
    let mut findings = record.findings()?;
    let settling = record.item.status == Status::Done && !own_branch && !repo.committed;
    if let Some(here) = settling
        .then(|| repo.checkout_item(id))
        .transpose()?
        .flatten()
    {
        for settled in here.findings()?.into_iter().filter(|f| f.is_settled()) {
            if let Some(finding) = findings.iter_mut().find(|f| f.name == settled.name) {
                finding.settlement = settled.settlement;
            }
        }
    }
    let open = record.open_findings()?;
    let discharged = crate::conditional::discharged(record)?;
    let post_approval = match located.source() {
        Some(branch) if own_branch && !repo.committed => repo
            .item_at(&branch.tip, id)?
            .and_then(|dir| crate::post_approval(repo, &dir, Some(&branch.tip))),
        source => crate::post_approval(repo, record, source.map(|branch| branch.tip.as_str())),
    };
    Ok(Some(ItemView {
        post_approval,
        located,
        read_from,
        links,
        entry,
        findings,
        open,
        discharged,
    }))
}

/// Adds to `entry`, which `located` gives, what views show besides the
/// action table, read from the tip its record was read from once it is
/// approved: when it was
/// approved, and what it still needs before `merge` as `merge` judges it,
/// the requirements its review approved and the conditions of a
/// conditional approval with each fix's commit checked. These replace
/// what the record alone said of its conditions.
pub fn annotate(repo: &mut Repo, entry: &mut Entry, located: &Located) -> Result<()> {
    let Some(record) = located.record() else {
        return Ok(());
    };
    let id = &record.item.id;
    let approved = approval(record).filter(|_| record.item.status == Status::Approved);
    let tip = match located.source() {
        Some(branch) => Some(branch.tip.clone()),
        None => git::branch_tip(&repo.root, &repo.branch_of(id))?,
    };
    let (Some(review), Some(tip)) = (approved, tip) else {
        return Ok(());
    };
    let path = format!("{}/reviews/{}.md", item_dir(id), review.name);
    entry.approved = git::approved_at(&repo.root, &tip, &path)?;
    // The checkout's uncommitted record is not what `merge` judges: the
    // tip's is.
    let Some(committed) = repo.item_at(&tip, id)? else {
        return Ok(());
    };
    let checked = match repo.approved_requirements(&committed, &tip) {
        Ok(checked) => checked,
        Err(error) => {
            // The view can still show the approval and its conditions if the
            // clone lacks the reviewed commit needed by the requirements guard.
            let Some(anchor) = approval(&committed) else {
                return Err(error);
            };
            if git::has_commit(&repo.root, &anchor.review.commit)? {
                return Err(error);
            }
            let mut checked = repo.unfixed(&committed, &anchor.name, &tip)?;
            checked.push(Condition::MissingReviewedCommit(
                anchor.review.commit.clone(),
            ));
            checked
        }
    };
    // A lead's hold of a finding that is no condition stays.
    entry.needs.retain(|condition| !condition.is_fix());
    for condition in &checked {
        if !entry.needs.contains(condition) {
            entry.needs.push(condition.clone());
        }
    }
    entry.fixes = checked.into_iter().filter(|c| c.is_condition()).collect();
    Ok(())
}

/// [`annotate`] for each of `entries`, found among `items`.
pub fn annotate_all<'a>(
    repo: &mut Repo,
    entries: impl IntoIterator<Item = &'a mut Entry>,
    items: &[Located],
) -> Result<()> {
    for entry in entries {
        if let Some(located) = items.iter().find(|located| located.id == entry.id) {
            annotate(repo, entry, located)?;
        }
    }
    Ok(())
}
