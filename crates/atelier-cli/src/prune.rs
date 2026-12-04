//! Landing evidence and checkout inspection shared by prune, status and merge.
//! Only publish checkouts carry proof of ownership sufficient for automatic removal.
use crate::{commands::Outcome, git, merge, publish};
use anyhow::{ensure, Context, Result};
use atelier_core::git::{listing, refs, Ref};
use atelier_core::model::{Config, MissionStatus, Named, Status};
use atelier_core::{repo::on_base, say::quoted, Repo};
use std::collections::{BTreeMap, HashSet};
use std::path::{Path, PathBuf};

pub(crate) struct Checkout {
    pub path: PathBuf,
    pub branch: Option<String>,
    pub locked: bool,
    head: String,
    detached: bool,
}

pub(crate) fn worktrees(root: &Path) -> Result<Vec<Checkout>> {
    let list = listing(root, &["worktree", "list", "--porcelain", "-z"])?;
    list.split("\0\0")
        .filter(|s| !s.is_empty())
        .map(|record| {
            let fields: Vec<_> = record.split('\0').collect();
            let value = |prefix: &str| fields.iter().find_map(|line| line.strip_prefix(prefix));
            Ok(Checkout {
                path: value("worktree ").context("missing worktree path")?.into(),
                branch: value("branch refs/heads/").map(str::to_owned),
                locked: fields
                    .iter()
                    .any(|line| *line == "locked" || line.starts_with("locked ")),
                head: value("HEAD ").unwrap_or_default().into(),
                detached: fields.contains(&"detached"),
            })
        })
        .collect()
}

pub(crate) fn merge_parents(repo: &Repo) -> Result<HashSet<String>> {
    let log = git::run(
        &repo.root,
        &[
            "log",
            "--first-parent",
            "--merges",
            "--format=%P",
            &repo.base_tip,
        ],
    )?;
    Ok(log
        .lines()
        .filter_map(|s| s.split_whitespace().nth(1))
        .map(str::to_owned)
        .collect())
}

fn landed(
    repo: &mut Repo,
    config: &Config,
    parents: &HashSet<String>,
    branch: &str,
    entry: &Ref,
) -> Result<bool> {
    if entry.symbolic || !entry.merged || branch == repo.base || branch.starts_with("t3/") {
        return Ok(false);
    }
    let base = repo.base_tip.clone();
    Ok(match config.named(branch) {
        Some(Named::Backlog(_)) => entry.tip != base && parents.contains(&entry.tip),
        Some(Named::Record(id)) => match repo.item_at(&base, &id)? {
            Some(item) => matches!(on_base(item).item.status, Status::Done | Status::Dropped),
            None => repo.mission_at(&base, &id)?.is_some_and(|dir| {
                matches!(
                    dir.mission.status,
                    MissionStatus::Done | MissionStatus::Dropped
                )
            }),
        },
        None => false,
    })
}

fn disposable(path: &str) -> bool {
    // Only a directory component counts. A file or symlink named "target" is local data.
    path.rsplit_once('/').is_some_and(|(dirs, _)| {
        dirs.split('/').any(|dir| {
            matches!(
                dir,
                "target"
                    | "node_modules"
                    | "dist"
                    | ".vite"
                    | "playwright-report"
                    | "test-results"
                    | "__pycache__"
                    | ".pytest_cache"
                    | "artifacts"
            )
        })
    })
}

/// Git's non-forced remove checks ordinary dirt but silently discards ignored files.
pub(crate) fn dirt(path: &Path, allow_build: bool) -> Result<Option<String>> {
    let status = listing(
        path,
        &[
            "--no-optional-locks",
            "status",
            "--porcelain=v1",
            "-z",
            "--no-renames",
            "--ignored=matching",
            "--untracked-files=all",
            "--ignore-submodules=none",
        ],
    )?;
    let mut reasons = Vec::new();
    for entry in status.split('\0').filter(|entry| !entry.is_empty()) {
        if let Some(file) = entry.strip_prefix("!! ") {
            if !allow_build || !disposable(file) {
                reasons.push(format!("ignored local file {file}"));
            }
        } else {
            reasons.push(format!("uncommitted {}", &entry[3..]));
        }
    }
    // Ordinary status and worktree remove both trust these index flags.
    // Without checking them, a modified tracked file could appear clean.
    let index = listing(path, &["ls-files", "-v", "-z"])?;
    for entry in index.split('\0').filter(|entry| !entry.is_empty()) {
        let flag = entry.as_bytes()[0];
        if flag == b'S' || flag.is_ascii_lowercase() {
            reasons.push(format!("Git skips checking {}", &entry[2..]));
        }
    }
    Ok((!reasons.is_empty()).then(|| reasons.join(", ")))
}

