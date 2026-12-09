//! A commit's components, read through an untracked cache in the Git
//! directory every worktree shares, keyed by the commit's tree: the same
//! tree always holds the same components, so an entry is never stale.
//! Anything wrong with the cache, a version this tool does not write, a
//! file that does not parse, or a directory it cannot write, only means
//! the components are read from the commit again.

use super::{checked, entries, listed_files, scan, validate, with, Catalog, Component};
use crate::git;
use crate::records::{CommitReader, Problem, ReadError};
use anyhow::Result;
use serde::{Deserialize, Serialize};
use std::io::Write;
use std::path::{Path, PathBuf};

/// The cache's name in the Git common directory.
pub const CACHE_FILE: &str = "atelier-components-cache.json";

/// The format this tool writes and reads; a cache of another is rebuilt.
pub const CACHE_VERSION: u32 = 1;

/// How many trees the cache keeps, the latest first.
const KEPT: usize = 16;

#[derive(Serialize, Deserialize)]
struct Cache {
    cache_version: u32,
    entries: Vec<CacheEntry>,
}

#[derive(Serialize, Deserialize)]
struct CacheEntry {
    tree: String,
    components: Vec<Component>,
}

/// The components `commit` holds, in the repository at `root`, validated:
/// the catalog, or every problem found, each named by its path from the
/// root. `commit` is resolved once to the commit it names, and every read
/// is of that commit, so a ref that moves meanwhile changes nothing. A
/// valid catalog is cached by the commit's tree, and a cached one is
/// validated as one read from the commit is, so an entry that fails is
/// read again.
pub fn at_commit(
    root: &Path,
    reader: &mut CommitReader,
    commit: &str,
) -> Result<Result<Catalog, Vec<Problem>>> {
    let commit = git::run(
        root,
        &["rev-parse", "--verify", &format!("{commit}^{{commit}}")],
    )?;
    at_object(root, reader, &commit)
}

/// [`at_commit`] for a tree, or anything Git peels to one, such as the
/// tree a virtual merge writes, which no commit holds yet. `tree` is
/// resolved once to the tree it names, and only that tree is read.
pub fn at_tree(
    root: &Path,
    reader: &mut CommitReader,
    tree: &str,
) -> Result<Result<Catalog, Vec<Problem>>> {
    let tree = git::run(
        root,
        &["rev-parse", "--verify", &format!("{tree}^{{tree}}")],
    )?;
    at_object(root, reader, &tree)
}

/// The components of `commit`, a commit's or a tree's full ID, read
/// through the cache.
fn at_object(
    root: &Path,
    reader: &mut CommitReader,
    commit: &str,
) -> Result<Result<Catalog, Vec<Problem>>> {
    let tree = git::run(
        root,
        &["rev-parse", "--verify", &format!("{commit}^{{tree}}")],
    )?;
    let path = cache_path(root);
    if let Some(components) = path.as_deref().and_then(|path| cached(path, &tree)) {
        let exists = |file: &str| exists_at(reader, commit, file);
        let problems = validate(&components, exists)?;
        if let Ok(catalog) = checked(components, problems) {
            return Ok(Ok(catalog));
        }
    }
    let listed = git::listing_bytes(
        root,
        &["ls-tree", "-r", "-z", "--name-only", "--full-tree", commit],
    )?;
    let (files, unnamed) = listed_files(entries(&listed));
    let scanned = scan(&files, |file| match reader.bytes(commit, file) {
        Ok(bytes) => Ok(Ok(bytes)),
        Err(error @ ReadError::NotAFile { .. }) => Ok(Err(error.to_string())),
        Err(error) => Err(error.into()),
    })?;
    let scanned = with(scanned, unnamed);
    if let (Some(path), Ok(catalog)) = (&path, &scanned) {
        store(path, &tree, catalog);
    }
    Ok(scanned)
}

/// Whether `commit` has an entry at `path` other than a directory, as
/// `git ls-tree -r` lists it.
fn exists_at(reader: &mut CommitReader, commit: &str, path: &str) -> Result<bool> {
    match reader.bytes(commit, path) {
        Err(ReadError::NotAFile { mode, .. }) => Ok(mode != "40000"),
        Ok(_) => Ok(true),
        Err(ReadError::Missing { .. }) => Ok(false),
        Err(error) => Err(error.into()),
    }
}

/// The cache's path, when Git names its common directory.
fn cache_path(root: &Path) -> Option<PathBuf> {
    let args = ["rev-parse", "--path-format=absolute", "--git-common-dir"];
    let dir = git::run(root, &args).ok()?;
    Some(PathBuf::from(dir).join(CACHE_FILE))
}

/// The cache at `path`, where it reads and is of this tool's version.
fn read(path: &Path) -> Option<Cache> {
    let text = std::fs::read(path).ok()?;
    let cache: Cache = serde_json::from_slice(&text).ok()?;
    (cache.cache_version == CACHE_VERSION).then_some(cache)
}

/// The components cached for `tree` at `path`, if there are any, not yet
/// validated.
fn cached(path: &Path, tree: &str) -> Option<Vec<Component>> {
    let entry = read(path)?
        .entries
        .into_iter()
        .find(|entry| entry.tree == tree)?;
    Some(entry.components)
}

/// Puts `catalog` first in the cache at `path` as `tree`'s, keeping the
/// latest [`KEPT`] trees, by replacing the file whole. A failure is
/// passed over: the cache only saves work.
fn store(path: &Path, tree: &str, catalog: &Catalog) {
    let mut entries = read(path).map(|cache| cache.entries).unwrap_or_default();
    entries.retain(|entry| entry.tree != tree);
    entries.insert(
        0,
        CacheEntry {
            tree: tree.to_string(),
            components: catalog.components().cloned().collect(),
        },
    );
    entries.truncate(KEPT);
    let cache = Cache {
        cache_version: CACHE_VERSION,
        entries,
    };
    let _ = replace(path, &cache);
}

fn replace(path: &Path, cache: &Cache) -> Result<()> {
    let dir = path.parent().expect("the cache is in a directory");
    let mut file = tempfile::NamedTempFile::new_in(dir)?;
    file.write_all(&serde_json::to_vec(cache)?)?;
    file.persist(path)?;
    Ok(())
}
