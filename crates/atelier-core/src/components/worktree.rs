//! The components of a checkout and of its index, which `check` and the
//! pre-commit hook validate. Neither is cached: they change without a
//! commit.

use super::{scan, Catalog};
use crate::git;
use crate::records::{CommitReader, Problem};
use anyhow::{Context, Result};
use std::collections::BTreeSet;
use std::io::ErrorKind;
use std::path::Path;

/// The components of the checkout at `root`: its tracked files that are
/// still there and its untracked ones Git does not ignore.
pub fn in_checkout(root: &Path) -> Result<Result<Catalog, Vec<Problem>>> {
    let listed = git::listing(
        root,
        &[
            "ls-files",
            "-z",
            "--cached",
            "--others",
            "--exclude-standard",
        ],
    )?;
    let deleted: BTreeSet<String> =
        git::names(&git::listing(root, &["ls-files", "-z", "--deleted"])?)
            .into_iter()
            .collect();
    let files: BTreeSet<String> = (git::names(&listed).into_iter())
        .filter(|path| !deleted.contains(path))
        .collect();
    scan(&files, |path| {
        let full = root.join(path);
        match std::fs::symlink_metadata(&full) {
            Ok(meta) if !meta.is_file() => {
                return Ok(Err("the descriptor is not a regular file".into()))
            }
            Err(error) if error.kind() == ErrorKind::NotFound => {
                return Ok(Err("the file is missing".into()))
            }
            _ => {}
        }
        let bytes = std::fs::read(&full).with_context(|| format!("cannot read {path}"))?;
        Ok(Ok(bytes))
    })
}

/// The components of the index of the checkout at `root`, as staged:
/// the index Git names in `GIT_INDEX_FILE`, as for a hook, else the
/// checkout's.
pub fn in_index(root: &Path, reader: &mut CommitReader) -> Result<Result<Catalog, Vec<Problem>>> {
    let listed = git::listing(root, &["ls-files", "-z", "--cached"])?;
    let files: BTreeSet<String> = git::names(&listed).into_iter().collect();
    scan(&files, |path| Ok(Ok(reader.staged(path)?)))
}
