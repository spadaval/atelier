//! In-tree components: an `atelier-component.toml` at the root of a
//! directory makes it a component, with its own review standards and merge
//! checks (`.atelier/missions/atelier-8sic/architecture.md`).
//!
//! A [`Descriptor`] is the file as written; a [`Component`] is one found in
//! a tree, with its directory; a [`Catalog`] is every component of one
//! tree, validated together, which answers which components a set of
//! changed paths touches and which of their checks those paths select.
//! [`scan`] reads and validates a tree's descriptors from any source;
//! [`at_commit`] reads a commit's, through a cache in the Git directory,
//! and [`in_checkout`] and [`in_index`] a checkout's and its index's.
//! [`Touch`] answers which components a change touches, read at the base
//! for the components it has; [`standards`] and [`entered`] are what a
//! review is told of them and what changed after its approval.

mod cache;
mod paths;
mod select;
mod touch;
mod worktree;

pub use cache::{at_commit, at_tree, CACHE_FILE, CACHE_VERSION};
pub use paths::{resolve, Globs};
pub use select::{forecast, select, Check, ComponentChecks, Forecast, Gone, Invalid, Selection};
pub use touch::{entered, standards, Standards, Touch, Touched};
pub use worktree::{in_checkout, in_index};

use crate::model::{validate_slug, Config, MergeCheck, SchemaVersion};
use crate::records::{Problem, CONFIG};
use crate::skip::one_line;
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet};
use std::path::Path;

/// The name of a component's descriptor, in its directory.
pub const DESCRIPTOR: &str = "atelier-component.toml";

/// `<component-dir>/atelier-component.toml`, as written.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Descriptor {
    pub schema_version: SchemaVersion,
    /// A slug, unique in the repository.
    pub name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub lifecycle: Option<Lifecycle>,
    /// Globs from the repository's root that also touch the component, and
    /// with `!` before them paths that do not, its own directory's included.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub watch: Vec<String>,
    /// Commands run in order in the component's directory before the first
    /// of its checks that runs.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub setup: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub review: Option<ReviewStandards>,
    #[serde(rename = "merge_check", default, skip_serializing_if = "Vec::is_empty")]
    pub merge_checks: Vec<MergeCheck>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Lifecycle {
    Experimental,
    Production,
    Deprecated,
}

impl Lifecycle {
    pub fn name(self) -> &'static str {
        match self {
            Lifecycle::Experimental => "experimental",
            Lifecycle::Production => "production",
            Lifecycle::Deprecated => "deprecated",
        }
    }
}

/// What a reviewer of a change to the component is told.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ReviewStandards {
    /// A short rubric, inline.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub guidance: Option<String>,
    /// Documents to read, from the component's directory.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub docs: Vec<String>,
}

/// A component found in a tree: its descriptor and the directory it sits
/// in.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Component {
    /// From the repository's root, with no trailing `/`; never the root.
    pub dir: String,
    pub descriptor: Descriptor,
}

impl Component {
    pub fn name(&self) -> &str {
        &self.descriptor.name
    }

    /// The descriptor's path from the repository's root.
    pub fn descriptor_path(&self) -> String {
        format!("{}/{DESCRIPTOR}", self.dir)
    }

    /// The check's identity across the repository: `<component>:<id>`.
    pub fn check_id(&self, check: &MergeCheck) -> String {
        format!("{}:{}", self.name(), check.id())
    }

    /// Where `check` runs, from the repository's root (`""` is the root).
    pub fn check_cwd(&self, check: &MergeCheck) -> String {
        resolve(&self.dir, check.cwd.as_deref().unwrap_or("."))
            .expect("a catalog's checks have valid cwds")
    }

    /// The paths of the review documents, from the repository's root.
    pub fn review_docs(&self) -> Vec<String> {
        let docs = self.descriptor.review.iter().flat_map(|r| &r.docs);
        docs.map(|doc| resolve(&self.dir, doc).expect("a catalog's docs resolve"))
            .collect()
    }
}

