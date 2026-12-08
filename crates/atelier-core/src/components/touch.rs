//! Which components a change touches, as the base defines them: the
//! descriptors at the base's tip hold for every component it has, and a
//! change's own descriptors only for the components it adds, so a branch
//! cannot rewrite the standards it is reviewed against. The review brief
//! and the notice of changes since approval read the same answer here.

use super::{at_commit, is_descriptor, Catalog, Component, DESCRIPTOR};
use crate::git;
use crate::records::{parse_config, CommitReader, Problem, ReadError, CONFIG};
use anyhow::Result;
use std::collections::BTreeSet;
use std::path::Path;

/// The components of a base and of a change made on it: every component
/// the base holds, as it holds it, and those the change adds, as the
/// change holds them.
#[derive(Debug, Clone)]
pub struct Touch {
    /// The commit whose descriptors hold for each component it has.
    pub base: String,
    /// The commit whose descriptors add the components the base lacks.
    pub head: String,
    base_catalog: Option<Catalog>,
    head_catalog: Option<Catalog>,
    /// The directories of the components `head` has and `base` does not.
    added: BTreeSet<String>,
    /// Each commit, `base` or `head`, whose descriptors do not validate,
    /// with their problems: its components are left out.
    pub unreadable: Vec<(String, Vec<Problem>)>,
}

/// A component a change touches, and the commit holding its standards.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Touched {
    pub component: Component,
    /// The change adds it, so its standards are the change's.
    pub added: bool,
    /// The commit its descriptor and review documents are read at: the
    /// base's for a component the base has, else the change's.
    pub revision: String,
}

impl Touch {
    /// The components of `base` and of `head`, a commit made on it, where
    /// `base`'s `.atelier/config.toml` sets `components = true`; `None`
    /// where it does not, as components then mean nothing. Both are
    /// resolved to commits first. Descriptors that do not validate leave
    /// their commit's components out and are named in
    /// [`Touch::unreadable`]; only Git failing is an error.
    pub fn read(root: &Path, base: &str, head: &str) -> Result<Option<Touch>> {
        let base = commit(root, base)?;
        let head = commit(root, head)?;
        let mut reader = CommitReader::new(root);
        let config = match reader.text(&base, CONFIG) {
            Ok(text) => parse_config(Path::new(&format!("{base}:{CONFIG}")), &text)?,
            Err(ReadError::Missing { .. }) => return Ok(None),
            Err(error) => return Err(error.into()),
        };
        if !config.components {
            return Ok(None);
        }
        let mut unreadable = Vec::new();
        let mut read = |commit: &str, reader: &mut CommitReader| -> Result<Option<Catalog>> {
            Ok(match at_commit(root, reader, commit)? {
                Ok(catalog) => Some(catalog),
                Err(problems) => {
                    unreadable.push((commit.to_string(), problems));
                    None
                }
            })
        };
        let base_catalog = read(&base, &mut reader)?;
        let head_catalog = read(&head, &mut reader)?;
        let mut added = BTreeSet::new();
        for component in head_catalog.iter().flat_map(Catalog::components) {
            match reader.bytes(&base, &component.descriptor_path()) {
                Err(ReadError::Missing { .. }) => {
                    added.insert(component.dir.clone());
                }
                Ok(_) | Err(ReadError::NotAFile { .. }) => {}
                Err(error) => return Err(error.into()),
            }
        }
        Ok(Some(Touch {
            base,
            head,
            base_catalog,
            head_catalog,
            added,
            unreadable,
        }))
    }

    /// The components a change of `changed`, paths from the repository's
    /// root, touches, by name and then directory: the base's that
    /// [`Catalog::touched`] finds, read at the base, and the ones the head
    /// adds, read at the head.
    pub fn touched(&self, changed: &[String]) -> Vec<Touched> {
        let ours = |catalog: &Option<Catalog>, added: bool| {
            let found = catalog.iter().flat_map(|catalog| catalog.touched(changed));
            found
                .filter(move |component| self.added.contains(&component.dir) == added)
                .map(move |component| Touched {
                    component: component.clone(),
                    added,
                    revision: if added { &self.head } else { &self.base }.clone(),
                })
                .collect::<Vec<_>>()
        };
        let mut touched = ours(&self.base_catalog, false);
        touched.extend(ours(&self.head_catalog, true));
        touched.sort_by(|a, b| {
            (a.component.name(), &a.component.dir).cmp(&(b.component.name(), &b.component.dir))
        });
        touched
    }

