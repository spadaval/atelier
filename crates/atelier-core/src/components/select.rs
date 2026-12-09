//! Which merge checks a merge runs, and which it skips: the one answer
//! `merge` acts on and `status` and `affected` forecast
//! (`.atelier/missions/atelier-8sic/architecture.md`, section 4).
//!
//! The root checks come from the base tip's config. Component checks run
//! only when that config sets `components = true`: from the base tip's
//! descriptors where the merged tree still holds them, and from the merged
//! tree's own where it adds or moves one. What selects a check is the
//! paths `git diff --no-renames` names between the base tip and the merged
//! tree; a diff that fails is an error, never an empty selection.

use super::{at_commit, at_tree, root_check_cwd, selected_root_checks, Catalog, Component};
use crate::git;
use crate::model::{Config, MergeCheck};
use crate::records::{CommitReader, Problem, CONFIG};
use crate::skip::one_line;
use anyhow::Result;
use std::collections::{BTreeMap, BTreeSet};
use std::path::Path;

/// One merge check to run: its identity, which failures and
/// `ATELIER_SKIP` name it by, its command, and where it runs from the
/// repository's root (`""` is the root).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Check {
    pub id: String,
    pub run: String,
    pub cwd: String,
}

/// A component with at least one check selected: its setup commands, run
/// in order in its directory before the first of them, and those checks.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ComponentChecks {
    pub name: String,
    pub dir: String,
    pub setup: Vec<String>,
    pub checks: Vec<Check>,
}

impl ComponentChecks {
    /// The identity a failure of its setup is named by.
    pub fn setup_id(&self) -> String {
        format!("{}:setup", self.name)
    }
}

/// A base-tip component with checks that the merged tree no longer holds:
/// no component of its name is at its descriptor's path, which may be
/// deleted or hold another component, and none is elsewhere, so none of its
/// checks runs. One moved runs from its new place, as the merged tree
/// describes it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Gone {
    pub name: String,
    pub descriptor: String,
    pub checks: usize,
}

/// What a merge runs: the root checks selected, in the config's order,
/// then each component with checks selected, by name; and the identity of
/// every configured check that is not, because no path it watches changed.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Selection {
    /// The paths the merge changes, which chose the checks.
    pub changed: Vec<String>,
    /// Whether the base tip's policy goes past what 0.10.0 could hold: it
    /// sets `components`, or a root check has a `name`, `cwd` or `paths`.
    /// Only a policy that does not is reported in 0.10.0's words, whatever
    /// one merge selects.
    pub extended: bool,
    pub root: Vec<Check>,
    /// The names of the components the changed paths touch, sorted,
    /// whether or not a check of theirs is selected: each name the base
    /// tip's or the merged tree's [`Catalog::touched`] finds, once, as
    /// [`Touch::touched`](super::Touch::touched) counts by the identity
    /// ruling A, so a component the branch removes or moves is touched.
    /// `affected` prints it. Empty where `components` is not `true`.
    pub touched: Vec<String>,
    pub components: Vec<ComponentChecks>,
    /// The identities of the configured checks not selected, root checks
    /// first, in the order they would run.
    pub skipped: Vec<String>,
    pub gone: Vec<Gone>,
    /// Every identity a check or a setup of this merge has, selected or
    /// not, in its one-line form: what an `ATELIER_SKIP` reason is read
    /// against (`Skip::naming`), since which identity a place in the
    /// reason names depends on all of them.
    pub identities: Vec<String>,
}

impl Selection {
    /// The identities of the checks selected, in the order they run.
    pub fn selected(&self) -> Vec<&str> {
        let components = self.components.iter().flat_map(|c| &c.checks);
        (self.root.iter().chain(components))
            .map(|check| check.id.as_str())
            .collect()
    }

    /// How many checks are configured, selected or not.
    pub fn configured(&self) -> usize {
        self.selected().len() + self.skipped.len()
    }
}

/// Why no selection could be made: the descriptors of the merged tree, or
/// of the base tip, are not valid, each problem named by its path.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Invalid {
    Merged(Vec<Problem>),
    Base(Vec<Problem>),
}

