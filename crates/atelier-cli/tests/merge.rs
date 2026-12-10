//! `merge` driven in scratch repositories: the merge commit, what stops
//! it, the inputs that move while its checks run, and the forge, reached
//! through a fake `gh` and a local bare repository: what `submit` pushes,
//! and `merge`'s wait for CI.

mod common;

use common::*;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::time::{Duration, Instant};

/// A merge check that waits: it creates `$MERGE_MARK`, then waits until
/// `$MERGE_RELEASE` exists, or the mark is gone with the scratch directory,
/// so a check whose merge was killed does not outlive its test.
const WAIT: &str = "touch \"$MERGE_MARK\"; \
    while [ ! -f \"$MERGE_RELEASE\" ] && [ -f \"$MERGE_MARK\" ]; do sleep 0.05; done";

/// A scratch repository whose base config has `config` added, and whose
/// item t1 started, changed with `change` and submitted.
fn submitted_with(config: &str, change: impl Fn(&Path)) -> Scratch {
    let scratch = Scratch::new(&[(ID, "open")]);
    let root = scratch.root();
    if !config.is_empty() {
        append(&root, ".atelier/config.toml", config);
        on_base(&root, "Configure");
    }
    assert_eq!(atelier(&root, "t1", &["start", ID]).code, 0);
    fs::write(root.join("hello.txt"), "hello\n").unwrap();
    change(&root);
    git(&root, &["add", "-A"]);
    git(&root, &["commit", "-qm", "Say hello"]);
    finish_and_submit(&root, "t1");
    scratch
}

/// As [`submitted_with`], then approved by t2.
fn approved_with(config: &str, change: impl Fn(&Path)) -> Scratch {
    approve(submitted_with(config, change))
}

/// `scratch`, whose submitted item t2 then approved.
fn approve(scratch: Scratch) -> Scratch {
    let root = scratch.root();
    assert_eq!(atelier(&root, "t2", &["review", ID]).code, 0);
    let run = verdict(&root, "t2", &["verdict", "approve"]);
    assert_eq!(run.code, 0, "{}", run.stderr);
    scratch
}

fn approved() -> Scratch {
    approved_with("", |_| {})
}

/// The config of a check that waits, with what it runs.
fn waiting_check() -> String {
    format!("\n[[merge_check]]\nrun = '{WAIT}'\n")
}

/// `atelier merge` as `thread` with `args` after it, its waiting check
/// released from the start.
fn merge(at: &Path, thread: &str, args: &[&str]) -> Run {
    let mut all = vec!["merge"];
    all.extend(args);
    // Beside the checkout, in the scratch directory.
    let release = at.parent().unwrap().join("released");
    fs::write(&release, "").unwrap();
    let output = atelier_command(at, thread, &all)
        .env("MERGE_MARK", at.parent().unwrap().join("mark"))
        .env("MERGE_RELEASE", &release)
        .output()
        .unwrap();
    run(output)
}

fn run(output: std::process::Output) -> Run {
    Run {
        code: output.status.code().unwrap_or(-1),
        stdout: String::from_utf8(output.stdout).unwrap(),
        stderr: String::from_utf8(output.stderr).unwrap(),
    }
}

/// A merge stopped inside its waiting check until released. Dropped, as
/// when a test fails, it is released, so no process outlives the test.
struct Waiting {
    child: Option<Child>,
    release: PathBuf,
}

impl Waiting {
    fn start(at: &Path, thread: &str, scratch: &Path, name: &str) -> Waiting {
        Waiting::spawn(atelier_command(at, thread, &["merge"]), scratch, name)
    }

    /// Runs `merge`, which `command` is, until it waits in its check.
    fn spawn(mut command: Command, scratch: &Path, name: &str) -> Waiting {
        let mark = scratch.join(format!("{name}.mark"));
        let release = scratch.join(format!("{name}.release"));
        let child = command
            .env("MERGE_MARK", &mark)
            .env("MERGE_RELEASE", &release)
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn()
            .unwrap();
        let waiting = Waiting {
            child: Some(child),
            release,
        };
        let since = Instant::now();
        while !mark.exists() {
            assert!(since.elapsed() < Duration::from_secs(60), "never checked");
            std::thread::sleep(Duration::from_millis(20));
        }
        waiting
    }

    fn finish(mut self) -> Run {
        fs::write(&self.release, "").unwrap();
        run(self.child.take().unwrap().wait_with_output().unwrap())
    }

    /// Kills the merge, leaving its check to end on its release.
    fn kill(&mut self) {
        let mut child = self.child.take().unwrap();
        child.kill().unwrap();
        child.wait().unwrap();
    }
}

impl Drop for Waiting {
    fn drop(&mut self) {
        let _ = fs::write(&self.release, "");
        if let Some(mut child) = self.child.take() {
            let _ = child.wait();
        }
    }
}

fn head(at: &Path, rev: &str) -> String {
    git(at, &["rev-parse", rev])
}

/// Everything a merge could have changed: the base's tip, the branch's
/// tip, the checkout's HEAD and its status.
fn state(root: &Path) -> [String; 4] {
    [
        head(root, "main"),
        head(root, ID),
        head(root, "HEAD"),
        git(root, &["status", "--porcelain"]),
    ]
}

#[test]
fn an_approved_item_merges_in_one_commit_and_then_reads_as_done() {
    // The check passes only on the merged tree, where the branch's file is.
    let scratch = approved_with("\n[[merge_check]]\nrun = \"test -f hello.txt\"\n", |_| {});
    let root = scratch.root();
    let base = scratch.worktree("base");
    git(&base, &["switch", "-q", "main"]);
    let (tip, branch) = (head(&root, "main"), head(&root, ID));

    // Status shows what merge will run.
    // And since when it is approved: the time of the verdict's commit.
    let status = atelier(&root, "t1", &["status"]);
    let approved_at = git(&root, &["log", "-1", "--format=%cI", ID]);
    assert!(
        status.stdout.ends_with(&format!(
            "Status: approved since {approved_at}\n`atelier merge` runs these merge checks on the tree merging makes:\n  test -f hello.txt\nThen: atelier merge\n"
        )),
        "{}",
        status.stdout
    );
    let run = merge(&root, "t1", &[]);
    assert_eq!(run.code, 0, "{}", run.stderr);
    let merged = head(&root, "main");
    assert_eq!(
        run.stdout,
        format!(
            "Ran 1 merge check from main's config.toml on the merged tree; it passed.\n\
             Merged {ID} into main with merge commit {}; it is done.\n{}",
            &merged[..7],
            deleted(ID, &branch)
        )
    );
    // One merge commit, of the base and the branch, whose message ends
    // with the trailer; it brings the branch as it is, the item approved.
    assert_eq!(
        git(&root, &["rev-list", "--parents", "-n1", "main"]),
        format!("{merged} {tip} {branch}")
    );
    let message = git(&root, &["show", "-s", "--format=%B", "main"]);
    assert!(
        message.starts_with(&format!("Merge {ID}: Say hello\n")),
        "{message}"
    );
    assert!(
        message.ends_with(&format!("\n\nAtelier-Merge: {ID}")),
        "{message}"
    );
    assert_eq!(git(&root, &["diff", "--name-only", &branch, "main"]), "");
    assert_eq!(field(&root, "main", "status"), "approved");
    assert_eq!(field(&root, "main", "trivial"), "null");
    // The base's checkout moved with it, and nothing is left over.
    assert_eq!(head(&base, "HEAD"), merged);
    assert_eq!(git(&base, &["status", "--porcelain"]), "");
    assert_eq!(git(&root, &["status", "--porcelain"]), "");
    assert_eq!(git(&root, &["worktree", "list"]).lines().count(), 2);

    // The branch is gone, and its checkout is detached where it merged.
    assert!(!branch_exists(&root, ID));
    assert_eq!(git(&root, &["branch", "--show-current"]), "");
    assert_eq!(head(&root, "HEAD"), branch);
    let shown = atelier(&root, "t1", &["show", ID]).stdout;
    assert!(shown.contains("Status: done"), "{shown}");
    // Run again, there is no branch to merge, and nothing changes.
    let again = merge(&root, "t1", &[]);
    assert_eq!(again.code, 1);
    assert!(
        again.stderr.starts_with(&not_on_item("merge")),
        "{}",
        again.stderr
    );
    assert_eq!(head(&root, "main"), merged);
}

#[test]
fn merge_says_how_many_merge_checks_passed_or_that_none_is_configured() {
    let two = "\n[[merge_check]]\nrun = \"true\"\n\n[[merge_check]]\nrun = \"test -f hello.txt\"\n";
    for (config, said) in [
        (
            two,
            "Ran 2 merge checks from main's config.toml on the merged tree; each passed.\n",
        ),
        (
            "",
            "main's config.toml names no merge check, so none ran.\n",
        ),
    ] {
        let scratch = approved_with(config, |_| {});
        let root = scratch.root();
        let run = merge(&root, "t1", &[]);
        assert_eq!(run.code, 0, "{}", run.stderr);
        assert_eq!(
            run.stdout,
            format!(
                "{said}Merged {ID} into main with merge commit {}; it is done.\n{}",
                &head(&root, "main")[..7],
                deleted(ID, &head(&root, "main^2"))
            )
        );
    }
}

#[test]
fn normalizing_legacy_requirements_after_approval_still_merges() {
    let scratch = submitted();
    let root = scratch.root();
    let path = item_path(ID);
    let clean = read(&root, &path);
    let legacy = clean
        .replace("Print hello.\n", "Print hello. \t\n \t\n")
        .replace("A test covers it.\n", "A test covers it.  \n")
        .replace("Only hello.\n", "Only hello.\t\n\n");
    fs::write(root.join(&path), &legacy).unwrap();
    git(&root, &["commit", "-qam", "Legacy submission"]);
    assert_eq!(atelier(&root, "t2", &["review", ID]).code, 0);
    let run = atelier(&root, "t2", &["verdict", "approve"]);
    assert_eq!(run.code, 0, "{}", run.stderr);
    // Older verdict writers preserved the approved record's whitespace.
    fs::write(
        root.join(&path),
        legacy.replace("status: in_review", "status: approved"),
    )
    .unwrap();
    run_then(&root, &run.stdout);
    let store = atelier_core::records::Store::new(root.join(".atelier"));
    let mut item = store.item(ID).unwrap().item;
    item.body = item
        .body
        .replace("Only hello.\t\n\n\n## Report", "Only hello.\t\n\n## Report");
    item.body.push_str("Verified again.\t\n\n");
    store.write_item(&item).unwrap();
    git(&root, &["commit", "-qam", "Update the report"]);
    let normalized = read(&root, &path);
    assert!(normalized.contains("Print hello.\n"));
    assert!(normalized.ends_with("Verified again.\n"));
    let run = merge(&root, "t1", &[]);
    assert_eq!(run.code, 0, "{}", run.stderr);
}

#[test]
fn changing_an_approved_requirement_sends_the_holder_back_to_review() {
    for (from, to, heading) in [
        ("Print hello.", "Print hello twice.", "Goal"),
        (
            "A test covers it.",
            "Two tests cover it.",
            "Ready for review",
        ),
        ("Only hello.", "Hello and goodbye.", "Scope"),
    ] {
        let scratch = approved();
        let root = scratch.root();
        let path = item_path(ID);
        fs::write(root.join(&path), read(&root, &path).replace(from, to)).unwrap();
        git(&root, &["commit", "-qam", "Revise requirement"]);
        let before = state(&root);

        let run = merge(&root, "t1", &[]);
        assert_eq!(run.code, 1, "{}", run.stdout);
        assert_eq!(state(&root), before);
        let status = atelier(&root, "t1", &["status"]).stdout;
        for text in [&run.stderr, &status] {
            assert!(
                text.contains(&format!("which round 1 approved (changed: {heading})")),
                "{text}"
            );
            assert!(text.contains("Then: atelier submit\n"), "{text}");
        }
        assert_eq!(atelier(&root, "t1", &["submit"]).code, 0);
    }
}

#[test]
fn a_box_approved_unticked_still_blocks_merge() {
    let scratch = Scratch::new(&[(ID, "open")]);
    let root = scratch.root();
    assert_eq!(atelier(&root, "t1", &["start", ID]).code, 0);
    append(&root, &item_path(ID), "Partial implementation.\n");
    let submitted = run(atelier_command(&root, "t1", &["submit"])
        .env("ATELIER_SKIP", "Send partial work for review")
        .output()
        .unwrap());
    assert_eq!(submitted.code, 0, "{}", submitted.stderr);
    let _scratch = approve(scratch);

    let before = state(&root);
    let refused = merge(&root, "t1", &[]);
    assert_eq!(refused.code, 1, "{}", refused.stdout);
    let status = atelier(&root, "t1", &["status"]).stdout;
    for text in [&refused.stderr, &status] {
        assert!(
            text.contains("[ ] Not ticked under Ready for review: A test covers it."),
            "{text}"
        );
        assert!(text.contains("Then: atelier submit\n"), "{text}");
    }
    assert_eq!(state(&root), before);
    let skipped = merge_skipping(&root);
    assert_eq!(skipped.code, 0, "{}", skipped.stderr);
    assert!(
        git(&root, &["log", "-1", "--format=%B", "main"]).contains(&trailer(
            "Not ticked under Ready for review: A test covers it."
        ))
    );
}

/// A review of round 1 with no verdict.
const UNDECIDED: &str = "---\nschema: atelier.review\nschema_version: 3\nround: 1\ncommit: abc1234\n\
    reviewers:\n- r9\nmodel: null\nverdict: null\ncreated_at: 2026-11-10T09:00:00Z\n---\n## Summary\ns\n";

#[test]
fn a_report_or_a_review_file_added_after_approval_does_not_block_the_merge() {
    let scratch = approved();
    let root = scratch.root();
    append(&root, &item_path(ID), "\nAlso checked by hand.\n");
    // A second reviewer's file of round 1, which it left without a verdict.
    fs::write(root.join(REVIEWS).join("1-zzzz.md"), UNDECIDED).unwrap();
    git(&root, &["add", "-A"]);
    git(&root, &["commit", "-qm", "Report more"]);
    let run = merge(&root, "t1", &[]);
    assert_eq!(run.code, 0, "{}", run.stderr);
    assert_eq!(field(&root, "main", "status"), "approved");
}

#[test]
fn show_compares_the_committed_review_anchor_even_when_the_checkout_changes_it() {
    let scratch = submitted_with("", |_| {});
    let root = scratch.root();
    assert_eq!(atelier(&root, "t2", &["review", ID]).code, 0);
    append(&root, "hello.txt", "after the commit under review\n");
    git(
        &root,
        &[
            "commit",
            "-qm",
            "Edit greeting during review",
            "--",
            "hello.txt",
        ],
    );
    let approved = verdict(&root, "t2", &["verdict", "approve"]);
    assert_eq!(approved.code, 0, "{}", approved.stderr);

    let (_, path) = review_of(&root, 1);
    let text = read(&root, &path);
    let reviewed = front(&text, "commit");
    fs::write(
        root.join(path),
        text.replace(&reviewed, &head(&root, "HEAD")),
    )
    .unwrap();
    let shown = atelier(&root, "t1", &["show", ID]);
    assert_eq!(shown.code, 0, "{}", shown.stderr);
    assert!(
        shown
            .stdout
            .ends_with("Branch changes since approval:\n  hello.txt\n"),
        "{}",
        shown.stdout
    );
}

