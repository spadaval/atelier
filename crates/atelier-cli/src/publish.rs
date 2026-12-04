//! A private operation records its command, written paths, then prepared
//! commit in the worktree's Git administration directory. A resume can
//! therefore finish the original commit/PR without running the mutation twice.
use crate::{commands::Outcome, git, merge, prune, submission, RecordCommand};
use anyhow::{bail, ensure, Context, Result};
use atelier_core::git::{listing, names};
use atelier_core::model::{Config, Named};
use atelier_core::records::{allocate_id, normalize_markdown};
use atelier_core::{say::quoted, Repo};
use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::fs::{self, File, OpenOptions};
use std::path::{Path, PathBuf};

#[derive(Serialize, Deserialize)]
enum Phase {
    Command(RecordCommand),
    Writes(Vec<(String, String)>),
    Behind(String),
    Prepared(String),
}

#[derive(Serialize, Deserialize)]
struct Operation {
    branch: String,
    start: String,
    phase: Phase,
}

fn admin(path: &Path) -> Result<PathBuf> {
    Ok(git::run(path, &["rev-parse", "--absolute-git-dir"])?.into())
}

fn lock(admin: &Path) -> Result<File> {
    let file = OpenOptions::new()
        .read(true)
        .write(true)
        .create(true)
        .truncate(false)
        .open(admin.join("atelier-publish.lock"))?;
    file.try_lock().context("publish operation is locked")?;
    Ok(file)
}

impl Operation {
    fn read(admin: &Path) -> Result<Self> {
        Ok(serde_json::from_reader(
            File::open(admin.join("atelier-publish.json"))
                .context("no publish ownership record")?,
        )?)
    }

    fn save(&self, admin: &Path) -> Result<()> {
        let tmp = tempfile::NamedTempFile::new_in(admin)?;
        serde_json::to_writer(tmp.as_file(), self)?;
        tmp.persist(admin.join("atelier-publish.json"))?;
        Ok(())
    }
}

fn private_path(common: &Path, config: &Config, branch: &str) -> Option<PathBuf> {
    match config.named(branch)? {
        Named::Backlog(slug) if slug.starts_with("publish-") => {
            Some(common.join(format!("atelier-{slug}")))
        }
        _ => None,
    }
}

/// Verify ownership independently of the checkout's name, and take the
/// same nonblocking lock the publisher holds through its forge request.
pub(crate) fn lock_landed(
    path: &Path,
    common: &Path,
    head: &str,
    parents: &HashSet<String>,
    branch: Option<&str>,
    config: &Config,
) -> Result<File> {
    let admin = admin(path)?;
    ensure!(
        admin.join("atelier-publish.json").is_file(),
        "no publish ownership record"
    );
    let lock = lock(&admin)?;
    let operation = Operation::read(&admin)?;
    ensure!(
        private_path(common, config, &operation.branch).as_deref() == Some(path),
        "publish ownership record does not match its worktree"
    );
    ensure!(
        branch.is_none_or(|b| b == operation.branch)
            && matches!(operation.phase, Phase::Prepared(ref expected) | Phase::Behind(ref expected) if expected == head)
            && parents.contains(head),
        "publish head has no confirmed landing"
    );
    Ok(lock)
}

fn fetch(repo: &mut Repo) -> Result<String> {
    if let Some(forge) = repo.base_config()?.forge {
        git::fetch_branch(&repo.root, &forge.remote, &repo.base)?;
        repo.reread_base()?;
        return atelier_core::git::remote_tip(&repo.root, &forge.remote, &repo.base)?
            .context("fetched base has no tracking ref");
    }
    Ok(repo.base_tip.clone())
}

