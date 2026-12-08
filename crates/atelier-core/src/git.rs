//! The one place a `git` program is started, for every caller in the
//! workspace but the tests and the Desk's build script: the Git calls a
//! [`Repo`](crate::Repo) and the actions here make, the helpers
//! `atelier-cli`'s own Git calls are built on, the record reader's
//! `cat-file --batch`, and the Desk's fetch, clone and push. `run` and
//! `current_branch` are copied from `text` and `checkout_branch` in
//! `crates/atelier-cli/src/commands/git.rs`, trimmed to plain errors; the
//! rest is new.

use crate::skip::{Skip, VARIABLE};
use anyhow::{bail, Context, Result};
use std::collections::HashSet;
use std::fs::File;
use std::io::{Read, Seek, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, ExitStatus, Output, Stdio};
use std::time::{Duration, Instant};

/// A Git command run in `repo`.
pub fn git(repo: &Path) -> Command {
    let mut command = Command::new("git");
    command.current_dir(repo).arg("--no-replace-objects");
    command
}

/// `command`, set to ask nothing of a terminal: no prompt for credentials,
/// and ssh in batch mode, so a remote that wants a password or a host key
/// confirmed fails instead of waiting. A caller with no one at a terminal,
/// as the Desk, chooses it; the `atelier` command's calls do not.
pub fn unattended(command: &mut Command) -> &mut Command {
    command
        .env("GIT_TERMINAL_PROMPT", "0")
        .env("GIT_SSH_COMMAND", "ssh -o BatchMode=yes")
}

/// What a Git command printed and how it ended, with `input` on its stdin.
pub fn output(repo: &Path, args: &[&str], input: Option<&str>) -> Result<Output> {
    let mut child = git(repo)
        .args(args)
        .stdin(if input.is_some() {
            Stdio::piped()
        } else {
            Stdio::null()
        })
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .with_context(|| format!("cannot start git {}", args.join(" ")))?;
    if let Some(input) = input {
        // Inputs are one record, small enough not to block on the output.
        let mut stdin = child.stdin.take().expect("stdin is piped");
        stdin.write_all(input.as_bytes())?;
    }
    Ok(child.wait_with_output()?)
}

/// The trimmed output of a Git command that must succeed.
pub fn run(repo: &Path, args: &[&str]) -> Result<String> {
    run_with(repo, args, None)
}

/// [`run`], with `input` on its stdin.
pub fn run_with(repo: &Path, args: &[&str], input: Option<&str>) -> Result<String> {
    Ok(listing_with(repo, args, input)?.trim().to_string())
}

/// The output of a Git command that must succeed, untrimmed, as a list
/// separated by NULs needs: a leading space can be part of its first entry.
pub fn listing(repo: &Path, args: &[&str]) -> Result<String> {
    listing_with(repo, args, None)
}

fn listing_with(repo: &Path, args: &[&str], input: Option<&str>) -> Result<String> {
    listed(args, output(repo, args, input)?)
}

/// [`listing`], with Git killed at `deadline`, which is then an error.
pub(crate) fn listing_until(
    repo: &Path,
    args: &[&str],
    deadline: Option<Instant>,
) -> Result<String> {
    if deadline.is_none() {
        return listing(repo, args);
    }
    // Files, as a pipe that fills would stop Git before it could exit.
    let (mut stdout, mut stderr) = (tempfile::tempfile()?, tempfile::tempfile()?);
    let mut child = git(repo)
        .args(args)
        .stdin(Stdio::null())
        .stdout(stdout.try_clone()?)
        .stderr(stderr.try_clone()?)
        .spawn()
        .with_context(|| format!("cannot start git {}", args.join(" ")))?;
    let status = wait(&mut child, deadline)?
        .with_context(|| format!("git {} did not finish by its deadline", args.join(" ")))?;
    let output = Output {
        status,
        stdout: read_all(&mut stdout)?,
        stderr: read_all(&mut stderr)?,
    };
    listed(args, output)
}

