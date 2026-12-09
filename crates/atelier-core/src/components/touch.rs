//! Which components a change touches, and whose standards hold for each.
//! The review brief and the notice of changes since approval read the same
//! answer here, so a branch cannot rewrite the standards it is reviewed
//! against.
//!
//! The contract (the lead's rulings A, B and C for `atelier-s74c`):
//!
//! - **A. Whose standards: a component is its name.** Where the base's tip
//!   has a component of that name, the base's copy holds, read at the
//!   base's tip in the base's directory for it, wherever the branch holds
//!   its own copy: unchanged, edited, moved on the branch, or left at an
//!   old path because the base moved it. Only a name the base's tip lacks
//!   is added by the branch, with the branch's standards, read at the
//!   commit under review. **Touched** is the union, by name, of the base's
//!   components and the head's that the change's fork-point diff touches,
//!   each name once; a rename in place touches the old name, with the
//!   base's standards, and the new one, as added. **Policy edits** are the
//!   fork-point diff's paths that were there at the fork point and are
//!   `.atelier/config.toml`, a descriptor, or a document a descriptor names
//!   at the base's tip or at the head.
//! - **B. What an approval covered: a component is its name and its
//!   directory.** A change since approval enters a component unless one of
//!   the same name, in the same directory, was covered. A move, a rename or
//!   a reused name in a new directory after approval is entered.
//! - **C. Coverage is what the reviewed commit could have been reviewed
//!   against:** the base's descriptors at the reviewed commit's fork point
//!   from the base's tip, the reviewed commit's own, over its diff since
//!   that fork point. Nothing the base gained after it adds coverage, and
//!   where `components` was not `true` there, the approval covered nothing.
//!   This is conservative where the base's tip at review time was already
//!   past that fork point: its brief may have shown a component this does
//!   not count, giving an extra notice, which never stops a merge. What
//!   "touched now" means, and whose standards are shown, still follow A
//!   against the current base's tip.

use super::{at_commit, is_descriptor, Catalog, Component};
use crate::git;
use crate::records::{parse_config, CommitReader, Problem, ReadError, CONFIG};
use anyhow::Result;
use std::collections::{BTreeMap, BTreeSet};
use std::path::Path;

/// The components of a base and of a change made on it: every component
/// the base holds, as it holds it, and those whose names it lacks, as the
/// change holds them.
#[derive(Debug, Clone)]
pub struct Touch {
    /// The commit whose descriptors hold for each component name it has.
    pub base: String,
    /// The commit whose descriptors add the names the base lacks.
    pub head: String,
    base_catalog: Option<Catalog>,
    head_catalog: Option<Catalog>,
    /// Each commit, `base` or `head`, whose descriptors do not validate,
    /// with their problems. Where it is `base`, whose standards hold
    /// cannot be told, so no component is touched; where it is `head`,
    /// only the base's components are.
    pub unreadable: Vec<(String, Vec<Problem>)>,
}

/// A component a change touches, and the commit holding its standards.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Touched {
    /// The copy whose standards hold: the base's, or the head's where the
    /// base has no component of its name.
    pub component: Component,
    /// The base has no component of its name, so the change adds it.
    pub added: bool,
    /// The commit its descriptor and review documents are read at.
    pub revision: String,
    /// The directory the head holds a component of this name in, where it
    /// is not `component.dir`: the base or the branch moved it.
    pub moved: Option<String>,
}

impl Touched {
    /// The directory the head holds it in, or the base's where the head
    /// holds none.
    pub fn head_dir(&self) -> &str {
        self.moved.as_deref().unwrap_or(&self.component.dir)
    }
}

