//! The repository an action runs in, and how it finds items: on the base
//! branch's tip, and on the branch named for each, local or the forge's
//! remote-tracking one.

use crate::actions::{
    approval, mission_of, requirements, Checkout, Condition, Facts, Unfixed, STARTED,
};
use crate::conditional::{self, Answer, Term};
use crate::model::{
    Config, FindingName, MissionStatus, Named, ReviewName, Status, Thread, Verdict,
};
use crate::records::{
    allocate_id, parse_config, CommitReader, ItemDir, MissionDir, ReviewFile, Store,
};
use crate::view::Record;
use crate::{git, say, Branch, Located, Skip};
use anyhow::{bail, Context, Result};
use std::collections::{BTreeMap, BTreeSet, HashMap};
use std::path::{Path, PathBuf};

/// A branch the convention names, as this clone has it: the local branch,
/// the forge's remote-tracking branch, or both.
struct Pair {
    /// Its name, as `git branch` gives it.
    name: String,
    /// What the convention names it for; a branch it does not name is
    /// kept only for the record whose own branch name it has.
    named: Option<Named>,
    local: Option<git::Ref>,
    remote: Option<git::Ref>,
}

/// A branch the convention names, as [`Repo::walked`] lists it.
pub struct Walked {
    /// The item or mission it is named for; `None` for a backlog branch.
    pub record: Option<String>,
    /// The tip `show` reads: the local or the remote-tracking branch,
    /// whichever contains the other, else the local one.
    pub tip: String,
    /// Whether `tip` is in the base's history.
    pub merged: bool,
    /// Each of its tips, local and remote-tracking.
    pub tips: Vec<String>,
}

/// The tip of a [`Pair`] that is read.
struct Tip {
    tip: String,
    remote: bool,
    merged: bool,
    diverged: bool,
}

/// Every named branch of this clone, by name: one listing of the refs.
struct Refs {
    pairs: BTreeMap<String, Pair>,
    /// The forge's remote, which a remote-tracking branch is shown under.
    remote: Option<String>,
}

/// The kind of record, read the same way at a commit or in the checkout.
trait Stored: Record + Sized {
    const DIR: &'static str;
    fn at(reader: &mut CommitReader, commit: &str, id: &str) -> Result<Option<Self>>;
    fn in_checkout(repo: &Repo, id: &str) -> Result<Option<Self>>;
    /// The record as the base's copy `self` is read.
    fn on_base(self) -> Self {
        self
    }
}

/// The base's tip as the commands read it. Where a forge is configured the
/// forge makes every merge, so its remote-tracking base, as last fetched,
/// is read: after a merge by the forge that could not move the local base,
/// whether that base was behind or had diverged, the merge counts. Only a
/// local base strictly ahead of it, or with no forge, is read instead; its
/// own commits no merge made are not lost.
pub fn base_tip(root: &Path, config: &Config) -> Result<String> {
    let base = &config.base_branch;
    let local = git::branch_tip(root, base)?.with_context(|| {
        format!("the base branch {base} named in .atelier/config.toml does not exist")
    })?;
    let Some(forge) = &config.forge else {
        return Ok(local);
    };
    match git::remote_tip(root, &forge.remote, base)? {
        Some(tracking) if tracking != local && !git::is_ancestor(root, &tracking, &local)? => {
            Ok(tracking)
        }
        _ => Ok(local),
    }
}

/// An item's copy on the base as it is read: one in a started status
/// reached the base only in the merge of its own branch, so it is done
/// (docs/design.md, How `done` is recorded).
pub fn on_base(mut dir: ItemDir) -> ItemDir {
    if STARTED.contains(&dir.item.status) {
        dir.item.status = Status::Done;
    }
    dir
}

impl Stored for ItemDir {
    const DIR: &'static str = ".atelier/items/";
    fn at(reader: &mut CommitReader, commit: &str, id: &str) -> Result<Option<Self>> {
        Ok(reader.item(commit, id)?)
    }
    fn in_checkout(repo: &Repo, id: &str) -> Result<Option<Self>> {
        repo.checkout_item(id)
    }
    fn on_base(self) -> Self {
        on_base(self)
    }
}

impl Stored for MissionDir {
    const DIR: &'static str = ".atelier/missions/";
    fn at(reader: &mut CommitReader, commit: &str, id: &str) -> Result<Option<Self>> {
        Ok(reader.mission(commit, id)?)
    }
    fn in_checkout(repo: &Repo, id: &str) -> Result<Option<Self>> {
        if !repo.root.join(mission_path(id)).exists() {
            return Ok(None);
        }
        Ok(Some(repo.store().mission(id)?))
    }
}

/// An unmerged named branch other than a record's own that touches it.
struct Touching {
    /// The branch's name.
    branch: String,
    tip: Tip,
    /// The records it changes, by whether each is an item and its ID.
    ids: BTreeSet<(bool, String)>,
}

/// What an item's start depends on, as [`Repo::links`] finds it.
pub struct Links {
    pub blockers: Vec<(String, Option<Status>)>,
    pub mission: Option<(String, Option<MissionStatus>)>,
    /// The mission's lead, who decides the item's questions when it may.
    pub lead: Option<Thread>,
}