/// What `git` printed, run with `args`, where it succeeded.
fn listed(args: &[&str], output: Output) -> Result<String> {
    Ok(String::from_utf8(listed_bytes(args, output)?)?)
}

/// [`listed`], as bytes.
fn listed_bytes(args: &[&str], output: Output) -> Result<Vec<u8>> {
    if !output.status.success() {
        bail!(
            "git {} failed: {}",
            args.join(" "),
            String::from_utf8_lossy(&output.stderr).trim()
        );
    }
    Ok(output.stdout)
}

/// [`listing`], as bytes: the paths Git lists need not be UTF-8.
pub fn listing_bytes(repo: &Path, args: &[&str]) -> Result<Vec<u8>> {
    listed_bytes(args, output(repo, args, None)?)
}

/// Everything written to `file`, from its start.
pub(crate) fn read_all(file: &mut File) -> std::io::Result<Vec<u8>> {
    file.rewind()?;
    let mut bytes = Vec::new();
    file.read_to_end(&mut bytes)?;
    Ok(bytes)
}

/// Waits for `child` to exit, or until `deadline`, when it is killed and
/// `None` is returned.
pub(crate) fn wait(
    child: &mut Child,
    deadline: Option<Instant>,
) -> std::io::Result<Option<ExitStatus>> {
    let Some(deadline) = deadline else {
        return child.wait().map(Some);
    };
    loop {
        if let Some(status) = child.try_wait()? {
            return Ok(Some(status));
        }
        let now = Instant::now();
        if now >= deadline {
            child.kill()?;
            child.wait()?;
            return Ok(None);
        }
        std::thread::sleep((deadline - now).min(Duration::from_millis(20)));
    }
}

/// The top of the checkout `dir` is in.
pub fn root(dir: &Path) -> Result<PathBuf> {
    let output = output(dir, &["rev-parse", "--show-toplevel"], None)?;
    if !output.status.success() {
        bail!(
            "this is not a Git checkout: {}",
            String::from_utf8_lossy(&output.stderr).trim()
        );
    }
    Ok(PathBuf::from(String::from_utf8(output.stdout)?.trim()))
}

/// The branch checked out, or `None` on a detached HEAD.
pub fn current_branch(repo: &Path) -> Result<Option<String>> {
    let output = output(repo, &["symbolic-ref", "--quiet", "HEAD"], None)?;
    if output.status.code() == Some(1) {
        return Ok(None);
    }
    if !output.status.success() {
        bail!(
            "cannot read the checked-out branch: {}",
            String::from_utf8_lossy(&output.stderr).trim()
        );
    }
    let reference = String::from_utf8(output.stdout)?;
    Ok(reference
        .trim_end_matches('\n')
        .strip_prefix("refs/heads/")
        .map(str::to_string))
}

/// The commit the local branch `name` points at, if it exists.
pub fn branch_tip(repo: &Path, name: &str) -> Result<Option<String>> {
    let reference = format!("refs/heads/{name}^{{commit}}");
    let output = output(
        repo,
        &["rev-parse", "--verify", "--quiet", &reference],
        None,
    )?;
    Ok(output
        .status
        .success()
        .then(|| String::from_utf8_lossy(&output.stdout).trim().to_string()))
}

/// The commit the remote-tracking branch `remote`/`name` points at, if it
/// exists.
pub fn remote_tip(repo: &Path, remote: &str, name: &str) -> Result<Option<String>> {
    let reference = format!("refs/remotes/{remote}/{name}^{{commit}}");
    let output = output(
        repo,
        &["rev-parse", "--verify", "--quiet", &reference],
        None,
    )?;
    Ok(output
        .status
        .success()
        .then(|| String::from_utf8_lossy(&output.stdout).trim().to_string()))
}