pub fn run(
    repo: &mut Repo,
    command: Option<RecordCommand>,
    resume: Option<&str>,
) -> Result<Outcome> {
    let common = git::common_dir(&repo.root)?;
    if let Some(command) = command {
        if !command.one_shot() {
            return Ok(Outcome::Refused("Write the mission's Result on a backlog branch, run `atelier close <mission>` there, then run `atelier publish`.\n".into()));
        }
        let start = fetch(repo)?;
        let nonce = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)?
            .as_nanos();
        let slug = allocate_id(&format!("publish-{}-{nonce:x}", command.name()), |slug| {
            common.join(format!("atelier-{slug}")).exists()
        })?;
        let branch = repo.base_config()?.backlog_branch(&slug);
        let path = common.join(format!("atelier-{slug}"));
        let path_str = path.to_str().context("non-UTF-8 publish worktree path")?;
        // -b refuses an existing branch. The new worktree is under the
        // common Git directory, outside the caller's worktree and index.
        let mut directory = fs::DirBuilder::new();
        #[cfg(unix)]
        std::os::unix::fs::DirBuilderExt::mode(&mut directory, 0o700);
        directory.create(&path)?;
        if let Err(error) = git::run(
            &repo.root,
            &[
                "-c",
                "core.hooksPath=/dev/null",
                "worktree",
                "add",
                "--quiet",
                "-b",
                &branch,
                "--",
                path_str,
                &start,
            ],
        ) {
            let _ = fs::remove_dir(&path);
            return Err(error);
        }
        let administration = admin(&path)?;
        let locked = lock(&administration)?;
        let op = Operation {
            branch: branch.clone(),
            start,
            phase: Phase::Command(command),
        };
        op.save(&administration)?;
        return continue_private(repo, &path, &branch, locked);
    }
    let config = repo.base_config()?;
    let branch = resume
        .or(repo.branch.as_deref())
        .context("publish needs a backlog branch or a record command")?
        .to_owned();
    ensure!(
        matches!(config.named(&branch), Some(Named::Backlog(_))) && branch != repo.base,
        "publish needs a backlog branch or a record command"
    );
    if let Err(error) = fetch(repo) {
        return resume_message(Err(error), &branch);
    }
    let attached = git::checkout_of(&repo.root, &branch)?;
    if let Some(path) = private_path(&common, &config, &branch).filter(|p| p.exists()) {
        let administration = admin(&path)?;
        let locked = lock(&administration)?;
        return continue_private(repo, &path, &branch, locked);
    }
    let path = attached.context("the backlog branch has no checkout to resume")?;
    ensure!(
        !path.starts_with(&common),
        "private checkout lacks matching publish ownership"
    );
    ensure!(
        git::root(&path)? == path && git::common_dir(&path)? == common,
        "backlog registration does not match its checkout"
    );
    let _lock = lock(&admin(&path)?)?;
    let mut work = Repo::open(&path, repo.caller.clone(), repo.skip)?;
    ensure!(
        work.branch.as_deref() == Some(&branch),
        "backlog checkout moved"
    );
    let result = (|| {
        let paths = batch_paths(&path)?;
        if let Some(why) = unfinished_item(&mut work, &paths)? {
            return Ok(Outcome::Refused(why));
        }
        commit_records(&work, &paths, &branch)?;
        submission::commit(&work, Vec::new(), None, "Trim published records")?;
        work.reread_base()?;
        let head = git::head(&path)?;
        if git::is_ancestor(&path, &head, &work.base_tip)?
            && !prune::merge_parents(&work)?.contains(&head)
        {
            return Ok(Outcome::Refused(format!(
                "Branch {branch} has no changes to publish.\n"
            )));
        }
        merge::merge(&path, repo.caller.clone(), None, repo.skip)
    })();
    resume_message(result, &branch)
}

fn resume_message(result: Result<Outcome>, branch: &str) -> Result<Outcome> {
    let next = format!(
        "Resume with `atelier publish --resume {}`.\n",
        quoted(branch)
    );
    match result {
        Ok(Outcome::NotYet(text) | Outcome::Behind(text)) => Ok(Outcome::NotYet(text + &next)),
        Ok(Outcome::Rule(refused)) => Ok(Outcome::Refused(
            crate::commands::refusal_text(refused) + &next,
        )),
        Ok(Outcome::Refused(text)) => Ok(Outcome::Refused(text + &next)),
        Ok(Outcome::Unnamed(text)) => Ok(Outcome::Unnamed(text + &next)),
        Err(error) => Err(anyhow::anyhow!("{error:#}\n{}", next.trim_end())),
        done => done,
    }
}

