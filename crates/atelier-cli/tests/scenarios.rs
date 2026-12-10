//! The new binary driven in scratch repositories, one thread at a time
//! through `T3CODE_THREAD_ID`.

mod common;

use common::*;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::{Child, Stdio};
use std::time::{Duration, Instant};

/// A `start` that stops between its commit and its branch, until released.
struct Held {
    child: Child,
    release: PathBuf,
}

fn start_held(at: &Path, thread: &str, release: PathBuf) -> Held {
    let child = atelier_command(at, thread, &["start", ID])
        .env("ATELIER_TEST_HOLD_BEFORE_BRANCH", &release)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .unwrap();
    let held = release.with_extension("held");
    let since = Instant::now();
    while !held.exists() {
        assert!(
            since.elapsed() < Duration::from_secs(30),
            "start never held"
        );
        std::thread::sleep(Duration::from_millis(20));
    }
    Held { child, release }
}

#[test]
fn start_commits_building_then_creates_the_branch_and_status_says_what_is_next() {
    let scratch = Scratch::new(&[(ID, "open")]);
    let root = scratch.root();
    let base = git(&root, &["rev-parse", "main"]);

    let run = atelier(&root, "t1", &["start", ID]);
    assert_eq!(run.code, 0, "{}{}", run.stdout, run.stderr);

    // One commit on top of the base, changing the item alone, which the
    // branch points at and the checkout is now on.
    assert_eq!(git(&root, &["rev-parse", &format!("{ID}^")]), base);
    assert_eq!(git(&root, &["rev-parse", "main"]), base);
    assert_eq!(
        git(&root, &["diff", "--name-only", "main", ID]),
        item_path(ID)
    );
    assert_eq!(git(&root, &["symbolic-ref", "--short", "HEAD"]), ID);
    assert_eq!(field(&root, ID, "status"), "building");
    assert_eq!(field(&root, ID, "implementers"), "t1");
    assert_eq!(git(&root, &["status", "--porcelain"]), "");

    let status = atelier(&root, "t1", &["status"]);
    assert_eq!(status.code, 0);
    assert_eq!(
        status.stdout,
        format!(
            "{NO_HOOKS}You are the implementer of {ID} (thread t1).\nItem: {}\nTitle: Say hello\n\
             Status: building\nTo submit it for review:\n  [ ] Not ticked under Ready for review: `hello` prints hello.\n\
             \x20 [ ] Not ticked under Ready for review: A test covers it.\n  [ ] Report: written under `## Report`\n\
             `atelier submit` commits only the item's directory, so commit your change first.\n\
             Then: atelier submit\n",
            item_path(ID)
        )
    );
    // `start` prints the same status after what it did.
    assert_eq!(
        run.stdout,
        format!("Started {ID} on branch {ID}.\n\n{}", status.stdout)
    );
}

#[test]
fn status_shows_a_done_when_line_wrapped_over_several_lines_whole() {
    let scratch = Scratch::new(&[(ID, "open")]);
    let root = scratch.root();
    assert_eq!(atelier(&root, "t1", &["start", ID]).code, 0);
    let path = root.join(item_path(ID));
    let wrapped = fs::read_to_string(&path).unwrap().replace(
        "- [ ] A test covers it.\n",
        "- [ ] A test covers it,\n  and CI runs\n  #12 for it.\n",
    );
    fs::write(&path, wrapped).unwrap();
    let status = atelier(&root, "t1", &["status"]).stdout;
    assert!(
        status.contains(
            "  [ ] Not ticked under Ready for review: `hello` prints hello.\n  [ ] Not ticked under Ready for review: A test covers it, and CI runs \
             #12 for it.\n  [ ] Report"
        ),
        "{status}"
    );
}

#[test]
fn status_outside_an_atelier_repository_says_so_and_a_config_that_does_not_parse_says_why() {
    let dir = tempfile::TempDir::new().unwrap();
    let plain = dir.path().join("plain");
    git(&plain, &["init", "-q", "-b", "main"]);
    let run = atelier(&plain, "t1", &["status"]);
    assert_eq!((run.code, run.stdout.as_str()), (2, ""));
    assert!(
        run.stderr
            .starts_with("atelier: this is not an Atelier repository: "),
        "{}",
        run.stderr
    );
    assert!(
        run.stderr.ends_with(" has no .atelier/ directory\n"),
        "{}",
        run.stderr
    );
    // A config that is there and does not parse still says why.
    let scratch = Scratch::new(&[]);
    let root = scratch.root();
    append(&root, ".atelier/config.toml", "colour = \"red\"\n");
    let run = atelier(&root, "t1", &["status"]);
    assert_eq!(run.code, 2);
    assert!(
        run.stderr
            .starts_with("atelier: cannot read this repository's Atelier config: "),
        "{}",
        run.stderr
    );
    assert!(
        run.stderr.contains("unknown field `colour`"),
        "{}",
        run.stderr
    );
}

#[test]
fn submit_refuses_with_the_status_list_and_then_commits_the_report_in_review() {
    let scratch = Scratch::new(&[(ID, "open")]);
    let root = scratch.root();
    assert_eq!(atelier(&root, "t1", &["start", ID]).code, 0);
    let head = git(&root, &["rev-parse", "HEAD"]);
    let status = atelier(&root, "t1", &["status"]).stdout;
    let list: Vec<&str> = status
        .lines()
        .skip_while(|l| !l.starts_with("To "))
        .collect();

    let refused = atelier(&root, "t1", &["submit"]);
    assert_eq!(refused.code, 1);
    let said: Vec<&str> = refused.stderr.lines().skip(1).collect();
    assert_eq!(said, [&list[..], &[SKIP.trim_end()]].concat());
    assert_eq!(
        refused.stderr.lines().next(),
        Some("`atelier submit` refused; nothing changed.")
    );
    assert_eq!(git(&root, &["rev-parse", "HEAD"]), head);
    assert_eq!(git(&root, &["status", "--porcelain"]), "");

    // Both lines ticked, the Report still empty: that alone is listed.
    let path = root.join(item_path(ID));
    let ticked = fs::read_to_string(&path).unwrap().replace("- [ ]", "- [x]");
    fs::write(&path, &ticked).unwrap();
    let refused = atelier(&root, "t1", &["submit"]);
    assert_eq!(refused.code, 1);
    assert!(refused
        .stderr
        .contains("  [ ] Report: written under `## Report`\n"));
    assert!(!refused
        .stderr
        .contains("Not ticked under Ready for review:"));
    assert_eq!(git(&root, &["rev-parse", "HEAD"]), head);
    assert_eq!(fs::read_to_string(&path).unwrap(), ticked);

    fs::write(
        &path,
        format!("{ticked}It prints hello, and a test covers it.\n"),
    )
    .unwrap();
    let submitted = atelier(&root, "t1", &["submit"]);
    assert_eq!(submitted.code, 0, "{}", submitted.stderr);
    assert_eq!(
        submitted.stdout,
        format!(
            "Submitted {ID} for review.\nA reviewer {START_ONE}  In {}, run atelier review {ID} and \
             follow what it prints.\nThen wait for its verdict, and run `atelier status`.\n",
            git(&root, &["rev-parse", "--show-toplevel"])
        )
    );
    // One commit, holding the status and the Report; nothing left over.
    assert_eq!(git(&root, &["rev-parse", "HEAD^"]), head);
    assert_eq!(field(&root, "HEAD", "status"), "in_review");
    assert!(git(&root, &["show", &format!("HEAD:{}", item_path(ID))])
        .contains("It prints hello, and a test covers it."));
    assert_eq!(git(&root, &["status", "--porcelain"]), "");

    // In review, the implementer is told to start a reviewer, then who
    // holds the review; a second submit is refused.
    let waiting = atelier(&root, "t1", &["status"]).stdout;
    assert!(
        waiting.contains(
            "Status: in review, round 1\nNo reviewer has opened this round's review yet.\n"
        ),
        "{waiting}"
    );
    assert_eq!(atelier(&root, "t2", &["review", ID]).code, 0);
    let waiting = atelier(&root, "t1", &["status"]).stdout;
    assert!(
        // The reviewer's file, in this checkout, is listed as not committed.
        waiting.contains("Status: in review, round 1\n")
            && waiting.contains("\nThread t2 holds this round's review. Wait for its verdict"),
        "{waiting}"
    );
    let again = atelier(&root, "t1", &["submit"]);
    assert_eq!(again.code, 1);
    assert!(again.stderr.starts_with(&format!(
        "{ID} is in review, and `atelier submit` runs on an item that is building, changes requested, approved."
    )));
}