#[derive(Clone, Copy, PartialEq)]
enum Mode {
    List,
    Apply,
    Count,
    Automatic,
}

#[derive(Default)]
pub(crate) struct Inventory {
    pub branches: usize,
    pub worktrees: usize,
    text: String,
}

pub(crate) fn count(repo: &mut Repo) -> Result<Inventory> {
    inspect(repo, Mode::Count)
}

pub fn run(repo: &mut Repo, apply: bool) -> Result<Outcome> {
    let _lock = apply.then(|| merge::lock(&repo.root)).transpose()?;
    repo.reread_base()?;
    let inventory = inspect(repo, if apply { Mode::Apply } else { Mode::List })?;
    Ok(Outcome::Done(inventory.text))
}

/// Called under the merge lock, after the base has been refreshed.
pub fn after_merge(repo: &mut Repo) -> Result<String> {
    Ok(inspect(repo, Mode::Automatic)?.text)
}

fn protected(path: &Path) -> bool {
    let Some(home) = std::env::home_dir() else {
        return true;
    };
    [".t3/worktrees", ".cache"].iter().any(|dir| {
        let protected = home.join(dir);
        path.starts_with(&protected) || protected.canonicalize().is_ok_and(|p| path.starts_with(p))
    })
}

struct Evidence {
    invoking_dir: PathBuf,
    config: Config,
    common: PathBuf,
    branches: BTreeMap<String, (String, bool)>,
    parents: HashSet<String>,
}

/// During a rebase or bisection HEAD is detached, but Git still reserves
/// the original branch. Its admin files survive even if the disk is offline.
fn reserved_branches(common: &Path) -> Result<HashSet<String>> {
    let mut admins = vec![common.to_owned()];
    let registrations = common.join("worktrees");
    if registrations.is_dir() {
        for entry in std::fs::read_dir(registrations)? {
            admins.push(entry?.path());
        }
    }
    let mut held = HashSet::new();
    for admin in admins {
        for file in [
            "rebase-merge/head-name",
            "rebase-apply/head-name",
            "BISECT_START",
            "rebase-merge/update-refs",
        ] {
            match std::fs::read_to_string(admin.join(file)) {
                Ok(text) => {
                    for line in text.lines() {
                        if let Some(branch) = line.strip_prefix("refs/heads/") {
                            held.insert(branch.to_owned());
                        } else if file == "BISECT_START" {
                            held.insert(line.to_owned());
                        }
                    }
                }
                Err(e) if e.kind() == std::io::ErrorKind::NotFound => (),
                Err(e) => return Err(e.into()),
            }
        }
    }
    Ok(held)
}