#[test]
fn clean_base_merges_into_a_reviewed_file_leave_no_post_approval_changes() {
    let scratch = Scratch::new(&[(ID, "open")]);
    let root = scratch.root();
    let original = "first\n2\n3\n4\n5\n6\n7\n8\nlast\n";
    fs::write(root.join("shared.txt"), original).unwrap();
    on_base(&root, "Add shared file");
    assert_eq!(atelier(&root, "t1", &["start", ID]).code, 0);
    fs::write(root.join("shared.txt"), original.replace("first", "item")).unwrap();
    git(&root, &["commit", "-qam", "Edit first line"]);
    finish_and_submit(&root, "t1");
    let scratch = approve(scratch);
    let base = scratch.worktree("base");
    fs::write(base.join("shared.txt"), original.replace("last", "base")).unwrap();
    on_base(&base, "Edit last line");
    git(&root, &["merge", "--no-edit", "main"]);
    fs::write(base.join("only-on-base.txt"), "After last sync\n").unwrap();
    on_base(&base, "Advance main again");

    let shown = atelier(&root, "t1", &["show", ID]);
    let merged = merge(&root, "t1", &[]);
    let landed = atelier(&root, "t1", &["show", ID]);
    for run in [shown, merged, landed] {
        assert_eq!(run.code, 0, "{}", run.stderr);
        assert!(!run.stdout.contains("since approval"), "{}", run.stdout);
    }
}

#[test]
fn a_resolved_sync_conflict_is_reported_beside_other_edits_and_can_merge() {
    let scratch = approved();
    let root = scratch.root();
    let base = scratch.worktree("base");
    fs::write(base.join("hello.txt"), "from base\n").unwrap();
    on_base(&base, "Add greeting on base");
    let sync = git_output(&root, &["merge", "--no-edit", "main"]);
    assert_eq!(sync.status.code(), Some(1));
    fs::write(root.join("hello.txt"), "resolved\n").unwrap();
    fs::write(root.join("ci.yml"), "changed\n").unwrap();
    git(&root, &["add", "-A"]);
    git(&root, &["commit", "-qm", "Resolve greeting and edit CI"]);

    let shown = atelier(&root, "t1", &["show", ID]);
    let merged = merge(&root, "t1", &[]);
    // Restoring a review later on the base does not move the item's landing.
    git(&root, &["switch", "-q", "main"]);
    let (_, path) = review_of(&root, 1);
    git(&root, &["rm", &path]);
    git(&root, &["commit", "-qm", "Remove review"]);
    git(&root, &["revert", "--no-edit", "HEAD"]);
    let landed = atelier(&root, "t1", &["show", ID]);
    for run in [shown, merged, landed] {
        assert_eq!(run.code, 0, "{}", run.stderr);
        assert!(
            run.stdout
                .contains("Branch changes since approval:\n  ci.yml\n"),
            "{}",
            run.stdout
        );
        assert!(
            run.stdout
                .contains("conflicts with the incorporated base:\n  hello.txt\n"),
            "{}",
            run.stdout
        );
    }
}

#[test]
fn a_missing_reviewed_commit_is_reported_even_after_the_branch_is_gone() {
    let scratch = approved();
    let root = scratch.root();
    let (_, path) = review_of(&root, 1);
    let text = read(&root, &path);
    let reviewed = front(&text, "commit");
    fs::write(root.join(&path), text.replace(&reviewed, "deadbeef")).unwrap();
    git(&root, &["commit", "-qam", "Record a missing commit"]);
    let shown = atelier(&root, "t1", &["show", ID]);
    assert_eq!(shown.code, 0, "{}", shown.stderr);
    assert!(
        shown
            .stdout
            .contains("Branch changes since approval could not be compared:"),
        "{}",
        shown.stdout
    );
    assert!(shown.stdout.contains("deadbeef"), "{}", shown.stdout);
    // The requirements guard still needs the reviewed commit.
    assert_ne!(merge_skipping(&root).code, 0);
    git(&root, &["switch", "-q", "main"]);
    git(&root, &["merge", "--no-ff", "--no-edit", ID]);
    git(&root, &["branch", "-d", ID]);
    let landed = atelier(&root, "t1", &["show", ID]);
    assert_eq!(landed.code, 0, "{}", landed.stderr);
    assert!(
        landed
            .stdout
            .contains("cannot trace reviewed commit deadbeef"),
        "{}",
        landed.stdout
    );
}

#[test]
fn a_failing_merge_check_on_the_base_tip_stops_the_merge_with_its_command_and_output() {
    let check = "echo first line; echo the cause >&2; exit 3";
    // The work branch removes the check from its own config, and the base's
    // still runs.
    let scratch = approved_with(&format!("\n[[merge_check]]\nrun = \"{check}\"\n"), |root| {
        let path = root.join(".atelier/config.toml");
        let text = fs::read_to_string(&path).unwrap();
        let kept = text.split("\n[[merge_check]]").next().unwrap().to_string();
        fs::write(&path, kept).unwrap();
    });
    let root = scratch.root();
    assert!(!read(&root, ".atelier/config.toml").contains("merge_check"));
    let before = state(&root);

    let run = merge(&root, "t1", &[]);
    assert_eq!(run.code, 1, "{}", run.stdout);
    assert_eq!(
        run.stderr,
        format!(
            "`atelier merge` refused: the merge check `{check}` failed (exit 3) on {ID} merged into main. Nothing changed.\n\
             The end of its output:\n  first line\n  the cause\n\
             Fix it on branch {ID} and commit; if main broke it, bring main in first with `git merge main`. `atelier status` then says what comes next.\n\
             If the change should merge with this check failing, say so on purpose: run `atelier merge` again with a reason that names the check, \
             ATELIER_SKIP='{check}: <why it may fail>' in front of it.\n"
        )
    );
    assert_eq!(state(&root), before);
    assert_eq!(git(&root, &["worktree", "list"]).lines().count(), 1);
}

#[test]
fn a_question_from_before_escalate_was_removed_does_not_stop_the_merge() {
    let scratch = approved();
    let root = scratch.root();
    append(
        &root,
        &item_path(ID),
        "\n## Decisions\n\n### 2026-11-10: Should hello be loud?\n",
    );
    git(&root, &["commit", "-qam", "Ask"]);
    let run = merge(&root, "t1", &[]);
    assert_eq!(run.code, 0, "{}", run.stderr);
}

#[test]
fn merge_judges_the_committed_item_not_the_checkouts() {
    // The committed Goal changed since the review; the checkout puts the
    // reviewed Goal back without committing it.
    let scratch = approved();
    let root = scratch.root();
    let path = root.join(item_path(ID));
    let reviewed = fs::read_to_string(&path).unwrap();
    fs::write(
        &path,
        reviewed.replacen("Print hello.", "Print hello twice.", 1),
    )
    .unwrap();
    git(&root, &["commit", "-qam", "Change the Goal"]);
    fs::write(&path, &reviewed).unwrap();
    let before = state(&root);
    let run = merge(&root, "t1", &[]);
    assert_eq!(run.code, 1);
    assert!(run.stderr.contains("(changed: Goal)\n"), "{}", run.stderr);
    assert_eq!(state(&root), before);
    // Status judges the same commit, and says the same.
    let status = atelier(&root, "t1", &["status"]).stdout;
    let said = status.contains("(changed: Goal)\n");
    assert!(
        said && status.ends_with("Then: atelier submit\n"),
        "{status}"
    );
}

#[test]
fn uncommitted_changes_in_the_checkout_stop_the_merge() {
    let scratch = approved();
    let root = scratch.root();
    fs::write(root.join("hello.txt"), "hello?\n").unwrap();
    let before = state(&root);
    let run = merge(&root, "t1", &[]);
    assert_eq!(run.code, 1);
    assert!(
        run.stderr.contains(
            "  [ ] Every change to a tracked file or to this item's directory is committed (these are not: hello.txt)\nCommit them, or set them aside with `git stash`.\n"
        ),
        "{}",
        run.stderr
    );
    assert_eq!(state(&root), before);
}

#[test]
fn a_branch_that_conflicts_with_the_base_stops_the_merge() {
    let scratch = approved();
    let root = scratch.root();
    let base = scratch.worktree("base");
    git(&base, &["switch", "-q", "main"]);
    fs::write(base.join("hello.txt"), "goodbye\n").unwrap();
    git(&base, &["add", "hello.txt"]);
    git(&base, &["commit", "-qm", "Say goodbye"]);
    let before = state(&root);
    let run = merge(&root, "t1", &[]);
    assert_eq!(run.code, 1);
    assert!(
        run.stderr.starts_with(&format!(
            "`atelier merge` refused: {ID} does not merge cleanly into main; these conflict: hello.txt. Nothing changed.\n"
        )),
        "{}",
        run.stderr
    );
    assert_eq!(state(&root), before);
}

/// An approved item whose base runs the waiting check, and `merge` held in
/// it.
fn held() -> (Scratch, Waiting) {
    let scratch = approved_with(&waiting_check(), |_| {});
    let root = scratch.root();
    let waiting = Waiting::start(&root, "t1", scratch.dir.path(), "merge");
    (scratch, waiting)
}

/// Checks that `run` wrote nothing because `what` changed, and that `merge`
/// run again then merges.
fn wrote_nothing(scratch: &Scratch, run: Run, what: &str, base: &str) {
    let root = scratch.root();
    assert_eq!(run.code, 1, "{}", run.stdout);
    assert_eq!(
        run.stderr,
        format!(
            "`atelier merge` wrote nothing: {what} changed while its checks ran, so they do not cover what would merge now.\nRun `atelier merge` again.\n"
        )
    );
    assert_eq!(head(&root, "main"), base);
    assert_eq!(field(&root, "main", "status"), "open");
}

#[test]
fn a_base_that_moves_while_the_checks_run_is_not_written() {
    let (scratch, waiting) = held();
    let root = scratch.root();
    let base = scratch.worktree("base");
    git(&base, &["switch", "-q", "main"]);
    fs::write(base.join("other.txt"), "other\n").unwrap();
    git(&base, &["add", "other.txt"]);
    git(&base, &["commit", "-qm", "Meanwhile"]);
    let moved = head(&root, "main");
    let run = waiting.finish();
    wrote_nothing(&scratch, run, "the base branch main", &moved);
    // Run again, it merges onto the base as it now is.
    assert_eq!(merge(&root, "t1", &[]).code, 0);
    assert_eq!(head(&root, "main^1"), moved);
}

#[test]
fn a_branch_that_moves_while_the_checks_run_is_not_written() {
    let (scratch, waiting) = held();
    let root = scratch.root();
    let tip = head(&root, "main");
    append(&root, &item_path(ID), "\nMore report.\n");
    git(&root, &["commit", "-qam", "Meanwhile"]);
    let branch = head(&root, ID);
    let run = waiting.finish();
    wrote_nothing(&scratch, run, &format!("branch {ID}"), &tip);
    assert_eq!(merge(&root, "t1", &[]).code, 0);
    assert_eq!(head(&root, "main^2"), branch);
}

#[test]
fn a_commit_made_after_merge_read_its_facts_is_not_merged() {
    // The commit lands after `merge` has checked the approval and before
    // its checks run, so only the confirmation at the end can catch it.
    let scratch = approved();
    let root = scratch.root();
    let tip = head(&root, "main");
    let release = scratch.dir.path().join("read");
    let child = atelier_command(&root, "t1", &["merge"])
        .env("ATELIER_TEST_HOLD_AFTER_READ", &release)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .unwrap();
    let held = release.with_extension("held");
    let since = Instant::now();
    while !held.exists() {
        assert!(since.elapsed() < Duration::from_secs(60), "never held");
        std::thread::sleep(Duration::from_millis(20));
    }
    fs::write(root.join("hello.txt"), "unreviewed\n").unwrap();
    git(&root, &["commit", "-qam", "Unreviewed"]);
    fs::write(&release, "").unwrap();
    let run = run(child.wait_with_output().unwrap());
    wrote_nothing(&scratch, run, &format!("branch {ID}"), &tip);
    // The next invocation judges the new head, which the original review allows.
    let edited = head(&root, ID);
    let again = merge(&root, "t1", &[]);
    assert_eq!(again.code, 0, "{}", again.stderr);
    assert_eq!(head(&root, "main^2"), edited);
}

#[test]
fn a_checkout_that_changes_while_the_checks_run_is_not_written() {
    let (scratch, waiting) = held();
    let root = scratch.root();
    let tip = head(&root, "main");
    fs::write(root.join("hello.txt"), "hello?\n").unwrap();
    let run = waiting.finish();
    wrote_nothing(
        &scratch,
        run,
        &format!("the checkout at {}", root.display()),
        &tip,
    );
    assert_eq!(read(&root, "hello.txt"), "hello?\n");
}

#[test]
fn of_two_merges_at_once_the_second_waits_for_the_first() {
    const OTHER: &str = "demo-cd34";
    let scratch = Scratch::new(&[(ID, "open"), (OTHER, "open")]);
    let root = scratch.root();
    append(&root, ".atelier/config.toml", &waiting_check());
    on_base(&root, "Configure");
    let base = head(&root, "main");
    let other = scratch.worktree("other");
    for (at, id) in [(&root, ID), (&other, OTHER)] {
        assert_eq!(atelier(at, "t1", &["start", id]).code, 0);
        fs::write(at.join(format!("{id}.txt")), "work\n").unwrap();
        let path = at.join(item_path(id));
        let text = fs::read_to_string(&path).unwrap().replace("- [ ]", "- [x]");
        fs::write(&path, text + "Done.\n").unwrap();
        git(at, &["add", "-A"]);
        git(at, &["commit", "-qm", "Work"]);
        assert_eq!(atelier(at, "t1", &["submit"]).code, 0);
        assert_eq!(atelier(at, "t2", &["review", id]).code, 0);
        assert_eq!(verdict(at, "t2", &["verdict", "approve"]).code, 0);
    }

    let first = Waiting::start(&root, "t1", scratch.dir.path(), "first");
    // The second's check does not wait; the lock does.
    let released = scratch.dir.path().join("released");
    fs::write(&released, "").unwrap();
    let mut second = atelier_command(&other, "t1", &["merge"])
        .env("MERGE_MARK", scratch.dir.path().join("second.mark"))
        .env("MERGE_RELEASE", &released)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .unwrap();
    let since = Instant::now();
    while since.elapsed() < Duration::from_secs(2) {
        assert!(
            second.try_wait().unwrap().is_none(),
            "the second merge ran while the first held the lock"
        );
        std::thread::sleep(Duration::from_millis(50));
    }
    let first = first.finish();
    assert_eq!(first.code, 0, "{}", first.stderr);
    let second = run(second.wait_with_output().unwrap());
    assert_eq!(second.code, 0, "{}", second.stderr);
    assert_eq!(
        second.stderr,
        "Another `atelier merge` is running in this clone; this one waits for it to finish.\n"
    );
    // One line of merges on the base: the first, then the second on it.
    assert_eq!(head(&root, "main^1^1"), base);
    assert_eq!(head(&root, "main^1^2"), head(&root, "HEAD"));
    assert_eq!(head(&root, "main^2"), head(&other, "HEAD"));
}

#[test]
fn a_merge_killed_during_its_checks_leaves_nothing_the_next_run_trips_on() {
    let (scratch, mut waiting) = held();
    let root = scratch.root();
    let before = state(&root);
    waiting.kill();
    assert_eq!(state(&root), before);
    // Both the stale sweep and the next merge's normal checkout removal
    // must preserve someone else's temporarily unavailable registration.
    let absent = scratch.worktree("unavailable");
    fs::remove_dir_all(&absent).unwrap();
    let run = merge(&root, "t1", &[]);
    assert_eq!(run.code, 0, "{}", run.stderr);
    let trees = git(&root, &["worktree", "list", "--porcelain"]);
    assert!(
        trees.contains(absent.to_str().unwrap()) && trees.contains("prunable"),
        "{trees}"
    );
    assert!(!trees.contains("atelier-merge-"), "{trees}");
    let common = root.join(".git");
    let left: Vec<_> = fs::read_dir(&common)
        .unwrap()
        .map(|e| e.unwrap().file_name().into_string().unwrap())
        .filter(|name| name.starts_with("atelier-merge-"))
        .collect();
    assert!(left.is_empty(), "{left:?}");
}