#[test]
fn start_takes_an_item_a_record_calls_draft_or_ready_as_the_open_item_it_is() {
    for old in ["draft", "ready"] {
        let scratch = Scratch::new(&[(ID, old)]);
        let root = scratch.root();
        let listed = atelier(&root, "t1", &["list", "--startable"]);
        assert_eq!(
            listed.stdout,
            format!(
                "In no mission:\n  No label:\n    {ID} (open, high, can start now): Say hello\n"
            )
        );
        let status = atelier(&root, "t1", &["status"]).stdout;
        assert!(
            status.contains(&format!("\n  {ID} (high): Say hello\n")),
            "{status}"
        );
        let shown = atelier(&root, "t1", &["show", ID]).stdout;
        assert!(shown.contains("\nStatus: open, can start now\n"), "{shown}");
        let run = atelier(&root, "t1", &["start", ID]);
        assert_eq!(run.code, 0, "{old}: {}", run.stderr);
        assert_eq!(field(&root, ID, "status"), "building");
        // The base keeps the record as it was written.
        assert_eq!(field(&root, "main", "status"), old);
    }
}

#[test]
fn another_thread_takes_over_a_started_item_in_any_started_status() {
    for status in ["building", "in_review", "changes_requested", "approved"] {
        let scratch = Scratch::new(&[(ID, "open")]);
        let root = scratch.root();
        // The fixture writes the started item on its branch.
        git(&root, &["switch", "-q", "-c", ID]);
        write_item(&root, ID, status, &["t1"], &[], "");
        git(&root, &["commit", "-qam", "Started"]);
        off_base(&root);
        let tip = git(&root, &["rev-parse", ID]);

        let run = atelier(&root, "t2", &["start", ID]);
        assert_eq!(run.code, 0, "{status}: {}", run.stderr);
        assert!(
            run.stdout
                .starts_with(&format!("Took over {ID}; t1 held it.\n")),
            "{}",
            run.stdout
        );
        assert_eq!(git(&root, &["symbolic-ref", "--short", "HEAD"]), ID);
        assert_eq!(git(&root, &["rev-parse", "HEAD^"]), tip);
        assert_eq!(field(&root, "HEAD", "implementers"), "t1 t2");
        assert_eq!(field(&root, "HEAD", "status"), status);
        assert_eq!(git(&root, &["status", "--porcelain"]), "");

        // Running it again as the holder changes nothing.
        let head = git(&root, &["rev-parse", "HEAD"]);
        let again = atelier(&root, "t2", &["start", ID]);
        assert_eq!(again.code, 0);
        assert!(again.stdout.starts_with(&format!("You already hold {ID}")));
        assert_eq!(git(&root, &["rev-parse", "HEAD"]), head);
    }
}

#[test]
fn of_two_threads_starting_one_item_from_two_worktrees_one_creates_the_branch() {
    let scratch = Scratch::new(&[(ID, "open")]);
    let root = scratch.root();
    let other = scratch.worktree("other");
    let base = git(&root, &["rev-parse", "main"]);

    // t2 has read the item ready and written its commit when t1 starts it.
    let held = start_held(&other, "t2", scratch.dir.path().join("release"));
    let first = atelier(&root, "t1", &["start", ID]);
    assert_eq!(first.code, 0, "{}", first.stderr);
    fs::write(&held.release, "").unwrap();
    let second = held.child.wait_with_output().unwrap();

    assert_eq!(second.status.code(), Some(1));
    assert_eq!(
        String::from_utf8(second.stderr).unwrap(),
        format!(
            "t1 started {ID} first and holds it. Nothing changed.\n\
             To take it over, run `atelier start {ID}` again.\n"
        )
    );
    assert_eq!(field(&root, ID, "implementers"), "t1");
    assert_eq!(git(&root, &["rev-parse", &format!("{ID}^")]), base);
    assert_eq!(git(&other, &["rev-parse", "HEAD"]), base);
    assert!(git_output(&other, &["symbolic-ref", "-q", "HEAD"])
        .stdout
        .is_empty());
    assert_eq!(git(&other, &["status", "--porcelain"]), "");
}

#[test]
fn a_start_stopped_before_its_branch_leaves_the_item_open() {
    let scratch = Scratch::new(&[(ID, "open")]);
    let root = scratch.root();
    let mut held = start_held(&root, "t1", scratch.dir.path().join("release"));
    held.child.kill().unwrap();
    held.child.wait().unwrap();

    assert!(!branch_exists(&root, ID));
    assert_eq!(field(&root, "main", "status"), "open");
    assert_eq!(git(&root, &["rev-parse", "--abbrev-ref", "HEAD"]), SCRATCH);
    assert_eq!(git(&root, &["status", "--porcelain"]), "");
    let status = atelier(&root, "t1", &["status"]).stdout;
    assert!(
        status.contains(&format!("Can start now:\n  {ID} (high): Say hello\n")),
        "{status}"
    );

    let run = atelier(&root, "t1", &["start", ID]);
    assert_eq!(run.code, 0, "{}", run.stderr);
    assert_eq!(field(&root, ID, "status"), "building");
}

#[test]
fn status_on_the_base_reads_a_started_item_from_its_branch_until_it_merges() {
    let scratch = Scratch::new(&[(ID, "open")]);
    let root = scratch.root();
    assert_eq!(atelier(&root, "t1", &["start", ID]).code, 0);
    let base = scratch.dir.path().join("base");
    git(
        &root,
        &["worktree", "add", "-q", base.to_str().unwrap(), "main"],
    );

    let status = atelier(&base, "t3", &["status"]);
    assert_eq!(
        status.stdout,
        format!(
            "{NO_HOOKS}You are thread t3, on the base branch main.\nHeld by other threads:\n  \
             {ID} (building, held by t1): Say hello\nNothing is open to start.\n"
        )
    );
    // The thread that holds it is pointed back to it.
    let held = atelier(&base, "t1", &["status"]).stdout;
    assert!(
        held.contains(&format!("You hold:\n  {ID} (building): Say hello\n")),
        "{held}"
    );
    assert!(
        held.ends_with(&format!(
            "Then: cd {}\n",
            git(&root, &["rev-parse", "--show-toplevel"])
        )),
        "{held}"
    );

    // Merged: the base's copy, which says building, came only with the
    // merge of its branch, so it reads as done.
    git(&base, &["merge", "-q", "--no-ff", "-m", "Merge", ID]);
    assert_eq!(field(&base, "main", "status"), "building");
    let status = atelier(&base, "t3", &["status"]).stdout;
    assert!(!status.contains(ID), "{status}");
    let shown = atelier(&base, "t3", &["show", ID]).stdout;
    assert!(shown.contains("Status: done"), "{shown}");
}

#[test]
fn a_done_or_dropped_record_on_the_base_wins_over_the_branch() {
    for terminal in ["dropped", "done"] {
        let scratch = Scratch::new(&[(ID, "open")]);
        let root = scratch.root();
        assert_eq!(atelier(&root, "t1", &["start", ID]).code, 0);
        let base = scratch.dir.path().join("base");
        git(
            &root,
            &["worktree", "add", "-q", base.to_str().unwrap(), "main"],
        );
        write_item(&base, ID, terminal, &[], &[], "");
        git(&base, &["commit", "-qam", terminal]);

        let status = atelier(&root, "t1", &["status"]).stdout;
        assert!(
            status.contains(&format!("Status: {terminal}\n")),
            "{status}"
        );
        let submit = atelier(&root, "t1", &["submit"]);
        assert_eq!(submit.code, 1);
        assert!(
            submit.stderr.starts_with(&format!("{ID} is {terminal}")),
            "{}",
            submit.stderr
        );
        let take = atelier(&base, "t2", &["start", ID]);
        assert_eq!(take.code, 1);
        assert_eq!(field(&root, ID, "implementers"), "t1");
        // Nobody is offered the item; a dropped one is named as dropped.
        let listed = atelier(&base, "t3", &["status"]).stdout;
        assert!(!listed.contains(&format!("start {ID}")), "{listed}");
        assert!(!listed.contains(&format!("  {ID} (")), "{listed}");
        let named = listed.contains(&format!(
            "while started; nothing is left to do on them:\n  {ID}: "
        ));
        assert_eq!(named, terminal == "dropped", "{listed}");
    }
}