impl Touch {
    /// The components of `base` and of `head`, a commit made on it, where
    /// `base`'s `.atelier/config.toml` sets `components = true`; `None`
    /// where it does not, as components then mean nothing. Both are
    /// resolved to commits first. Descriptors that do not validate are
    /// named in [`Touch::unreadable`]; only Git failing is an error.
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
        let mut read = |commit: &str| -> Result<Option<Catalog>> {
            Ok(match at_commit(root, &mut reader, commit)? {
                Ok(catalog) => Some(catalog),
                Err(problems) => {
                    unreadable.push((commit.to_string(), problems));
                    None
                }
            })
        };
        let base_catalog = read(&base)?;
        let head_catalog = read(&head)?;
        Ok(Some(Touch {
            base,
            head,
            base_catalog,
            head_catalog,
            unreadable,
        }))
    }

    /// The base's components, by name; none where its descriptors do not
    /// validate. `log --component` names what it can filter on from here.
    pub fn base_components(&self) -> impl Iterator<Item = &Component> {
        self.base_catalog.iter().flat_map(Catalog::components)
    }

    /// The components a change of `changed`, paths from the repository's
    /// root, touches, by name, each once: the names of the base's and the
    /// head's components that [`Catalog::touched`] finds, each with the
    /// base's copy where the base has the name, else the head's.
    pub fn touched(&self, changed: &[String]) -> Vec<Touched> {
        let Some(base) = &self.base_catalog else {
            return Vec::new();
        };
        let head = self.head_catalog.as_ref();
        let mut names: BTreeSet<&str> = base.touched(changed).iter().map(|c| c.name()).collect();
        names.extend(
            head.iter()
                .flat_map(|h| h.touched(changed))
                .map(|c| c.name()),
        );
        let in_head = |name: &str| head.and_then(|head| head.get(name));
        names
            .into_iter()
            .map(|name| match base.get(name) {
                Some(component) => Touched {
                    component: component.clone(),
                    added: false,
                    revision: self.base.clone(),
                    moved: in_head(name)
                        .filter(|copy| copy.dir != component.dir)
                        .map(|copy| copy.dir.clone()),
                },
                None => Touched {
                    component: in_head(name)
                        .expect("a touched name is in a catalog")
                        .clone(),
                    added: true,
                    revision: self.head.clone(),
                    moved: None,
                },
            })
            .collect()
    }

    /// The paths among `changed` that set how changes are reviewed or
    /// checked, leaving out `created`, those the change creates:
    /// `.atelier/config.toml`, a descriptor, and a document a descriptor
    /// names at the base or the head.
    pub fn edited(&self, changed: &[String], created: &BTreeSet<String>) -> Vec<String> {
        let docs: BTreeSet<String> = (self.base_catalog.iter().chain(&self.head_catalog))
            .flat_map(Catalog::components)
            .flat_map(Component::review_docs)
            .collect();
        changed
            .iter()
            .filter(|path| !created.contains(*path))
            .filter(|path| *path == CONFIG || is_descriptor(path) || docs.contains(*path))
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
    let range = format!("{}...{}", touch.base, touch.head);
    let created = git::listing(
        root,
        &[
            "diff",
            "--name-only",
            "-z",
            "--no-renames",
            "--diff-filter=A",
            &range,
            "--",
        ],
    )?;
    let created = git::names(&created).into_iter().collect();
    Ok(Some(Standards {
        touched: touch.touched(&changed),
        edited: touch.edited(&changed, &created),
        base: touch.base,
        head: touch.head,
        unreadable: touch.unreadable,
    }))
}

/// The components that `changed`, the paths the change `head` changed
/// after the review of `reviewed`, touch and that the approval did not
/// cover: each touched now, judged against `base`, whose name and
/// directory at the head no component covered had. What the approval
/// covered is judged as `reviewed` could have been reviewed: the base's
/// descriptors at its fork point from `base`, its own, and its diff since
/// that fork point. Where `components` was not `true` at that fork point,
/// it covered none. Empty where `base` does not set `components = true`.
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
    let Some(now) = Touch::read(root, base, head)? else {
        return Ok(Vec::new());
    };
    let fork = git::run(root, &["merge-base", &now.base, reviewed])?;
    let then = Touch::read(root, &fork, reviewed)?;
    let unreadable = then.iter().flat_map(|then| &then.unreadable);
    if let Some((commit, problems)) = now.unreadable.iter().chain(unreadable).next() {
        let problems: Vec<String> = problems.iter().map(ToString::to_string).collect();
        anyhow::bail!(
            "the component descriptors at commit {commit} do not validate: {}",
            problems.join("; ")
        );
    }
    let mut covered = BTreeMap::new();
    if let Some(then) = then {
        let at_review = git::changed(root, &then.base, &then.head)?;
        for touched in then.touched(&at_review) {
            let dir = touched.head_dir().to_string();
            covered.insert(touched.component.name().to_string(), dir);
        }
    }
    let mut entered = now.touched(changed);
    entered.retain(|touched| {
        covered.get(touched.component.name()).map(String::as_str) != Some(touched.head_dir())
    });
    Ok(entered)
}

/// The commit `name` names.
fn commit(root: &Path, name: &str) -> Result<String> {
    git::run(
        root,
        &["rev-parse", "--verify", &format!("{name}^{{commit}}")],
    )
}