/// The checks a merge of the merged tree or commit `merged` into the base
/// at `base_tip`, whose config is `config`, runs. Every merge validates
/// the merged tree's descriptors this way, whether or not components are
/// enabled, so two branches that each add a component of one name cannot
/// both land. An error, a diff that fails among them, refuses the merge.
pub fn select(
    root: &Path,
    reader: &mut CommitReader,
    config: &Config,
    base_tip: &str,
    merged: &str,
) -> Result<Result<Selection, Invalid>> {
    let changed = git::diff_paths(root, &[base_tip, merged])?;
    choose(root, reader, config, base_tip, merged, changed)
}

/// What `merge` would run for the branch at `head` as it stands: a virtual
/// merge into `base_tip` selected as [`select`] selects the real one, so a
/// change the base made since the branch forked counts for neither. Where
/// the branch does not merge cleanly, the changes it made since it forked,
/// with its own descriptors.
pub struct Forecast {
    pub selection: Result<Selection, Invalid>,
    /// The branch conflicts with the base, so the forecast is from the
    /// branch's own changes.
    pub conflicts: bool,
}

pub fn forecast(
    root: &Path,
    reader: &mut CommitReader,
    config: &Config,
    base_tip: &str,
    head: &str,
) -> Result<Forecast> {
    let merged = git::merge_tree(root, base_tip, head)?;
    if merged.conflicts.is_none() {
        return Ok(Forecast {
            selection: select(root, reader, config, base_tip, &merged.tree)?,
            conflicts: false,
        });
    }
    let fork = git::run(root, &["merge-base", base_tip, head])?;
    let changed = git::diff_paths(root, &[&fork, head])?;
    Ok(Forecast {
        selection: choose(root, reader, config, base_tip, head, changed)?,
        conflicts: true,
    })
}

/// [`select`] for the paths `changed`.
fn choose(
    root: &Path,
    reader: &mut CommitReader,
    config: &Config,
    base_tip: &str,
    merged: &str,
    changed: Vec<String>,
) -> Result<Result<Selection, Invalid>> {
    let merged_catalog = match at_tree(root, reader, merged)? {
        Ok(catalog) => catalog,
        Err(problems) => return Ok(Err(Invalid::Merged(problems))),
    };
    let chosen = selected_root_checks(config, &changed).map_err(anyhow::Error::msg)?;
    let mut skipped: Vec<String> = (config.merge_checks.iter())
        .filter(|check| !chosen.iter().any(|c| std::ptr::eq(*c, *check)))
        .map(|check| check.id().to_string())
        .collect();
    let root_checks = (chosen.iter())
        .map(|check| Check {
            id: check.id().to_string(),
            run: check.run.clone(),
            cwd: root_check_cwd(check),
        })
        .collect();
    let mut selection = Selection {
        changed,
        extended: extended(config),
        root: root_checks,
        touched: Vec::new(),
        components: Vec::new(),
        skipped: Vec::new(),
        gone: Vec::new(),
        identities: Vec::new(),
    };
    if !config.components {
        selection.skipped = skipped;
        selection.identities = identities(config, &Catalog::default());
        return Ok(Ok(selection));
    }
    let base = match at_commit(root, reader, base_tip)? {
        Ok(catalog) => catalog,
        Err(problems) => return Ok(Err(Invalid::Base(problems))),
    };
    let (catalog, gone) = base.merging(&merged_catalog);
    let catalog = match catalog {
        Ok(catalog) => catalog,
        Err(problems) => return Ok(Err(Invalid::Merged(problems))),
    };
    // Refused before any check runs: a reason could not tell them apart.
    let clashes = clashes(config, &catalog);
    if !clashes.is_empty() {
        return Ok(Err(Invalid::Merged(clashes)));
    }
    selection.identities = identities(config, &catalog);
    // By the identity ruling A, as `Touch::touched` counts them: the
    // base's components and the merged tree's, by name, so one the branch
    // removes is touched too.
    let touched: BTreeSet<&str> = (base.touched(&selection.changed).into_iter())
        .chain(merged_catalog.touched(&selection.changed))
        .map(Component::name)
        .collect();
    selection.touched = touched.into_iter().map(str::to_string).collect();
    let chosen = catalog.selected(&selection.changed);
    for component in catalog.components() {
        let picked: &[&MergeCheck] = (chosen.iter())
            .find(|(c, _)| c.name() == component.name())
            .map_or(&[], |(_, checks)| checks.as_slice());
        for check in &component.descriptor.merge_checks {
            if !picked.iter().any(|c| std::ptr::eq(*c, check)) {
                skipped.push(component.check_id(check));
            }
        }
    }
    selection.components = (chosen.into_iter())
        .map(|(component, checks)| ComponentChecks {
            name: component.name().to_string(),
            dir: component.dir.clone(),
            setup: component.descriptor.setup.clone(),
            checks: (checks.into_iter())
                .map(|check| component_check(component, check))
                .collect(),
        })
        .collect();
    selection.skipped = skipped;
    // A component moved elsewhere runs from there, so only one the merged
    // tree no longer holds by its name is gone.
    selection.gone = (gone.into_iter())
        .filter(|component| !component.descriptor.merge_checks.is_empty())
        .filter(|component| catalog.get(component.name()).is_none())
        .map(|component| Gone {
            name: component.name().to_string(),
            descriptor: component.descriptor_path(),
            checks: component.descriptor.merge_checks.len(),
        })
        .collect();
    Ok(Ok(selection))
}