#[test]
fn start_refuses_an_open_item_whose_blocker_is_not_done_or_whose_branch_exists() {
    let scratch = Scratch::new(&[("demo-b10c", "open")]);
    let root = scratch.root();
    write_item(&root, ID, "open", &[], &["demo-b10c"], "");
    on_base(&root, "Blocked item");

    let status = atelier(&root, "t1", &["status"]).stdout;
    assert_eq!(
        status,
        format!(
            "{NO_HOOKS}You are thread t1, on branch {SCRATCH}, which is no item's.\nCan start now:\n  \
             demo-b10c (high): Say hello\n1 other open item cannot start yet: 1 waits on a \
             blocker that is not done. See it with: atelier list\n{MAY_START}"
        )
    );
    let run = atelier(&root, "t1", &["start", ID]);
    assert_eq!(run.code, 1);
    assert_eq!(
        run.stderr,
        format!(
            "`atelier start {ID}` refused; nothing changed.\nTo start it:\n  \
             [ ] demo-b10c is done (it is open)\nThen: atelier start {ID}\n{SKIP}"
        )
    );
    assert!(!branch_exists(&root, ID));

    // A branch of its name that holds no start of it.
    git(&root, &["branch", "demo-b10c"]);
    let run = atelier(&root, "t1", &["start", "demo-b10c"]);
    assert_eq!(run.code, 1);
    assert!(
        run.stderr.contains("[ ] No branch demo-b10c exists yet"),
        "{}",
        run.stderr
    );
    assert_eq!(git(&root, &["rev-parse", "--abbrev-ref", "HEAD"]), SCRATCH);
    // `status` counts it with the others that cannot start.
    assert!(
        atelier(&root, "t1", &["status"]).stdout.ends_with(
            "2 open items cannot start yet: 1 waits on a blocker that is not done, 1 has a \
             branch of its name already. See them with: atelier list\nNo open item can start now.\n"
        )
    );
}

#[test]
fn only_the_holder_submits_and_others_are_pointed_at_the_take_over() {
    let scratch = Scratch::new(&[(ID, "open")]);
    let root = scratch.root();
    assert_eq!(atelier(&root, "t1", &["start", ID]).code, 0);
    let head = git(&root, &["rev-parse", "HEAD"]);

    let status = atelier(&root, "t2", &["status"]).stdout;
    assert_eq!(
        status,
        format!(
            "{NO_HOOKS}You are thread t2, on the branch of {ID}, which is held by t1.\nTitle: Say hello\n\
             Status: building\nOnly if you mean to take it over from its holder: atelier start {ID}\n"
        )
    );
    let run = atelier(&root, "t2", &["submit"]);
    assert_eq!(run.code, 1);
    assert_eq!(
        run.stderr,
        format!(
            "You (thread t2) do not hold {ID}; t1 does. Nothing changed.\nTo take it over: atelier start {ID}\n{SKIP}"
        )
    );
    assert_eq!(git(&root, &["rev-parse", "HEAD"]), head);

    // Off any item's branch, submit says where to go.
    git(&root, &["switch", "-q", "--detach", "main"]);
    let run = atelier(&root, "t1", &["submit"]);
    assert_eq!(run.code, 1);
    assert!(
        run.stderr
            .starts_with("`atelier submit` runs on an item's branch"),
        "{}",
        run.stderr
    );
}

/// Installs a pre-commit hook that refuses every commit, and returns it.
fn refusing_hook(root: &Path) -> PathBuf {
    use std::os::unix::fs::PermissionsExt;
    let hook = root.join(git(root, &["rev-parse", "--git-path", "hooks/pre-commit"]));
    fs::create_dir_all(hook.parent().unwrap()).unwrap();
    fs::write(&hook, "#!/bin/sh\necho refused by the hook >&2\nexit 1\n").unwrap();
    fs::set_permissions(&hook, fs::Permissions::from_mode(0o755)).unwrap();
    hook
}

#[test]
fn a_refused_commit_leaves_submit_to_be_run_again() {
    let scratch = Scratch::new(&[(ID, "open")]);
    let root = scratch.root();
    assert_eq!(atelier(&root, "t1", &["start", ID]).code, 0);
    let head = git(&root, &["rev-parse", "HEAD"]);
    let path = root.join(item_path(ID));
    let written =
        fs::read_to_string(&path).unwrap().replace("- [ ]", "- [x]") + "It prints hello.\n";
    fs::write(&path, &written).unwrap();
    fs::write(root.join("notes.txt"), "unrelated\n").unwrap();
    git(&root, &["add", "notes.txt"]);
    let hook = refusing_hook(&root);

    let run = atelier(&root, "t1", &["submit"]);
    assert_eq!(run.code, 2);
    assert!(
        run.stderr
            .contains("The commit failed, so the record is as it was."),
        "{}",
        run.stderr
    );
    assert!(run.stderr.contains("refused by the hook"), "{}", run.stderr);
    assert_eq!(git(&root, &["rev-parse", "HEAD"]), head);
    assert_eq!(fs::read_to_string(&path).unwrap(), written);
    assert_eq!(
        git(&root, &["diff", "--cached", "--name-only"]),
        "notes.txt"
    );
    assert!(atelier(&root, "t1", &["status"])
        .stdout
        .contains("Status: building\n"));

    fs::remove_file(hook).unwrap();
    let run = atelier(&root, "t1", &["submit"]);
    assert_eq!(run.code, 0, "{}", run.stderr);
    assert_eq!(field(&root, "HEAD", "status"), "in_review");
    assert_eq!(
        git(&root, &["show", "--format=", "--name-only", "HEAD"]),
        item_path(ID)
    );
    assert_eq!(
        git(&root, &["diff", "--cached", "--name-only"]),
        "notes.txt"
    );
}

#[test]
fn a_refused_commit_leaves_the_take_over_to_be_run_again() {
    let scratch = Scratch::new(&[(ID, "open")]);
    let root = scratch.root();
    git(&root, &["switch", "-q", "-c", ID]);
    write_item(&root, ID, "building", &["t1"], &[], "");
    git(&root, &["commit", "-qam", "Started"]);
    off_base(&root);
    let tip = git(&root, &["rev-parse", ID]);
    let hook = refusing_hook(&root);

    let run = atelier(&root, "t2", &["start", ID]);
    assert_eq!(run.code, 2);
    assert!(
        run.stderr
            .contains("The commit failed, so the record is as it was."),
        "{}",
        run.stderr
    );
    assert_eq!(git(&root, &["rev-parse", "HEAD"]), tip);
    assert_eq!(git(&root, &["status", "--porcelain"]), "");
    assert!(atelier(&root, "t2", &["status"])
        .stdout
        .contains("which is held by t1."));

    fs::remove_file(hook).unwrap();
    let run = atelier(&root, "t2", &["start", ID]);
    assert_eq!(run.code, 0, "{}", run.stderr);
    assert!(run
        .stdout
        .starts_with(&format!("Took over {ID}; t1 held it.\n")));
    assert_eq!(field(&root, "HEAD", "implementers"), "t1 t2");
}

#[test]
fn a_refusal_lists_the_conditions_of_the_action_refused() {
    // Approved, so `status` names merge next; submit still has its own
    // conditions, and its refusal lists them.
    let scratch = Scratch::new(&[(ID, "open")]);
    let root = scratch.root();
    git(&root, &["switch", "-q", "-c", ID]);
    write_item(&root, ID, "approved", &["t1"], &[], "");
    git(&root, &["commit", "-qam", "Approved"]);
    let run = atelier(&root, "t1", &["submit"]);
    assert_eq!(run.code, 1);
    assert_eq!(
        run.stderr,
        "`atelier submit` refused; nothing changed.\nTo submit it for review:\n  \
         [ ] Not ticked under Ready for review: `hello` prints hello.\n  [ ] Not ticked under Ready for review: A test covers it.\n  \
         [ ] Report: written under `## Report`\n`atelier submit` commits only the item's \
         directory, so commit your change first.\nThen: atelier submit\n"
            .to_string()
            + SKIP
    );
}

const NO_PERIOD: &str = "\n## Finding 1: No period\nRecommendation: fix now\n\
                         hello.txt says `hello`, without the Goal's period.\n\n\
                         ## Finding 2: No test\nRecommendation: defer\n";