/// Where a root check runs, from the repository's root (`""` is the root).
pub fn root_check_cwd(check: &MergeCheck) -> String {
    resolve("", check.cwd.as_deref().unwrap_or(".")).expect("a config's checks have valid cwds")
}

/// Every component of one tree, by name, with its globs compiled.
#[derive(Debug, Clone, Default)]
pub struct Catalog {
    entries: Vec<Entry>,
}

#[derive(Debug, Clone)]
struct Entry {
    component: Component,
    watch: Globs,
    checks: Vec<Globs>,
}

impl Catalog {
    /// The catalog of `components`, which [`validate`] found nothing wrong
    /// with, sorted by name, with their globs compiled.
    fn compile(mut components: Vec<Component>) -> Result<Catalog, String> {
        components.sort_by(|a, b| a.name().cmp(b.name()));
        let entries = components
            .into_iter()
            .map(|component| {
                let watch = Globs::new(&component.descriptor.watch)?;
                let checks = (component.descriptor.merge_checks.iter())
                    .map(|check| Globs::new(&check.paths))
                    .collect::<Result<_, _>>()?;
                Ok(Entry {
                    component,
                    watch,
                    checks,
                })
            })
            .collect::<Result<_, String>>()?;
        Ok(Catalog { entries })
    }

    pub fn is_empty(&self) -> bool {
        self.entries.is_empty()
    }

    /// Every component, by name.
    pub fn components(&self) -> impl Iterator<Item = &Component> {
        self.entries.iter().map(|entry| &entry.component)
    }

    pub fn get(&self, name: &str) -> Option<&Component> {
        self.components().find(|component| component.name() == name)
    }

    /// The components a change of `changed`, paths from the repository's
    /// root, touches, by name: a path in the component's directory or a
    /// positive `watch` glob, and in no exclusion, or its own descriptor.
    pub fn touched(&self, changed: &[String]) -> Vec<&Component> {
        (self.entries.iter())
            .filter(|entry| entry.touched(changed))
            .map(|entry| &entry.component)
            .collect()
    }

    /// Each component with a check a change of `changed` selects, by name,
    /// and those checks in the descriptor's order. A change to
    /// `.atelier/config.toml` selects every check, and one to a
    /// component's descriptor every check of that component; otherwise a
    /// check runs where a changed path touches the component and, when the
    /// check has `paths`, matches them too.
    pub fn selected(&self, changed: &[String]) -> Vec<(&Component, Vec<&MergeCheck>)> {
        let config = changed.iter().any(|path| path == CONFIG);
        let mut selected = Vec::new();
        for entry in &self.entries {
            let own = changed.contains(&entry.component.descriptor_path());
            let all = config || own;
            let checks: Vec<&MergeCheck> = (entry.component.descriptor.merge_checks.iter())
                .zip(&entry.checks)
                .filter(|(check, globs)| {
                    all || changed.iter().any(|path| {
                        entry.matches(path) && (check.paths.is_empty() || globs.matches(path))
                    })
                })
                .map(|(check, _)| check)
                .collect();
            if !checks.is_empty() {
                selected.push((&entry.component, checks));
            }
        }
        selected
    }
}

impl Catalog {
    /// The components a merge into the tree of `self`, the base's catalog,
    /// runs checks from, where `merged` is the merged tree's: each of the
    /// base's that the merged tree still holds by its name in its
    /// directory, as the base holds it, so a branch cannot loosen the checks
    /// it merges past; and each of the merged tree's that the base does not
    /// hold that way, as one added, moved or renamed there. Also the base's
    /// components the merged tree no longer holds by name and directory,
    /// which no check of the base's runs from. Two of these with one name
    /// are refused.
    pub fn merging(&self, merged: &Catalog) -> (Result<Catalog, Vec<Problem>>, Vec<Component>) {
        // A component is its name and its directory (architecture.md,
        // "Component identity across revisions", B): one renamed in place
        // is a new component, so its old name is free for another.
        let at = |catalog: &Catalog, one: &Component| {
            (catalog.components()).any(|c| c.dir == one.dir && c.name() == one.name())
        };
        let mut kept = Vec::new();
        let mut gone = Vec::new();
        for component in self.components() {
            match at(merged, component) {
                true => kept.push(component.clone()),
                false => gone.push(component.clone()),
            }
        }
        kept.extend(
            (merged.components())
                .filter(|component| !at(self, component))
                .cloned(),
        );
        let problems = shared_names(&kept);
        (checked(kept, problems), gone)
    }
}