/// A started copy on the base reads as done, so only an item's own merge
/// brings its record there started.
#[test]
fn an_items_branch_that_brings_another_item_to_the_base_started_is_refused() {
    const OTHER: &str = "demo-cd34";
    let scratch = Scratch::new(&[(ID, "open"), (OTHER, "open")]);
    let root = scratch.root();
    assert_eq!(atelier(&root, "t1", &["start", ID]).code, 0);
    write_item(&root, OTHER, "building", &["t9"], &[], "");
    git(&root, &["add", "-A"]);
    git(&root, &["commit", "-qm", "Start the other one too"]);
    finish_and_submit(&root, "t1");
    assert_eq!(atelier(&root, "t2", &["review", ID]).code, 0);
    assert_eq!(verdict(&root, "t2", &["verdict", "approve"]).code, 0);
    let tip = head(&root, "main");
    let run = merge(&root, "t1", &[]);
    assert_eq!(run.code, 1, "{}", run.stdout);
    assert!(
        run.stderr.contains(&format!(
            "{ID} brings these to the base started:\n  {OTHER}: building\n"
        )) && run.stderr.ends_with(SKIP),
        "{}",
        run.stderr
    );
    assert_eq!(head(&root, "main"), tip);
}

#[test]
fn a_trivial_merge_needs_no_review_and_stores_its_reason() {
    let scratch = Scratch::new(&[(ID, "open")]);
    let root = scratch.root();
    assert_eq!(atelier(&root, "t1", &["start", ID]).code, 0);
    fs::write(root.join("hello.txt"), "hello\n").unwrap();
    git(&root, &["add", "-A"]);
    git(&root, &["commit", "-qm", "Say hello"]);
    // Unticked and with no Report, it is refused for both.
    let run = merge(&root, "t1", &["--trivial", "a typo"]);
    assert_eq!(run.code, 1);
    assert!(
        run.stderr
            .contains("  [ ] Not ticked under Ready for review: A test covers it.\n")
            && run
                .stderr
                .contains("  [ ] Report: written under `## Report`\n")
            && run
                .stderr
                .ends_with(&format!("Then: atelier merge --trivial \"<why>\"\n{SKIP}")),
        "{}",
        run.stderr
    );
    let path = root.join(item_path(ID));
    let text = fs::read_to_string(&path).unwrap().replace("- [ ]", "- [x]");
    fs::write(&path, text + "It prints hello.\n").unwrap();
    git(&root, &["commit", "-qam", "Report"]);
    // No reason is no trivial merge.
    let run = merge(&root, "t1", &["--trivial", " "]);
    assert_eq!(run.code, 1);
    assert!(run
        .stderr
        .starts_with("`atelier merge --trivial` needs a reason"));
    // Without --trivial, a building item is not merged.
    assert_eq!(merge(&root, "t1", &[]).code, 1);

    let run = merge(&root, "t1", &["--trivial", "a typo"]);
    assert_eq!(run.code, 0, "{}", run.stderr);
    // The reason is committed on the branch, alone, and the merge brings it.
    assert_eq!(
        git(&root, &["log", "-1", "--format=%s", "HEAD"]),
        format!("Merge {ID} as trivial: a typo")
    );
    assert_eq!(
        git(&root, &["diff", "--name-only", "HEAD^", "HEAD"]),
        item_path(ID)
    );
    assert_eq!(field(&root, "main", "status"), "building");
    assert_eq!(field(&root, "main", "trivial"), "a typo");
    assert_eq!(head(&root, "main^2"), head(&root, "HEAD"));
    let shown = atelier(&root, "t1", &["show", ID]).stdout;
    assert!(shown.contains("Status: done"), "{shown}");
    // Run again, there is no branch to merge, and it commits nothing.
    let again = merge(&root, "t1", &["--trivial", "a typo"]);
    assert_eq!(again.code, 1, "{}", again.stdout);
    assert_eq!(head(&root, "main^2"), head(&root, "HEAD"));
}

#[test]
fn a_trivial_merge_is_refused_on_an_item_with_a_review_file() {
    let scratch = Scratch::new(&[(ID, "open")]);
    let root = scratch.root();
    assert_eq!(atelier(&root, "t1", &["start", ID]).code, 0);
    let path = root.join(item_path(ID));
    let text = fs::read_to_string(&path).unwrap().replace("- [ ]", "- [x]");
    fs::write(&path, text + "It prints hello.\n").unwrap();
    fs::create_dir_all(root.join(REVIEWS)).unwrap();
    fs::write(root.join(REVIEWS).join("1-aaaa.md"), UNDECIDED).unwrap();
    git(&root, &["add", "-A"]);
    git(&root, &["commit", "-qm", "Reviewed"]);
    let before = state(&root);
    let run = merge(&root, "t1", &["--trivial", "a typo"]);
    assert_eq!(run.code, 1);
    assert!(
        run.stderr.contains("  [ ] Nobody has reviewed it (it has a review file, so it merges once approved, with `atelier merge`)\n"),
        "{}",
        run.stderr
    );
    assert_eq!(state(&root), before);
}

#[test]
fn merge_takes_no_flag_but_trivial() {
    let scratch = approved();
    let root = scratch.root();
    for flag in ["--push", "--wait", "--check", "--sync"] {
        let run = merge(&root, "t1", &[flag]);
        assert_eq!(run.code, 2, "{flag}");
    }
    let help = atelier(&root, "t1", &["merge", "--help"]).stdout;
    let flags: Vec<&str> = help
        .lines()
        .map(str::trim)
        .filter(|line| line.starts_with('-'))
        .collect();
    assert_eq!(flags.len(), 2, "{help}");
    assert!(flags[0].starts_with("--trivial <WHY>") && flags[1].starts_with("-h, --help"));
}

const PULL: &str = "Pull request #7: https://github.com/owner/repo/pull/7\n";

/// What `merge` says where it pushed the head, the reviewer's verdict
/// commit, which the forge's copy lacked, before the pull request.
fn pushed_pull() -> String {
    format!("Pushed branch {ID} to origin. {PULL}")
}

/// A repository whose base config names a forge, with `ci_workflow` when
/// given. Its `origin` is a GitHub URL, pushes to it go to a local bare
/// repository, and every command runs with the fake `gh` first on `PATH`.
struct Forge {
    scratch: Scratch,
    gh: PathBuf,
    remote: PathBuf,
}

impl Forge {
    /// An item submitted, and approved by t2.
    fn new(ci_workflow: Option<&str>) -> Forge {
        Forge::with(ci_workflow, "")
    }

    /// As [`Forge::new`], with `checks` added to the base's config.
    fn with(ci_workflow: Option<&str>, checks: &str) -> Forge {
        let forge = Forge::set_up(ci_workflow, checks, &[ID]);
        let root = forge.scratch.root();
        forge.start(&root, ID);
        let run = forge.submit(&root, ID);
        assert_eq!(run.code, 0, "{}", run.stderr);
        forge.approve(&root, ID);
        forge
    }

    /// The repository with `ids` ready, and nothing started.
    fn set_up(ci_workflow: Option<&str>, checks: &str, ids: &[&str]) -> Forge {
        let items: Vec<(&str, &str)> = ids.iter().map(|id| (*id, "open")).collect();
        let scratch = Scratch::new(&items);
        let root = scratch.root();
        let workflow = ci_workflow.map_or(String::new(), |w| format!("ci_workflow = \"{w}\"\n"));
        let config =
            format!("{checks}\n[forge]\nprovider = \"github\"\nremote = \"origin\"\n{workflow}");
        append(&root, ".atelier/config.toml", &config);
        on_base(&root, "Configure");
        let gh = scratch.dir.path().join("gh");
        fs::create_dir_all(gh.join("bin")).unwrap();
        fs::create_dir_all(gh.join("runs")).unwrap();
        let fake = gh.join("bin/gh");
        fs::write(&fake, FAKE_GH).unwrap();
        use std::os::unix::fs::PermissionsExt;
        fs::set_permissions(&fake, fs::Permissions::from_mode(0o755)).unwrap();
        let remote = scratch.dir.path().join("remote.git");
        git(
            &root,
            &[
                "init",
                "-q",
                "--bare",
                "-b",
                "main",
                remote.to_str().unwrap(),
            ],
        );
        git(&root, &["push", "-q", remote.to_str().unwrap(), "main"]);
        let url = "git@github.com:owner/repo.git";
        git(&root, &["remote", "add", "origin", url]);
        // Fetches and pushes both reach the bare repository.
        let rewrite = format!("url.{}.insteadOf", remote.display());
        git(&root, &["config", &rewrite, url]);
        fs::write(gh.join("remote"), remote.to_str().unwrap()).unwrap();
        Forge {
            scratch,
            gh,
            remote,
        }
    }

    /// Starts `id` in the checkout `at` as t1, and commits a change.
    fn start(&self, at: &Path, id: &str) {
        let run = self.atelier(at, "t1", &["start", id]);
        assert_eq!(run.code, 0, "{}", run.stderr);
        fs::write(at.join(format!("{id}.txt")), "work\n").unwrap();
        git(at, &["add", "-A"]);
        git(at, &["commit", "-qm", "Work"]);
    }

    /// Ticks `id`'s Ready for review lines, writes its Report and submits it.
    fn submit(&self, at: &Path, id: &str) -> Run {
        let path = at.join(item_path(id));
        let text = fs::read_to_string(&path).unwrap().replace("- [ ]", "- [x]");
        fs::write(&path, text + "Done.\n").unwrap();
        self.atelier(at, "t1", &["submit"])
    }

    fn approve(&self, at: &Path, id: &str) {
        assert_eq!(self.atelier(at, "t2", &["review", id]).code, 0);
        let run = self.atelier(at, "t2", &["verdict", "approve"]);
        assert_eq!(run.code, 0, "{}", run.stderr);
        run_then(at, &run.stdout);
    }

    fn atelier(&self, at: &Path, thread: &str, args: &[&str]) -> Run {
        run(self.command(at, thread, args).output().unwrap())
    }

    /// `atelier` with the fake gh first on `PATH`, and a wait for CI of 20
    /// seconds, polling every 50 milliseconds.
    fn command(&self, at: &Path, thread: &str, args: &[&str]) -> Command {
        let path = format!("{}:{}", self.gh.join("bin").display(), path());
        let mut command = atelier_command(at, thread, args);
        command
            .env("PATH", path)
            .env("FAKE_GH", &self.gh)
            .env("ATELIER_TEST_CI_WAIT", "20000,50");
        command
    }

    /// `atelier merge` as t1 in the main checkout.
    fn merge(&self) -> Run {
        self.atelier(&self.scratch.root(), "t1", &["merge"])
    }

    /// `atelier merge` as t1, with a wait of `wait` milliseconds.
    fn merge_waiting(&self, wait: u64) -> Run {
        let mut command = self.command(&self.scratch.root(), "t1", &["merge"]);
        command.env("ATELIER_TEST_CI_WAIT", format!("{wait},50"));
        run(command.output().unwrap())
    }

    /// `atelier merge` of `id` in `at`, started and left once it has
    /// asked for CI twice, so it is waiting.
    fn waiting(&self, at: &Path, id: &str) -> Child {
        let child = self
            .command(at, "t1", &["merge"])
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn()
            .unwrap();
        let since = Instant::now();
        while self.polls(id) < 2 {
            assert!(since.elapsed() < Duration::from_secs(20), "never waited");
            std::thread::sleep(Duration::from_millis(20));
        }
        child
    }

    /// The forge's copy of `branch`, if it has one.
    fn remote(&self, branch: &str) -> Option<String> {
        let output = git_output(
            &self.scratch.root(),
            &[
                "--git-dir",
                self.remote.to_str().unwrap(),
                "rev-parse",
                "--verify",
                "--quiet",
                &format!("refs/heads/{branch}"),
            ],
        );
        output
            .status
            .success()
            .then(|| String::from_utf8(output.stdout).unwrap().trim().to_string())
    }

    /// Answers the runs lookup of `branch` with `runs`, each a commit, a
    /// status and a conclusion, oldest first.
    fn ci(&self, branch: &str, runs: &[(&str, &str, Option<&str>)]) {
        let runs: Vec<String> = (1..)
            .zip(runs)
            .map(|(n, (commit, status, conclusion))| {
                let conclusion = conclusion.map_or("null".to_string(), |c| format!("\"{c}\""));
                format!(
                    "{{\"id\":{n},\"head_sha\":\"{commit}\",\"status\":\"{status}\",\"conclusion\":{conclusion},\
                     \"html_url\":\"https://github.com/owner/repo/actions/runs/{n}\",\"created_at\":\"2026-11-10T10:0{n}:00Z\"}}"
                )
            })
            .collect();
        fs::write(
            self.gh.join("runs").join(branch),
            format!(
                "{{\"total_count\":{},\"workflow_runs\":[{}]}}",
                runs.len(),
                runs.join(",")
            ),
        )
        .unwrap();
    }

    /// Sets or clears the fake gh's flag `name`.
    fn flag(&self, name: &str, on: bool) {
        let path = self.gh.join(name);
        if on {
            fs::write(path, "").unwrap();
        } else {
            let _ = fs::remove_file(path);
        }
    }

    /// How many pull requests it opened.
    fn opened(&self) -> usize {
        fs::read_to_string(self.gh.join("opened"))
            .unwrap_or_default()
            .lines()
            .count()
    }

    /// How many times the runs of `branch` were asked for.
    fn polls(&self, branch: &str) -> usize {
        fs::read_to_string(self.gh.join("calls"))
            .unwrap_or_default()
            .lines()
            .filter(|call| call.contains(&format!("branch={branch} ")))
            .count()
    }

    /// The commit `submit` made: the one before `verdict approve`'s.
    fn submitted(&self) -> String {
        head(&self.scratch.root(), &format!("{ID}^"))
    }
}

/// What `merge` says before its first look at CI, with a bound of `wait`.
fn waiting_for(wait: &str) -> String {
    format!(
        "Waiting up to {wait} for ci.yml to finish on pull request #7. Nothing is written while it waits, so this may be interrupted and `atelier merge` run again.\n"
    )
}

/// What `merge` says once it deleted the branch merged at `head`, on the
/// forge's remote and here.
fn cleaned(head: &str) -> String {
    format!("Deleted branch {ID} on origin.\n{}", deleted(ID, head))
}

/// What `merge` says once the forge merged the pull request.
fn forge_merged() -> String {
    format!(
        "main's config.toml names no merge check, so none ran.\nThe forge merged pull request #7 into main; {ID} is done.\n"
    )
}

#[test]
fn with_a_forge_submit_pushes_the_branch_and_opens_its_pull_request() {
    let forge = Forge::set_up(Some("ci.yml"), "", &[ID]);
    let root = forge.scratch.root();
    forge.start(&root, ID);
    let run = forge.submit(&root, ID);
    assert_eq!(run.code, 0, "{}", run.stderr);
    assert_eq!(
        run.stdout,
        format!(
            "Submitted {ID} for review.\nPushed branch {ID} to origin. {PULL}\
             A reviewer {START_ONE}  In {}, run atelier review {ID} and follow what it prints.\n\
             Then wait for its verdict, and run `atelier status`.\n",
            git(&root, &["rev-parse", "--show-toplevel"])
        )
    );
    assert_eq!(forge.remote(ID), Some(head(&root, ID)));
    assert_eq!(field(&root, ID, "status"), "in_review");
    assert_eq!(forge.opened(), 1);

    // Submitted again, from approved, it pushes again and reuses the pull
    // request.
    forge.approve(&root, ID);
    let run = forge.submit(&root, ID);
    assert_eq!(run.code, 0, "{}", run.stderr);
    assert!(
        run.stdout
            .contains(&format!("Pushed branch {ID} to origin. {PULL}")),
        "{}",
        run.stdout
    );
    assert_eq!(forge.remote(ID), Some(head(&root, ID)));
    assert_eq!(forge.opened(), 1);
}