/// A repository opened for one invocation, by its caller.
pub struct Repo<'s> {
    pub root: PathBuf,
    /// The directory it was opened from, which may be under `root`.
    pub dir: PathBuf,
    pub base: String,
    pub base_tip: String,
    /// The prefix of every ID, from the checkout's config.
    pub slug: String,
    /// The branch checked out, if any.
    pub branch: Option<String>,
    /// Who acts, as the records name them.
    pub caller: Thread,
    /// The invocation's skip, which its refusals and its commit go through.
    pub skip: &'s Skip,
    /// The checkout's config, which names its branches.
    pub config: Config,
    reader: CommitReader,
    /// Opened with [`Repo::open_committed`]: no record is read from the
    /// checkout's files.
    pub(crate) committed: bool,
    /// The record paths each branch tip changes since it forked from the
    /// base's tip, by tip: two commits' diff never changes.
    changed: std::cell::RefCell<HashMap<String, Vec<String>>>,
}

impl<'s> Repo<'s> {
    /// The repository of the checkout `dir` is in, for `caller`, whose
    /// identity the records are given; `skip` is the invocation's. A caller
    /// the records could not name and read back is refused.
    pub fn open(dir: &Path, caller: Thread, skip: &'s Skip) -> Result<Repo<'s>> {
        Repo::opened(dir, caller, skip, false)
    }

    /// The repository of the checkout `dir` is in, opened for reading from
    /// commits only, as the Desk reads it: its `config.toml` as the commit
    /// `HEAD` names holds it, and each item's record on its branch from the
    /// branch's tip even when that branch is checked out here, so nothing
    /// the checkout has not committed is read. [`Repo::everything`],
    /// [`Repo::locate`], [`Repo::current`], [`Repo::missions`] and
    /// [`Repo::links`] read commits only. Planning's and the actions' methods,
    /// which read and write the checkout (`store`, `checkout_item`,
    /// `locate_planned`, `planned`, `new_id`, `uncommitted`), are not for a
    /// repository opened this way.
    pub fn open_committed(dir: &Path, caller: Thread, skip: &'s Skip) -> Result<Repo<'s>> {
        Repo::opened(dir, caller, skip, true)
    }

    fn opened(dir: &Path, caller: Thread, skip: &'s Skip, committed: bool) -> Result<Repo<'s>> {
        if !readable(&caller) {
            bail!("the caller's identity `{caller}` cannot be written into a record and read back as it is: it needs to be one line with no `: ` in it");
        }
        let root = git::root(dir)?;
        // Said plainly, so a thread outside Atelier sets it aside rather
        // than taking a missing file for a broken one.
        if !committed && !root.join(".atelier").exists() {
            bail!(
                "this is not an Atelier repository: {} has no .atelier/ directory",
                root.display()
            );
        }
        let mut reader = CommitReader::new(&root);
        let config = match committed {
            false => Store::new(root.join(".atelier"))
                .config()
                .map_err(Into::into),
            true => head_config(&root, &mut reader),
        }
        .context("cannot read this repository's Atelier config")?;
        let base_tip = base_tip(&root, &config)?;
        Ok(Repo {
            branch: git::current_branch(&root)?,
            reader,
            caller,
            skip,
            base: config.base_branch.clone(),
            slug: config.slug.clone(),
            config,
            base_tip,
            root,
            dir: dir.to_path_buf(),
            committed,
            changed: Default::default(),
        })
    }

    /// Reads the base's tip again, as after a fetch of it: what is read
    /// from then on is judged by that tip.
    pub fn reread_base(&mut self) -> Result<()> {
        self.base_tip = base_tip(&self.root, &self.config)?;
        self.changed.get_mut().clear();
        Ok(())
    }

    /// The root when the directory it was opened from is not the root, so
    /// that a printed Git command naming paths from the root needs `git -C
    /// <root>`.
    pub fn git_at(&self) -> Option<&Path> {
        let dir = std::fs::canonicalize(&self.dir).ok();
        (dir.is_none() || dir != std::fs::canonicalize(&self.root).ok()).then_some(&self.root)
    }

    /// The reader of the repository's commits, whose one `git cat-file`
    /// process every read shares.
    pub(crate) fn reader(&mut self) -> &mut CommitReader {
        &mut self.reader
    }

    pub fn store(&self) -> Store {
        Store::new(self.root.join(".atelier"))
    }

    /// The item `id`: its record at the base's tip, and its branch, as the
    /// actions find it. A copy on any other branch is not read: an item a
    /// branch adds is not on the base until that branch merges.
    pub fn locate(&mut self, id: &str) -> Result<Located> {
        let refs = self.refs()?;
        let base = self.reader.item(&self.base_tip, id)?.map(on_base);
        self.located(&refs, id, base, Vec::new())
    }

    /// The item `id` wherever it is: [`Repo::locate`], and its copies on
    /// the other unmerged named branches, as `show` reads it.
    pub fn find(&mut self, id: &str) -> Result<Located> {
        let refs = self.refs()?;
        let touching = self.touching(&refs)?;
        let base = self.reader.item(&self.base_tip, id)?.map(on_base);
        let elsewhere = self.elsewhere(&touching, id)?;
        self.located(&refs, id, base, elsewhere)
    }

    /// The item `id` as a planning command finds it: its record in this
    /// checkout, where planning is written before it is committed, and its
    /// branch.
    pub fn locate_planned(&mut self, id: &str) -> Result<Located> {
        let refs = self.refs()?;
        // A started copy came with the merge of its branch, unless this is
        // that branch, not merged yet.
        let own = self.on_unmerged_branch_of(id)?;
        let base = (self.checkout_item(id)?).map(|dir| if own { dir } else { on_base(dir) });
        self.located(&refs, id, base, Vec::new())
    }

    /// Whether this checkout is on the branch named for `id` and that
    /// branch is not merged into the base, so a started copy of its record
    /// here is the branch's, not one the merge brought.
    pub fn on_unmerged_branch_of(&self, id: &str) -> Result<bool> {
        if self.named() != Some(Named::Record(id.to_string())) {
            return Ok(false);
        }
        let head = git::head(&self.root)?;
        Ok(!git::is_ancestor(&self.root, &head, &self.base_tip)?)
    }

    /// The branch named for the item or mission `id`.
    pub fn branch_of(&self, id: &str) -> String {
        self.config.record_branch(id)
    }

    /// The remote `start`, `submit` and `merge` push to: the forge's.
    pub fn remote(&self) -> Option<&str> {
        self.config
            .forge
            .as_ref()
            .map(|forge| forge.remote.as_str())
    }

    /// Every branch the convention names, local and the forge's
    /// remote-tracking ones, with whether each is merged into the base.
    fn refs(&self) -> Result<Refs> {
        let remote = self.remote().map(str::to_string);
        let listed = git::refs(&self.root, remote.as_deref(), &self.base_tip)?;
        let tracking = remote
            .as_ref()
            .map(|remote| format!("refs/remotes/{remote}/"));
        let mut pairs: BTreeMap<String, Pair> = BTreeMap::new();
        for listed in listed {
            let (name, remote) = match listed.name.strip_prefix("refs/heads/") {
                Some(name) => (name.to_string(), false),
                None => match tracking
                    .as_deref()
                    .and_then(|t| listed.name.strip_prefix(t))
                {
                    Some(name) => (name.to_string(), true),
                    None => continue,
                },
            };
            if name == self.base {
                continue;
            }
            let named = self.config.named(&name);
            if named.is_none() && !remote {
                // Kept for a lookup by name: a record's own branch.
            } else if named.is_none() {
                continue;
            }
            let pair = pairs.entry(name.clone()).or_insert(Pair {
                name,
                named,
                local: None,
                remote: None,
            });
            match remote {
                true => pair.remote = Some(listed),
                false => pair.local = Some(listed),
            }
        }
        Ok(Refs { pairs, remote })
    }

    /// Every branch the convention names, local and the forge's
    /// remote-tracking ones, record and backlog branches alike, as `log`
    /// walks them, in order of name.
    pub fn walked(&self) -> Result<Vec<Walked>> {
        let refs = self.refs()?;
        let mut walked = Vec::new();
        for pair in refs.pairs.values() {
            let Some(named) = &pair.named else {
                continue;
            };
            let mut tips: Vec<String> = (pair.local.iter().chain(&pair.remote))
                .map(|found| found.tip.clone())
                .collect();
            tips.dedup();
            let read = self.tip(pair)?;
            walked.push(Walked {
                record: match named {
                    Named::Record(id) => Some(id.clone()),
                    Named::Backlog(_) => None,
                },
                tip: read.tip,
                merged: read.merged,
                tips,
            });
        }
        Ok(walked)
    }

    /// The tip of `pair` that is read: the one that contains the other, or
    /// where they have diverged, the local one.
    fn tip(&self, pair: &Pair) -> Result<Tip> {
        let tip = |found: &git::Ref, remote: bool, diverged: bool| Tip {
            tip: found.tip.clone(),
            remote,
            merged: found.merged,
            diverged,
        };
        Ok(match (&pair.local, &pair.remote) {
            (Some(local), None) => tip(local, false, false),
            (None, Some(remote)) => tip(remote, true, false),
            (Some(local), Some(remote)) if local.tip == remote.tip => tip(local, false, false),
            (Some(local), Some(remote)) => {
                if git::is_ancestor(&self.root, &local.tip, &remote.tip)? {
                    // The remote is ahead, as after a fetch of another
                    // clone's take-over or drop.
                    tip(remote, true, false)
                } else if git::is_ancestor(&self.root, &remote.tip, &local.tip)? {
                    tip(local, false, false)
                } else {
                    tip(local, false, true)
                }
            }
            (None, None) => unreachable!("a listed branch has a ref"),
        })
    }

    /// `record`'s copy at `tip` of the branch `name`: from the checkout's
    /// files where it is the local branch checked out here.
    fn read<R: Stored>(&mut self, name: &str, tip: &Tip, id: &str) -> Result<Option<R>> {
        let here = !self.committed && !tip.remote && self.branch.as_deref() == Some(name);
        match here {
            true => R::in_checkout(self, id),
            false => R::at(&mut self.reader, &tip.tip, id),
        }
    }

    /// `id`, found as a record of kind `R`, from its base copy `base`, the
    /// branch named for it among `refs`, and its copies `elsewhere`.
    fn located<R: Stored>(
        &mut self,
        refs: &Refs,
        id: &str,
        base: Option<R>,
        elsewhere: Vec<Branch<R>>,
    ) -> Result<Located<R>> {
        // A final status on the base wins, so the branch's record is not
        // read, and one that does not parse cannot hide it.
        let terminal = base.as_ref().is_some_and(R::finished);
        let name = self.branch_of(id);
        let branch = match refs.pairs.get(&name) {
            None => None,
            Some(pair) => {
                let mut tip = self.tip(pair)?;
                if tip.diverged && !terminal {
                    // Diverged: a drop on either wins, else the local tip.
                    let remote = pair.remote.as_ref().expect("diverged from a remote");
                    let at = |repo: &mut Self, tip: &str| -> Result<bool> {
                        Ok(R::at(&mut repo.reader, tip, id)?.is_some_and(|r| r.is_dropped()))
                    };
                    if at(self, &remote.tip)? && !at(self, &tip.tip)? {
                        tip = Tip {
                            tip: remote.tip.clone(),
                            remote: true,
                            merged: remote.merged,
                            diverged: true,
                        };
                    }
                }
                let record = match terminal {
                    true => None,
                    false => self.read(&name, &tip, id)?,
                };
                Some(Branch {
                    name: shown(refs, &name, tip.remote),
                    merged: tip.merged,
                    tip: tip.tip,
                    remote: tip.remote,
                    diverged: tip.diverged,
                    record,
                })
            }
        };
        Ok(Located {
            id: id.to_string(),
            base,
            branch,
            elsewhere,
        })
    }

    /// The unmerged named branches, each with the records it changes since
    /// it forked from the base, by kind and ID, less its own: one `git
    /// diff` for each, and none for a branch that changes no record.
    fn touching(&self, refs: &Refs) -> Result<Vec<Touching>> {
        let mut found = Vec::new();
        for pair in refs.pairs.values() {
            let Some(named) = &pair.named else {
                continue;
            };
            // On the branch checked out here its files count, committed or
            // not, so a record `new` just wrote is found before any commit.
            let here = !self.committed && self.branch.as_deref() == Some(pair.name.as_str());
            let (tip, paths) = match (here, &pair.local) {
                (true, Some(local)) => {
                    let tip = Tip {
                        tip: local.tip.clone(),
                        remote: false,
                        merged: local.merged,
                        diverged: false,
                    };
                    let fork = git::run(&self.root, &["merge-base", &self.base_tip, &local.tip])?;
                    let dirs = [".atelier/items", ".atelier/missions"];
                    (tip, git::changed_since(&self.root, &fork, &dirs)?)
                }
                _ => {
                    let tip = self.tip(pair)?;
                    if tip.merged {
                        continue;
                    }
                    let cached = self.changed.borrow().get(&tip.tip).cloned();
                    let paths = match cached {
                        Some(paths) => paths,
                        None => {
                            let paths = git::changed_records(&self.root, &self.base_tip, &tip.tip)?;
                            let mut changed = self.changed.borrow_mut();
                            changed.entry(tip.tip.clone()).or_insert(paths).clone()
                        }
                    };
                    (tip, paths)
                }
            };
            let own = match named {
                Named::Record(id) => Some(id.as_str()),
                Named::Backlog(_) => None,
            };
            let mut ids = BTreeSet::new();
            for path in paths {
                let kinds = [(true, ItemDir::DIR), (false, MissionDir::DIR)];
                for (item, dir) in kinds {
                    let id = path
                        .strip_prefix(dir)
                        .and_then(|rest| rest.split('/').next());
                    if let Some(id) = id.filter(|id| Some(*id) != own) {
                        ids.insert((item, id.to_string()));
                    }
                }
            }
            if !ids.is_empty() {
                let branch = pair.name.clone();
                found.push(Touching { branch, tip, ids });
            }
        }
        Ok(found)
    }

    /// The copies of `id` on the branches of `touching` that change it.
    fn elsewhere<R: Stored>(&mut self, touching: &[Touching], id: &str) -> Result<Vec<Branch<R>>> {
        let item = R::DIR == ItemDir::DIR;
        let mut found = Vec::new();
        for on in touching {
            if !on.ids.contains(&(item, id.to_string())) {
                continue;
            }
            let record = self.read(&on.branch, &on.tip, id)?;
            found.push(Branch {
                name: shown_on(self.remote(), &on.branch, on.tip.remote),
                merged: false,
                tip: on.tip.tip.clone(),
                remote: on.tip.remote,
                diverged: on.tip.diverged,
                record,
            });
        }
        Ok(found)
    }

    /// Every record of kind `R` on the base, on a branch named for one, and
    /// on an unmerged named branch that adds one.
    fn all<R: Stored>(&mut self, base_ids: Vec<String>) -> Result<Vec<Located<R>>> {
        let refs = self.refs()?;
        let touching = self.touching(&refs)?;
        let item = R::DIR == ItemDir::DIR;
        let mut ids: BTreeSet<String> = base_ids.into_iter().collect();
        ids.extend(refs.pairs.values().filter_map(|pair| match &pair.named {
            Some(Named::Record(id)) => Some(id.clone()),
            _ => None,
        }));
        for touched in &touching {
            let of_kind = touched.ids.iter().filter(|(kind, _)| *kind == item);
            ids.extend(of_kind.map(|(_, id)| id.clone()));
        }
        let mut found = Vec::new();
        for id in ids {
            let base = R::at(&mut self.reader, &self.base_tip, &id)?.map(R::on_base);
            let elsewhere = self.elsewhere(&touching, &id)?;
            let located = self.located(&refs, &id, base, elsewhere)?;
            // A branch named for an ID is an item's or a mission's: keep
            // only the kind it holds.
            if item || located.base.is_some() || located.record().is_some() {
                found.push(located);
            }
        }
        Ok(found)
    }

    /// What the convention names the checked-out branch for, if anything.
    pub fn named(&self) -> Option<Named> {
        let branch = self.branch.as_deref()?;
        (branch != self.base)
            .then(|| self.config.named(branch))
            .flatten()
    }

    /// The item of the checked-out branch, when it is named for an item.
    pub fn current(&mut self) -> Result<Option<Located>> {
        let Some(Named::Record(id)) = self.named() else {
            return Ok(None);
        };
        let located = self.locate(&id)?;
        Ok(located.record().is_some().then_some(located))
    }

    /// The IDs that branches are named for, local and the forge's
    /// remote-tracking ones.
    fn branch_ids(&self) -> Result<BTreeSet<String>> {
        let refs = self.refs()?;
        Ok(refs
            .pairs
            .into_values()
            .filter_map(|pair| match pair.named {
                Some(Named::Record(id)) => Some(id),
                _ => None,
            })
            .collect())
    }

    /// Every item on the base, on a branch named for one, and on an
    /// unmerged named branch that adds or changes one.
    pub fn everything(&mut self) -> Result<Vec<Located>> {
        let ids = self.reader.item_ids(&self.base_tip)?;
        self.all(ids)
    }

    /// Every item in this checkout and on a branch named for one, as a
    /// planning command finds them (see [`Repo::locate_planned`]).
    pub fn planned(&mut self) -> Result<Vec<Located>> {
        let mut ids: BTreeSet<String> = self.store().ids("items")?.into_iter().collect();
        ids.extend(self.branch_ids()?);
        ids.iter().map(|id| self.locate_planned(id)).collect()
    }

    /// Whether the commit `tip` is in the history of the base, local or as
    /// the forge's remote-tracking branch has it.
    pub fn merged_anywhere(&self, tip: &str) -> Result<bool> {
        if git::is_ancestor(&self.root, tip, &self.base_tip)? {
            return Ok(true);
        }
        let remote = match self.remote() {
            Some(remote) => git::remote_tip(&self.root, remote, &self.base)?,
            None => None,
        };
        match remote {
            Some(remote) => git::is_ancestor(&self.root, tip, &remote),
            None => Ok(false),
        }
    }

    /// Every mission as [`Repo::all_missions`] finds them, each as its
    /// record that counts.
    pub fn missions(&mut self) -> Result<Vec<MissionDir>> {
        let located = self.all_missions()?;
        let mut missions: Vec<MissionDir> = located
            .iter()
            .filter_map(|located| located.record().cloned())
            .collect();
        self.published_stops(&located, &mut missions)?;
        Ok(missions)
    }

    /// Marks dropped each of `missions`, read from `located`, that is on
    /// the base and that the forge's base, as this clone last fetched it,
    /// holds dropped: a stop is published once it is on the forge's base,
    /// as `links` reads it for `start` and `merge`.
    pub fn published_stops(
        &mut self,
        located: &[Located<MissionDir>],
        missions: &mut [MissionDir],
    ) -> Result<()> {
        let Some(tip) = self.forge_base()? else {
            return Ok(());
        };
        let dropped = crate::model::MissionStatus::Dropped;
        for dir in missions {
            let on_base = located
                .iter()
                .any(|l| l.id == dir.mission.id && l.base.is_some());
            if dir.mission.status != dropped && on_base {
                let forge = self.reader.mission(&tip, &dir.mission.id)?;
                if forge.is_some_and(|f| f.mission.status == dropped) {
                    dir.mission.status = dropped;
                }
            }
        }
        Ok(())
    }

    /// Every mission on the base, on its own branch, and on an unmerged
    /// named branch that adds or changes one.
    pub fn all_missions(&mut self) -> Result<Vec<Located<MissionDir>>> {
        let ids = self.reader.mission_ids(&self.base_tip)?;
        self.all(ids)
    }

    /// A mission's effective base and owner-branch copies.
    pub fn locate_mission(&mut self, id: &str) -> Result<Located<MissionDir>> {
        let refs = self.refs()?;
        let base = self.reader.mission(&self.base_tip, id)?;
        self.located(&refs, id, base, Vec::new())
    }

    /// The mission `id` wherever it is, as `show` reads it.
    pub fn find_mission(&mut self, id: &str) -> Result<Located<MissionDir>> {
        let refs = self.refs()?;
        let touching = self.touching(&refs)?;
        let base = self.reader.mission(&self.base_tip, id)?;
        let elsewhere = self.elsewhere(&touching, id)?;
        self.located(&refs, id, base, elsewhere)
    }

    /// A new ID that no item or mission has, in this checkout, at the
    /// base's tip or as a branch, local or the forge's.
    pub fn new_id(&mut self) -> Result<String> {
        let store = self.store();
        let mut taken: BTreeSet<String> = store.ids("items")?.into_iter().collect();
        taken.extend(store.ids("missions")?);
        taken.extend(self.reader.item_ids(&self.base_tip)?);
        taken.extend(self.reader.mission_ids(&self.base_tip)?);
        taken.extend(self.branch_ids()?);
        Ok(allocate_id(&self.slug, |id| taken.contains(id))?)
    }

    /// Each blocker of `item`, with its status, and its mission, with the
    /// mission's status at the base's tip.
    pub fn links(&mut self, item: &ItemDir) -> Result<Links> {
        let blockers = item
            .item
            .blocked_by
            .iter()
            .map(|id| Ok((id.clone(), self.locate(id)?.status())))
            .collect::<Result<_>>()?;
        let (mut mission, lead) = match &item.item.mission {
            None => (None, None),
            Some(id) => {
                let found = self.reader.mission(&self.base_tip, id)?;
                let lead = found.as_ref().and_then(|dir| dir.mission.lead.clone());
                (mission_of(item, found.as_slice()), lead)
            }
        };
        // A stop is published once it is on the base, the forge's or this
        // clone's: a clone that has fetched it refuses the mission's items
        // before its own base has moved.
        if let Some((id, status)) = mission
            .as_mut()
            .filter(|(_, s)| *s != Some(MissionStatus::Dropped))
        {
            if self.dropped_on_forge(id)? {
                *status = Some(MissionStatus::Dropped);
            }
        }
        Ok(Links {
            blockers,
            mission,
            lead,
        })
    }

    /// Whether the forge's base, as this clone last fetched it, holds
    /// mission `id` dropped.
    pub fn dropped_on_forge(&mut self, id: &str) -> Result<bool> {
        let Some(tip) = self.forge_base()? else {
            return Ok(false);
        };
        let found = self.reader.mission(&tip, id)?;
        Ok(found.is_some_and(|dir| dir.mission.status == crate::model::MissionStatus::Dropped))
    }

    /// The forge's base as this clone last fetched it, where it is not
    /// this clone's base.
    fn forge_base(&self) -> Result<Option<String>> {
        let Some(remote) = self.remote() else {
            return Ok(None);
        };
        let tip = git::remote_tip(&self.root, remote, &self.base)?;
        Ok(tip.filter(|tip| *tip != self.base_tip))
    }

    /// The mission `id` as `commit` holds it.
    pub fn mission_at(&mut self, commit: &str, id: &str) -> Result<Option<MissionDir>> {
        Ok(self.reader.mission(commit, id)?)
    }

    /// Every item `commit` holds.
    pub fn items_at(&mut self, commit: &str) -> Result<Vec<ItemDir>> {
        let mut items = Vec::new();
        for id in self.reader.item_ids(commit)? {
            items.extend(self.reader.item(commit, &id)?);
        }
        Ok(items)
    }

    /// The item `id` as `commit` holds it.
    pub fn item_at(&mut self, commit: &str, id: &str) -> Result<Option<ItemDir>> {
        Ok(self.reader.item(commit, id)?)
    }

    /// What `merge` reads from this checkout, on the branch of `record`,
    /// whose HEAD is the commit `head`.
    pub fn checkout(&mut self, record: &ItemDir, head: &str) -> Result<Checkout> {
        // Status may read the working tree. Merge judges requirements at HEAD.
        let requirements = if record.item.status == Status::Approved {
            let id = &record.item.id;
            let committed = self
                .reader
                .item(head, id)?
                .with_context(|| format!("No item {id} at {head}"))?;
            self.approved_requirements(&committed, head)?
        } else {
            Vec::new()
        };
        Ok(Checkout {
            uncommitted: self.uncommitted(&record.item.id)?,
            requirements,
        })
    }

    /// The requirements still to meet at an approved branch tip, `head`,
    /// the item as the commit `at` holds it: the requirements its review
    /// approved, and the conditions of a conditional approval.
    pub fn approved_requirements(&mut self, head: &ItemDir, at: &str) -> Result<Vec<Condition>> {
        let Some(review) = approval(head) else {
            return Ok(Vec::new());
        };
        let mut unmet = self.reviewed_requirements(head, review)?;
        unmet.extend(self.unfixed(head, &review.name, at)?);
        Ok(unmet)
    }

    /// Compare the candidate record, at the head or in the merged tree,
    /// with the requirements the branch's approving review saw.
    pub fn reviewed_requirements(
        &mut self,
        candidate: &ItemDir,
        review: &ReviewFile,
    ) -> Result<Vec<Condition>> {
        let reviewed = self
            .reader
            .item(&review.review.commit, &candidate.item.id)?;
        Ok(requirements(candidate, review, reviewed.as_ref()))
    }

    /// The conditions of `head`'s approval in review `name` not met at
    /// commit `at`. They are the ones the conditional verdict set when its
    /// reviewer committed it, so an edit of the review file since takes
    /// none away; each needs one `fixed in` line naming a commit after
    /// that one and in `at`'s history.
    pub(crate) fn unfixed(
        &mut self,
        head: &ItemDir,
        name: &ReviewName,
        at: &str,
    ) -> Result<Vec<Condition>> {
        let Some((verdict, then)) = self.conditional_verdict(&head.item.id, name, at)? else {
            // A conditional verdict no commit recorded, which `merge`
            // never meets: its fixes cannot be shown to follow it.
            let terms = conditional::terms(head)?;
            return Ok(terms
                .into_iter()
                .filter_map(|term| match term.answer {
                    Answer::Fixed(_) => Some(Condition::Unfixed {
                        finding: term.finding.name.clone(),
                        title: term.finding.title.clone(),
                        why: Unfixed::NoVerdictCommit,
                    }),
                    _ => conditional::unmet(&term),
                })
                .collect());
        };
        let file = (then.reviews.iter())
            .find(|file| file.name == *name)
            .expect("the anchor holds the review");
        let (findings, responses) = (head.findings()?, head.responses());
        let mut unmet = Vec::new();
        for finding in conditional::conditions(&then, file)? {
            let answer = conditional::answer(&finding.name, &findings, &responses);
            let why = match &answer {
                Answer::Fixed(commit) => self.fix_problem(commit, &verdict, at)?,
                _ => None,
            };
            let term = Term { finding, answer };
            unmet.extend(match why {
                Some(why) => Some(Condition::Unfixed {
                    finding: term.finding.name,
                    title: term.finding.title,
                    why,
                }),
                None => conditional::unmet(&term),
            });
        }
        Ok(unmet)
    }

    /// The first commit in `at`'s history that holds review `name` of item
    /// `id` with a conditional verdict, and the item as it holds it: the
    /// commit that recorded the verdict, which each fix must follow.
    fn conditional_verdict(
        &mut self,
        id: &str,
        name: &ReviewName,
        at: &str,
    ) -> Result<Option<(String, ItemDir)>> {
        let path = format!("{}/reviews/{name}.md", item_dir(id));
        for commit in git::touching(&self.root, at, &path, "verdict: conditional")? {
            let Some(then) = self.reader.item(&commit, id)? else {
                continue;
            };
            let set = then.reviews.iter().any(|file| {
                file.name == *name && file.review.verdict == Some(Verdict::Conditional)
            });
            if set {
                return Ok(Some((commit, then)));
            }
        }
        Ok(None)
    }

    /// What is wrong with `commit`, named by a `fixed in` line, as the fix
    /// of a condition that the commit `verdict` set: it must be one commit
    /// of this clone, in `at`'s history, and after `verdict`.
    fn fix_problem(&self, commit: &str, verdict: &str, at: &str) -> Result<Option<Unfixed>> {
        Ok(match self.fix_commit(commit, at)? {
            Ok(resolved) => self.not_after(&resolved, verdict)?,
            Err(why) => Some(why),
        })
    }

    /// Why `commit`, a full hash, is no fix of a condition that the commit
    /// `verdict` set, when it is not after it.
    fn not_after(&self, commit: &str, verdict: &str) -> Result<Option<Unfixed>> {
        let after = commit != verdict && git::is_ancestor(&self.root, verdict, commit)?;
        Ok((!after).then(|| Unfixed::NotAfterVerdict {
            commit: commit.to_string(),
            verdict: verdict.to_string(),
        }))
    }

    /// The full hash of the one commit of this clone that `commit` names,
    /// a hash whole or abbreviated, when it is in `at`'s history; else why
    /// a `fixed in` line cannot name it.
    pub fn fix_commit(&self, commit: &str, at: &str) -> Result<Result<String, Unfixed>> {
        let Some(resolved) = git::resolve_commit(&self.root, commit)? else {
            return Ok(Err(Unfixed::NoCommit(commit.to_string())));
        };
        Ok(match git::is_ancestor(&self.root, &resolved, at)? {
            true => Ok(resolved),
            false => Err(Unfixed::NotOnBranch { commit: resolved }),
        })
    }

    /// [`Repo::fix_commit`] for the fix of `finding` of the item `head`,
    /// as `merge` will judge it at the commit `at`: where `finding` is a
    /// condition of `head`'s conditional approval, the commit is also after
    /// the one that recorded that verdict.
    pub fn fix_of(
        &mut self,
        head: &ItemDir,
        finding: &FindingName,
        commit: &str,
        at: &str,
    ) -> Result<Result<String, Unfixed>> {
        let resolved = match self.fix_commit(commit, at)? {
            Ok(resolved) => resolved,
            Err(why) => return Ok(Err(why)),
        };
        let review = conditional::conditional(head).filter(|file| file.name == finding.review);
        let Some(review) = review else {
            return Ok(Ok(resolved));
        };
        let Some((verdict, _)) = self.conditional_verdict(&head.item.id, &review.name, at)? else {
            return Ok(Err(Unfixed::NoVerdictCommit));
        };
        Ok(match self.not_after(&resolved, &verdict)? {
            Some(why) => Err(why),
            None => Ok(resolved),
        })
    }

    /// What the checkout holds that no commit does and `merge` would leave
    /// behind: changes to tracked files, new files in the item's directory,
    /// such as a review file, and the records of items filed on the branch,
    /// which `new` does not commit.
    pub fn uncommitted(&self, id: &str) -> Result<Vec<String>> {
        let mut paths = git::uncommitted(&self.root)?;
        let own = format!("{}/", item_dir(id));
        let new = git::untracked(&self.root, ItemDir::DIR)?;
        paths.extend(
            new.into_iter()
                .filter(|path| path.starts_with(&own) || item_of_record(path).is_some()),
        );
        Ok(paths)
    }

    /// `config.toml` as the base's tip holds it, which `merge` reads, so a
    /// work branch cannot weaken its own checks.
    pub fn base_config(&mut self) -> Result<Config> {
        let path = ".atelier/config.toml";
        let text = self.reader.text(&self.base_tip, path)?;
        let shown = format!("{}:{path}", self.base);
        Ok(parse_config(Path::new(&shown), &text)?)
    }

    /// The item `id` as this checkout holds it, committed or not.
    pub fn checkout_item(&self, id: &str) -> Result<Option<ItemDir>> {
        let store = self.store();
        if !self.root.join(item_path(id)).exists() {
            return Ok(None);
        }
        Ok(Some(store.item(id)?))
    }
}

/// The ref `name` is read from, as it is shown: the branch's name, or
/// `<remote>/<branch>` for a remote-tracking one.
fn shown(refs: &Refs, name: &str, remote: bool) -> String {
    shown_on(refs.remote.as_deref(), name, remote)
}

fn shown_on(remote: Option<&str>, name: &str, tracking: bool) -> String {
    match (remote, tracking) {
        (Some(remote), true) => format!("{remote}/{name}"),
        _ => name.to_string(),
    }
}

/// `config.toml` as the commit `HEAD` names holds it.
fn head_config(root: &Path, reader: &mut CommitReader) -> Result<Config> {
    let path = ".atelier/config.toml";
    let text = reader.text(&git::head(root)?, path)?;
    Ok(parse_config(Path::new(&format!("HEAD:{path}")), &text)?)
}

/// Whether the records can name `thread` and read it back as it is. Front
/// matter quotes any text, but a record's line ends at a line break, and
/// `Answer by <thread>: <answer>` and `Dropped by <thread>: <reason>` end
/// the name at its first `: `.
fn readable(thread: &Thread) -> bool {
    !thread.0.contains(['\n', '\r']) && !thread.0.contains(": ")
}

/// What `action`s on the item `located`, whose links are `links`, are checked
/// against, for `repo`'s caller.
pub fn facts<'a>(
    repo: &'a Repo,
    located: &'a Located,
    links: &'a Links,
    checkout: Option<&'a Checkout>,
) -> Facts<'a> {
    Facts {
        item: located.record().expect("a located item with a record"),
        branch: located.branch.is_some(),
        blockers: &links.blockers,
        mission: links.mission.clone(),
        lead: links.lead.as_ref(),
        caller: &repo.caller,
        checkout,
        worktree: match repo.named() {
            Some(Named::Record(id)) if id == located.id => Some(&repo.root),
            _ => None,
        },
    }
}

/// Writes each of `files`, a path in the checkout and its text, creating
/// its directory where there is none, and commits `paths`. When the commit
/// fails, each file is put back as it was, or removed with the directories
/// made for it where there was none, so the action can be run again.
pub fn write_and_commit(
    repo: &Repo,
    files: &[(String, String)],
    paths: &[&str],
    message: &str,
) -> Result<()> {
    let mut before = Vec::new();
    let mut made = Vec::new();
    for (path, _) in files {
        let path = repo.root.join(path);
        before.push(match std::fs::read(&path) {
            Ok(text) => Some(text),
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => None,
            Err(error) => return Err(error.into()),
        });
        let missing = path.ancestors().skip(1).take_while(|dir| !dir.exists());
        made.extend(missing.map(Path::to_path_buf));
    }
    made.sort_by_key(|dir| std::cmp::Reverse(dir.components().count()));
    made.dedup();
    let put_back = || {
        for ((path, _), text) in files.iter().zip(&before) {
            let path = repo.root.join(path);
            let _ = match text {
                Some(text) => std::fs::write(path, text),
                None => std::fs::remove_file(path),
            };
        }
        for dir in &made {
            let _ = std::fs::remove_dir(dir);
        }
    };
    let written = files.iter().try_for_each(|(path, text)| {
        let path = repo.root.join(path);
        std::fs::create_dir_all(path.parent().expect("a record is in a directory"))?;
        std::fs::write(path, text)
    });
    if let Err(error) = written {
        put_back();
        return Err(error.into());
    }
    git::commit_paths(&repo.root, paths, message, repo.skip).map_err(|error| {
        put_back();
        error.context(say::not_committed())
    })
}

/// The directories planning is written in.
const PLANNING: [&str; 2] = [".atelier/missions", ".atelier/items"];

/// Whether `path`, from the root, is under a directory planning is
/// written in.
pub fn is_planning(path: &str) -> bool {
    PLANNING
        .iter()
        .any(|dir| path.starts_with(&format!("{dir}/")))
}

/// The record changes the checkout at `root` holds that no commit does:
/// changed and new files under `.atelier/missions/` and `.atelier/items/`.
pub fn planning(root: &Path) -> Result<Vec<String>> {
    let mut paths: Vec<String> = git::uncommitted(root)?
        .into_iter()
        .filter(|path| is_planning(path))
        .collect();
    for dir in PLANNING {
        paths.extend(git::untracked(root, dir)?);
    }
    paths.sort();
    Ok(paths)
}

pub fn item_dir(id: &str) -> String {
    format!(".atelier/items/{id}")
}

pub fn item_path(id: &str) -> String {
    format!(".atelier/items/{id}/item.md")
}

/// The item whose record `path`, from the root, is, if it is one's.
pub fn item_of_record(path: &str) -> Option<&str> {
    path.strip_prefix(ItemDir::DIR)?
        .strip_suffix("/item.md")
        .filter(|id| !id.contains('/'))
}

pub fn mission_dir(id: &str) -> String {
    format!(".atelier/missions/{id}")
}

pub fn mission_path(id: &str) -> String {
    format!(".atelier/missions/{id}/mission.md")
}