/// Every remote-tracking branch of `remote`, by its name on the remote,
/// with the commit it points at.
pub fn remote_branches(repo: &Path, remote: &str) -> Result<Vec<(String, String)>> {
    let listed = run(
        repo,
        &[
            "for-each-ref",
            "--format=%(refname) %(objectname)",
            &format!("refs/remotes/{remote}/"),
        ],
    )?;
    let prefix = format!("refs/remotes/{remote}/");
    Ok(listed
        .lines()
        .filter_map(|line| line.rsplit_once(' '))
        .filter_map(|(name, tip)| Some((name.strip_prefix(&prefix)?, tip)))
        .filter(|(name, _)| *name != "HEAD")
        .map(|(name, tip)| (name.to_string(), tip.to_string()))
        .collect())
}

/// Whether this clone has the commit `commit`.
pub fn has_commit(repo: &Path, commit: &str) -> Result<bool> {
    let object = format!("{commit}^{{commit}}");
    Ok(output(repo, &["cat-file", "-e", &object], None)?
        .status
        .success())
}

/// Whether `commit` is in the history of `of`.
pub fn is_ancestor(repo: &Path, commit: &str, of: &str) -> Result<bool> {
    let output = output(repo, &["merge-base", "--is-ancestor", commit, of], None)?;
    match output.status.code() {
        Some(0) => Ok(true),
        Some(1) => Ok(false),
        _ => bail!(
            "git merge-base --is-ancestor failed: {}",
            String::from_utf8_lossy(&output.stderr).trim()
        ),
    }
}

/// `message` with [`Skip::trailers`] in its trailer paragraph: one for
/// each rule `skip` passed, and the thread that passed them.
pub fn with_skips(repo: &Path, message: &str, skip: &Skip) -> Result<String> {
    let trailers = skip.trailers();
    if trailers.is_empty() {
        return Ok(message.to_string());
    }
    let mut args = vec!["interpret-trailers"];
    for trailer in &trailers {
        args.extend(["--trailer", trailer]);
    }
    run_with(repo, &args, Some(message))
}

/// Commits the changes under `paths`, and only those, including new files,
/// with a trailer for each rule `skip` passed. When the commit fails, as
/// when a hook refuses it, the index under `paths` is put back as it was.
pub fn commit_paths(repo: &Path, paths: &[&str], message: &str, skip: &Skip) -> Result<()> {
    // With no path, `git commit --` would commit whatever is staged.
    if paths.is_empty() {
        bail!("there is nothing of this command's to commit");
    }
    let literal: Vec<_> = paths
        .iter()
        .map(|path| format!(":(literal){path}"))
        .collect();
    let on_paths = |args: &[&'static str]| -> Vec<&str> {
        args.iter()
            .copied()
            .chain(["--"])
            .chain(literal.iter().map(String::as_str))
            .collect()
    };
    let staged = output(repo, &on_paths(&["ls-files", "--stage", "-z"]), None)?;
    if !staged.status.success() {
        bail!(
            "git ls-files failed: {}",
            String::from_utf8_lossy(&staged.stderr).trim()
        );
    }
    let message = with_skips(repo, message, skip)?;
    let mut commit = vec!["commit", "--quiet", "-m", &message, "--"];
    commit.extend(literal.iter().map(String::as_str));
    // A path already staged for deletion is absent from both the checkout
    // and the index. Git rejects it as an add pathspec, but commit -- <path>
    // includes the deletion, staged or not.
    let mut add = vec!["add", "--"];
    for (path, spec) in paths.iter().zip(&literal) {
        match std::fs::symlink_metadata(repo.join(path)) {
            Ok(_) => add.push(spec),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => (),
            Err(e) => return Err(e.into()),
        }
    }
    let committed = (|| {
        if add.len() > 2 {
            run(repo, &add)?;
        }
        relayed(repo, &commit, skip)
    })();
    if committed.is_err() {
        let unstage = on_paths(&["rm", "--cached", "-r", "-q", "--ignore-unmatch"]);
        let _ = run(repo, &unstage);
        let staged = String::from_utf8_lossy(&staged.stdout);
        let _ = run_with(repo, &["update-index", "-z", "--index-info"], Some(&staged));
    }
    committed.map(drop)
}

