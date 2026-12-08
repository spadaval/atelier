//! The components of a checkout and of its index, which `check` and the
//! pre-commit hook validate. Neither is cached: they change without a
//! commit.

use super::{entries, listed_files, scan, with, Catalog};
use crate::git;
use crate::records::{CommitReader, Problem};
use anyhow::{Context, Result};
use std::collections::{BTreeMap, BTreeSet};
use std::io::ErrorKind;
use std::path::Path;

const NOT_A_FILE: &str = "the descriptor is not a regular file";

/// The components of the checkout at `root`: its tracked files that are
/// still there and its untracked ones Git does not ignore.
pub fn in_checkout(root: &Path) -> Result<Result<Catalog, Vec<Problem>>> {
    let args = [
        "ls-files",
        "-z",
        "--cached",
        "--others",
        "--exclude-standard",
    ];
    let listed = git::listing_bytes(root, &args)?;
    let deleted = git::listing_bytes(root, &["ls-files", "-z", "--deleted"])?;
    let deleted: BTreeSet<&[u8]> = entries(&deleted).collect();
    let (files, unnamed) = listed_files(entries(&listed).filter(|path| !deleted.contains(path)));
    let scanned = scan(&files, |path| {
        let full = root.join(path);
        match std::fs::symlink_metadata(&full) {
            Ok(meta) if !meta.is_file() => return Ok(Err(NOT_A_FILE.into())),
            Err(error) if error.kind() == ErrorKind::NotFound => {
                return Ok(Err("the file is missing".into()))
            }
            _ => {}
        }
        let bytes = std::fs::read(&full).with_context(|| format!("cannot read {path}"))?;
        Ok(Ok(bytes))
    })?;
    Ok(with(scanned, unnamed))
}

/// The components of the index of the checkout at `root`, as staged:
/// the index Git names in `GIT_INDEX_FILE`, as for a hook, else the
/// checkout's. A descriptor staged as anything but a regular file, such as
/// a symbolic link, is refused, as in a commit.
pub fn in_index(root: &Path, reader: &mut CommitReader) -> Result<Result<Catalog, Vec<Problem>>> {
    let listed = git::listing_bytes(root, &["ls-files", "-z", "--cached", "--stage"])?;
    // Each entry is `<mode> <object> <stage>\t<path>`.
    let mut modes = BTreeMap::new();
    for entry in entries(&listed) {
        let tab = entry.iter().position(|byte| *byte == b'\t');
        let (info, path) = tab
            .map(|tab| (&entry[..tab], &entry[tab + 1..]))
            .with_context(|| "git ls-files --stage printed an entry with no path")?;
        let mode = info.split(|byte| *byte == b' ').next().unwrap_or_default();
        modes.insert(path, mode);
    }
    let (files, unnamed) = listed_files(modes.keys().copied());
    let scanned = scan(&files, |path| {
        if !matches!(modes.get(path.as_bytes()), Some(&(b"100644" | b"100755"))) {
            return Ok(Err(NOT_A_FILE.into()));
        }
        Ok(Ok(reader.staged(path)?))
    })?;
    Ok(with(scanned, unnamed))
}