    /// The paths among `changed` that set how changes are reviewed or
    /// checked as the base has them: `.atelier/config.toml`, a descriptor
    /// the base holds, and a review document one of the base's components
    /// names. A descriptor the head adds is not among them: it is new, not
    /// an edit.
    pub fn edited(&self, changed: &[String]) -> Vec<String> {
        let docs: BTreeSet<String> = (self.base_catalog.iter())
            .flat_map(Catalog::components)
            .flat_map(Component::review_docs)
            .collect();
        let added_descriptor = |path: &str| {
            let dir = path[..path.len() - DESCRIPTOR.len()].trim_end_matches('/');
            self.added.contains(dir)
        };
        changed
            .iter()
            .filter(|path| {
                *path == CONFIG
                    || (is_descriptor(path) && !added_descriptor(path))
                    || docs.contains(*path)
            })
            .cloned()
            .collect()
    }
}

/// What a review of the change `head` on `base` is told of components:
/// those its diff since it forked from `base` touches, and the policy and
/// rubric files it edits.
#[derive(Debug, Clone)]
pub struct Standards {
    /// The base's commit, whose standards hold for its components.
    pub base: String,
    /// The commit under review.
    pub head: String,
    pub touched: Vec<Touched>,
    pub edited: Vec<String>,
    /// As [`Touch::unreadable`].
    pub unreadable: Vec<(String, Vec<Problem>)>,
}

/// The standards of the change `head` against `base`, judged by the paths
/// `head` changes since the two parted (`git diff --no-renames
/// <merge-base> <head>`), so commits on the base the branch has not merged
/// add nothing; `None` where `base` does not set `components = true`.
pub fn standards(root: &Path, base: &str, head: &str) -> Result<Option<Standards>> {
    let Some(touch) = Touch::read(root, base, head)? else {
        return Ok(None);
    };
    let changed = git::changed_from_base(root, &touch.base, &touch.head)?;
    Ok(Some(Standards {
        touched: touch.touched(&changed),
        edited: touch.edited(&changed),
        base: touch.base,
        head: touch.head,
        unreadable: touch.unreadable,
    }))
}

/// The components that `changed`, the paths the change `head` changed
/// after the review of `reviewed`, touch and that the reviewed change did
/// not, each judged by its diff since parting from `base`; empty where
/// `base` does not set `components = true`.
pub fn entered(
    root: &Path,
    base: &str,
    reviewed: &str,
    head: &str,
    changed: &[String],
) -> Result<Vec<Touched>> {
    if changed.is_empty() {
        return Ok(Vec::new());
    }
    let (Some(now), Some(then)) = (
        Touch::read(root, base, head)?,
        Touch::read(root, base, reviewed)?,
    ) else {
        return Ok(Vec::new());
    };
    if let Some((commit, problems)) = now.unreadable.iter().chain(&then.unreadable).next() {
        let problems: Vec<String> = problems.iter().map(ToString::to_string).collect();
        anyhow::bail!(
            "the component descriptors at commit {commit} do not validate: {}",
            problems.join("; ")
        );
    }
    let at_review = git::changed_from_base(root, &then.base, &then.head)?;
    let reviewed: BTreeSet<String> = (then.touched(&at_review).into_iter())
        .map(|touched| touched.component.name().to_string())
        .collect();
    let mut entered = now.touched(changed);
    entered.retain(|touched| !reviewed.contains(touched.component.name()));
    Ok(entered)
}

/// The commit `name` names.
fn commit(root: &Path, name: &str) -> Result<String> {
    git::run(
        root,
        &["rev-parse", "--verify", &format!("{name}^{{commit}}")],
    )
}