impl Entry {
    fn matches(&self, path: &str) -> bool {
        let inside = path
            .strip_prefix(&self.component.dir)
            .is_some_and(|rest| rest.starts_with('/'));
        (inside || self.watch.includes(path)) && !self.watch.excludes(path)
    }

    fn touched(&self, changed: &[String]) -> bool {
        let own = self.component.descriptor_path();
        changed
            .iter()
            .any(|path| *path == own || self.matches(path))
    }
}

/// The root checks of `config` a change of `changed` selects, in the
/// config's order: each with no `paths`, each whose `paths` a changed path
/// matches, and every one when `.atelier/config.toml` changed.
pub fn selected_root_checks<'a>(
    config: &'a Config,
    changed: &[String],
) -> Result<Vec<&'a MergeCheck>, String> {
    let all = changed.iter().any(|path| path == CONFIG);
    let mut selected = Vec::new();
    for check in &config.merge_checks {
        let globs = Globs::new(&check.paths)?;
        if all || check.paths.is_empty() || changed.iter().any(|path| globs.matches(path)) {
            selected.push(check);
        }
    }
    Ok(selected)
}

/// The problems of the root checks of `config.toml`, each a field and a
/// message: a `name` that is no slug, a `cwd` outside the repository, a
/// glob that does not compile, an empty `run`, and two checks one
/// identity names, unless both are unnamed and run the same command, which
/// configs written before names existed may hold.
pub fn root_check_problems(checks: &[MergeCheck]) -> Vec<(String, String)> {
    check_problems(checks, None)
}

/// [`root_check_problems`] for `checks`, those of the component `dir`
/// when given, whose check names may not be `setup` and whose identities
/// are all distinct.
fn check_problems(checks: &[MergeCheck], dir: Option<&str>) -> Vec<(String, String)> {
    let mut problems = Vec::new();
    // Identities are compared as ATELIER_SKIP reads them: one line.
    let mut seen: BTreeMap<String, &MergeCheck> = BTreeMap::new();
    for (index, check) in checks.iter().enumerate() {
        let field = format!("merge_check {}", index + 1);
        let mut problem = |message: String| problems.push((field.clone(), message));
        if check.run.trim().is_empty() {
            problem("`run` is empty".into());
        }
        if let Some(name) = &check.name {
            if let Err(message) = validate_slug(name) {
                problem(format!("name: {message}"));
            } else if dir.is_some() && name == "setup" {
                problem(
                    "name: `setup` names a component's setup commands, so no check takes it".into(),
                );
            }
        }
        if let Some(cwd) = &check.cwd {
            if let Err(message) = resolve(dir.unwrap_or(""), cwd) {
                problem(format!("cwd: {message}"));
            }
        }
        if let Err(message) = Globs::new(&check.paths) {
            problem(format!("paths: {message}"));
        }
        let identity = one_line(check.id());
        if dir.is_some() && check.name.is_none() && identity == "setup" {
            problem(
                "run: an unnamed check is known by its command, and `setup` names a component's setup commands; give the check a `name`".into(),
            );
        }
        if let Some(earlier) = seen.insert(identity.clone(), check) {
            let legacy = dir.is_none()
                && earlier.name.is_none()
                && check.name.is_none()
                && earlier.run == check.run;
            if !legacy {
                problem(format!(
                    "`{identity}` names another check too, so ATELIER_SKIP could not tell them apart; give each a distinct `name`"
                ));
            }
        }
    }
    problems
}