/// Runs a Git command that must succeed, and passes on to stderr what it
/// printed, which is a hook's output, as the rules a hook skipped. The
/// hooks it runs are given `skip`'s reason, or none, whatever this process
/// was given.
pub fn relayed(repo: &Path, args: &[&str], skip: &Skip) -> Result<()> {
    let mut command = git(repo);
    command.args(args).stdin(Stdio::null());
    match skip.reason() {
        Some(reason) => command.env(VARIABLE, reason),
        None => command.env_remove(VARIABLE),
    };
    let output = command
        .output()
        .with_context(|| format!("cannot start git {}", args.join(" ")))?;
    if !output.status.success() {
        bail!(
            "git {} failed: {}",
            args.join(" "),
            String::from_utf8_lossy(&output.stderr).trim()
        );
    }
    let mut stderr = std::io::stderr();
    let _ = stderr.write_all(&output.stdout);
    let _ = stderr.write_all(&output.stderr);
    Ok(())
}

/// The entries of a list separated by NULs, as Git's `-z` prints it.
pub fn names(listed: &str) -> Vec<String> {
    listed
        .split('\0')
        .filter(|name| !name.is_empty())
        .map(str::to_string)
        .collect()
}

/// The tracked files of the checkout whose changes are not committed,
/// staged or not. An untracked file is no commit's, so it is not listed.
pub fn uncommitted(repo: &Path) -> Result<Vec<String>> {
    let listed = listing(
        repo,
        &[
            "status",
            "--porcelain=v1",
            "-z",
            "--no-renames",
            "--untracked-files=no",
        ],
    )?;
    // Each entry is two status letters, a space and the path.
    Ok(names(&listed)
        .into_iter()
        .filter_map(|entry| entry.get(3..).map(str::to_string))
        .collect())
}

/// The files under `dir` that Git does not track, ignored or not.
pub fn untracked(repo: &Path, dir: &str) -> Result<Vec<String>> {
    let listed = listing(repo, &["ls-files", "--others", "-z", "--", dir])?;
    Ok(names(&listed))
}

/// The paths under `dirs` whose files in the checkout or in its index
/// differ from the commit `from`, committed or not, and the files there Git
/// does not track.
pub fn changed_since(repo: &Path, from: &str, dirs: &[&str]) -> Result<Vec<String>> {
    let args = ["diff", "--name-only", "-z", "--no-renames", from, "--"];
    let mut paths = names(&listing(repo, &[&args[..], dirs].concat())?);
    let staged = [
        "diff",
        "--cached",
        "--name-only",
        "-z",
        "--no-renames",
        from,
        "--",
    ];
    paths.extend(names(&listing(repo, &[&staged[..], dirs].concat())?));
    for dir in dirs {
        paths.extend(untracked(repo, dir)?);
    }
    paths.sort();
    paths.dedup();
    Ok(paths)
}

/// The tree produced by Git, including any paths with unresolved conflicts.
pub struct MergedTree {
    pub tree: String,
    /// On a conflicted merge, the affected paths Git could name.
    pub conflicts: Option<Vec<String>>,
}

/// Virtually merge `theirs` into `ours`, without touching a checkout or index.
pub fn merge_tree(repo: &Path, ours: &str, theirs: &str) -> Result<MergedTree> {
    let args = [
        "merge-tree",
        "--write-tree",
        "--name-only",
        "--no-messages",
        "-z",
        ours,
        theirs,
    ];
    let output = output(repo, &args, None)?;
    let listed = String::from_utf8(output.stdout)?;
    let mut fields = names(&listed).into_iter();
    match (output.status.code(), fields.next()) {
        (Some(0 | 1), Some(tree)) => Ok(MergedTree {
            tree,
            conflicts: (output.status.code() == Some(1)).then(|| fields.collect()),
        }),
        _ => bail!(
            "git merge-tree failed: {}",
            String::from_utf8_lossy(&output.stderr).trim()
        ),
    }
}

/// The paths that differ between the commits `from` and `to`, changed
/// submodule pointers included whatever Git is told to ignore, since a
/// change hidden here would read as no change at all.
pub fn changed(repo: &Path, from: &str, to: &str) -> Result<Vec<String>> {
    let listed = listing(
        repo,
        &[
            "diff",
            "--name-only",
            "-z",
            "--no-renames",
            "--ignore-submodules=none",
            from,
            to,
            "--",
        ],
    )?;
    Ok(names(&listed))
}