fn inspect(repo: &mut Repo, mode: Mode) -> Result<Inventory> {
    let mut evidence = Evidence {
        invoking_dir: std::env::current_dir()?.canonicalize()?,
        config: repo.base_config()?,
        common: git::common_dir(&repo.root)?,
        branches: BTreeMap::new(),
        parents: merge_parents(repo)?,
    };
    for entry in refs(&repo.root, None, &repo.base_tip)? {
        let branch = entry
            .name
            .strip_prefix("refs/heads/")
            .context("expected local branch")?;
        let landed =
            landed(repo, &evidence.config, &evidence.parents, branch, &entry).unwrap_or(false);
        evidence.branches.insert(branch.into(), (entry.tip, landed));
    }
    let mut inventory = Inventory::default();
    let mut held = reserved_branches(&evidence.common)?;
    let remove = matches!(mode, Mode::Apply | Mode::Automatic);
    for (i, tree) in worktrees(&repo.root)?.into_iter().enumerate() {
        let path = &tree.path;
        if mode == Mode::Automatic
            && i != 0
            && path == &repo.root
            && tree.detached
            && !path.starts_with(&evidence.common)
        {
            inventory.text += &format!(
                "To remove this checkout from another checkout: git worktree remove {}\n",
                quoted(&path.display().to_string())
            );
        }
        let inspected = inspect_tree(repo, &tree, i == 0, &evidence, mode);
        let reason = match inspected {
            Ok(reason) => reason,
            Err(error) => Some(format!("{error:#}")),
        };
        if let Some(reason) = reason {
            held.extend(tree.branch);
            if matches!(mode, Mode::Apply | Mode::List) {
                inventory.text += &format!("Keep worktree {}: {reason}.\n", path.display());
            }
        } else {
            inventory.worktrees += 1;
            if mode != Mode::Count {
                let action = if remove { "Removed" } else { "Would remove" };
                inventory.text += &format!("{action} worktree {}.\n", path.display());
            }
        }
    }
    for (branch, (tip, landed)) in evidence.branches {
        let why = if held.contains(&branch) {
            Some("checked out")
        } else if !landed {
            Some("no evidence of a landed Atelier branch")
        } else {
            None
        };
        if let Some(why) = why {
            if matches!(mode, Mode::List | Mode::Apply) {
                inventory.text += &format!("Keep branch {branch}: {why}.\n");
            }
            continue;
        }
        if remove {
            if git::checkout_of(&repo.root, &branch)?.is_some() {
                inventory.text += &format!("Keep branch {branch}: checked out.\n");
                continue;
            }
            git::delete_branch(&repo.root, &branch, &tip)?;
        }
        inventory.branches += 1;
        if mode != Mode::Count {
            let action = if remove { "Deleted" } else { "Would delete" };
            inventory.text += &format!("{action} landed local branch {branch}.\n");
        }
    }
    Ok(inventory)
}

fn inspect_tree(
    repo: &Repo,
    tree: &Checkout,
    main: bool,
    evidence: &Evidence,
    mode: Mode,
) -> Result<Option<String>> {
    let path = &tree.path;
    ensure!(!main, "main checkout");
    ensure!(
        path != &repo.root && !evidence.invoking_dir.starts_with(path),
        "invoking checkout"
    );
    ensure!(!tree.locked, "locked worktree");
    let private = path.starts_with(&evidence.common);
    ensure!(mode != Mode::Automatic || private, "user checkout");
    ensure!(!protected(path), "protected checkout location");
    ensure!(path.is_dir(), "unavailable checkout");
    ensure!(path.canonicalize()? == *path, "worktree path has moved");
    ensure!(
        git::root(path)? == *path && git::common_dir(path)? == evidence.common,
        "registration does not match checkout"
    );

    // Hold the operation lock through the removal, even for an abandoned detached publish.
    let _operation = if private {
        Some(publish::lock_landed(
            path,
            &evidence.common,
            &tree.head,
            &evidence.parents,
            tree.branch.as_deref(),
            &evidence.config,
        )?)
    } else {
        match &tree.branch {
            Some(branch) => ensure!(
                evidence
                    .branches
                    .get(branch)
                    .is_some_and(|(tip, landed)| *landed && tip == &tree.head),
                "branch {branch} has no landing evidence"
            ),
            None => ensure!(
                tree.detached && git::is_ancestor(path, &tree.head, &repo.base_tip)?,
                "HEAD is outside the base history"
            ),
        }
        None
    };
    let admin = PathBuf::from(git::run(path, &["rev-parse", "--absolute-git-dir"])?);
    for marker in [
        "rebase-merge",
        "rebase-apply",
        "BISECT_START",
        "MERGE_HEAD",
        "CHERRY_PICK_HEAD",
        "REVERT_HEAD",
        "sequencer",
    ] {
        ensure!(
            !admin.join(marker).exists(),
            "Git operation in progress ({marker})"
        );
    }
    if let Some(reason) = dirt(path, !private)? {
        return Ok(Some(reason));
    }
    if matches!(mode, Mode::Apply | Mode::Automatic) {
        ensure!(
            git::head(path)? == tree.head && git::current_branch(path)? == tree.branch,
            "checkout moved during inspection"
        );
        git::run(
            &repo.root,
            &[
                "worktree",
                "remove",
                "--",
                path.to_str().context("non-UTF-8 worktree path")?,
            ],
        )?;
    }
    Ok(None)
}