fn continue_private(repo: &mut Repo, path: &Path, branch: &str, locked: File) -> Result<Outcome> {
    let result = (|| {
        let admin = admin(path)?;
        let mut op = Operation::read(&admin)?;
        ensure!(
            op.branch == branch
                && git::root(path)? == path
                && git::common_dir(path)? == git::common_dir(&repo.root)?,
            "publish ownership does not match checkout"
        );
        let mut work = Repo::open(path, repo.caller.clone(), repo.skip)?;
        if work.branch.as_deref() != Some(branch) {
            ensure!(
                work.branch.is_none()
                    && matches!(&op.phase, Phase::Prepared(head) | Phase::Behind(head) if git::head(path).ok().as_ref() == Some(head) && prune::merge_parents(&work)?.contains(head)),
                "publish checkout moved"
            );
            return Ok(Outcome::Done(format!("{branch} already landed.\n")));
        }
        if let Phase::Command(command) = op.phase {
            ensure!(
                git::head(path)? == op.start && prune::dirt(path, false)?.is_none(),
                "private checkout changed before its mutation was recorded: {}",
                path.display()
            );
            let (result, files) = work.prepare_records(|repo| command.apply(repo))?;
            match result {
                Outcome::Written(_) | Outcome::Done(_) => (),
                refusal => return Ok(refusal),
            }
            op.phase = Phase::Writes(files);
            op.save(&admin)?;
        }
        if let Phase::Writes(files) = &op.phase {
            let paths: Vec<_> = files.iter().map(|(path, _)| path.clone()).collect();
            let head = git::head(path)?;
            if head == op.start {
                install_records(&work, &op.start, files)?;
                commit_records(&work, &paths, branch)?;
            } else {
                // The process may have stopped between committing and saving Prepared.
                ensure!(
                    git::run(path, &["rev-parse", "HEAD^"])? == op.start
                        && git::changed(path, &op.start, &head)?
                            .iter()
                            .all(|p| paths.contains(p)),
                    "private publish head changed unexpectedly"
                );
            }
            let head = git::head(path)?;
            if head == op.start {
                ensure!(
                    prune::dirt(path, false)?.is_none(),
                    "private checkout holds local changes"
                );
                git::run(
                    &repo.root,
                    &["worktree", "remove", "--", path.to_str().unwrap()],
                )?;
                git::delete_branch(&repo.root, branch, &head)?;
                return Ok(Outcome::Done(
                    "The requested records are already up to date.\n".into(),
                ));
            }
            op.phase = Phase::Prepared(head);
            op.save(&admin)?;
        }
        if let Phase::Behind(expected) = &op.phase {
            let head = git::head(path)?;
            if head == *expected {
                // The forge requires a current branch. Only update our own
                // prepared worktree and never overwrite an ignored local file.
                if !git::is_ancestor(path, expected, &work.base_tip)? {
                    ensure!(
                        prune::dirt(path, false)?.is_none(),
                        "finish or abort the base merge in {}",
                        path.display()
                    );
                    git::run(
                        path,
                        &[
                            "-c",
                            "core.hooksPath=/dev/null",
                            "merge",
                            "--no-edit",
                            "--no-overwrite-ignore",
                            &work.base_tip,
                        ],
                    )
                    .with_context(|| format!("resolve the base merge in {}", path.display()))?;
                }
            } else {
                // A crash after merging, or the author's conflict resolution.
                let parents = git::run(path, &["show", "-s", "--format=%P", "HEAD"])?;
                let parents: Vec<_> = parents.split_whitespace().collect();
                ensure!(
                    parents.len() == 2
                        && parents[0] == expected
                        && git::is_ancestor(path, parents[1], &work.base_tip)?,
                    "publish head moved outside the required base merge"
                );
            }
            op.phase = Phase::Prepared(git::head(path)?);
            op.save(&admin)?;
        }
        let head = git::head(path)?;
        ensure!(
            matches!(&op.phase, Phase::Prepared(expected) if expected == &head),
            "prepared publish head moved"
        );
        match merge::merge(path, repo.caller.clone(), None, repo.skip)? {
            Outcome::Behind(_) => {
                op.phase = Phase::Behind(head);
                op.save(&admin)?;
                Ok(Outcome::NotYet(format!("The forge requires {branch} to be current with {}. Resuming updates its private checkout.\n", repo.base)))
            }
            outcome => Ok(outcome),
        }
    })();
    drop(locked);
    let result = resume_message(result, branch)?;
    if let Outcome::Done(mut text) = result {
        if path.exists() {
            let _merge = merge::lock(&repo.root)?;
            repo.reread_base()?;
            text += &prune::after_merge(repo)?;
            if path.exists() {
                text += &format!("Kept private checkout {}. Resume cleanup with `atelier publish --resume {}`.\n", path.display(), quoted(branch));
            }
        }
        return Ok(Outcome::Done(text));
    }
    Ok(result)
}