/// Every component descriptor among `files`, the paths of one tree's files
/// from its root, read with `read`, and validated against each other and
/// the tree: the catalog, or every problem found. `read` fails for a
/// failure to read at all, and gives a message for a file that is there
/// and cannot be read as a descriptor, such as a symbolic link.
pub fn scan(
    files: &BTreeSet<String>,
    mut read: impl FnMut(&str) -> anyhow::Result<Result<Vec<u8>, String>>,
) -> anyhow::Result<Result<Catalog, Vec<Problem>>> {
    let mut problems = Vec::new();
    // Every descriptor that parses, valid or not, so that a name two
    // share is reported with the other problems.
    let mut parsed = Vec::new();
    for path in files.iter().filter(|path| is_descriptor(path)) {
        let file = Path::new(path);
        let text = match read(path)? {
            Ok(bytes) => String::from_utf8(bytes).map_err(|_| "the file is not UTF-8".to_string()),
            Err(message) => Err(message),
        };
        let descriptor = text
            .map_err(|message| Problem::new(file, "", message))
            .and_then(|text| parse_descriptor(file, &text));
        match descriptor {
            Ok(descriptor) => parsed.push(Component {
                dir: path[..path.len() - DESCRIPTOR.len()]
                    .trim_end_matches('/')
                    .to_string(),
                descriptor,
            }),
            Err(problem) => problems.push(problem),
        }
    }
    problems.extend(validate(&parsed, |path| Ok(files.contains(path)))?);
    Ok(checked(parsed, problems))
}

/// The catalog of `components`, which [`validate`] found `problems` in:
/// the problems, by file, where there are any.
fn checked(
    components: Vec<Component>,
    mut problems: Vec<Problem>,
) -> Result<Catalog, Vec<Problem>> {
    if !problems.is_empty() {
        problems.sort_by(|a, b| a.file.cmp(&b.file));
        return Err(problems);
    }
    Catalog::compile(components).map_err(|message| {
        vec![Problem::new(
            Path::new(DESCRIPTOR),
            "",
            format!("a validated glob does not compile: {message}"),
        )]
    })
}

/// What is wrong with `components`, those of one tree in which `exists`
/// says whether a path names a file: the one check of a component, whether
/// read from its descriptor or from the cache. Its directory is a
/// normalized directory below the root holding its descriptor; its name is
/// a slug no other component has; its globs compile; its commands are not
/// empty; its review documents and its checks' cwds stay in the
/// repository, and the documents are there; and its checks' names and
/// identities hold their rules.
fn validate(
    components: &[Component],
    mut exists: impl FnMut(&str) -> anyhow::Result<bool>,
) -> anyhow::Result<Vec<Problem>> {
    let mut problems = Vec::new();
    for component in components {
        let (dir, descriptor) = (component.dir.as_str(), &component.descriptor);
        let path = component.descriptor_path();
        let file = Path::new(&path);
        let mut problem =
            |field: &str, message: String| problems.push(Problem::new(file, field, message));
        if dir.is_empty() {
            problems.push(Problem::new(
                Path::new(DESCRIPTOR),
                "",
                "a component's descriptor sits in the component's directory, and the repository's root is none: its checks go in .atelier/config.toml",
            ));
            continue;
        }
        if dir == ".atelier" || dir.starts_with(".atelier/") {
            problem(
                "",
                "a component's descriptor cannot sit under .atelier/: that directory holds the records and config.toml, and no component".into(),
            );
            continue;
        }
        if resolve("", dir).as_deref() != Ok(dir) {
            problem(
                "",
                format!("`{dir}` is not a directory below the repository's root"),
            );
            continue;
        }
        if !exists(&path)? {
            problem("", "the tree holds no descriptor here".into());
        }
        if let Err(message) = validate_slug(&descriptor.name) {
            problem("name", message);
        }
        if let Err(message) = Globs::new(&descriptor.watch) {
            problem("watch", message);
        }
        if descriptor.setup.iter().any(|run| run.trim().is_empty()) {
            problem("setup", "a setup command is empty".into());
        }
        for doc in descriptor.review.iter().flat_map(|review| &review.docs) {
            match resolve(dir, doc) {
                Err(message) => problem("review.docs", message),
                Ok(found) if !exists(&found)? => problem(
                    "review.docs",
                    format!("`{doc}` names {found}, which is not a file in the tree"),
                ),
                Ok(_) => {}
            }
        }
        for (field, message) in check_problems(&descriptor.merge_checks, Some(dir)) {
            problem(&field, message);
        }
    }
    problems.extend(shared_names(components));
    Ok(problems)
}