#[test]
fn review_opens_the_rounds_file_and_prints_the_brief_and_run_again_only_the_brief() {
    let scratch = submitted();
    let root = scratch.root();
    let head = git(&root, &["rev-parse", "HEAD"]);

    let run = atelier(&root, "t2", &["review", ID]);
    assert_eq!(run.code, 0, "{}", run.stderr);
    let (_, path) = review_of(&root, 1);
    let text = read(&root, &path);
    assert_eq!(front(&text, "round"), "1");
    assert_eq!(front(&text, "commit"), head);
    assert_eq!(front(&text, "reviewers"), "t2");
    assert_eq!(front(&text, "model"), "null");
    assert_eq!(front(&text, "verdict"), "null");
    assert!(
        text.ends_with(
            "---\n\n## Summary\n\n<!-- What you checked and how, and what you could not check. -->\n"
        ),
        "{text}"
    );
    // Written, not committed: `verdict` commits it.
    assert_eq!(git(&root, &["rev-parse", "HEAD"]), head);
    assert_eq!(
        git(&root, &["status", "--porcelain"]),
        format!("?? {REVIEWS}/")
    );

    let brief = &run.stdout;
    assert!(
        brief.starts_with(&format!(
            "You are the reviewer of {ID} (thread t2), round 1.\n"
        )),
        "{brief}"
    );
    for part in [
        "## Goal\n\nPrint hello.\n",
        "## Ready for review\n\n- [x] `hello` prints hello.\n- [x] A test covers it.\n",
        "## Scope\n\nOnly hello.\n",
        "## Report\n\nIt prints hello.\n",
        &format!("  git diff main...{head}\n"),
        &format!("Your review file: {path}\n"),
        "  atelier verdict changes --model <your model>",
        "  atelier verdict conditional --model <your model>   if it does, and each one passes the test below\n",
        "  atelier verdict approve --model <your model>",
        // An item's brief says when `conditional` is the verdict.
        "Use `conditional` only when every open fix-now finding has one specified outcome you would accept without reading it, which the diff alone, or a check `merge` runs that you name in the finding, shows was reached.",
        "A `Critical:` finding, and any finding whose fix needs the item's Goal, Ready for review or Scope edited, takes `changes`.\n",
    ] {
        assert!(brief.contains(part), "no `{part}` in:\n{brief}");
    }
    assert!(!brief.contains("since the last round"), "{brief}");

    // The same thread again: nothing new, and the same brief.
    let again = atelier(&root, "t2", &["review", ID]);
    assert_eq!(again.code, 0);
    assert_eq!(again.stdout, run.stdout);
    assert_eq!(reviews(&root).len(), 1);
    assert_eq!(read(&root, &path), text);

    let status = atelier(&root, "t2", &["status"]).stdout;
    assert_eq!(
        status,
        format!(
            "{NO_HOOKS}You are the reviewer of {ID} (thread t2), round 1.\nReview file: {path}\n\
             `atelier review {ID}` prints the brief again.\nTitle: Say hello\nStatus: in review\n\
             Record changes not committed, which count only once committed and merged:\n  {path}\n\
             Commit them with: git add -- {path} && git commit -m \"<what they change>\" -- {path}\n\
             Then: atelier verdict approve (or `atelier verdict changes`, once your file holds a fix-now finding)\n"
        )
    );
}

#[test]
fn review_runs_on_an_item_in_review_in_the_checkout_on_its_branch() {
    let scratch = Scratch::new(&[(ID, "open")]);
    let root = scratch.root();
    assert_eq!(atelier(&root, "t1", &["start", ID]).code, 0);
    let early = atelier(&root, "t2", &["review", ID]);
    assert_eq!(early.code, 1);
    assert!(
        early.stderr.starts_with(&format!(
            "{ID} is building, and `atelier review` runs on an item that is in review. Nothing changed.\n"
        )),
        "{}",
        early.stderr
    );

    finish_and_submit(&root, "t1");
    let base = scratch.dir.path().join("base");
    git(
        &root,
        &["worktree", "add", "-q", base.to_str().unwrap(), "main"],
    );
    // It names the checkout that has the branch, as `decide` does.
    let elsewhere = atelier(&base, "t2", &["review", ID]);
    assert_eq!(elsewhere.code, 1);
    assert_eq!(
        elsewhere.stderr,
        format!(
            "`atelier review {ID}` runs in the checkout on branch {ID}, where its implementer works, \
             and this checkout is on branch main. Nothing changed.\n\
             Run it in {}, which has branch {ID} checked out.\n",
            root.display()
        )
    );
    // No checkout has the branch: switch to it there, or here.
    git(&root, &["switch", "-q", "--detach"]);
    let nowhere = atelier(&base, "t2", &["review", ID]);
    assert!(
        nowhere.stderr.ends_with(&format!(
            "Run it there, or `git switch {ID}` here if no other checkout has that branch.\n"
        )),
        "{}",
        nowhere.stderr
    );
    assert!(reviews(&root).is_empty() && reviews(&base).is_empty());
}

#[test]
fn an_author_past_or_present_is_shown_the_brief_and_opens_no_review() {
    let scratch = Scratch::new(&[(ID, "open")]);
    let root = scratch.root();
    assert_eq!(atelier(&root, "t1", &["start", ID]).code, 0);
    // t9 takes it over from t1, and submits it.
    assert_eq!(atelier(&root, "t9", &["start", ID]).code, 0);
    finish_and_submit(&root, "t9");
    let head = git(&root, &["rev-parse", "HEAD"]);

    for author in ["t1", "t9"] {
        let run = atelier(&root, author, &["review", ID]);
        assert_eq!(run.code, 1, "{author}: {}", run.stdout);
        assert!(
            run.stderr.starts_with(&format!(
                "You (thread {author}) have implemented {ID}, and an author does not review its own work. Nothing changed.\n"
            )),
            "{}",
            run.stderr
        );
        assert!(run.stderr.contains("## Goal\n\nPrint hello.\n"));
        assert!(run.stderr.contains(&format!("  git diff main...{head}\n")));
        assert!(!run.stderr.contains("Your review file"), "{}", run.stderr);
        assert!(reviews(&root).is_empty());
        assert_eq!(git(&root, &["rev-parse", "HEAD"]), head);
        assert_eq!(git(&root, &["status", "--porcelain"]), "");
    }

    // With a reviewer's file open, an author still changes no reviewer.
    assert_eq!(atelier(&root, "t2", &["review", ID]).code, 0);
    let (_, path) = review_of(&root, 1);
    let text = read(&root, &path);
    assert_eq!(atelier(&root, "t1", &["review", ID]).code, 1);
    assert_eq!(read(&root, &path), text);
    assert_eq!(reviews(&root).len(), 1);
}

#[test]
fn a_verdict_needs_its_finding_state_and_commits_the_file_with_the_status() {
    let scratch = submitted();
    let root = scratch.root();
    assert_eq!(atelier(&root, "t2", &["review", ID]).code, 0);
    let (stem, path) = review_of(&root, 1);
    let head = git(&root, &["rev-parse", "HEAD"]);

    // Nothing to fix: changes is refused.
    let opened = read(&root, &path);
    let refused = verdict(&root, "t2", &["verdict", "changes"]);
    assert_eq!(refused.code, 1);
    assert_eq!(
        refused.stderr,
        "`atelier verdict changes` refused; nothing changed.\nTo record your verdict:\n  \
         [ ] Your review file holds an open fix-now finding (it holds none; with nothing to fix, \
         run `atelier verdict approve`)\nThen: atelier verdict changes\n"
            .to_string()
            + SKIP
    );
    assert_eq!(git(&root, &["rev-parse", "HEAD"]), head);
    assert_eq!(read(&root, &path), opened);

    // A fix-now finding open: approve is refused.
    append(&root, &path, NO_PERIOD);
    let written = read(&root, &path);
    let refused = verdict(&root, "t2", &["verdict", "approve"]);
    assert_eq!(refused.code, 1);
    assert!(
        refused.stderr.contains(&format!(
            "  [ ] No fix-now finding is open; {stem}.1 is: No period\n"
        )),
        "{}",
        refused.stderr
    );
    assert_eq!(git(&root, &["rev-parse", "HEAD"]), head);
    assert_eq!(read(&root, &path), written);
    // With a finding open, the reviewer is offered changes, or conditional.
    let status = atelier(&root, "t2", &["status"]).stdout;
    assert!(
        status.ends_with(
            "Then: atelier verdict changes (or `atelier verdict conditional`, if every open \
             fix-now finding passes the brief's test for it)\n"
        ),
        "{status}"
    );

    let run = atelier(
        &root,
        "t2",
        &["verdict", "changes", "--model", "gpt-6.1-sol"],
    );
    assert_eq!(run.code, 0, "{}", run.stderr);
    let item = item_path(ID);
    let message = "Review demo-ab12, round 1: changes requested";
    assert_eq!(
        run.stdout,
        format!(
            "Recorded your verdict on {ID}, round 1: changes requested. Wrote, and did not commit:\n  \
             {item}\n  {path}\n\
             Commit the two together; once that commit is made, {ID} is back with its implementer, \
             t1, to answer your open findings, and your review is done: say so to whoever started \
             you, and stop.\nThen: git add -- {item} {path} && git commit -m \"{message}\" -- {item} {path}\n"
        )
    );
    assert_eq!(git(&root, &["rev-parse", "HEAD"]), head);
    run_then(&root, &run.stdout);
    // One commit: the item's status and the review file, nothing else.
    assert_eq!(git(&root, &["rev-parse", "HEAD^"]), head);
    assert_eq!(
        git(&root, &["show", "--format=", "--name-only", "HEAD"]),
        format!("{}\n{path}", item_path(ID))
    );
    assert_eq!(field(&root, "HEAD", "status"), "changes_requested");
    let committed = git(&root, &["show", &format!("HEAD:{path}")]);
    assert_eq!(front(&committed, "verdict"), "changes");
    assert_eq!(front(&committed, "model"), "gpt-6.1-sol");
    assert!(committed.contains("## Finding 1: No period\n"));
    assert_eq!(git(&root, &["status", "--porcelain"]), "");

    // The implementer is told each open fix-now finding, and submit waits
    // for a response to it.
    let status = atelier(&root, "t1", &["status"]).stdout;
    assert!(
        status.contains(&format!(
            "Status: changes requested in round 1\nTo return it to review:\n  [ ] Finding {stem}.1 (fix now): No period\n"
        )),
        "{status}"
    );
    assert!(
        status.contains(&format!(
            "Answer each finding with `atelier respond`, which writes its line under `### \
             Responses` in the Report: `atelier respond {stem}.1 --fixed` once its fix is \
             committed, which names the last commit, or the one given after `--fixed`; `atelier \
             respond {stem}.1 --rebutted '<fact>'` where it is wrong, which the next round's \
             reviewer keeps or withdraws; or `atelier respond {stem}.1 --not-built '<reason>'` \
             where it is real and not worth building, which takes it to your mission's lead, who \
             rules on it.\n"
        )),
        "{status}"
    );
    assert!(!status.contains("No test"), "{status}");
    let head = git(&root, &["rev-parse", "HEAD"]);
    let refused = atelier(&root, "t1", &["submit"]);
    assert_eq!(refused.code, 1);
    assert!(refused
        .stderr
        .contains(&format!("[ ] Finding {stem}.1 (fix now)")));
    assert_eq!(git(&root, &["rev-parse", "HEAD"]), head);
    // The reviewer's work is done: its verdict is not taken again.
    let again = verdict(&root, "t2", &["verdict", "approve"]);
    assert_eq!(again.code, 1);
    assert!(again
        .stderr
        .starts_with(&format!("{ID} is changes requested")));
    // Nor is it pointed at the item itself, by `status` or by `review`.
    let done = "Your review is done, and nothing on this item is yours to do.";
    let status = atelier(&root, "t2", &["status"]).stdout;
    assert!(
        status.starts_with(&format!(
            "{NO_HOOKS}You reviewed {ID} (thread t2): review {stem}, changes requested. It is held by t1.\n"
        )),
        "{status}"
    );
    assert!(
        status.contains(done) && !status.contains("atelier start"),
        "{status}"
    );
    let review = atelier(&root, "t2", &["review", ID]);
    assert_eq!(review.code, 1);
    assert!(review.stderr.contains(done) && !review.stderr.contains("atelier start"));
}