fn extended(config: &Config) -> bool {
    config.components
        || (config.merge_checks.iter())
            .any(|check| check.name.is_some() || check.cwd.is_some() || !check.paths.is_empty())
}

fn component_check(component: &Component, check: &MergeCheck) -> Check {
    Check {
        id: component.check_id(check),
        run: check.run.clone(),
        cwd: component.check_cwd(check),
    }
}

/// The identities of a component's checks and, where it has setup
/// commands, of its setup, each in its one-line form.
fn component_identities(component: &Component) -> Vec<String> {
    let mut ids: Vec<String> = (component.descriptor.merge_checks.iter())
        .map(|check| one_line(&component.check_id(check)))
        .collect();
    if !component.descriptor.setup.is_empty() {
        ids.push(format!("{}:setup", component.name()));
    }
    ids
}

/// Every identity of the root checks of `config` and of the checks and
/// setups of `catalog`, one-line and each once.
fn identities(config: &Config, catalog: &Catalog) -> Vec<String> {
    let mut ids: Vec<String> = (config.merge_checks.iter())
        .map(|check| one_line(check.id()))
        .collect();
    ids.extend(catalog.components().flat_map(component_identities));
    ids.sort();
    ids.dedup();
    ids
}

/// A problem for each root check whose identity in its one-line form, an
/// unnamed check's command, is also a component check's or a component
/// setup's, and for each identity two components share, which
/// `ATELIER_SKIP` could then not tell apart. Two unnamed root checks with
/// one command stay allowed, as `config.toml`'s own rules allow them.
fn clashes(config: &Config, catalog: &Catalog) -> Vec<Problem> {
    let mut problems = Vec::new();
    let mut owner: BTreeMap<String, &str> = BTreeMap::new();
    for component in catalog.components() {
        for id in component_identities(component) {
            if let Some(other) = owner.insert(id.clone(), component.name()) {
                problems.push(Problem::new(
                    Path::new(&component.descriptor_path()),
                    "",
                    format!("`{id}` is also an identity of component `{other}`, so ATELIER_SKIP could not tell them apart"),
                ));
            }
        }
    }
    for (index, check) in config.merge_checks.iter().enumerate() {
        let id = one_line(check.id());
        if owner.contains_key(&id) {
            problems.push(Problem::new(
                Path::new(CONFIG),
                format!("merge_check {}", index + 1),
                format!(
                    "`{id}` is also a component check's or setup's identity, so ATELIER_SKIP could not tell them apart; give the root check a `name`"
                ),
            ));
        }
    }
    problems
}