#[test]
fn a_push_that_fails_at_submit_is_a_warning_and_merge_pushes_and_opens_before_it_waits() {
    let forge = Forge::set_up(Some("ci.yml"), "", &[ID]);
    let root = forge.scratch.root();
    // `start` pushed the claim; from then the forge refuses every push of
    // the branch until the hook goes.
    forge.start(&root, ID);
    let claimed = forge.remote(ID);
    let hook = forge.remote.join("hooks/pre-receive");
    fs::write(
        &hook,
        format!("#!/bin/sh\nwhile read old new ref; do [ \"$ref\" = refs/heads/{ID} ] && exit 1; done\nexit 0\n"),
    )
    .unwrap();
    use std::os::unix::fs::PermissionsExt;
    fs::set_permissions(&hook, fs::Permissions::from_mode(0o755)).unwrap();
    let run = forge.submit(&root, ID);
    assert_eq!(run.code, 0, "{}", run.stderr);
    assert!(
        run.stdout.starts_with(&format!(
            "Submitted {ID} for review.\nWarning: pushing branch {ID} to origin failed, so CI has not started: "
        )),
        "{}",
        run.stdout
    );
    assert!(
        run.stdout.contains(
            "The item is in review all the same; `atelier merge` will push the branch.\nA reviewer must be a thread other than yours, and starting it is your job: "
        ),
        "{}",
        run.stdout
    );
    assert_eq!(field(&root, ID, "status"), "in_review");
    assert_eq!(forge.remote(ID), claimed);
    assert_eq!(forge.opened(), 0);

    fs::remove_file(&hook).unwrap();
    forge.approve(&root, ID);
    let run = forge.merge_waiting(300);
    assert_eq!(run.code, 3, "{}", run.stderr);
    assert!(
        run.stdout.starts_with(&format!(
            "Pushed branch {ID} to origin. {PULL}Waiting up to "
        )),
        "{}",
        run.stdout
    );
    assert_eq!(forge.remote(ID), Some(head(&root, ID)));
    assert_eq!(forge.opened(), 1);
}

#[test]
fn a_pull_request_that_fails_at_submit_is_a_warning_and_merge_opens_it() {
    let forge = Forge::set_up(Some("ci.yml"), "", &[ID]);
    let root = forge.scratch.root();
    forge.flag("no-pulls", true);
    forge.start(&root, ID);
    let run = forge.submit(&root, ID);
    assert_eq!(run.code, 0, "{}", run.stderr);
    assert!(
        run.stdout.contains(&format!(
            "Warning: Pushed branch {ID}, but opening its pull request failed, so CI has not started: gh failed: HTTP 422: Validation Failed. The item is in review all the same; `atelier merge` will open the pull request.\n"
        )),
        "{}",
        run.stdout
    );
    assert_eq!(field(&root, ID, "status"), "in_review");
    let submitted = head(&root, ID);
    assert_eq!(forge.remote(ID), Some(submitted.clone()));
    assert_eq!(forge.opened(), 0);

    forge.flag("no-pulls", false);
    forge.approve(&root, ID);
    let run = forge.merge_waiting(300);
    assert_eq!(run.code, 3, "{}", run.stderr);
    // It pushes the verdict commit, the head the forge will merge.
    assert!(
        run.stdout
            .starts_with(&format!("{}Waiting up to ", pushed_pull())),
        "{}",
        run.stdout
    );
    assert_eq!(forge.remote(ID), Some(head(&root, ID)));
    assert_eq!(forge.opened(), 1);
}

#[test]
fn a_run_that_passed_on_the_submit_commit_counts_after_the_approval() {
    let forge = Forge::new(Some("ci.yml"));
    let root = forge.scratch.root();
    let (submitted, approved) = (forge.submitted(), head(&root, ID));
    // A newer run, on the approval's commit, is still going.
    forge.ci(
        ID,
        &[
            (&submitted, "completed", Some("success")),
            (&approved, "in_progress", None),
        ],
    );
    let status = forge.atelier(&root, "t1", &["status"]).stdout;
    assert!(
        status.ends_with(
            "It pushes the branch to origin where the forge's copy is behind and opens its pull request where `atelier submit` did not, waits up to 9 minutes for ci.yml to pass on the branch's latest code, then has the forge merge the pull request.\nThen: atelier merge\n"
        ),
        "{status}"
    );
    let since = Instant::now();
    let run = forge.merge();
    assert!(since.elapsed() < Duration::from_secs(10));
    assert_eq!(run.code, 0, "{}", run.stderr);
    assert_eq!(
        run.stdout,
        format!(
            "{}{}{}{}",
            pushed_pull(),
            waiting_for("20 seconds"),
            forge_merged(),
            cleaned(&approved)
        )
    );
    assert_eq!(forge.polls(ID), 2, "one before the lock, one under it");
    // The verdict commit was pushed, and the forge merged it; the local
    // base was brought up to its merge, and the branch deleted.
    assert_eq!(forge.remote(ID), None);
    assert_eq!(forge.remote("main"), Some(head(&root, "main")));
    assert_eq!(head(&root, "main^2"), approved);
}

#[test]
fn a_run_on_a_commit_before_a_change_outside_the_items_directory_does_not_count() {
    let forge = Forge::new(Some("ci.yml"));
    let root = forge.scratch.root();
    let before = state(&root);
    // The start commit, before `Work` changed a file outside the item's
    // directory, and a commit this clone does not have.
    let started = head(&root, &format!("{ID}~3"));
    forge.ci(
        ID,
        &[
            (&started, "completed", Some("success")),
            (
                "0123456789abcdef0123456789abcdef01234567",
                "completed",
                Some("success"),
            ),
        ],
    );
    let run = forge.merge_waiting(2000);
    assert_eq!(run.code, 3, "{}", run.stderr);
    assert!(
        run.stdout.ends_with(&format!(
            "CI has not finished on {}, the branch's head: no run of it has started. Nothing else changed.\nRun `atelier merge` again once ci.yml finishes.\n",
            &head(&root, ID)[..7]
        )),
        "{}",
        run.stdout
    );
    assert_eq!(state(&root), before);
}

/// An item filed on the branch after CI passed, and a note its mission's
/// lead left there, change records alone. The run did not need them:
/// `atelier check` on the merged tree reads every record.
#[test]
fn a_run_that_passed_before_an_item_was_filed_on_the_branch_still_counts() {
    let forge = Forge::set_up(Some("ci.yml"), "", &[ID]);
    let root = forge.scratch.root();
    let mission = format!(".atelier/missions/{MISSION}");
    fs::create_dir_all(root.join(&mission)).unwrap();
    fs::write(
        root.join(&mission).join("mission.md"),
        format!(
            "---\nschema: atelier.mission\nschema_version: 3\nid: {MISSION}\ntitle: Greet\n\
             status: open\nlabels: []\nlead: null\nready: null\n\
             created_at: 2026-11-10T09:00:00Z\n---\n\n## Outcome\n\nGreetings.\n"
        ),
    )
    .unwrap();
    on_base(&root, "Add the mission");
    git(&root, &["push", "-q", "origin", "main"]);
    forge.start(&root, ID);
    let run = forge.submit(&root, ID);
    assert_eq!(run.code, 0, "{}", run.stderr);
    forge.approve(&root, ID);
    let approved = head(&root, ID);

    let filed = forge.atelier(&root, "t1", &["new", "Say bye"]);
    assert_eq!(filed.code, 0, "{}", filed.stderr);
    run_then(&root, &filed.stdout);
    fs::write(root.join(&mission).join("notes.md"), "Carry this on.\n").unwrap();
    git(&root, &["add", "-A"]);
    git(&root, &["commit", "-qm", "Note it"]);
    let tip = head(&root, ID);
    assert_eq!(
        git(&root, &["diff", "--name-only", &approved, &tip])
            .lines()
            .filter(|path| !path.starts_with(".atelier/items/"))
            .collect::<Vec<_>>(),
        [format!("{mission}/notes.md")]
    );
    // The only run that finished is the one on the approval's commit.
    forge.ci(
        ID,
        &[
            (&approved, "completed", Some("success")),
            (&tip, "in_progress", None),
        ],
    );
    let since = Instant::now();
    let run = forge.merge();
    assert!(since.elapsed() < Duration::from_secs(10));
    assert_eq!(run.code, 0, "{}{}", run.stdout, run.stderr);
    assert_eq!(forge.polls(ID), 2, "one before the lock, one under it");
    assert_eq!(head(&root, "main^2"), tip);
    assert_eq!(forge.remote("main"), Some(head(&root, "main")));
    let listed = forge.atelier(&root, "t1", &["list"]).stdout;
    assert!(
        listed.contains("(open, medium, can start now): Say bye\n"),
        "{listed}"
    );
}

/// `config.toml` is under `.atelier/` and is code, as is any other file
/// there that is no item's and no mission's.
#[test]
fn a_run_that_passed_before_a_change_to_the_config_or_to_code_does_not_count() {
    for path in [".atelier/config.toml", ".atelier/notes.md", "code.txt"] {
        let forge = Forge::new(Some("ci.yml"));
        let root = forge.scratch.root();
        let approved = head(&root, ID);
        let text = fs::read_to_string(root.join(path)).unwrap_or_default();
        fs::write(root.join(path), text + "# A note.\n").unwrap();
        git(&root, &["add", "-A"]);
        git(&root, &["commit", "-qm", "Note it"]);
        let tip = head(&root, ID);
        forge.ci(ID, &[(&approved, "completed", Some("success"))]);
        let (before, base) = (state(&root), forge.remote("main"));
        let run = forge.merge_waiting(300);
        assert_eq!(run.code, 3, "{path}: {}{}", run.stdout, run.stderr);
        assert!(
            run.stdout.ends_with(&format!(
                "CI has not finished on {}, the branch's head: no run of it has started. Nothing else changed.\nRun `atelier merge` again once ci.yml finishes.\n",
                &tip[..7]
            )),
            "{path}: {}",
            run.stdout
        );
        assert_eq!(state(&root), before, "{path}");
        assert_eq!(forge.remote("main"), base, "{path}");

        // A run on the new head is the one that counts.
        forge.ci(
            ID,
            &[
                (&approved, "completed", Some("success")),
                (&tip, "completed", Some("success")),
            ],
        );
        let run = forge.merge();
        assert_eq!(run.code, 0, "{path}: {}{}", run.stdout, run.stderr);
        assert_eq!(head(&root, "main^2"), tip, "{path}");
    }
}

/// A branch that changes records alone has no code for CI to judge, so
/// `merge` does not look at the workflow: it checks the records of the
/// merged tree here, and leaves any check the base's protection requires
/// to the forge, whose refusal is "not yet".
#[test]
fn a_backlog_branch_merges_with_no_look_at_ci_once_its_records_are_valid_and_the_forge_agrees() {
    let forge = Forge::set_up(Some("ci.yml"), "", &[ID]);
    let root = forge.scratch.root();
    let branch = "backlog/tidy";
    let run = forge.atelier(&root, "p1", &["start", "--backlog", "tidy"]);
    assert_eq!(run.code, 0, "{}", run.stderr);
    let base = forge.remote("main");
    let merge = || forge.atelier(&root, "p1", &["merge"]);
    let pull = |pushed: bool| match pushed {
        true => format!("Pushed branch {branch} to origin. {PULL}"),
        false => PULL.to_string(),
    };

    // Records that are not valid on the merged tree stop it here.
    write_item(&root, ID, "open", &[], &["demo-zz99"], "");
    git(&root, &["commit", "-qam", "Block on nothing"]);
    let run = merge();
    assert_eq!(run.code, 1, "{}", run.stdout);
    assert_eq!(run.stdout, pull(true));
    assert!(
        run.stderr.starts_with(&format!(
            "`atelier merge` refused; nothing changed.\nMerged into main, {branch} leaves records that are not valid:\n"
        )) && run.stderr.contains("`demo-zz99` names no item"),
        "{}",
        run.stderr
    );
    assert_eq!(forge.remote("main"), base);

    // Valid, where the base's protection requires a check that has not
    // passed: the forge says so, and `merge` waits for nothing.
    write_item(&root, ID, "open", &[], &[], "");
    let set = forge.atelier(&root, "p1", &["set", ID, "--priority", "low"]);
    assert_eq!(set.code, 0, "{}", set.stderr);
    git(&root, &["commit", "-qam", "Lower it"]);
    let tip = head(&root, branch);
    forge.flag("merge-refused", true);
    fs::write(
        forge.gh.join("view"),
        format!("{{\"state\":\"OPEN\",\"reviewDecision\":\"\",\"mergeStateStatus\":\"BLOCKED\",\"headRefOid\":\"{tip}\"}}"),
    )
    .unwrap();
    let since = Instant::now();
    let run = merge();
    assert!(since.elapsed() < Duration::from_secs(10));
    assert_eq!(run.code, 3, "{}", run.stderr);
    assert_eq!(
        run.stdout,
        format!(
            "{}The forge will not merge pull request #7 yet: a check the base's protection requires has not passed (reviewDecision none, mergeStateStatus BLOCKED). Nothing was merged.\nRun `atelier merge` again once it passes: https://github.com/owner/repo/pull/7\n",
            pull(true)
        )
    );
    assert_eq!(forge.remote("main"), base);
    assert_eq!(forge.remote(branch), Some(tip.clone()));

    // Once it passes there, the same command merges.
    forge.flag("merge-refused", false);
    fs::remove_file(forge.gh.join("view")).unwrap();
    let run = merge();
    assert_eq!(run.code, 0, "{}", run.stderr);
    assert_eq!(
        run.stdout,
        format!(
            "{}`atelier check` passed on the merged records of main.\nThe forge merged pull request #7 into main; {branch} is done.\nDeleted branch {branch} on origin.\n{}",
            pull(false),
            deleted(branch, &tip)
        )
    );
    assert_eq!(forge.remote("main"), Some(head(&root, "main")));
    assert_eq!(head(&root, "main^2"), tip);
    assert_eq!(field(&root, "main", "priority"), "low");
    // In three merges it never asked for the workflow's runs.
    assert_eq!(forge.polls(branch), 0);
    let calls = fs::read_to_string(forge.gh.join("calls")).unwrap();
    assert!(!calls.contains("actions/"), "{calls}");
}

#[test]
fn when_the_latest_finished_run_failed_and_none_is_running_merge_refuses() {
    let forge = Forge::new(Some("ci.yml"));
    let root = forge.scratch.root();
    let (submitted, approved) = (forge.submitted(), head(&root, ID));
    let (before, base) = (state(&root), forge.remote("main"));
    forge.ci(
        ID,
        &[
            (&submitted, "completed", Some("success")),
            (&approved, "completed", Some("failure")),
        ],
    );
    let run = forge.merge();
    assert_eq!(run.code, 1, "{}", run.stdout);
    assert_eq!(
        run.stdout,
        format!("{}{}", pushed_pull(), waiting_for("20 seconds"))
    );
    assert!(
        run.stderr.starts_with(&format!(
            "`atelier merge` refused: CI failed: ci.yml finished failure on {} (https://github.com/owner/repo/actions/runs/2). Nothing was merged.\n",
            &approved[..7]
        )),
        "{}",
        run.stderr
    );
    assert_eq!(state(&root), before);
    assert_eq!(forge.remote("main"), base);
}

#[test]
fn merge_waits_while_a_newer_run_is_going_and_merges_as_soon_as_it_passes() {
    let forge = Forge::new(Some("ci.yml"));
    let root = forge.scratch.root();
    let (submitted, approved) = (forge.submitted(), head(&root, ID));
    let fails = (approved.as_str(), "completed", Some("failure"));
    forge.ci(ID, &[fails, (&approved, "in_progress", None)]);
    let since = Instant::now();
    let child = forge.waiting(&root, ID);
    // Waiting, it has pushed the head the forge will merge.
    assert_ne!(forge.remote(ID), Some(submitted));
    assert_eq!(forge.remote(ID), Some(approved.clone()));
    assert_eq!(forge.opened(), 1);
    forge.ci(ID, &[fails, (&approved, "completed", Some("success"))]);
    let run = run(child.wait_with_output().unwrap());
    assert!(since.elapsed() < Duration::from_secs(15));
    assert_eq!(run.code, 0, "{}", run.stderr);
    assert_eq!(
        run.stdout,
        format!(
            "{}{}{}{}",
            pushed_pull(),
            waiting_for("20 seconds"),
            forge_merged(),
            cleaned(&approved)
        )
    );
    assert_eq!(forge.remote(ID), None);
}