#[test]
fn a_later_rounds_brief_says_what_the_round_is_for_and_puts_the_new_diff_first() {
    let scratch = submitted();
    let root = scratch.root();
    let item = item_path(ID);
    let whole_rule = "Review the change on branch the-id as someone who did not write it: \
                      check that it meets each Ready for review line, that it is correct, and that the \
                      Report's claims hold.";
    let whole_rule = whole_rule.replace("the-id", ID);
    let new_finding = "A new finding in code that did not change since the last round's review \
                       blocks only if the work would come out wrong without it: record that one \
                       as `fix now`, and any other as `defer`, for later work.\n";
    let purpose = "reviewed the whole change before this one, so this round does not review it \
                   again. It checks the earlier findings and what changed since the last round's \
                   review: judge each open finding below, read the commits since then, run what \
                   proves them, and write down each problem you find. Leave the change's size, \
                   and each Ready for review line and Report claim those commits did not touch, as the \
                   earlier rounds judged them. The author's reasoning is left out on purpose; \
                   judge what is there.";

    // Round 1: the brief as it has always been.
    let round_1 = git(&root, &["rev-parse", "HEAD"]);
    let run = atelier(&root, "t2", &["review", ID]);
    assert_eq!(run.code, 0, "{}", run.stderr);
    assert!(
        run.stdout.starts_with(&format!(
            "You are the reviewer of {ID} (thread t2), round 1.\n{whole_rule} Read the code, run \
             what proves it, and write down each problem you find. The author's reasoning is left \
             out on purpose; judge what is there.\n\nItem {ID}: Say hello\n"
        )),
        "{}",
        run.stdout
    );
    assert!(
        run.stdout.contains(&format!(
            "\nThe change, at commit {round_1}:\n  git diff main...{round_1}\n\nYour review file"
        )),
        "{}",
        run.stdout
    );
    for absent in [
        purpose,
        new_finding,
        "since the last round",
        "The whole change",
    ] {
        assert!(
            !run.stdout.contains(absent),
            "`{absent}` in:\n{}",
            run.stdout
        );
    }
    let (first, path) = review_of(&root, 1);
    append(&root, &path, NO_PERIOD);
    assert_eq!(verdict(&root, "t2", &["verdict", "changes"]).code, 0);

    // Round 2: one round before it, the new commits' diff first.
    fs::write(root.join("hello.txt"), "hello.\n").unwrap();
    git(&root, &["commit", "-qam", "Add the period"]);
    let fix = git(&root, &["rev-parse", "--short", "HEAD"]);
    append(
        &root,
        &item,
        &format!("\n### Responses\n\n- {first}.1: fixed in {fix}\n"),
    );
    assert_eq!(atelier(&root, "t1", &["submit"]).code, 0);
    let round_2 = git(&root, &["rev-parse", "HEAD"]);
    let run = atelier(&root, "t3", &["review", ID]);
    assert_eq!(run.code, 0, "{}", run.stderr);
    assert!(
        run.stdout.starts_with(&format!(
            "You are the reviewer of {ID} (thread t3), round 2.\nOne round has {purpose}\n\
             {new_finding}\nItem {ID}: Say hello\n"
        )),
        "{}",
        run.stdout
    );
    assert!(!run.stdout.contains(&whole_rule), "{}", run.stdout);
    assert!(
        run.stdout.contains(&format!(
            "\nWhat changed since the last round's review, at commit {round_2}:\n  git diff \
             {round_1} {round_2}\nThe whole change:\n  git diff main...{round_2}\n"
        )),
        "{}",
        run.stdout
    );
    let (second, path) = review_of(&root, 2);
    let text = read(&root, &path).replace("Now: kept", "Now: fixed");
    fs::write(
        root.join(&path),
        text + "\n## Finding 2: Too quiet\nRecommendation: fix now\n",
    )
    .unwrap();
    assert_eq!(verdict(&root, "t3", &["verdict", "changes"]).code, 0);

    // Round 3: two rounds before it, diffed from round 2's commit.
    fs::write(root.join("hello.txt"), "Hello.\n").unwrap();
    git(&root, &["commit", "-qam", "Capitalise the greeting"]);
    let fix = git(&root, &["rev-parse", "--short", "HEAD"]);
    append(&root, &item, &format!("- {second}.2: fixed in {fix}\n"));
    assert_eq!(atelier(&root, "t1", &["submit"]).code, 0);
    let round_3 = git(&root, &["rev-parse", "HEAD"]);
    let run = atelier(&root, "t4", &["review", ID]);
    assert_eq!(run.code, 0, "{}", run.stderr);
    assert!(
        run.stdout.starts_with(&format!(
            "You are the reviewer of {ID} (thread t4), round 3.\n2 rounds have {purpose}"
        )),
        "{}",
        run.stdout
    );
    assert!(run.stdout.contains(new_finding), "{}", run.stdout);
    assert!(
        run.stdout.contains(&format!(
            "\nWhat changed since the last round's review, at commit {round_3}:\n  git diff \
             {round_2} {round_3}\nThe whole change:\n  git diff main...{round_3}\n"
        )),
        "{}",
        run.stdout
    );
}