/// A problem for each of `components` whose name another has too.
fn shared_names(components: &[Component]) -> Vec<Problem> {
    let mut problems = Vec::new();
    let mut named: BTreeMap<&str, Vec<&Component>> = BTreeMap::new();
    for component in components {
        named.entry(component.name()).or_default().push(component);
    }
    for (name, same) in named.iter().filter(|(_, same)| same.len() > 1) {
        let dirs: Vec<&str> = same.iter().map(|c| c.dir.as_str()).collect();
        for component in same {
            problems.push(Problem::new(
                Path::new(&component.descriptor_path()),
                "name",
                format!(
                    "`{name}` names the components in {}; each component's name is unique",
                    dirs.join(" and ")
                ),
            ));
        }
    }
    problems
}

/// Whether the file at `path`, from the repository's root, is named as a
/// component descriptor, at the root or not.
pub fn is_descriptor(path: &str) -> bool {
    is_descriptor_bytes(path.as_bytes())
}

fn is_descriptor_bytes(path: &[u8]) -> bool {
    let name = DESCRIPTOR.as_bytes();
    path == name || (path.ends_with(name) && path[..path.len() - name.len()].ends_with(b"/"))
}

/// The paths of a tree's files from the root, as Git lists them with
/// `-z`, that are UTF-8, and a problem for each descriptor whose path is
/// not. Any other path that is not UTF-8 is passed over: no descriptor or
/// document names it, as theirs are UTF-8 text.
fn listed_files<'a>(paths: impl IntoIterator<Item = &'a [u8]>) -> (BTreeSet<String>, Vec<Problem>) {
    let (mut files, mut problems) = (BTreeSet::new(), Vec::new());
    for path in paths {
        match std::str::from_utf8(path) {
            Ok(path) => {
                files.insert(path.to_string());
            }
            Err(_) if is_descriptor_bytes(path) => problems.push(Problem::new(
                Path::new(&*String::from_utf8_lossy(path)),
                "",
                "the descriptor's path is not UTF-8, so no component can be read from it: rename its directory",
            )),
            Err(_) => {}
        }
    }
    (files, problems)
}

/// The entries of a list Git separates with NULs, as bytes.
fn entries(listed: &[u8]) -> impl Iterator<Item = &[u8]> {
    listed
        .split(|byte| *byte == 0)
        .filter(|entry| !entry.is_empty())
}

/// `scanned`, with `problems` found before it among them.
fn with(
    scanned: Result<Catalog, Vec<Problem>>,
    mut problems: Vec<Problem>,
) -> Result<Catalog, Vec<Problem>> {
    if problems.is_empty() {
        return scanned;
    }
    problems.extend(scanned.err().unwrap_or_default());
    problems.sort_by(|a, b| a.file.cmp(&b.file));
    Err(problems)
}

/// The descriptor `text` holds, as TOML alone says: each field known, of
/// its type, and the schema version this tool reads.
pub fn parse_descriptor(path: &Path, text: &str) -> Result<Descriptor, Problem> {
    toml::from_str(text).map_err(|error| {
        let line = error
            .span()
            .map(|span| text[..span.start].matches('\n').count() + 1)
            .unwrap_or(1);
        Problem::new(path, format!("line {line}"), error.message().to_string())
    })
}

#[cfg(test)]
mod tests;