#[test]
fn merge_refuses_as_soon_as_the_run_it_waits_for_fails() {
    let forge = Forge::new(Some("ci.yml"));
    let root = forge.scratch.root();
    let approved = head(&root, ID);
    let before = state(&root);
    forge.ci(ID, &[(&approved, "queued", None)]);
    let since = Instant::now();
    let child = forge.waiting(&root, ID);
    forge.ci(ID, &[(&approved, "completed", Some("timed_out"))]);
    let run = run(child.wait_with_output().unwrap());
    assert!(since.elapsed() < Duration::from_secs(15));
    assert_eq!(run.code, 1, "{}", run.stdout);
    assert!(
        run.stderr
            .starts_with("`atelier merge` refused: CI failed: ci.yml finished timed_out on "),
        "{}",
        run.stderr
    );
    assert_eq!(state(&root), before);
}

#[test]
fn at_the_bound_merge_exits_not_yet_and_changes_nothing() {
    let forge = Forge::new(Some("ci.yml"));
    let root = forge.scratch.root();
    let approved = head(&root, ID);
    // A cancelled run is not a finished one.
    forge.ci(
        ID,
        &[
            (&approved, "completed", Some("cancelled")),
            (&approved, "in_progress", None),
        ],
    );
    let (before, base) = (state(&root), forge.remote("main"));
    let since = Instant::now();
    let run = forge.merge_waiting(2000);
    assert!(since.elapsed() >= Duration::from_secs(2));
    assert_eq!(run.code, 3, "{}", run.stderr);
    assert_eq!(
        run.stdout,
        format!(
            "{}{}CI has not finished on {}, the branch's head: it is in progress (https://github.com/owner/repo/actions/runs/2). Nothing else changed.\nRun `atelier merge` again once ci.yml finishes.\n",
            pushed_pull(),
            waiting_for("2 seconds"),
            &approved[..7]
        )
    );
    assert_eq!(run.stderr, "");
    // The head is pushed, and nothing else changed.
    assert_eq!(state(&root), before);
    assert_eq!(
        (forge.remote(ID), forge.remote("main")),
        (Some(approved), base)
    );
}

#[test]
fn a_poll_the_bound_ends_does_not_hide_what_an_earlier_poll_said() {
    let forge = Forge::new(Some("ci.yml"));
    let root = forge.scratch.root();
    let approved = head(&root, ID);
    forge.ci(ID, &[(&approved, "in_progress", None)]);
    // The first poll answers, and the second is still asking at the bound.
    forge.flag("once", true);
    let (before, base) = (state(&root), forge.remote("main"));
    let run = forge.merge_waiting(2000);
    assert_eq!(run.code, 3, "{}", run.stderr);
    assert_eq!(forge.polls(ID), 2);
    assert_eq!(
        run.stdout,
        format!(
            "{}{}CI has not finished on {}, the branch's head: it is in progress (https://github.com/owner/repo/actions/runs/1). Nothing else changed.\nRun `atelier merge` again once ci.yml finishes.\n",
            pushed_pull(),
            waiting_for("2 seconds"),
            &approved[..7]
        )
    );
    assert_eq!(state(&root), before);
    assert_eq!(
        (forge.remote(ID), forge.remote("main")),
        (Some(approved), base)
    );
}

#[test]
fn a_cancelled_run_is_not_a_finished_one() {
    let forge = Forge::new(Some("ci.yml"));
    let root = forge.scratch.root();
    forge.ci(ID, &[(&head(&root, ID), "completed", Some("cancelled"))]);
    let run = forge.merge_waiting(2000);
    assert_eq!(run.code, 3, "{}", run.stderr);
    assert!(
        run.stdout.contains(
            "the branch's head: the latest was cancelled (https://github.com/owner/repo/actions/runs/1)."
        ),
        "{}",
        run.stdout
    );
}

#[test]
fn a_poll_that_fails_counts_as_not_finished() {
    let forge = Forge::new(Some("ci.yml"));
    let root = forge.scratch.root();
    let before = state(&root);
    forge.flag("down", true);
    let run = forge.merge_waiting(1000);
    assert_eq!(run.code, 3, "{}", run.stderr);
    assert!(
        run.stdout.ends_with(
            "the branch's head: the forge did not answer, as gh failed: HTTP 502: Bad Gateway. Nothing else changed.\nRun `atelier merge` again once ci.yml finishes.\n"
        ),
        "{}",
        run.stdout
    );
    assert!(forge.polls(ID) > 2, "it kept polling");
    assert_eq!(state(&root), before);
}

#[test]
fn a_gh_that_never_answers_is_ended_at_the_bound() {
    let forge = Forge::new(Some("ci.yml"));
    let root = forge.scratch.root();
    let before = state(&root);
    forge.flag("stall", true);
    // Its output goes to a file, read while the first poll is stalled.
    let said = forge.scratch.dir.path().join("said");
    let since = Instant::now();
    let mut child = forge
        .command(&root, "t1", &["merge"])
        .env("ATELIER_TEST_CI_WAIT", "3000,50")
        .stdout(fs::File::create(&said).unwrap())
        .spawn()
        .unwrap();
    let stalled = forge.gh.join("stalled");
    while !stalled.exists() {
        assert!(since.elapsed() < Duration::from_secs(10), "never stalled");
        std::thread::sleep(Duration::from_millis(20));
    }
    assert_eq!(
        fs::read_to_string(&said).unwrap(),
        format!("{}{}", pushed_pull(), waiting_for("3 seconds")),
        "the notice is out while the poll is stalled"
    );
    let code = child.wait().unwrap().code();
    assert!(since.elapsed() < Duration::from_secs(10));
    assert_eq!(code, Some(3));
    let said = fs::read_to_string(&said).unwrap();
    assert!(
        said.contains("the forge did not answer, as gh failed: gh api repos/owner/repo/actions/workflows/ci.yml/runs did not answer in time."),
        "{said}"
    );
    let stalled = fs::read_to_string(&stalled).unwrap();
    let proc = PathBuf::from(format!("/proc/{}", stalled.trim()));
    assert!(!proc.exists(), "the stalled gh is still running");
    assert_eq!(state(&root), before);
}

#[test]
fn a_look_at_ci_under_the_lock_that_stalls_is_ended_within_the_bound() {
    let forge = Forge::new(Some("ci.yml"));
    let root = forge.scratch.root();
    forge.ci(ID, &[(&head(&root, ID), "completed", Some("success"))]);
    // The wait's poll sees CI pass; the look under the lock stalls.
    forge.flag("once", true);
    let (before, base) = (state(&root), forge.remote("main"));
    let since = Instant::now();
    let mut child = forge
        .command(&root, "t1", &["merge"])
        .env("ATELIER_TEST_CI_WAIT", "2000,50")
        .stdout(Stdio::piped())
        .spawn()
        .unwrap();
    let stalled = forge.gh.join("stalled");
    while child.try_wait().unwrap().is_none() {
        if since.elapsed() > Duration::from_secs(10) {
            child.kill().unwrap();
            let pid = fs::read_to_string(&stalled).unwrap_or_default();
            let _ = Command::new("kill").arg(pid.trim()).status();
            panic!("merge still holds the lock");
        }
        std::thread::sleep(Duration::from_millis(20));
    }
    let run = run(child.wait_with_output().unwrap());
    assert_eq!(run.code, 3, "{}", run.stderr);
    assert_eq!(forge.polls(ID), 2);
    assert!(
        run.stdout.ends_with("the branch's head: the forge did not answer, as gh failed: gh api repos/owner/repo/actions/workflows/ci.yml/runs did not answer in time. Nothing else changed.\nRun `atelier merge` again once ci.yml finishes.\n"),
        "{}",
        run.stdout
    );
    let stalled = fs::read_to_string(&stalled).unwrap();
    let proc = PathBuf::from(format!("/proc/{}", stalled.trim()));
    assert!(!proc.exists(), "the stalled gh is still running");
    assert_eq!(state(&root), before);
    assert_eq!(
        (forge.remote(ID), forge.remote("main")),
        (Some(head(&root, ID)), base)
    );
    // Nothing is left locked: run again with the forge answering, it merges.
    forge.flag("once", false);
    forge.flag("stall", false);
    let again = forge.merge();
    assert_eq!(again.code, 0, "{}", again.stderr);
}

#[test]
fn a_process_gh_leaves_holding_its_output_does_not_hold_up_the_bound() {
    let forge = Forge::new(Some("ci.yml"));
    let root = forge.scratch.root();
    forge.ci(ID, &[(&head(&root, ID), "in_progress", None)]);
    forge.flag("helper", true);
    let since = Instant::now();
    let run = forge.merge_waiting(1000);
    let took = since.elapsed();
    for pid in fs::read_to_string(forge.gh.join("helped")).unwrap().lines() {
        let _ = Command::new("kill").arg(pid).status();
    }
    assert!(took < Duration::from_secs(10), "took {took:?}");
    assert_eq!(run.code, 3, "{}", run.stderr);
    assert!(run.stdout.contains("it is in progress"), "{}", run.stdout);
}

#[test]
fn a_checkout_switched_to_another_item_during_the_wait_merges_neither() {
    const OTHER: &str = "demo-cd34";
    let forge = Forge::set_up(Some("ci.yml"), "", &[ID, OTHER]);
    let root = forge.scratch.root();
    for id in [OTHER, ID] {
        forge.start(&root, id);
        assert_eq!(forge.submit(&root, id).code, 0);
        forge.approve(&root, id);
    }
    let (tip, base) = (head(&root, "main"), forge.remote("main"));
    forge.ci(
        OTHER,
        &[(&head(&root, OTHER), "completed", Some("success"))],
    );
    let approved = head(&root, ID);
    forge.ci(ID, &[(&approved, "in_progress", None)]);
    let waiting = forge.waiting(&root, ID);
    git(&root, &["switch", "-q", OTHER]);
    forge.ci(ID, &[(&approved, "completed", Some("success"))]);
    let run = run(waiting.wait_with_output().unwrap());
    assert_eq!(run.code, 1, "{}", run.stdout);
    assert_eq!(
        run.stderr,
        format!(
            "`atelier merge` wrote nothing: the checkout at {} changed while its checks ran, so they do not cover what would merge now.\nRun `atelier merge` again.\n",
            root.display()
        )
    );
    assert_eq!(head(&root, "main"), tip);
    assert_eq!(forge.remote("main"), base);
}

#[test]
fn a_merge_killed_during_the_wait_leaves_everything_as_it_was() {
    let forge = Forge::new(Some("ci.yml"));
    let root = forge.scratch.root();
    forge.ci(ID, &[(&head(&root, ID), "in_progress", None)]);
    let (before, base) = (state(&root), forge.remote("main"));
    let mut child = forge.waiting(&root, ID);
    child.kill().unwrap();
    child.wait().unwrap();
    // The head was pushed before the wait; nothing else changed.
    assert_eq!(state(&root), before);
    assert_eq!(
        (forge.remote(ID), forge.remote("main")),
        (Some(head(&root, ID)), base)
    );
    assert_eq!(git(&root, &["worktree", "list"]).lines().count(), 1);
}

#[test]
fn another_items_merge_completes_while_one_waits() {
    const OTHER: &str = "demo-cd34";
    let forge = Forge::set_up(Some("ci.yml"), "", &[ID, OTHER]);
    let root = forge.scratch.root();
    let other = forge.scratch.worktree("other");
    for (at, id) in [(&root, ID), (&other, OTHER)] {
        forge.start(at, id);
        assert_eq!(forge.submit(at, id).code, 0);
        forge.approve(at, id);
    }
    forge.ci(ID, &[(&head(&root, ID), "in_progress", None)]);
    forge.ci(
        OTHER,
        &[(&head(&root, OTHER), "completed", Some("success"))],
    );
    let waiting = forge.waiting(&root, ID);
    let second = forge.atelier(&other, "t1", &["merge"]);
    assert_eq!(second.code, 0, "{}", second.stderr);
    assert_eq!(head(&root, "main^2"), head(&other, "HEAD"));
    let first = head(&root, "main");

    // Once its CI passes, the first merges onto the base the second left.
    forge.ci(ID, &[(&head(&root, ID), "completed", Some("success"))]);
    let run = run(waiting.wait_with_output().unwrap());
    assert_eq!(run.code, 0, "{}", run.stderr);
    assert_eq!(head(&root, "main^1"), first);
    assert_eq!(head(&root, "main^2"), head(&root, "HEAD"));
}

/// Starts `merge` waiting for a run in progress on the head, changes the
/// clone with `change`, then lets the run pass, and returns what `merge`
/// said.
fn changed_during_the_wait(forge: &Forge, change: impl Fn(&Path)) -> Run {
    let root = forge.scratch.root();
    let approved = head(&root, ID);
    forge.ci(ID, &[(&approved, "in_progress", None)]);
    let waiting = forge.waiting(&root, ID);
    change(&root);
    forge.ci(ID, &[(&approved, "completed", Some("success"))]);
    run(waiting.wait_with_output().unwrap())
}

/// The forge merges onto its base as it stands when asked, which this
/// clone's checks did not see; CI on the base after the merge does.
#[test]
fn a_base_that_gains_a_commit_on_the_forge_during_the_wait_is_merged_onto() {
    let forge = Forge::new(Some("ci.yml"));
    let other = forge.scratch.dir.path().join("other");
    let remote = forge.remote.to_str().unwrap().to_string();
    let run = changed_during_the_wait(&forge, |_| {
        git(
            forge.scratch.dir.path(),
            &["clone", "-q", &remote, other.to_str().unwrap()],
        );
        fs::write(other.join("other.txt"), "other\n").unwrap();
        git(&other, &["add", "other.txt"]);
        git(&other, &["commit", "-qm", "Meanwhile"]);
        git(&other, &["push", "-q", "origin", "main"]);
    });
    let root = forge.scratch.root();
    assert_eq!(run.code, 0, "{}", run.stderr);
    // The local base was brought up to the forge's merge.
    assert_eq!(forge.remote("main"), Some(head(&root, "main")));
    assert_eq!(head(&root, "main^1"), head(&other, "HEAD"));
    assert_eq!(
        git(&root, &["show", "main^1", "--format=%s", "-s"]),
        "Meanwhile"
    );
}

#[test]
fn a_merge_check_the_base_gains_during_the_wait_is_run() {
    let forge = Forge::new(Some("ci.yml"));
    let base = forge.scratch.worktree("base");
    let run = changed_during_the_wait(&forge, |_| {
        git(&base, &["switch", "-q", "main"]);
        append(
            &base,
            ".atelier/config.toml",
            "\n[[merge_check]]\nrun = \"echo broken; false\"\n",
        );
        git(&base, &["commit", "-qam", "Check"]);
    });
    let root = forge.scratch.root();
    assert_eq!(run.code, 1, "{}", run.stdout);
    assert!(
        run.stderr.starts_with(&format!(
            "`atelier merge` refused: the merge check `echo broken; false` failed (exit 1) on {ID} merged into main. Nothing changed.\nThe end of its output:\n  broken\n"
        )),
        "{}",
        run.stderr
    );
    assert_eq!(field(&root, "main", "status"), "open");
}

#[test]
fn a_code_edit_during_the_wait_needs_ci_on_the_new_head() {
    let forge = Forge::new(Some("ci.yml"));
    let root = forge.scratch.root();
    let base = forge.remote("main");
    let run = changed_during_the_wait(&forge, |root| {
        append(root, &format!("{ID}.txt"), "Post-approval fix.\n");
        git(root, &["commit", "-qam", "Fix the output"]);
    });
    let edited = head(&root, ID);
    assert_eq!(run.code, 3, "{}", run.stderr);
    assert!(
        run.stdout.contains(&format!(
            "CI has not finished on {}, the branch's head: no run of it has started.",
            &edited[..7]
        )),
        "{}",
        run.stdout
    );
    assert_eq!(forge.remote("main"), base);

    forge.ci(ID, &[(&edited, "completed", Some("success"))]);
    let run = forge.merge();
    assert_eq!(run.code, 0, "{}", run.stderr);
    assert_eq!(head(&root, "main^2"), edited);
}