/// Install each journaled file atomically. After interruption each path is
/// either the original or the prepared copy. Preserve any third version.
fn install_records(repo: &Repo, start: &str, files: &[(String, String)]) -> Result<()> {
    use atelier_core::records::{CommitReader, ReadError};
    use std::io::Write;
    let mut original = CommitReader::new(&repo.root);
    for (name, text) in files {
        let path = repo.root.join(name);
        let current = match fs::symlink_metadata(&path) {
            Ok(meta) if meta.is_file() => Some(fs::read_to_string(&path)?),
            Ok(_) => bail!("expected a regular record at {name}"),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => None,
            Err(e) => return Err(e.into()),
        };
        if current.as_ref() == Some(text) {
            continue;
        }
        let before = match original.text(start, name) {
            Ok(text) => Some(text),
            Err(ReadError::Missing { .. }) => None,
            Err(error) => return Err(error.into()),
        };
        ensure!(
            current == before,
            "local changes to {name} differ from the prepared record"
        );
        let parent = path.parent().context("record has no directory")?;
        fs::create_dir_all(parent)?;
        // Keep a killed writer's partial file outside the checkout. An
        // owned worktree and its registration live on the same filesystem.
        let mut tmp = tempfile::NamedTempFile::new_in(admin(&repo.root)?)?;
        if let Ok(meta) = fs::metadata(&path) {
            tmp.as_file().set_permissions(meta.permissions())?;
        }
        tmp.write_all(text.as_bytes())?;
        tmp.persist(path)?;
    }
    Ok(())
}

/// Filing commands deliberately leave prose for the author. Check both
/// local files and items already committed on this backlog branch.
fn unfinished_item(repo: &mut Repo, dirty: &[String]) -> Result<Option<String>> {
    let fork = git::run(&repo.root, &["merge-base", "HEAD", &repo.base_tip])?;
    let mut changed = git::changed(&repo.root, &fork, "HEAD")?;
    changed.extend_from_slice(dirty);
    changed.sort();
    changed.dedup();
    for path in changed {
        let Some(id) = atelier_core::repo::item_of_record(&path) else {
            continue;
        };
        if !repo.root.join(&path).is_file() || repo.item_at(&fork, id)?.is_some() {
            continue;
        }
        let item = repo.store().item(id)?;
        for section in ["Done when", "Scope"] {
            if item
                .section(section)
                .is_none_or(|text| text.trim().is_empty())
            {
                return Ok(Some(format!(
                    "Write the {section} section in {path} before publishing the new item.\n"
                )));
            }
        }
    }
    Ok(None)
}

/// A batch may have freshly authored record files or staged attachments.
/// Unrelated files and partially staged records require a decision by the author.
fn batch_paths(root: &Path) -> Result<Vec<String>> {
    let status = listing(
        root,
        &[
            "status",
            "--porcelain=v1",
            "-z",
            "--no-renames",
            "--untracked-files=all",
        ],
    )?;
    let entries = names(&status);
    let staged = |entry: &str| !matches!(entry.as_bytes()[0], b' ' | b'?');
    let staged_batch = entries.iter().any(|entry| staged(entry));
    let mut paths = Vec::new();
    for entry in &entries {
        let (xy, file) = entry.split_at(3);
        let planning = atelier_core::repo::is_planning(file);
        let record = atelier_core::records::is_record(file);
        ensure!(
            planning && (record || staged(entry)),
            "commit, stage explicitly, or move unrelated change {file} before publishing"
        );
        ensure!(
            xy == "?? " || xy.as_bytes()[0] == b' ' || xy.as_bytes()[1] == b' ',
            "{file} has both staged and unstaged changes"
        );
        ensure!(
            !staged_batch || staged(entry),
            "stage {file} or put it aside before publishing the staged batch"
        );
        paths.push(file.into());
    }
    Ok(paths)
}

fn commit_records(repo: &Repo, paths: &[String], branch: &str) -> Result<()> {
    let staged = git::staged_changes(&repo.root, ".atelier")?;
    for path in paths.iter().filter(|path| path.ends_with(".md")) {
        let file = repo.root.join(path);
        match fs::symlink_metadata(&file) {
            Ok(meta) if meta.is_file() => {
                let text = fs::read_to_string(&file)?;
                let normalized = normalize_markdown(&text);
                if normalized != text {
                    fs::write(file, normalized)?;
                    if staged.contains(path) {
                        git::run(&repo.root, &["--literal-pathspecs", "add", "--", path])?;
                    }
                }
            }
            Ok(_) => bail!("expected a regular Markdown record at {path}"),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => (),
            Err(e) => return Err(e.into()),
        }
    }
    // Trimming can bring a staged or unstaged record back to its HEAD bytes.
    let changed = atelier_core::repo::planning(&repo.root)?;
    let paths: Vec<_> = paths
        .iter()
        .filter(|p| changed.contains(p))
        .map(String::as_str)
        .collect();
    if !paths.is_empty() {
        atelier_core::git::commit_paths(
            &repo.root,
            &paths,
            &format!("Publish records on {branch}"),
            repo.skip,
        )?;
    }
    Ok(())
}