#[test]
fn later_rounds_carry_each_open_finding_under_its_latest_name_until_it_closes() {
    let scratch = submitted();
    let root = scratch.root();
    let item = item_path(ID);
    // The commit round 1 reviews.
    let round_1 = git(&root, &["rev-parse", "HEAD"]);
    assert_eq!(atelier(&root, "t2", &["review", ID]).code, 0);
    let (first, path) = review_of(&root, 1);
    append(&root, &path, NO_PERIOD);
    assert_eq!(verdict(&root, "t2", &["verdict", "changes"]).code, 0);

    // Round 2: the author rebuts; the reviewer keeps the finding.
    append(
        &root,
        &item,
        &format!("\n### Responses\n\n- {first}.1: rebutted: the period ends the Goal's sentence\n"),
    );
    let submit = atelier(&root, "t1", &["submit"]);
    assert_eq!(submit.code, 0, "{}", submit.stderr);
    let head = git(&root, &["rev-parse", "HEAD"]);
    let run = atelier(&root, "t3", &["review", ID]);
    assert_eq!(run.code, 0, "{}", run.stderr);
    let (second, path) = review_of(&root, 2);
    let carried = format!(
        "## Finding 1: No period\nRecommendation: fix now\nWas: {first}.1\n\
         Response: rebutted: the period ends the Goal's sentence\nNow: kept\n\
         <!-- Set Now: to fixed, withdrawn or kept. To keep it for later work instead, set \
         Recommendation: to defer or no action and add a line that says why. -->\n"
    );
    assert!(
        read(&root, &path).ends_with(&carried),
        "{}",
        read(&root, &path)
    );
    for part in [
        format!(
            "What changed since the last round's review, at commit {head}:\n  git diff {round_1} {head}\n\
             The whole change:\n  git diff main...{head}\n"
        ),
        format!(
            "{first}.1, carried as Finding 1: No period\n  As {first}.1:\n    Recommendation: fix now\n    \
             hello.txt says `hello`, without the Goal's period.\n  \
             The author's response: rebutted: the period ends the Goal's sentence\n"
        ),
        "numbered on from 2:\n\n## Finding 2: <a one-line title>\n".to_string(),
    ] {
        assert!(run.stdout.contains(&part), "no `{part}` in:\n{}", run.stdout);
    }
    // Kept, it is open: approve is refused, changes is not.
    let refused = verdict(&root, "t3", &["verdict", "approve"]);
    assert_eq!(refused.code, 1);
    assert!(refused
        .stderr
        .contains(&format!("{second}.1 is: No period")));
    assert_eq!(verdict(&root, "t3", &["verdict", "changes"]).code, 0);

    // The open finding now goes by its round-2 name, and its rebuttal has
    // had its one try: a fix or the lead is left.
    let status = atelier(&root, "t1", &["status"]).stdout;
    assert!(
        status.contains(&format!(
            "  [ ] Finding {second}.1 (fix now): No period (a reviewer kept its rebuttal, and a \
             rebuttal gets one try: fix it, or answer it with `atelier respond {second}.1 \
             --not-built '<reason>'` for your mission's lead to rule on)\n"
        )),
        "{status}"
    );
    assert!(
        status.contains("--rebutted '<fact>'` where it is wrong, which the next round's reviewer keeps or withdraws;"),
        "{status}"
    );
    assert!(!status.contains(&format!("{first}.1")), "{status}");

    // Round 3: fixed in a commit; the reviewer agrees and approves.
    fs::write(root.join("hello.txt"), "hello.\n").unwrap();
    git(&root, &["commit", "-qam", "Add the period"]);
    let fix = git(&root, &["rev-parse", "--short", "HEAD"]);
    append(&root, &item, &format!("- {second}.1: fixed in {fix}\n"));
    assert_eq!(atelier(&root, "t1", &["submit"]).code, 0);
    let run = atelier(&root, "t4", &["review", ID]);
    assert_eq!(run.code, 0, "{}", run.stderr);
    let (third, path) = review_of(&root, 3);
    assert!(read(&root, &path).contains(&format!(
        "Was: {second}.1\nResponse: fixed in {fix}\nNow: kept\n"
    )));
    assert!(run.stdout.contains(&format!("  As {first}.1:\n")));
    assert!(run.stdout.contains(&format!("  As {second}.1:\n")));
    let text = read(&root, &path).replace("Now: kept", "Now: fixed");
    fs::write(root.join(&path), text).unwrap();
    let approved = verdict(&root, "t4", &["verdict", "approve"]);
    assert_eq!(approved.code, 0, "{}", approved.stderr);
    assert_eq!(field(&root, "HEAD", "status"), "approved");
    assert_eq!(
        front(&git(&root, &["show", &format!("HEAD:{path}")]), "verdict"),
        "approve"
    );
    assert!(atelier(&root, "t1", &["status"])
        .stdout
        .contains("Status: approved since "));

    // The holder chooses to submit the edited item again: round 4
    // opens, with nothing left to carry.
    fs::write(root.join("hello.txt"), "hello!\n").unwrap();
    git(&root, &["commit", "-qam", "Change the greeting"]);
    assert_eq!(atelier(&root, "t1", &["submit"]).code, 0);
    let run = atelier(&root, "t5", &["review", ID]);
    assert_eq!(run.code, 0, "{}", run.stderr);
    let (_, path) = review_of(&root, 4);
    assert!(!read(&root, &path).contains("## Finding"));
    assert!(!run.stdout.contains("Open findings from earlier rounds"));
    assert_eq!(reviews(&root).len(), 4);
    // A kept finding in round 4 is open for its verdict as in round 2.
    append(
        &root,
        &path,
        "\n## Finding 1: Too loud\nRecommendation: fix now\n",
    );
    let refused = verdict(&root, "t5", &["verdict", "approve"]);
    assert_eq!(refused.code, 1);
    assert_eq!(verdict(&root, "t5", &["verdict", "changes"]).code, 0);
    let _ = third;
}

#[test]
fn a_new_reviewer_takes_over_a_review_with_no_verdict_and_keeps_its_file() {
    let scratch = submitted();
    let root = scratch.root();
    assert_eq!(atelier(&root, "t2", &["review", ID]).code, 0);
    let (_, path) = review_of(&root, 1);
    append(&root, &path, "t2 read the diff.\n");
    let before = read(&root, &path);

    let run = atelier(&root, "t3", &["review", ID]);
    assert_eq!(run.code, 0, "{}", run.stderr);
    assert!(
        run.stdout.starts_with(&format!(
            "Took over round 1's review of {ID}; t2 held it. The file keeps what t2 wrote.\n\n\
             You are the reviewer of {ID} (thread t3), round 1.\n"
        )),
        "{}",
        run.stdout
    );
    assert_eq!(reviews(&root).len(), 1);
    let after = read(&root, &path);
    assert_eq!(front(&after, "reviewers"), "t2 t3");
    // Only the reviewers changed.
    assert_eq!(after.replace("- t3\n", ""), before);

    let refused = verdict(&root, "t2", &["verdict", "approve"]);
    assert_eq!(refused.code, 1);
    assert_eq!(
        refused.stderr,
        format!(
            "You (thread t2) do not hold this round's review of {ID}; t3 does. Nothing changed.\n\
             To take it over: atelier review {ID}\n"
        )
    );
    let run = verdict(&root, "t3", &["verdict", "approve"]);
    assert_eq!(run.code, 0, "{}", run.stderr);
    let committed = git(&root, &["show", &format!("HEAD:{path}")]);
    assert_eq!(front(&committed, "reviewers"), "t2 t3");
    assert!(committed.ends_with("t2 read the diff."), "{committed}");
}

#[test]
fn a_reviewer_that_runs_an_implementers_command_is_told_its_role() {
    let scratch = submitted();
    let root = scratch.root();
    assert_eq!(atelier(&root, "t2", &["review", ID]).code, 0);
    // A finding still being written, which does not parse yet, does not
    // hide the role line.
    let (_, path) = review_of(&root, 1);
    append(&root, &path, "\n## Finding 1: Half written\n");
    let head = git(&root, &["rev-parse", "HEAD"]);
    let status = git(&root, &["status", "--porcelain"]);
    // `submit`'s conditions read that finding, so its skip is not offered.
    for (args, skip) in [
        (&["submit"][..], ""),
        (&["start", ID][..], SKIP),
        (&["merge"][..], SKIP),
    ] {
        let run = atelier(&root, "t2", args);
        assert_eq!(run.code, 1, "{args:?}");
        assert_eq!(
            run.stderr,
            format!("You are the reviewer of {ID}. Reviewers run `review` and `verdict`.\n{skip}")
        );
        assert_eq!(run.stdout, "");
        assert_eq!(git(&root, &["rev-parse", "HEAD"]), head);
        assert_eq!(git(&root, &["status", "--porcelain"]), status);
        assert_eq!(field(&root, "HEAD", "implementers"), "t1");
    }
    // And the implementer that runs a reviewer's, which has no review file
    // to record a verdict in, so is not offered the skip.
    let run = verdict(&root, "t1", &["verdict", "approve"]);
    assert_eq!(run.code, 1);
    assert_eq!(
        run.stderr,
        format!(
            "You are the implementer of {ID}. Implementers run `start`, `submit` and `merge`.\n"
        )
    );
}

