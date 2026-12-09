//! Which change an item made, read from Git alone, so `show` and `log
//! --component` can say which components it touches with no field on its
//! record (`.atelier/missions/atelier-8sic/decisions.md`, Fork 6).
//!
//! An item's change is taken one of two ways:
//!
//! - **Merged:** the item's Atelier merge, the newest merge on the base's
//!   first-parent line whose `Atelier-Merge:` trailer names it, against its
//!   first parent: what the merge brought to the base. This is the merge
//!   `log` shows as the item's `merge` action. An item merged before that
//!   trailer existed, or closed without a merge, has none.
//! - **Started:** its own branch, not merged, since it forked from the
//!   base's tip (`git diff --no-renames <base tip>...<tip>`), the diff a
//!   review brief reads.
//!
//! Which components those paths touch is [`Touch::touched`]'s answer, not
//! this module's.
//!
//! [`Touch::touched`]: crate::components::Touch::touched

use crate::git;
use crate::view::Located;
use anyhow::{Context, Result};
use std::collections::HashMap;
use std::path::Path;

/// The Atelier merges on a base's first-parent line, by the ID their
/// `Atelier-Merge:` trailer names: each ID's newest.
#[derive(Debug, Clone, Default)]
pub struct Merges(HashMap<String, String>);

impl Merges {
    /// The Atelier merges of `base_tip`'s first-parent line, read in one
    /// `git log`.
    pub fn read(root: &Path, base_tip: &str) -> Result<Merges> {
        let listed = git::listing(
            root,
            &[
                "log",
                "--no-color",
                "--no-show-signature",
                "--first-parent",
                "--merges",
                "--format=%x01%H%x02%(trailers:key=Atelier-Merge,valueonly,separator=%x1f)",
                base_tip,
                "--",
            ],
        )?;
        let mut merges = HashMap::new();
        for entry in listed.split('\x01').skip(1) {
            let (hash, ids) = entry.split_once('\x02').with_context(|| {
                format!("git log printed a merge this tool cannot read: {entry:?}")
            })?;
            // Newest first, so an ID's first merge listed is its newest.
            for id in ids.split('\x1f').map(str::trim).filter(|id| !id.is_empty()) {
                merges
                    .entry(id.to_string())
                    .or_insert_with(|| hash.to_string());
            }
        }
        Ok(Merges(merges))
    }

    /// The merge of `id`, if it has one.
    pub fn get(&self, id: &str) -> Option<&str> {
        self.0.get(id).map(String::as_str)
    }
}

/// Where an item's change is read from.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Work {
    /// Its Atelier merge, a commit on the base's first-parent line.
    Merged(String),
    /// The tip of its own branch, which has not merged.
    Started(String),
}

impl Work {
    /// The change of the item `located`: its merge in `merges` where it
    /// has one, else its own unmerged branch's; `None` where it has
    /// neither, as an item not started.
    pub fn of(located: &Located, merges: &Merges) -> Option<Work> {
        if let Some(merge) = merges.get(&located.id) {
            return Some(Work::Merged(merge.to_string()));
        }
        let branch = located.branch.as_ref().filter(|branch| !branch.merged)?;
        Some(Work::Started(branch.tip.clone()))
    }

    /// The paths it changes: a merge's against its first parent, a
    /// branch's since it forked from `base_tip`. A diff that fails is an
    /// error, never an empty footprint.
    ///
    /// Read by [`git::diff_paths`], as `select` reads a merge's, so a file
    /// name that is not UTF-8 is decoded lossily rather than failing `show`
    /// or `log` on an unrelated path.
    pub fn paths(&self, root: &Path, base_tip: &str) -> Result<Vec<String>> {
        match self {
            Work::Merged(merge) => git::diff_paths(root, &[&format!("{merge}^1"), merge]),
            Work::Started(tip) => git::diff_paths(root, &[&format!("{base_tip}...{tip}")]),
        }
    }

    /// The commit whose own components count besides the base tip's, by
    /// the identity ruling A: a started branch's tip. A merge's are read
    /// against the base tip alone, which holds what it merged.
    pub fn head<'a>(&'a self, base_tip: &'a str) -> &'a str {
        match self {
            Work::Merged(_) => base_tip,
            Work::Started(tip) => tip,
        }
    }
}