/// The paths `git diff --no-renames` names between `revs`, two trees or
/// commits or one range, so a file moved or deleted is named at both its
/// old and its new path, and every changed submodule pointer, whatever
/// local config or a branch's `.gitmodules` says to ignore. A path that is not UTF-8 is decoded lossily
/// rather than refused: its directories, which are what a glob matches,
/// read as they are, and no other command breaks on an unrelated name.
pub fn diff_paths(repo: &Path, revs: &[&str]) -> Result<Vec<String>> {
    let mut args = vec![
        "diff",
        "--name-only",
        "-z",
        "--no-renames",
        "--ignore-submodules=none",
    ];
    args.extend(revs);
    args.push("--");
    let listed = listing_bytes(repo, &args)?;
    Ok(listed
        .split(|byte| *byte == 0)
        .filter(|path| !path.is_empty())
        .map(|path| String::from_utf8_lossy(path).into_owned())
        .collect())
}

/// The paths the commit `head` changes against the commit `base`: since
/// the two parted, as a pull request shows them, changed submodule
/// pointers included as [`changed`] includes them.
pub fn changed_from_base(repo: &Path, base: &str, head: &str) -> Result<Vec<String>> {
    let range = format!("{base}...{head}");
    let args = [
        "diff",
        "--name-only",
        "-z",
        "--no-renames",
        "--ignore-submodules=none",
        &range,
        "--",
    ];
    Ok(names(&listing(repo, &args)?))
}

/// The paths that differ between the commits `from` and `to` and that
/// their branch itself changes against `base` at either of them. A merge
/// of `base` between the two brings none; an edit the branch made by
/// `from` and took back by `to` is one, as is the reverse.
pub fn changed_on_branch(repo: &Path, base: &str, (from, to): (&str, &str)) -> Result<Vec<String>> {
    let mut own: HashSet<String> = changed_from_base(repo, base, from)?.into_iter().collect();
    own.extend(changed_from_base(repo, base, to)?);
    let mut paths = changed(repo, from, to)?;
    paths.retain(|path| own.contains(path));
    Ok(paths)
}

/// The checkout that has the local branch `branch` checked out, if one has.
pub fn checkout_of(repo: &Path, branch: &str) -> Result<Option<PathBuf>> {
    let listed = listing(repo, &["worktree", "list", "--porcelain", "-z"])?;
    let wanted = format!("branch refs/heads/{branch}");
    let mut path = None;
    for line in listed.split('\0') {
        if let Some(found) = line.strip_prefix("worktree ") {
            path = Some(PathBuf::from(found));
        } else if line == wanted {
            return Ok(path);
        }
    }
    Ok(None)
}

/// The commit the checkout's HEAD points at.
pub fn head(repo: &Path) -> Result<String> {
    run(repo, &["rev-parse", "--verify", "HEAD^{commit}"])
}

/// The committer time, in RFC 3339, of the last commit in `rev`'s history
/// that wrote an approving verdict, `verdict: approve` or `verdict:
/// conditional`, in the review file at `path`.
pub fn approved_at(repo: &Path, rev: &str, path: &str) -> Result<Option<String>> {
    let time = run(
        repo,
        &[
            "log",
            "-1",
            "--format=%cI",
            "-E",
            "-G^verdict: (approve|conditional)$",
            rev,
            "--",
            path,
        ],
    )?;
    Ok(Some(time).filter(|time| !time.is_empty()))
}

/// The commits in `rev`'s history that added or removed a line holding
/// `text` in the file at `path`, oldest first.
pub fn touching(repo: &Path, rev: &str, path: &str, text: &str) -> Result<Vec<String>> {
    let pattern = format!("-G{text}");
    let listed = run(
        repo,
        &["log", "--reverse", "--format=%H", &pattern, rev, "--", path],
    )?;
    Ok(listed.lines().map(str::to_string).collect())
}