#[test]
fn verdict_writes_its_files_commits_nothing_and_leaves_the_index_as_it_was() {
    let scratch = submitted();
    let root = scratch.root();
    assert_eq!(atelier(&root, "t2", &["review", ID]).code, 0);
    let (_, path) = review_of(&root, 1);
    append(&root, &path, NO_PERIOD);
    append(&root, &path, "   \t\n\n");
    append(&root, &item_path(ID), "Additional report text. \t\n\n");
    let other = ".atelier/other.md";
    let unrelated = "Legacy text.  \n\n";
    fs::write(root.join(other), unrelated).unwrap();
    git(&root, &["add", other]);
    git(&root, &["commit", "-qm", "Unrelated branch record"]);
    let head = git(&root, &["rev-parse", "HEAD"]);
    fs::write(root.join("notes.txt"), "unrelated\n").unwrap();
    git(&root, &["add", "notes.txt"]);

    let run = atelier(&root, "t2", &["verdict", "changes"]);
    assert_eq!(run.code, 0, "{}", run.stderr);
    assert_eq!(read(&root, other), unrelated);
    assert!(read(&root, &item_path(ID)).ends_with("Additional report text.\n"));
    assert!(read(&root, &path).ends_with(NO_PERIOD));
    assert_eq!(git(&root, &["rev-parse", "HEAD"]), head);
    assert_eq!(
        git(&root, &["diff", "--cached", "--name-only"]),
        "notes.txt"
    );
    assert_eq!(git(&root, &["diff", "--name-only"]), item_path(ID));
    assert_eq!(git(&root, &["ls-files", "--others"]), path);
    // The printed commit takes the two files and leaves the rest staged.
    run_then(&root, &run.stdout);
    assert_eq!(field(&root, "HEAD", "status"), "changes_requested");
    assert_eq!(
        git(&root, &["diff", "--cached", "--name-only"]),
        "notes.txt"
    );
}

/// Answers the open finding of review `previous` as fixed and submits;
/// then `reviewer` takes round `round` and ends it with `verdict`, setting
/// the carried finding fixed for an approval. Gives the round's review.
fn another_round(root: &Path, previous: &str, round: u32, reviewer: &str, verdict: &str) -> String {
    let head = git(root, &["rev-parse", "--short", "HEAD"]);
    append(
        root,
        &item_path(ID),
        &format!("- {previous}.1: fixed in {head}\n"),
    );
    let submit = atelier(root, "t1", &["submit"]);
    assert_eq!(submit.code, 0, "{}", submit.stderr);
    assert_eq!(atelier(root, reviewer, &["review", ID]).code, 0);
    let (stem, path) = review_of(root, round);
    if verdict == "approve" {
        let fixed = read(root, &path).replace("Now: kept", "Now: fixed");
        fs::write(root.join(&path), fixed).unwrap();
    }
    let run = common::verdict(root, reviewer, &["verdict", verdict]);
    assert_eq!(run.code, 0, "{}", run.stderr);
    stem
}

/// An item whose round 1 asked for a fix, with a Responses list begun.
fn changes_in_round_1() -> (Scratch, String) {
    let scratch = submitted();
    let root = scratch.root();
    assert_eq!(atelier(&root, "t2", &["review", ID]).code, 0);
    let (first, path) = review_of(&root, 1);
    append(&root, &path, NO_PERIOD);
    assert_eq!(verdict(&root, "t2", &["verdict", "changes"]).code, 0);
    append(&root, &item_path(ID), "\n### Responses\n\n");
    (scratch, first)
}

#[test]
fn status_shows_the_round_and_at_three_waits_on_a_ruling_that_submit_does_not_enforce() {
    let (scratch, first) = changes_in_round_1();
    let root = scratch.root();
    let status = atelier(&root, "t1", &["status"]).stdout;
    assert!(
        status.contains("Status: changes requested in round 1\n")
            && status.contains("\nTo return it to review:\n"),
        "{status}"
    );
    let second = another_round(&root, &first, 2, "t3", "changes");
    let third = another_round(&root, &second, 3, "t4", "changes");
    let status = atelier(&root, "t1", &["status"]).stdout;
    assert!(
        status.contains("Status: changes requested in round 3\n")
            && status.contains("\nTo return it to review:\n")
            && status.contains("reached its 3-round cap")
            && !status.contains("Then: atelier submit"),
        "{status}"
    );
    let base = scratch.worktree("base");
    let away = atelier(&base, "t1", &["status"]).stdout;
    assert!(
        away.contains(&format!(
            "You hold:\n  {ID} (changes requested in round 3): Say hello\n    Round 3 reached the review cap: its mission's lead rules before it is submitted again.\n"
        )),
        "{away}"
    );

    // Submit, unrefused, opens round 4, whose reviewer and implementer see its number.
    let head = git(&root, &["rev-parse", "--short", "HEAD"]);
    append(
        &root,
        &item_path(ID),
        &format!("- {third}.1: fixed in {head}\n"),
    );
    let submit = atelier(&root, "t1", &["submit"]);
    assert_eq!(submit.code, 0, "{}", submit.stderr);
    let status = atelier(&root, "t1", &["status"]).stdout;
    assert!(
        status.contains("Status: in review, round 4\nNo reviewer has opened"),
        "{status}"
    );
    assert_eq!(atelier(&root, "t5", &["review", ID]).code, 0);
    let status = atelier(&root, "t5", &["status"]).stdout;
    assert!(
        status.contains(&format!(
            "You are the reviewer of {ID} (thread t5), round 4.\n"
        )),
        "{status}"
    );
}

/// The variables `codex exec` inside a T3 thread had set, measured on
/// 2026-11-11: a root thread has `CODEX_THREAD_ID` equal to
/// `CODEX_SESSION_ID`, and its `spawn_agent` child its own.
const SESSION: &str = "01a1c881-3c90-7600-9c6d-231de181a3c1";
const CHILD: &str = "01a1c881-65c2-7162-8484-fc63ec812d04";

/// `atelier` run as the Codex thread `thread` of T3 thread `t1`.
fn codex(at: &Path, thread: &str, args: &[&str]) -> Run {
    let output = atelier_command(at, "t1", args)
        .env("CODEX_SESSION_ID", SESSION)
        .env("CODEX_THREAD_ID", thread)
        .output()
        .unwrap();
    Run {
        code: output.status.code().unwrap_or(-1),
        stdout: String::from_utf8(output.stdout).unwrap(),
        stderr: String::from_utf8(output.stderr).unwrap(),
    }
}

#[test]
fn a_codex_subagent_reviews_its_parents_item_as_a_thread_of_its_own() {
    let scratch = Scratch::new(&[(ID, "open")]);
    let root = scratch.root();
    // The root thread starts the item and submits it, as t1.
    assert_eq!(codex(&root, SESSION, &["start", ID]).code, 0);
    fs::write(root.join("hello.txt"), "hello.\n").unwrap();
    git(&root, &["add", "hello.txt"]);
    git(&root, &["commit", "-qm", "Say hello"]);
    let path = root.join(item_path(ID));
    let ticked = fs::read_to_string(&path).unwrap().replace("- [ ]", "- [x]");
    fs::write(&path, ticked + "It prints hello.\n").unwrap();
    let run = codex(&root, SESSION, &["submit"]);
    assert_eq!(run.code, 0, "{}", run.stderr);
    assert_eq!(field(&root, "HEAD", "implementers"), "t1");

    // The parent itself is still refused as its reviewer.
    let run = codex(&root, SESSION, &["review", ID]);
    assert_eq!(run.code, 1);
    assert!(
        run.stderr
            .starts_with(&format!("You (thread t1) have implemented {ID}")),
        "{}",
        run.stderr
    );
    assert!(reviews(&root).is_empty());

    // Its subagent is accepted, and recorded whole.
    let subagent = format!("t1/{CHILD}");
    let run = codex(&root, CHILD, &["review", ID]);
    assert_eq!(run.code, 0, "{}", run.stderr);
    assert!(
        run.stdout.starts_with(&format!(
            "You are the reviewer of {ID} (thread {subagent}), round 1.\n"
        )),
        "{}",
        run.stdout
    );
    let run = codex(&root, CHILD, &["verdict", "approve"]);
    run_then(&root, &run.stdout);
    assert_eq!(run.code, 0, "{}", run.stderr);
    let (_, review) = review_of(&root, 1);
    let committed = git(&root, &["show", &format!("HEAD:{review}")]);
    assert_eq!(front(&committed, "reviewers"), subagent);
    assert_eq!(field(&root, "HEAD", "status"), "approved");

    // It is not the item's implementer, so cannot submit or merge it.
    let head = git(&root, &["rev-parse", "HEAD"]);
    for command in ["submit", "merge"] {
        let run = codex(&root, CHILD, &[command]);
        assert_eq!(run.code, 1, "{command}: {}", run.stdout);
        let refused =
            format!("You (thread {subagent}) do not hold {ID}; t1 does. Nothing changed.\n");
        assert!(
            run.stderr.starts_with(&refused),
            "{command}: {}",
            run.stderr
        );
        assert_eq!(git(&root, &["rev-parse", "HEAD"]), head);
    }

    // `show` prints the identity whole. (`log` is not built yet.)
    let show = codex(&root, SESSION, &["show", ID]).stdout;
    assert!(
        show.contains(&format!(" by {subagent}, of commit ")),
        "{show}"
    );

    // And the root merges.
    let run = codex(&root, SESSION, &["merge"]);
    assert_eq!(run.code, 0, "{}", run.stderr);
    assert_eq!(field(&root, "main", "status"), "approved");
}