/// Under the lock the head is read again and the same rule applied: an
/// item filed during the wait leaves the run that passed counting. What
/// stops this merge is the forge, whose copy of the branch is still the
/// commit pushed before the wait.
#[test]
fn an_item_filed_during_the_wait_needs_no_new_run_and_merges_once_pushed() {
    let forge = Forge::new(Some("ci.yml"));
    let root = forge.scratch.root();
    let approved = head(&root, ID);
    let base = forge.remote("main");
    fs::write(
        forge.gh.join("view"),
        format!("{{\"state\":\"OPEN\",\"reviewDecision\":\"\",\"mergeStateStatus\":\"CLEAN\",\"headRefOid\":\"{approved}\"}}"),
    )
    .unwrap();
    let run = changed_during_the_wait(&forge, |root| {
        let filed = forge.atelier(root, "t1", &["new", "Say bye"]);
        assert_eq!(filed.code, 0, "{}", filed.stderr);
        run_then(root, &filed.stdout);
    });
    let tip = head(&root, ID);
    assert_ne!(tip, approved);
    assert_eq!(run.code, 1, "{}", run.stdout);
    assert!(
        run.stderr.starts_with(&format!(
            "`atelier merge` wrote nothing: branch {ID} changed"
        )),
        "{}",
        run.stderr
    );
    assert_eq!(forge.remote("main"), base);

    fs::remove_file(forge.gh.join("view")).unwrap();
    let run = forge.merge();
    assert_eq!(run.code, 0, "{}{}", run.stdout, run.stderr);
    assert_eq!(head(&root, "main^2"), tip);
}

#[test]
fn a_base_merge_and_whitespace_fix_after_approval_merge_on_green_ci() {
    let forge = Forge::new(Some("ci.yml"));
    let root = forge.scratch.root();
    let base = forge.scratch.worktree("base");
    fs::write(base.join("base.txt"), "Change on main.\n").unwrap();
    on_base(&base, "Advance main");
    git(&base, &["push", "-q", "origin", "main"]);
    git(&root, &["merge", "--no-edit", "origin/main"]);
    append(&root, &format!("{ID}.txt"), "\n");
    git(&root, &["commit", "-qam", "Fix whitespace"]);
    let tip = head(&root, ID);
    let status = forge.atelier(&root, "t1", &["status"]);
    assert!(
        status.stdout.ends_with("Then: atelier merge\n"),
        "{}",
        status.stdout
    );
    forge.ci(ID, &[(&tip, "completed", Some("success"))]);
    let run = forge.merge();
    assert_eq!(run.code, 0, "{}", run.stderr);
    assert_eq!(head(&root, "main^2"), tip);
    assert!(
        run.stdout
            .contains(&format!("Branch changes since approval:\n  {ID}.txt\n")),
        "{}",
        run.stdout
    );
    let landed = forge.atelier(&root, "t1", &["show", ID]);
    assert!(
        landed
            .stdout
            .ends_with(&format!("Branch changes since approval:\n  {ID}.txt\n")),
        "{}",
        landed.stdout
    );
    assert_eq!(git(&root, &["show", "main:base.txt"]), "Change on main.");
}

#[test]
fn with_no_ci_workflow_submit_pushes_and_opens_and_merge_waits_for_nothing() {
    let forge = Forge::new(None);
    let root = forge.scratch.root();
    let submitted = forge.submitted();
    assert_eq!(forge.remote(ID), Some(submitted.clone()));
    assert_eq!(forge.opened(), 1);
    let approved = head(&root, ID);
    let run = forge.merge();
    assert_eq!(run.code, 0, "{}", run.stderr);
    assert_eq!(
        run.stdout,
        format!("{}{}{}", pushed_pull(), forge_merged(), cleaned(&approved))
    );
    assert_eq!(forge.polls(ID), 0);
    assert_eq!(forge.remote(ID), None);
    assert_eq!(head(&root, "main^2"), approved);
    assert_eq!(forge.remote("main"), Some(head(&root, "main")));
    assert_eq!(field(&root, "main", "status"), "approved");
}

/// Installs a hook in the forge's repository that refuses every push to
/// `main`, as a protected base does, and logs each one to `refused`.
fn protect_base(forge: &Forge) -> PathBuf {
    let log = forge.scratch.dir.path().join("refused");
    let hook = forge.remote.join("hooks/pre-receive");
    fs::write(
        &hook,
        format!(
            "#!/bin/sh\nwhile read old new ref; do if [ \"$ref\" = refs/heads/main ]; then echo \"$new\" >> '{}'; exit 1; fi; done\nexit 0\n",
            log.display()
        ),
    )
    .unwrap();
    use std::os::unix::fs::PermissionsExt;
    fs::set_permissions(&hook, fs::Permissions::from_mode(0o755)).unwrap();
    log
}

#[test]
fn on_a_protected_base_the_item_loop_merges_through_the_forge_and_a_fresh_clone_reads_it_done() {
    let forge = Forge::set_up(
        Some("ci.yml"),
        "\n[[merge_check]]\nrun = \"test -f demo-ab12.txt\"\n",
        &[ID],
    );
    let refused = protect_base(&forge);
    let root = forge.scratch.root();
    // Atelier's hooks are in place, running the binary under test.
    let hooks = git(
        &root,
        &["rev-parse", "--path-format=absolute", "--git-path", "hooks"],
    );
    for hook in ["pre-commit", "pre-push"] {
        let path = Path::new(&hooks).join(hook);
        let script = format!(
            "#!/bin/sh\nexec '{}' check --hook {hook} \"$@\"\n",
            env!("CARGO_BIN_EXE_atelier")
        );
        fs::write(&path, script).unwrap();
        use std::os::unix::fs::PermissionsExt;
        fs::set_permissions(&path, fs::Permissions::from_mode(0o755)).unwrap();
    }
    let base = forge.remote("main");
    forge.start(&root, ID);
    let run = forge.submit(&root, ID);
    assert_eq!(run.code, 0, "{}", run.stderr);
    forge.approve(&root, ID);
    let approved = head(&root, ID);
    forge.ci(ID, &[(&forge.submitted(), "completed", Some("success"))]);

    let run = forge.merge();
    assert_eq!(run.code, 0, "{}", run.stderr);
    assert_eq!(
        run.stdout,
        format!(
            "{}{}Ran 1 merge check from main's config.toml on the merged tree; it passed.\nThe forge merged pull request #7 into main; {ID} is done.\n{}",
            pushed_pull(),
            waiting_for("20 seconds"),
            cleaned(&approved),
        )
    );
    // The forge was asked to merge the head checked, as a merge commit,
    // and nothing was pushed to the base.
    let calls = fs::read_to_string(forge.gh.join("calls")).unwrap();
    let asked = calls
        .lines()
        .find(|call| call.starts_with("pr merge"))
        .unwrap();
    assert!(
        asked.starts_with(&format!(
            "pr merge 7 --repo github.com/owner/repo --merge --match-head-commit {approved} --subject Merge {ID}: "
        )),
        "{asked}"
    );
    assert!(!refused.exists(), "a push to the base was tried");
    let merged = forge.remote("main").unwrap();
    assert_ne!(Some(merged.clone()), base);
    let message = git(
        &root,
        &[
            "--git-dir",
            forge.remote.to_str().unwrap(),
            "log",
            "-1",
            "--format=%B",
            "main",
        ],
    );
    assert!(
        message.ends_with(&format!("\n\nAtelier-Merge: {ID}")),
        "{message}"
    );
    assert_eq!(
        git(
            &root,
            &[
                "--git-dir",
                forge.remote.to_str().unwrap(),
                "rev-parse",
                "main^2"
            ]
        ),
        approved
    );
    // This clone fetched the merge and brought its base up to it.
    assert_eq!(head(&root, "main"), merged);
    let shown = forge.atelier(&root, "t1", &["show", ID]).stdout;
    assert!(shown.contains("Status: done\n"), "{shown}");

    // A fresh clone reads the item done.
    let fresh = forge.scratch.dir.path().join("fresh");
    git(
        forge.scratch.dir.path(),
        &[
            "clone",
            "-q",
            forge.remote.to_str().unwrap(),
            fresh.to_str().unwrap(),
        ],
    );
    let shown = forge.atelier(&fresh, "t9", &["show", ID]);
    assert_eq!(shown.code, 0, "{}", shown.stderr);
    assert!(shown.stdout.contains("Status: done\n"), "{}", shown.stdout);
    // The hooks let the merged branch's deletion through.
    assert_eq!(forge.remote(ID), None);
    assert!(!branch_exists(&root, ID));
    // And no push moves the protected base: the pre-push hook refuses it.
    git(&root, &["switch", "-q", "main"]);
    fs::write(root.join("other.txt"), "other\n").unwrap();
    git(&root, &["add", "other.txt"]);
    let output = git_output(
        &root,
        &["-c", "core.hooksPath=/dev/null", "commit", "-qm", "Plain"],
    );
    assert!(output.status.success());
    let pushed = git_output(&root, &["push", "-q", "origin", "main"]);
    assert!(!pushed.status.success());
    let said = String::from_utf8(pushed.stderr).unwrap();
    assert!(
        said.contains("Rule: main is moved only by the forge's merge of a pull request."),
        "{said}"
    );
    assert!(!refused.exists(), "the push reached the forge");
}

#[test]
fn where_the_forge_waits_on_a_required_review_or_check_merge_exits_not_yet_and_merges_when_run_again(
) {
    let forge = Forge::new(None);
    let root = forge.scratch.root();
    let approved = head(&root, ID);
    let base = forge.remote("main");
    let view = |decision: &str, merge_state: &str, head: &str| {
        fs::write(
            forge.gh.join("view"),
            format!("{{\"state\":\"OPEN\",\"reviewDecision\":\"{decision}\",\"mergeStateStatus\":\"{merge_state}\",\"headRefOid\":\"{head}\"}}"),
        )
        .unwrap();
    };
    forge.flag("merge-refused", true);

    // A required review.
    view("REVIEW_REQUIRED", "BLOCKED", &approved);
    let run = forge.merge();
    assert_eq!(run.code, 3, "{}", run.stderr);
    assert!(
        run.stdout.ends_with(
            "The forge will not merge pull request #7 yet: a review the base's protection requires has not been given (reviewDecision REVIEW_REQUIRED, mergeStateStatus BLOCKED). Nothing was merged.\nRun `atelier merge` again once it is given: https://github.com/owner/repo/pull/7\n"
        ),
        "{}",
        run.stdout
    );
    assert_eq!(forge.remote("main"), base);
    // A required check.
    view("", "BLOCKED", &approved);
    let run = forge.merge();
    assert_eq!(run.code, 3, "{}", run.stderr);
    assert!(
        run.stdout.contains(
            "yet: a check the base's protection requires has not passed (reviewDecision none, mergeStateStatus BLOCKED)."
        ),
        "{}",
        run.stdout
    );
    // A branch that must be up to date with the base.
    view("APPROVED", "BEHIND", &approved);
    let run = forge.merge();
    assert_eq!(run.code, 3, "{}", run.stderr);
    assert!(
        run.stdout.contains("(mergeStateStatus BEHIND)")
            && run
                .stdout
                .contains("`git fetch origin main` and `git merge origin/main`"),
        "{}",
        run.stdout
    );
    // A conflict, and a head that moved, are refusals.
    view("APPROVED", "DIRTY", &approved);
    let run = forge.merge();
    assert_eq!(run.code, 1, "{}", run.stdout);
    assert!(
        run.stderr
            .contains("does not merge cleanly into origin's main"),
        "{}",
        run.stderr
    );
    view(
        "APPROVED",
        "CLEAN",
        "0123456789012345678901234567890123456789",
    );
    let run = forge.merge();
    assert_eq!(run.code, 1, "{}", run.stdout);
    assert!(
        run.stderr.starts_with(&format!(
            "`atelier merge` wrote nothing: branch {ID} changed"
        )),
        "{}",
        run.stderr
    );
    assert_eq!(forge.remote("main"), base);
    assert_eq!(field(&root, "main", "status"), "open");

    // Given, it merges.
    forge.flag("merge-refused", false);
    fs::remove_file(forge.gh.join("view")).unwrap();
    let run = forge.merge();
    assert_eq!(run.code, 0, "{}", run.stderr);
    assert_eq!(
        run.stdout,
        format!("{PULL}{}{}", forge_merged(), cleaned(&approved))
    );
    assert_eq!(forge.remote("main"), Some(head(&root, "main")));
}

/// A forge merge that cannot bring the local base up to date, as when its
/// checkout has changes, is still read: the forge's base as fetched holds
/// the local one, so it is the base.
#[test]
fn a_forge_merge_the_local_base_cannot_follow_still_reads_as_done() {
    let forge = Forge::new(None);
    let root = forge.scratch.root();
    let base = forge.scratch.worktree("base");
    git(&base, &["switch", "-q", "main"]);
    append(&base, ".atelier/config.toml", "# a note\n");
    let (tip, approved) = (head(&root, "main"), head(&root, ID));
    let run = forge.merge();
    assert_eq!(run.code, 0, "{}", run.stderr);
    assert!(
        run.stdout.ends_with(&format!(
            "The forge merged pull request #7 into main; {ID} is done.\nmain is checked out at {}, where tracked files have uncommitted changes, so it was left as it was. Bring it up to date there with `git merge --ff-only origin/main`.\n{}",
            base.display(),
            cleaned(&approved)
        )),
        "{}",
        run.stdout
    );
    assert_eq!(head(&root, "main"), tip);
    assert!(read(&base, ".atelier/config.toml").ends_with("# a note\n"));
    let shown = forge.atelier(&root, "t1", &["show", ID]).stdout;
    assert!(shown.contains("Status: done\n"), "{shown}");
    // The forge's base as fetched holds it, so the branch is deleted, and
    // run again nothing more is asked of the forge.
    assert_eq!(forge.remote(ID), None);
    assert_eq!(forge.merge().code, 1);
    let merges = fs::read_to_string(forge.gh.join("merged")).unwrap();
    assert_eq!(merges.lines().count(), 1);
}

/// A local base with a commit the forge's lacks has diverged once the
/// forge merges; the merge is read from the forge's base all the same, and
/// the local base and its commit are left alone.
#[test]
fn a_forge_merge_onto_a_base_the_local_one_diverged_from_still_reads_as_done() {
    let forge = Forge::new(None);
    let root = forge.scratch.root();
    let base = forge.scratch.worktree("base");
    git(&base, &["switch", "-q", "main"]);
    fs::write(base.join("local.txt"), "local\n").unwrap();
    git(&base, &["add", "local.txt"]);
    git(&base, &["commit", "-qm", "Local only"]);
    let local = head(&root, "main");
    let approved = head(&root, ID);
    let run = forge.merge();
    assert_eq!(run.code, 0, "{}", run.stderr);
    assert!(
        run.stdout.ends_with(&format!(
            "The local main has commits origin/main does not, so it was left as it was; no merge made them. Move it to origin/main once they are on a branch.\n{}",
            cleaned(&approved)
        )),
        "{}",
        run.stdout
    );
    assert_eq!(head(&root, "main"), local);
    assert_eq!(head(&base, "HEAD"), local);
    let shown = forge.atelier(&root, "t1", &["show", ID]).stdout;
    assert!(shown.contains("Status: done\n"), "{shown}");
    assert_eq!(forge.merge().code, 1);
    let merges = fs::read_to_string(forge.gh.join("merged")).unwrap();
    assert_eq!(merges.lines().count(), 1);
    assert_eq!(head(&root, "main"), local);
}