/// The one commit of this clone that `name`, a full or abbreviated hash,
/// names; `None` when it names none, several, or is no hash.
pub fn resolve_commit(repo: &Path, name: &str) -> Result<Option<String>> {
    let hash = (4..=64).contains(&name.len()) && name.chars().all(|c| c.is_ascii_hexdigit());
    if !hash {
        return Ok(None);
    }
    let object = format!("{name}^{{commit}}");
    let found = output(repo, &["rev-parse", "--verify", "--quiet", &object], None)?;
    Ok(found
        .status
        .success()
        .then(|| String::from_utf8_lossy(&found.stdout).trim().to_string()))
}

/// A ref listed by [`refs`]: its full name, the commit it points at, and
/// whether that commit is in the history of the commit the listing was
/// asked about.
pub struct Ref {
    pub name: String,
    pub symbolic: bool,
    pub tip: String,
    pub merged: bool,
}

/// Every local branch and, with `remote`, every remote-tracking branch of
/// `remote`, each with whether it is in the history of `base`: one `git
/// for-each-ref` for the refs and one for those merged, however many there
/// are.
pub fn refs(repo: &Path, remote: Option<&str>, base: &str) -> Result<Vec<Ref>> {
    let remote = remote.map(|remote| format!("refs/remotes/{remote}/"));
    let mut patterns = vec!["refs/heads/"];
    patterns.extend(remote.as_deref());
    let merged_flag = format!("--merged={base}");
    let mut merged_args = vec!["for-each-ref", "--format=%(refname)", &merged_flag];
    merged_args.extend(&patterns);
    let merged = listing(repo, &merged_args)?;
    let merged: HashSet<_> = merged.lines().collect();
    let mut args = vec![
        "for-each-ref",
        "--format=%(refname)%00%(objectname)%00%(symref)",
    ];
    args.extend(patterns);
    Ok(listing(repo, &args)?
        .lines()
        .filter_map(|line| {
            let (name, rest) = line.split_once('\0')?;
            let (tip, target) = rest.split_once('\0')?;
            Some(Ref {
                name: name.into(),
                tip: tip.into(),
                merged: merged.contains(name),
                symbolic: !target.is_empty(),
            })
        })
        .collect())
}

/// The record paths, under `.atelier/items/` and `.atelier/missions/`, that
/// the commit `tip` changes since it forked from `base`.
pub fn changed_records(repo: &Path, base: &str, tip: &str) -> Result<Vec<String>> {
    let range = format!("{base}...{tip}");
    let args = [
        "diff",
        "--name-only",
        "-z",
        "--no-renames",
        &range,
        "--",
        ".atelier/items",
        ".atelier/missions",
    ];
    Ok(names(&listing(repo, &args)?))
}

/// When this clone last fetched: the newest `FETCH_HEAD` of its worktrees,
/// since each worktree writes its own, or `None` when none has fetched.
pub fn fetched_at(repo: &Path) -> Result<Option<std::time::SystemTime>> {
    let common = PathBuf::from(run(
        repo,
        &["rev-parse", "--path-format=absolute", "--git-common-dir"],
    )?);
    let mut heads = vec![common.join("FETCH_HEAD")];
    if let Ok(worktrees) = std::fs::read_dir(common.join("worktrees")) {
        heads.extend(worktrees.flatten().map(|dir| dir.path().join("FETCH_HEAD")));
    }
    let times = heads
        .iter()
        .filter_map(|head| head.metadata().ok()?.modified().ok());
    Ok(times.max())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn git_still_running_at_its_deadline_is_killed() {
        let dir = tempfile::tempdir().unwrap();
        let started = Instant::now();
        let deadline = Some(started + Duration::from_millis(200));
        let args = ["-c", "alias.nap=!sleep 10", "nap"];
        let error = listing_until(dir.path(), &args, deadline).unwrap_err();
        assert!(error.to_string().contains("did not finish by its deadline"));
        assert!(started.elapsed() < Duration::from_secs(5));
    }
}