#[test]
fn a_reviewer_started_in_the_main_checkout_follows_its_task_to_the_items_checkout() {
    let scratch = Scratch::new(&[(ID, "open")]);
    let main = scratch.root();
    git(&main, &["switch", "-q", "main"]);
    assert_eq!(atelier(&main, "t1", &["start", ID]).code, 0);
    let work = scratch.dir.path().join(format!("repo-{ID}"));
    run_then(&main, &atelier(&main, "t1", &["status"]).stdout);
    finish_and_submit(&work, "t1");

    // The same task from each place that prints it.
    let status = atelier(&work, "t1", &["status"]).stdout;
    let again = atelier(&work, "t1", &["submit"]).stderr;
    let author = atelier(&main, "t1", &["review", ID]).stderr;
    let task = |said: &str| {
        let found = said.lines().find(|line| line.starts_with("  In "));
        found.expect(said).trim().to_string()
    };
    let given = task(&status);
    assert_eq!(task(&again), given);
    assert_eq!(task(&author), given);
    assert!(!given.contains('`'), "{given}");

    // A reviewer that starts in the main checkout and does what it says.
    let (at, rest) = given
        .strip_prefix("In ")
        .unwrap()
        .split_once(", run ")
        .unwrap();
    let run = rest.strip_suffix(" and follow what it prints.").unwrap();
    let review = sh(&main, "t2", &format!("cd {at} && {run}"));
    assert_eq!(review.code, 0, "{}", review.stderr);
    assert!(
        review.stdout.contains(&format!(
            "You are the reviewer of {ID} (thread t2), round 1.\n"
        )),
        "{}",
        review.stdout
    );
    assert_eq!(reviews(&work).len(), 1);
}

#[test]
fn status_in_the_bases_checkout_sends_a_holder_to_a_checkout_and_start_elsewhere() {
    let scratch = Scratch::new(&[(ID, "open")]);
    let base = scratch.root();
    git(&base, &["switch", "-q", "main"]);
    let started = atelier(&base, "t1", &["start", ID]);
    assert_eq!(started.code, 0, "{}", started.stderr);
    assert!(
        !started.stdout.contains("Then: atelier start"),
        "{}",
        started.stdout
    );

    // No checkout has the branch: the command that makes one.
    let work = scratch.dir.path().join(format!("repo-{ID}"));
    let status = atelier(&base, "t1", &["status"]).stdout;
    assert_eq!(
        status,
        started.stdout[started.stdout.find(NO_HOOKS).unwrap()..]
    );
    assert!(
        status.contains("Then: git worktree add ") && status.ends_with(&format!(" {ID}\n")),
        "{status}"
    );
    run_then(&base, &status);
    assert_eq!(git(&work, &["symbolic-ref", "--short", "HEAD"]), ID);

    // One has it: that one.
    let at = git(&work, &["rev-parse", "--show-toplevel"]);
    let status = atelier(&base, "t1", &["status"]).stdout;
    assert!(status.ends_with(&format!("Then: cd {at}\n")), "{status}");

    // One had it, and its directory is gone.
    fs::remove_dir_all(&work).unwrap();
    let status = atelier(&base, "t1", &["status"]).stdout;
    assert!(
        status.contains("Then: git worktree prune && git worktree add "),
        "{status}"
    );
    run_then(&base, &status);
    assert_eq!(git(&work, &["symbolic-ref", "--short", "HEAD"]), ID);

    // Out of the base's checkout `start` switches, so it is still named.
    git(&base, &["worktree", "remove", work.to_str().unwrap()]);
    git(&base, &["checkout", "-q", "--detach"]);
    let status = atelier(&base, "t1", &["status"]).stdout;
    assert!(
        status.ends_with(&format!(
            "Then: atelier start {ID} (switches to its branch)\n"
        )),
        "{status}"
    );
    assert_eq!(atelier(&base, "t1", &["start", ID]).code, 0);
    assert_eq!(git(&base, &["symbolic-ref", "--short", "HEAD"]), ID);
}

/// `atelier` as `thread` with a reason to skip rules by.
fn skipping(at: &Path, thread: &str, args: &[&str]) -> Run {
    let mut command = atelier_command(at, thread, args);
    let output = command.env("ATELIER_SKIP", "testing").output().unwrap();
    Run {
        code: output.status.code().unwrap_or(-1),
        stdout: String::from_utf8(output.stdout).unwrap(),
        stderr: String::from_utf8(output.stderr).unwrap(),
    }
}

#[test]
fn a_malformed_response_is_reported_by_every_gate_and_stops_no_reading() {
    let (scratch, first) = changes_in_round_1();
    let root = scratch.root();
    let bad = format!("- {first}.1 not built: too large");
    append(&root, &item_path(ID), &format!("{bad}\n"));
    git(&root, &["commit", "-qam", "Answer"]);
    let named = format!(
        "Responses: `{bad}` is not `<finding>: fixed in <commit>`, `<finding>: rebutted: <fact>` or `<finding>: not built: <reason>`"
    );
    let read = |at: &Path, thread: &str, args: &[&str]| {
        let run = atelier(at, thread, args);
        assert_eq!(run.code, 0, "{args:?}: {}", run.stderr);
        run.stdout
    };
    let refused = |thread: &str, args: &[&str]| {
        let run = atelier(&root, thread, args);
        assert_eq!(run.code, 1, "{args:?}: {}", run.stderr);
        assert!(
            (run.stdout.clone() + &run.stderr).contains(&named),
            "{args:?}: {}",
            run.stderr
        );
        run.stderr
    };

    // Unread, it answers nothing, and is never taken for `not built`.
    let status = read(&root, "t1", &["status"]);
    assert!(status.contains(&named), "{status}");
    assert!(
        status.contains(&format!("Finding {first}.1 (fix now)")),
        "{status}"
    );
    let base = scratch.worktree("base");
    let away = read(&base, "t1", &["status"]);
    assert!(away.contains(&named), "{away}");
    assert!(read(&base, "t9", &["show", ID]).contains(&bad));
    assert!(refused("t9", &["check"]).ends_with(SKIP));
    assert_eq!(skipping(&root, "t9", &["check"]).code, 0);
    assert!(refused("t1", &["submit"]).ends_with(SKIP));

    // A line that reads still counts beside it.
    append(
        &root,
        &item_path(ID),
        &format!("- {first}.1: fixed in abc1234\n"),
    );
    let said = refused("t1", &["submit"]);
    assert!(
        !said.contains(&format!("Finding {first}.1 (fix now)")),
        "{said}"
    );
    let run = skipping(&root, "t1", &["submit"]);
    assert_eq!(run.code, 0, "{}", run.stderr);
    // The commit's trailer names the record from the root, not by where
    // this checkout happens to be.
    let message = git(&root, &["log", "-1", "--format=%B"]);
    let trailer = format!("Atelier-Skip: Every record is valid ({}: ", item_path(ID));
    assert!(message.contains(&trailer), "{message}");

    // In review, where its holder has no next action, it is still said.
    let waiting = read(&root, "t1", &["status"]);
    assert_eq!(waiting.matches(&named).count(), 1, "{waiting}");
    let brief = read(&root, "t3", &["review", ID]);
    assert!(
        brief.contains("The author's response: fixed in abc1234"),
        "{brief}"
    );
    let (_, path) = review_of(&root, 2);
    let fixed = common::read(&root, &path).replace("Now: kept", "Now: fixed");
    fs::write(root.join(&path), fixed).unwrap();
    let reviewing = read(&root, "t3", &["status"]);
    assert_eq!(reviewing.matches(&named).count(), 1, "{reviewing}");
    assert!(refused("t3", &["verdict", "changes"]).ends_with(SKIP));
    assert!(refused("t3", &["verdict", "approve"]).ends_with(SKIP));
    let run = skipping(&root, "t3", &["verdict", "approve"]);
    assert_eq!(run.code, 0, "{}", run.stderr);
    run_then(&root, &run.stdout);

    // `merge` takes no skip of it: the merged tree must be valid, and the
    // line may be a question to the lead.
    let approved = read(&root, "t1", &["status"]);
    assert_eq!(approved.matches(&named).count(), 1, "{approved}");
    assert!(!refused("t1", &["merge"]).contains("ATELIER_SKIP"));
    let run = skipping(&root, "t1", &["merge"]);
    assert_eq!(run.code, 1);
    assert!(run.stderr.ends_with(NOT_SKIPPABLE), "{}", run.stderr);

    // Fixed, it merges on the approval it has.
    let mended = common::read(&root, &item_path(ID)).replace(&format!("{bad}\n"), "");
    fs::write(root.join(item_path(ID)), mended).unwrap();
    git(&root, &["commit", "-qam", "Mend the line"]);
    let run = atelier(&root, "t1", &["merge"]);
    assert_eq!(run.code, 0, "{}", run.stderr);
}
