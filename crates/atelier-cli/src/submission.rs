//! Commit the records a submission owns, including whitespace fixes to
//! Markdown already committed on the branch.
use crate::git;
use anyhow::{ensure, Context, Result};
use atelier_core::git::{listing, names};
use atelier_core::records::{normalize_markdown, CommitReader, ReadError};
use atelier_core::repo::write_and_commit;
use atelier_core::Repo;
use std::fs;
use std::path::Path;

/// `written` holds the command's own rendered records. An item submission
/// also commits local edits under `item_dir`. Everywhere else only the
/// committed version is eligible for normalization.
pub fn commit(
    repo: &Repo,
    mut written: Vec<(String, String)>,
    item_dir: Option<&str>,
    message: &str,
) -> Result<()> {
    let root = &repo.root;
    let fork = git::run(root, &["merge-base", &repo.base_tip, "HEAD"])?;
    let dirty = git::uncommitted(root)?;
    let mut reader = CommitReader::new(root);
    let in_item = |path: &str| item_dir.is_some_and(|dir| Path::new(path).starts_with(dir));
    for path in changed_markdown(root, &format!("{fork}..HEAD"), ".atelier")? {
        if in_item(&path) || written.iter().any(|(file, _)| *file == path) {
            continue;
        }
        let text = match reader.text("HEAD", &path) {
            Ok(text) => text,
            Err(ReadError::NotAFile { .. }) => continue,
            Err(error) => return Err(error.into()),
        };
        let normalized = normalize_markdown(&text);
        if normalized != text {
            ensure!(
                !dirty.contains(&path),
                "Commit or stash the local changes to {path} so submit can trim the committed record."
            );
            written.push((path, normalized));
        }
    }
    if let Some(dir) = item_dir {
        let mut changed = changed_markdown(root, &fork, dir)?;
        let pattern = format!(":(glob){dir}/**/*.md");
        changed.extend(names(&listing(
            root,
            &[
                "ls-files",
                "-z",
                "--others",
                "--exclude-standard",
                "--",
                &pattern,
            ],
        )?));
        for path in changed {
            if written.iter().any(|(file, _)| *file == path) {
                continue;
            }
            let file = root.join(&path);
            if fs::symlink_metadata(&file)?.is_file() {
                let text =
                    fs::read_to_string(file).with_context(|| format!("cannot read {path}"))?;
                let normalized = normalize_markdown(&text);
                if text != normalized {
                    written.push((path, normalized));
                }
            }
        }
    }
    let mut paths: Vec<_> = written
        .iter()
        .map(|(path, _)| path.as_str())
        .filter(|path| !in_item(path))
        .collect();
    paths.extend(item_dir);
    if !paths.is_empty() {
        write_and_commit(repo, &written, &paths, message)?;
    }
    Ok(())
}

/// Tracked Markdown at the destination of a diff, excluding deletions.
/// `range` is a commit pair, or a single commit to compare to the checkout.
fn changed_markdown(root: &Path, range: &str, dir: &str) -> Result<Vec<String>> {
    let pattern = format!(":(glob){dir}/**/*.md");
    let args = [
        "diff",
        "--name-only",
        "-z",
        "--no-renames",
        "--diff-filter=AMT",
        range,
        "--",
        &pattern,
    ];
    Ok(names(&listing(root, &args)?))
}