#[test]
fn a_forge_merge_whose_branch_moves_during_its_checks_pushes_nothing() {
    let forge = Forge::with(Some("ci.yml"), &waiting_check());
    let root = forge.scratch.root();
    let tip = head(&root, "main");
    let (approved, base) = (head(&root, ID), forge.remote("main"));
    forge.ci(ID, &[(&approved, "completed", Some("success"))]);
    let command = forge.command(&root, "t1", &["merge"]);
    let waiting = Waiting::spawn(command, forge.scratch.dir.path(), "merge");
    append(&root, &item_path(ID), "\nMore report.\n");
    git(&root, &["commit", "-qam", "Meanwhile"]);
    let run = waiting.finish();
    assert!(run.stdout.starts_with(&pushed_pull()), "{}", run.stdout);
    wrote_nothing(&forge.scratch, run, &format!("branch {ID}"), &tip);
    // The forge was not asked to merge.
    assert_eq!(
        (forge.remote(ID), forge.remote("main")),
        (Some(approved), base)
    );
    assert!(!forge.gh.join("merged").exists());
    assert_eq!(forge.opened(), 1);
}

#[test]
fn an_untracked_file_in_the_items_directory_stops_the_merge() {
    // A review file nobody committed still means the item was reviewed.
    let scratch = Scratch::new(&[(ID, "open")]);
    let root = scratch.root();
    assert_eq!(atelier(&root, "t1", &["start", ID]).code, 0);
    let path = root.join(item_path(ID));
    let text = fs::read_to_string(&path).unwrap().replace("- [ ]", "- [x]");
    fs::write(&path, text + "It prints hello.\n").unwrap();
    git(&root, &["commit", "-qam", "Report"]);
    fs::create_dir_all(root.join(REVIEWS)).unwrap();
    fs::write(root.join(REVIEWS).join("1-aaaa.md"), UNDECIDED).unwrap();
    let before = state(&root);
    let refused = |run: Run| {
        assert_eq!(run.code, 1);
        let named = format!("(these are not: {REVIEWS}/1-aaaa.md)\n");
        assert!(run.stderr.contains(&named), "{}", run.stderr);
    };
    refused(merge(&root, "t1", &["--trivial", "a typo"]));
    assert_eq!(state(&root), before);
    // Ignored, it still counts.
    let exclude = git(&root, &["rev-parse", "--git-path", "info/exclude"]);
    fs::write(root.join(exclude), format!("{REVIEWS}/\n")).unwrap();
    refused(merge(&root, "t1", &["--trivial", "a typo"]));
    assert_eq!(field(&root, "main", "status"), "open");
}

#[test]
fn an_ignored_file_in_the_base_checkout_is_not_overwritten() {
    let scratch = approved();
    let root = scratch.root();
    let base = scratch.worktree("base");
    git(&base, &["switch", "-q", "main"]);
    let tip = head(&root, "main");
    // The base's checkout holds an ignored hello.txt, which the branch adds.
    let exclude = git(&root, &["rev-parse", "--git-common-dir"]);
    fs::write(root.join(exclude).join("info/exclude"), "hello.txt\n").unwrap();
    fs::write(base.join("hello.txt"), "local\n").unwrap();
    let run = merge(&root, "t1", &[]);
    assert_eq!(run.code, 2, "{}", run.stdout);
    assert!(
        run.stderr
            .starts_with("atelier: Moving main to the merge commit failed, so main is as it was."),
        "{}",
        run.stderr
    );
    assert_eq!(read(&base, "hello.txt"), "local\n");
    assert_eq!(head(&root, "main"), tip);
    assert_eq!(head(&base, "HEAD"), tip);
}

const REASON: &str = "Ada said to";

/// `atelier merge` as t1 with `ATELIER_SKIP` set, its waiting check
/// released from the start.
fn merge_skipping(at: &Path) -> Run {
    merge_skipping_for(at, REASON)
}

/// [`merge_skipping`] with `reason`.
fn merge_skipping_for(at: &Path, reason: &str) -> Run {
    let release = at.parent().unwrap().join("released");
    fs::write(&release, "").unwrap();
    let output = atelier_command(at, "t1", &["merge"])
        .env("ATELIER_SKIP", reason)
        .env("MERGE_MARK", at.parent().unwrap().join("mark"))
        .env("MERGE_RELEASE", &release)
        .output()
        .unwrap();
    run(output)
}

fn skipped(rule: &str) -> String {
    skipped_for(rule, REASON)
}

fn skipped_for(rule: &str, reason: &str) -> String {
    format!("Skipped with ATELIER_SKIP: {rule}: {reason}\n")
}

fn trailer(rule: &str) -> String {
    trailer_for(rule, REASON)
}

fn trailer_for(rule: &str, reason: &str) -> String {
    format!("Atelier-Skip: {rule}: {reason}")
}

/// A check of two lines, named in one, so Git still reads the trailers.
const BROKEN: &str = "echo broken\nexit 3";
const BROKEN_LINE: &str = "echo broken exit 3";

/// The mission the item of [`broken_and_uncommitted`] is in.
const MISSION: &str = "demo-m1ss";

/// An approved item of [`MISSION`] whose merge fails `BROKEN` and passes
/// `true`, with a change left uncommitted in its checkout: a rule any
/// reason passes.
fn broken_and_uncommitted() -> Scratch {
    let config = format!(
        "\n[[merge_check]]\nrun = \"true\"\n\n[[merge_check]]\nrun = \"\"\"\n{BROKEN}\"\"\"\n"
    );
    let scratch = approved_in_mission(&config);
    fs::write(scratch.root().join("hello.txt"), "hello?\n").unwrap();
    scratch
}

/// An item of [`MISSION`], approved, on a base whose config has `config`
/// added.
fn approved_in_mission(config: &str) -> Scratch {
    let scratch = Scratch::new(&[(ID, "open")]);
    let root = scratch.root();
    let mission = root.join(format!(".atelier/missions/{MISSION}/mission.md"));
    fs::create_dir_all(mission.parent().unwrap()).unwrap();
    fs::write(
        mission,
        format!(
            "---\nschema: atelier.mission\nschema_version: 3\nid: {MISSION}\ntitle: Greet\n\
             status: open\nlabels: []\nlead: null\nready: null\n\
             created_at: 2026-11-10T09:00:00Z\n---\n\n## Outcome\n\nGreetings.\n"
        ),
    )
    .unwrap();
    let item = read(&root, &item_path(ID)).replace("mission: null", &format!("mission: {MISSION}"));
    fs::write(root.join(item_path(ID)), item).unwrap();
    on_base(&root, "Add the mission");
    append(&root, ".atelier/config.toml", config);
    on_base(&root, "Configure");
    assert_eq!(atelier(&root, "t1", &["start", ID]).code, 0);
    fs::write(root.join("hello.txt"), "hello\n").unwrap();
    git(&root, &["add", "-A"]);
    git(&root, &["commit", "-qm", "Say hello"]);
    finish_and_submit(&root, "t1");
    approve(scratch)
}

const UNCOMMITTED: &str =
    "Every change to a tracked file or to this item's directory is committed (these are not: hello.txt)";

#[test]
fn a_reason_given_for_another_rule_does_not_carry_the_merge_past_a_failing_merge_check() {
    // The Hub's merges 122403ea and acf8a7f4, replayed: a reason written
    // for another rule, and a merge check that fails.
    let scratch = broken_and_uncommitted();
    let root = scratch.root();
    let before = state(&root);
    let run = merge_skipping(&root);
    assert_eq!(run.code, 1, "{}", run.stdout);
    // The other rule passed, and the check refused, named with how it
    // failed and how to pass it on purpose.
    assert_eq!(run.stdout, skipped(UNCOMMITTED));
    assert_eq!(
        run.stderr,
        format!(
            "`atelier merge` refused: the merge check `{BROKEN}` failed (exit 3) on {ID} merged into main. Nothing changed.\n\
             The end of its output:\n  broken\n\
             Fix it on branch {ID} and commit; if main broke it, bring main in first with `git merge main`. `atelier status` then says what comes next.\n\
             ATELIER_SKIP is set, and its reason does not name this check, so it does not pass the failure: \
             a reason given for another rule never carries a merge past a failed check.\n\
             If the change should merge with this check failing, say so on purpose: run `atelier merge` again with a reason that names the check, \
             ATELIER_SKIP='{BROKEN_LINE}: <why it may fail>' in front of it.\n"
        )
    );
    // Nothing was merged.
    assert_eq!(state(&root), before);
    assert_eq!(field(&root, "main", "status"), "open");
    assert_eq!(git(&root, &["worktree", "list"]).lines().count(), 1);
}

#[test]
fn a_reason_that_names_a_failing_merge_check_merges_past_it_and_says_so_last() {
    let scratch = broken_and_uncommitted();
    let root = scratch.root();
    // Its whitespace differs from the check's, which is made one line.
    let reason = format!("{BROKEN}: the lead ruled it flaky");
    let said_reason = format!("{BROKEN_LINE}: the lead ruled it flaky");
    let run = merge_skipping_for(&root, &reason);
    assert_eq!(run.code, 0, "{}", run.stderr);
    let rules = [
        UNCOMMITTED.to_string(),
        format!("The merge check `{BROKEN_LINE}` failed (exit 3), and the merge went ahead"),
    ];
    // The skip's lines stand, nothing says the checks passed, and the last
    // line says which check failed and that the merge went ahead.
    assert_eq!(
        run.stdout,
        format!(
            "{}{}Merged {ID} into main with merge commit {}; it is done.\n\
             Left branch {ID} checked out, since this checkout holds changes the merge does not. \
             Take them to a branch made with `atelier start --backlog <slug>` or `atelier start <id>`.\n\
             The merge went ahead past a failed merge check, as ATELIER_SKIP's reason asked: `{BROKEN_LINE}` failed (exit 3).\n",
            skipped_for(&rules[0], &said_reason),
            skipped_for(&rules[1], &said_reason),
            &head(&root, "main")[..7]
        )
    );
    // The last line, whole, names the check made one line.
    let last = format!(
        "The merge went ahead past a failed merge check, as ATELIER_SKIP's reason asked: `{BROKEN_LINE}` failed (exit 3)."
    );
    assert_eq!(run.stdout.lines().last(), Some(last.as_str()));
    assert_eq!(field(&root, "main", "status"), "approved");
    // The branch stays under what is not committed.
    assert_eq!(git(&root, &["branch", "--show-current"]), ID);
    // The merge commit lists the check that failed apart from the one that
    // passed, and carries both skips.
    let message = git(&root, &["log", "-1", "--format=%B", "main"]);
    assert!(
        message.contains(&format!(
            "These merge checks passed on this tree:\n- true\n\
             These merge checks failed on this tree, and ATELIER_SKIP passed them (see Atelier-Skip):\n- {BROKEN} (exit 3)\n"
        )),
        "{message}"
    );
    assert!(
        message.ends_with(&format!(
            "\n\nAtelier-Merge: {ID}\n{}\n{}\nAtelier-Skip-By: t1",
            trailer_for(&rules[0], &said_reason),
            trailer_for(&rules[1], &said_reason)
        )),
        "{message}"
    );
    let parsed = git(
        &root,
        &["log", "-1", "--format=%(trailers:valueonly)", "main"],
    );
    assert_eq!(parsed.lines().next(), Some(ID), "{parsed}");
    assert_eq!(parsed.lines().count(), 4, "{parsed}");
    // `atelier log` shows the failed check as it shows every rule passed.
    let log = atelier(&root, "t1", &["log", "--all"]);
    assert!(
        log.stdout
            .contains(&format!("skip {}: {said_reason} (by t1)", rules[1])),
        "{}",
        log.stdout
    );
    // So does `atelier show` of its mission.
    let shown = atelier(&root, "t1", &["show", MISSION]);
    let commit = &head(&root, "main")[..7];
    assert!(
        shown.stdout.contains(&format!(
            "\nRules passed:\n  {ID}, merge in {commit}, by t1: {}: {said_reason}\n  {ID}, merge in {commit}, by t1: {}: {said_reason}\n",
            rules[0], rules[1]
        )),
        "{}",
        shown.stdout
    );
    // What was not committed stays in the checkout, not merged.
    assert_eq!(read(&root, "hello.txt"), "hello?\n");
    assert_eq!(git(&root, &["show", "main:hello.txt"]), "hello");
}

#[test]
fn the_skip_a_failed_check_prints_passes_it_when_a_shell_runs_it_as_printed() {
    // Quotes, `$` and a backtick, which a shell reads inside double quotes.
    let check = r#"echo "broken $HOME `true`"; exit 3"#;
    let scratch = approved_in_mission(&format!("\n[[merge_check]]\nrun = '''{check}'''\n"));
    let root = scratch.root();
    let refused = merge(&root, "t1", &[]);
    assert_eq!(refused.code, 1, "{}", refused.stdout);
    let last = refused.stderr.lines().last().unwrap();
    let assignment = last
        .split_once(" ATELIER_SKIP=")
        .and_then(|(_, rest)| rest.strip_suffix(" in front of it."))
        .unwrap_or_else(|| panic!("{last}"));
    // The agent writes its reason in place of the placeholder, and runs it.
    let assignment = assignment.replace("<why it may fail>", "the lead ruled it flaky");
    let run = sh(
        &root,
        "t1",
        &format!("ATELIER_SKIP={assignment} atelier merge"),
    );
    assert_eq!(run.code, 0, "{}{}", run.stdout, run.stderr);
    assert!(
        run.stdout.starts_with(&format!(
            "Skipped with ATELIER_SKIP: The merge check `{check}` failed (exit 3), and the merge went ahead: {check}: the lead ruled it flaky\n"
        )),
        "{}",
        run.stdout
    );
}

#[test]
fn with_a_skip_a_conflict_or_an_input_that_moves_still_stops_the_merge() {
    let scratch = approved();
    let root = scratch.root();
    let base = scratch.worktree("base");
    git(&base, &["switch", "-q", "main"]);
    fs::write(base.join("hello.txt"), "goodbye\n").unwrap();
    git(&base, &["add", "hello.txt"]);
    git(&base, &["commit", "-qm", "Say goodbye"]);
    let before = state(&root);
    let run = merge_skipping(&root);
    assert_eq!(run.code, 1);
    assert!(
        run.stderr.contains("does not merge cleanly into main")
            && run.stderr.ends_with(NOT_SKIPPABLE),
        "{}",
        run.stderr
    );
    assert_eq!(state(&root), before);

    // The base moves while the checks run.
    let scratch = approved_with(&waiting_check(), |_| {});
    let root = scratch.root();
    let mut command = atelier_command(&root, "t1", &["merge"]);
    command.env("ATELIER_SKIP", REASON);
    let waiting = Waiting::spawn(command, scratch.dir.path(), "merge");
    let base = scratch.worktree("base");
    git(&base, &["switch", "-q", "main"]);
    fs::write(base.join("other.txt"), "other\n").unwrap();
    git(&base, &["add", "other.txt"]);
    git(&base, &["commit", "-qm", "Meanwhile"]);
    let moved = head(&root, "main");
    let run = waiting.finish();
    assert_eq!(run.code, 1);
    assert!(
        run.stderr
            .starts_with("`atelier merge` wrote nothing: the base branch main changed")
            && run.stderr.ends_with(NOT_SKIPPABLE),
        "{}",
        run.stderr
    );
    assert_eq!(head(&root, "main"), moved);

    // A file a skip let stay uncommitted changes again while they run.
    let scratch = approved_with(&waiting_check(), |_| {});
    let root = scratch.root();
    fs::write(root.join("hello.txt"), "hello?\n").unwrap();
    let tip = head(&root, "main");
    let mut command = atelier_command(&root, "t1", &["merge"]);
    command.env("ATELIER_SKIP", REASON);
    let waiting = Waiting::spawn(command, scratch.dir.path(), "merge");
    fs::write(root.join("hello.txt"), "hello!\n").unwrap();
    let run = waiting.finish();
    moved_checkout(&root, run);
    assert_eq!(head(&root, "main"), tip);

    // A symbolic link, to nothing, that is pointed elsewhere.
    let scratch = approved_with(&waiting_check(), |_| {});
    let root = scratch.root();
    std::os::unix::fs::symlink("missing-a", root.join("link")).unwrap();
    git(&root, &["add", "link"]);
    let tip = head(&root, "main");
    let mut command = atelier_command(&root, "t1", &["merge"]);
    command.env("ATELIER_SKIP", REASON);
    let waiting = Waiting::spawn(command, scratch.dir.path(), "merge");
    fs::remove_file(root.join("link")).unwrap();
    std::os::unix::fs::symlink("missing-b", root.join("link")).unwrap();
    moved_checkout(&root, waiting.finish());
    assert_eq!(head(&root, "main"), tip);

    // A submodule at a commit not committed, which moves to another.
    let subs = Scratch::new(&[]);
    let sub = subs.dir.path().join("sub");
    git(&sub, &["init", "-q", "-b", "main"]);
    for n in ["a", "b", "c"] {
        fs::write(sub.join("n.txt"), n).unwrap();
        git(&sub, &["add", "-A"]);
        git(&sub, &["commit", "-qm", n]);
    }
    let url = sub.to_str().unwrap().to_string();
    let scratch = approved_with(&waiting_check(), move |root| {
        let add = [
            "-c",
            "protocol.file.allow=always",
            "submodule",
            "add",
            "-q",
            &url,
            "sub",
        ];
        git(root, &add);
        git(&root.join("sub"), &["checkout", "-q", "HEAD~2"]);
    });
    let root = scratch.root();
    git(&root.join("sub"), &["checkout", "-q", "main~1"]);
    let tip = head(&root, "main");
    let mut command = atelier_command(&root, "t1", &["merge"]);
    command.env("ATELIER_SKIP", REASON);
    let waiting = Waiting::spawn(command, scratch.dir.path(), "merge");
    git(&root.join("sub"), &["checkout", "-q", "main"]);
    moved_checkout(&root, waiting.finish());
    assert_eq!(head(&root, "main"), tip);
}

/// `run` wrote nothing, because the checkout at `root` changed.
fn moved_checkout(root: &Path, run: Run) {
    assert_eq!(run.code, 1, "{}", run.stdout);
    assert!(
        run.stderr.starts_with(&format!(
            "`atelier merge` wrote nothing: the checkout at {} changed",
            root.display()
        )) && run.stderr.ends_with(NOT_SKIPPABLE),
        "{}",
        run.stderr
    );
}

#[test]
fn with_a_skip_ci_that_failed_or_has_not_finished_passes_and_a_failing_forge_does_not() {
    // Failed.
    let forge = Forge::new(Some("ci.yml"));
    let root = forge.scratch.root();
    let approved = head(&root, ID);
    forge.ci(ID, &[(&approved, "completed", Some("failure"))]);
    let mut command = forge.command(&root, "t1", &["merge"]);
    let run = self::run(command.env("ATELIER_SKIP", REASON).output().unwrap());
    assert_eq!(run.code, 0, "{}", run.stderr);
    let rule = "CI passed on the head (the latest run of ci.yml was failure: \
                https://github.com/owner/repo/actions/runs/1)";
    assert_eq!(
        run.stdout,
        format!(
            "{}{}{}{}{}",
            pushed_pull(),
            waiting_for("20 seconds"),
            skipped(rule),
            forge_merged(),
            cleaned(&approved)
        )
    );
    let message = git(&root, &["log", "-1", "--format=%B", "main"]);
    let trailers = format!("{}\nAtelier-Skip-By: t1", trailer(rule));
    assert!(message.ends_with(&trailers), "{message}");

    // Still running: passed at once, without the wait.
    let forge = Forge::new(Some("ci.yml"));
    let root = forge.scratch.root();
    let approved = head(&root, ID);
    forge.ci(ID, &[(&approved, "in_progress", None)]);
    let since = Instant::now();
    let mut command = forge.command(&root, "t1", &["merge"]);
    let run = self::run(command.env("ATELIER_SKIP", REASON).output().unwrap());
    assert_eq!(run.code, 0, "{}", run.stderr);
    assert!(since.elapsed() < Duration::from_secs(10));
    let rule = "CI passed on the head (ci.yml is in progress: \
                https://github.com/owner/repo/actions/runs/1)";
    assert!(run.stdout.contains(&skipped(rule)), "{}", run.stdout);
    assert_eq!(field(&root, "main", "status"), "approved");

    // A forge that fails is not a rule.
    let forge = Forge::new(Some("ci.yml"));
    let root = forge.scratch.root();
    // Its pull request is gone, and opening one fails.
    fs::remove_file(forge.gh.join("pulls")).unwrap();
    forge.flag("no-pulls", true);
    let before = state(&root);
    let mut command = forge.command(&root, "t1", &["merge"]);
    let run = self::run(command.env("ATELIER_SKIP", REASON).output().unwrap());
    assert_eq!(run.code, 1, "{}", run.stdout);
    assert!(
        run.stderr.contains("HTTP 422: Validation Failed") && run.stderr.ends_with(NOT_SKIPPABLE),
        "{}",
        run.stderr
    );
    assert_eq!(state(&root), before);
}

#[test]
fn with_a_skip_a_base_checkout_with_uncommitted_changes_is_merged_into_and_keeps_them() {
    let scratch = approved_with(&waiting_check(), |_| {});
    let root = scratch.root();
    let base = scratch.worktree("base");
    git(&base, &["switch", "-q", "main"]);
    append(&base, ".atelier/config.toml", "# a note\n");
    let run = merge(&root, "t1", &[]);
    assert_eq!(run.code, 1);
    assert!(
        run.stderr.ends_with(&format!("again.\n{SKIP}")),
        "{}",
        run.stderr
    );
    // Changed again while the checks run, it is a move.
    let tip = head(&root, "main");
    let mut command = atelier_command(&root, "t1", &["merge"]);
    command.env("ATELIER_SKIP", REASON);
    let waiting = Waiting::spawn(command, scratch.dir.path(), "merge");
    append(&base, ".atelier/config.toml", "# another\n");
    let run = waiting.finish();
    assert!(
        run.stderr.starts_with(&format!(
            "`atelier merge` wrote nothing: the checkout at {} changed",
            base.display()
        )) && run.stderr.ends_with(NOT_SKIPPABLE),
        "{}",
        run.stderr
    );
    assert_eq!(head(&root, "main"), tip);
    // Left as it is, the merge moves that checkout and keeps the change.
    let run = merge_skipping(&root);
    assert_eq!(run.code, 0, "{}", run.stderr);
    let rule = format!(
        "Every change to a tracked file in the checkout of main at {} is committed (these are not: .atelier/config.toml)",
        base.display()
    );
    assert!(run.stdout.starts_with(&skipped(&rule)), "{}", run.stdout);
    assert_eq!(head(&base, "HEAD"), head(&root, "main"));
    assert!(read(&base, ".atelier/config.toml").ends_with("# a note\n# another\n"));
}

/// `review`'s brief, as t2, with the forge set as `set` leaves it after
/// the item was submitted.
fn brief_with(set: impl Fn(&Forge)) -> Run {
    let forge = Forge::set_up(Some("ci.yml"), "", &[ID]);
    let root = forge.scratch.root();
    forge.start(&root, ID);
    assert_eq!(forge.submit(&root, ID).code, 0);
    set(&forge);
    forge.atelier(&root, "t2", &["review", ID])
}

#[test]
fn the_review_brief_names_the_branchs_pull_request() {
    let run = brief_with(|_| {});
    assert_eq!(run.code, 0, "{}", run.stderr);
    // After the change it names.
    let pull = "Pull request #7, where CI's result on the branch can be read: \
                https://github.com/owner/repo/pull/7\n";
    let diff = run.stdout.find("  git diff main...").unwrap();
    assert!(
        run.stdout[diff..].lines().nth(1) == pull.lines().next(),
        "{}",
        run.stdout
    );
}

#[test]
fn a_brief_whose_forge_has_no_pull_request_or_does_not_answer_says_so_in_one_line() {
    let none = brief_with(|forge| fs::remove_file(forge.gh.join("pulls")).unwrap());
    assert_eq!(none.code, 0, "{}", none.stderr);
    assert!(
        none.stdout.contains(&format!(
            "\nThe forge has no open pull request for branch {ID}, so CI's result cannot be read there.\n"
        )),
        "{}",
        none.stdout
    );
    let down = brief_with(|forge| forge.flag("pulls-down", true));
    assert_eq!(down.code, 0, "{}", down.stderr);
    assert!(
        down.stdout.contains(&format!(
            "\nThe forge did not say which pull request branch {ID} has: gh failed: HTTP 502: Bad Gateway.\n"
        )),
        "{}",
        down.stdout
    );
    assert!(down.stdout.contains("Your review file"), "{}", down.stdout);
}

#[test]
fn a_brief_whose_forge_never_answers_is_printed_at_the_bound() {
    let forge = Forge::set_up(Some("ci.yml"), "", &[ID]);
    let root = forge.scratch.root();
    forge.start(&root, ID);
    assert_eq!(forge.submit(&root, ID).code, 0);
    forge.flag("pulls-stall", true);
    let since = Instant::now();
    let output = forge
        .command(&root, "t2", &["review", ID])
        .env("ATELIER_TEST_CI_WAIT", "1000,50")
        .output()
        .unwrap();
    assert!(since.elapsed() < Duration::from_secs(10));
    let run = run(output);
    assert_eq!(run.code, 0, "{}", run.stderr);
    assert!(
        run.stdout.contains(&format!(
            "\nThe forge did not say which pull request branch {ID} has: gh failed: gh api repos/owner/repo/pulls did not answer in time.\n"
        )),
        "{}",
        run.stdout
    );
    let stalled = fs::read_to_string(forge.gh.join("stalled")).unwrap();
    let proc = PathBuf::from(format!("/proc/{}", stalled.trim()));
    assert!(!proc.exists(), "the stalled gh is still running");
}

#[test]
fn with_no_forge_the_brief_says_nothing_of_a_pull_request() {
    let scratch = submitted();
    let run = atelier(&scratch.root(), "t2", &["review", ID]);
    assert_eq!(run.code, 0, "{}", run.stderr);
    assert!(
        !run.stdout.to_lowercase().contains("pull request"),
        "{}",
        run.stdout
    );
}

#[test]
fn mission_lead_merges_approved_item_without_holding_it_or_skipping() {
    let scratch = approved_in_mission("\n# lead merge test\n");
    let root = scratch.root();

    // Assign lead1 as the mission's lead on the base.
    let mission_file = format!(".atelier/missions/{MISSION}/mission.md");
    let text = read(&root, &mission_file).replace("lead: null", "lead: lead1");
    git(&root, &["switch", "-q", "main"]);
    fs::write(root.join(&mission_file), text).unwrap();
    git(&root, &["add", "-A"]);
    git(&root, &["commit", "-qm", "Lead the mission"]);
    git(&root, &["switch", "-q", ID]);

    // An unrelated thread is still refused.
    let refused = atelier(&root, "t9", &["merge"]);
    assert_ne!(refused.code, 0);
    assert!(
        refused.stderr.contains("do not hold"),
        "expected NotHolder refusal, got: {}",
        refused.stderr
    );

    // The lead sees the same requirements as the holder, including from the base.
    let base = scratch.worktree("lead");
    let path = item_path(ID);
    let approved = read(&root, &path);
    fs::write(
        root.join(&path),
        approved.replace("Only hello.", "More output."),
    )
    .unwrap();
    git(&root, &["commit", "-qam", "Expand scope"]);
    let summary = atelier(&base, "lead1", &["status"]);
    assert!(
        summary
            .stdout
            .contains(&format!("{ID} (approved, to be submitted again)")),
        "{}",
        summary.stdout
    );
    let on_branch = atelier(&root, "lead1", &["status"]);
    assert!(
        on_branch
            .stdout
            .contains("The implementer must run `atelier submit`"),
        "{}",
        on_branch.stdout
    );
    fs::write(root.join(path), approved).unwrap();
    git(&root, &["commit", "-qam", "Restore approved scope"]);

    // The mission's lead sees `atelier merge` as next in status and merges cleanly without ATELIER_SKIP.
    let status = atelier(&root, "lead1", &["status"]);
    assert_eq!(status.code, 0, "{}", status.stderr);
    assert!(
        status.stdout.contains("atelier merge"),
        "expected lead status to offer merge, got:\n{}",
        status.stdout
    );
    let merged = atelier(&root, "lead1", &["merge"]);
    assert_eq!(merged.code, 0, "{}{}", merged.stdout, merged.stderr);
    assert!(merged.stdout.contains("Merged"), "{}", merged.stdout);
}

#[test]
fn merges_judge_the_requirements_in_the_tree_they_would_land() {
    for trivial in [false, true] {
        let scratch = Scratch::new(&[(ID, "open")]);
        let root = scratch.root();
        let path = item_path(ID);
        let ticked = read(&root, &path).replace("- [ ]", "- [x]");
        fs::write(root.join(&path), ticked).unwrap();
        on_base(&root, "Record completed work");
        assert_eq!(atelier(&root, "t1", &["start", ID]).code, 0);
        append(&root, &path, "The change works.\n");
        git(&root, &["commit", "-qam", "Report"]);
        if !trivial {
            finish_and_submit(&root, "t1");
            assert_eq!(atelier(&root, "r1", &["review", ID]).code, 0);
            assert_eq!(verdict(&root, "r1", &["verdict", "approve"]).code, 0);
        }
        let base = scratch.worktree("planner");
        git(&base, &["switch", "-qc", "backlog/requirement"]);
        let body = read(&base, &path);
        let edited = if trivial {
            body.replace("## Done when\n", "## Done when\n\n- [ ] Test on Linux.\n")
        } else {
            body.replace("Print hello.", "Print hello on Linux.")
        };
        fs::write(base.join(&path), edited).unwrap();
        git(
            &base,
            &["commit", "-qam", "Add Linux support to the requirements"],
        );
        let landed = merge(&base, "p1", &[]);
        assert_eq!(landed.code, 0, "{}", landed.stderr);
        let base_tip = head(&root, "main");
        let args = if trivial {
            &["--trivial", "a typo"][..]
        } else {
            &[]
        };
        let refused = merge(&root, "t1", args);
        assert_eq!(refused.code, 1);
        let expected = if trivial { "Test on Linux" } else { "Goal" };
        assert!(
            refused.stderr.contains(expected)
                && refused.stderr.contains("Sync")
                && refused.stderr.ends_with(SKIP),
            "{}",
            refused.stderr
        );
        assert_eq!(head(&root, "main"), base_tip);
    }
}

#[test]
fn a_foreign_edit_must_land_before_the_open_item_finishes() {
    let foreign = "demo-f111";
    for (item_branch, terminal) in [(true, "approved"), (false, "dropped")] {
        let scratch = Scratch::new(&[(ID, "open"), (foreign, "open")]);
        let root = scratch.root();
        let args = if item_branch {
            vec!["start", ID]
        } else {
            vec!["start", "--backlog", "edit"]
        };
        assert_eq!(atelier(&root, "t1", &args).code, 0);
        let edit = atelier(&root, "t1", &["set", foreign, "--labels", "examined"]);
        assert_eq!(edit.code, 0, "{}", edit.stderr);
        run_then(&root, &edit.stdout);
        if item_branch {
            finish_and_submit(&root, "t1");
            assert_eq!(atelier(&root, "r1", &["review", ID]).code, 0);
            assert_eq!(verdict(&root, "r1", &["verdict", "approve"]).code, 0);
        }
        let base = scratch.worktree("base");
        let path = item_path(foreign);
        fs::write(
            base.join(&path),
            read(&base, &path).replace("status: open", &format!("status: {terminal}")),
        )
        .unwrap();
        on_base(&base, "Finish the other item");
        let before = head(&root, "main");
        let result = merge(&root, "t1", &[]);
        assert_eq!(result.code, 1);
        assert!(
            result.stderr.contains(foreign)
                && result.stderr.contains("stale edit")
                && result.stderr.ends_with(SKIP),
            "{}",
            result.stderr
        );
        assert_eq!(head(&root, "main"), before);
        let result = atelier(&root, "t1", &["set", foreign, "--priority", "low"]);
        assert_eq!(result.code, 1);
        assert!(result.stderr.ends_with(SKIP), "{}", result.stderr);
    }
}
