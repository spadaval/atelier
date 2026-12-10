//! `ATELIER_SKIP` on the commands: a rule passed with its reason printed
//! and, where the command commits, in a trailer; a blank reason refused;
//! and what is not a rule refused all the same, saying so.

mod common;

use common::*;
use std::fs;
use std::path::Path;

const REASON: &str = "Ada said to";

/// `atelier` as `thread` with `ATELIER_SKIP` set to `skip`.
fn skipping(at: &Path, thread: &str, skip: &str, args: &[&str]) -> Run {
    let output = atelier_command(at, thread, args)
        .env("ATELIER_SKIP", skip)
        .output()
        .unwrap();
    Run {
        code: output.status.code().unwrap_or(-1),
        stdout: String::from_utf8(output.stdout).unwrap(),
        stderr: String::from_utf8(output.stderr).unwrap(),
    }
}

/// What the command prints for each rule it passed.
fn skipped(rules: &[&str]) -> String {
    let lines = rules
        .iter()
        .map(|r| format!("Skipped with ATELIER_SKIP: {r}: {REASON}\n"));
    lines.collect()
}

/// The message of the commit `rev`.
fn message(at: &Path, rev: &str) -> String {
    git(at, &["log", "-1", "--format=%B", rev])
}

/// The trailers of a commit in which `thread` passed `rules`.
fn trailers(thread: &str, rules: &[&str]) -> String {
    let lines = rules.iter().map(|r| format!("Atelier-Skip: {r}: {REASON}"));
    let by = format!("Atelier-Skip-By: {thread}");
    lines.chain([by]).collect::<Vec<_>>().join("\n")
}

#[test]
fn a_skipped_rule_is_printed_and_trailed_in_the_commit_of_start_submit_verdict_and_merge() {
    let scratch = Scratch::new(&[("demo-b10c", "open")]);
    let root = scratch.root();
    write_item(&root, ID, "open", &[], &["demo-b10c"], "");
    on_base(&root, "Plan a blocked item");
    // Refused: the way out first, the skip second.
    let run = atelier(&root, "t1", &["start", ID]);
    assert_eq!(run.code, 1);
    assert!(
        run.stderr
            .ends_with(&format!("Then: atelier start {ID}\n{SKIP}")),
        "{}",
        run.stderr
    );
    // A blocked item started: its whitespace made one line, the reason is kept.
    let blocked = "demo-b10c is done (it is open)".to_string();
    let run = skipping(&root, "t1", "  Ada\n said   to ", &["start", ID]);
    assert_eq!(run.code, 0, "{}", run.stderr);
    assert!(
        run.stdout.starts_with(&skipped(&[&blocked])),
        "{}",
        run.stdout
    );
    assert_eq!(field(&root, ID, "status"), "building");
    assert_eq!(
        message(&root, ID),
        format!("Start {ID}\n\n{}", trailers("t1", &[&blocked]))
    );

    // Submitted with nothing ticked and no Report.
    fs::write(root.join("hello.txt"), "hello\n").unwrap();
    git(&root, &["add", "hello.txt"]);
    git(&root, &["commit", "-qm", "Say hello"]);
    let unmet = [
        "Not ticked under Ready for review: `hello` prints hello.",
        "Not ticked under Ready for review: A test covers it.",
        "Report: written under `## Report`",
    ];
    let run = skipping(&root, "t1", REASON, &["submit"]);
    assert_eq!(run.code, 0, "{}", run.stderr);
    assert!(run.stdout.starts_with(&skipped(&unmet)), "{}", run.stdout);
    assert_eq!(field(&root, "HEAD", "status"), "in_review");
    assert_eq!(
        message(&root, "HEAD"),
        format!("Submit {ID} for review\n\n{}", trailers("t1", &unmet))
    );

    // `verdict changes` with no fix-now finding in the file.
    assert_eq!(atelier(&root, "t2", &["review", ID]).code, 0);
    let none = "Your review file holds an open fix-now finding (it holds none; with nothing \
                to fix, run `atelier verdict approve`)";
    let run = skipping(&root, "t2", REASON, &["verdict", "changes"]);
    assert_eq!(run.code, 0, "{}", run.stderr);
    assert!(run.stdout.starts_with(&skipped(&[none])), "{}", run.stdout);
    // `verdict` makes no commit; the commit it prints carries its skip.
    run_then(&root, &run.stdout);
    assert!(
        message(&root, "HEAD")
            .ends_with(&format!("changes requested\n\n{}", trailers("t2", &[none]))),
        "{}",
        message(&root, "HEAD")
    );
    let log = atelier(&root, "t9", &["log", "--all", ID]).stdout;
    let line = format!(" changes; in_review -> changes_requested; skip {none}: {REASON} (by t2)");
    assert!(log.lines().last().unwrap().ends_with(&line), "{log}");

    // Merged with no approval, after the trailer the pre-push hook knows.
    let (status, approval) = (
        format!("{ID} is approved (it is changes requested)"),
        "A review of the latest round approves it (none does)",
    );
    let run = skipping(&root, "t1", REASON, &["merge"]);
    assert_eq!(run.code, 0, "{}", run.stderr);
    assert_eq!(
        run.stdout,
        skipped(&[&status, approval])
            + &format!(
                "main's config.toml names no merge check, so none ran.\n\
                 Merged {ID} into main with merge commit {}; it is done.\n{}",
                git(&root, &["rev-parse", "--short=7", "main"]),
                deleted(ID, &git(&root, &["rev-parse", "main^2"]))
            )
    );
    // Merged in a started status, which on the base reads as done.
    assert_eq!(field(&root, "main", "status"), "changes_requested");
    let shown = atelier(&root, "t1", &["show", ID]).stdout;
    assert!(shown.contains("Status: done"), "{shown}");
    assert!(message(&root, "main").ends_with(&format!(
        "\n\nAtelier-Merge: {ID}\n{}",
        trailers("t1", &[&status, approval])
    )));
}

#[test]
fn set_of_a_started_items_open_copy_needs_no_skip() {
    let scratch = Scratch::new(&[(ID, "open")]);
    let root = scratch.root();
    assert_eq!(atelier(&root, "t1", &["start", ID]).code, 0);
    git(&root, &["switch", "-qc", "backlog/priority", "main"]);
    let run = skipping(&root, "p1", REASON, &["set", ID, "--priority", "low"]);
    assert_eq!(run.code, 0, "{}", run.stderr);
    assert!(!run.stdout.contains("Skipped"), "{}", run.stdout);
    for expected in [
        "held by t1",
        ID,
        "atelier show",
        "atelier list",
        "needs-human",
        "--title",
        "--mission",
        "--blocked-by",
        "--labels",
        "--priority",
        "--caused-by",
    ] {
        assert!(run.stdout.contains(expected), "{}", run.stdout);
    }
    // The base's record, not the branch's: it is still open there.
    let text = read(&root, &item_path(ID));
    assert_eq!(
        (front(&text, "status"), front(&text, "priority")),
        ("open".into(), "low".into())
    );
}

#[test]
fn set_on_a_record_that_is_not_open_passes_with_a_skip_in_the_commit_it_prints() {
    let scratch = Scratch::new(&[(ID, "done")]);
    let root = scratch.root();
    git(&root, &["switch", "-qc", "backlog/priority"]);
    let rule = format!("{ID} is open (it is done)");
    let run = planned(&root, "p1", &["set", ID, "--priority", "low"]);
    assert_eq!(run.code, 1);
    assert!(run.stderr.ends_with(SKIP), "{}", run.stderr);
    let head = git(&root, &["rev-parse", "HEAD"]);
    let run = skipping(&root, "p1", REASON, &["set", ID, "--priority", "low"]);
    assert_eq!(run.code, 0, "{}", run.stderr);
    assert!(run.stdout.starts_with(&skipped(&[&rule])), "{}", run.stdout);
    assert!(run.stdout.contains("Use the Git command below to record why the rule was skipped, then run `atelier publish`."), "{}", run.stdout);
    // It makes no commit, and the commit it prints carries its skip.
    assert_eq!(git(&root, &["rev-parse", "HEAD"]), head);
    assert_eq!(git(&root, &["diff", "--name-only"]), item_path(ID));
    run_then(&root, &run.stdout);
    assert!(
        message(&root, "HEAD").ends_with(&format!("\n\n{}", trailers("p1", &[&rule]))),
        "{}",
        message(&root, "HEAD")
    );
}

#[test]
fn a_command_with_nothing_to_skip_runs_as_without_the_variable() {
    let scratch = Scratch::new(&[(ID, "open")]);
    let root = scratch.root();
    let plain = atelier(&root, "t1", &["status"]);
    let run = skipping(&root, "t1", REASON, &["status"]);
    assert_eq!((run.code, &run.stdout), (0, &plain.stdout));
    let run = skipping(&root, "t1", REASON, &["start", ID]);
    assert_eq!(run.code, 0, "{}", run.stderr);
    assert!(!run.stdout.contains("Skipped"), "{}", run.stdout);
    assert_eq!(message(&root, ID), format!("Start {ID}"));
}

#[test]
fn a_blank_skip_is_refused_by_every_command() {
    let scratch = Scratch::new(&[(ID, "open")]);
    let root = scratch.root();
    let blank =
        "ATELIER_SKIP is set and blank, and a skip needs a reason: ATELIER_SKIP=\"<why>\". \
                 Nothing changed.\n";
    for skip in ["", "  \n\t "] {
        for args in [
            &["status"][..],
            &["check"][..],
            &["start", ID][..],
            &["ready", ID][..],
            &["merge"][..],
            &["check", "--hook", "pre-commit"][..],
        ] {
            let run = skipping(&root, "t1", skip, args);
            assert_eq!((run.code, run.stderr.as_str()), (1, blank), "{args:?}");
            assert_eq!(run.stdout, "", "{args:?}");
        }
    }
    assert_eq!(git(&root, &["status", "--porcelain"]), "");
    assert_eq!(git(&root, &["branch", "--list", ID]), "");
}

#[test]
fn what_is_not_a_rule_is_refused_with_the_variable_set_and_says_so() {
    let scratch = Scratch::new(&[(ID, "open")]);
    let root = scratch.root();
    let refused = |args: &[&str], code: i32, says: &str| {
        let plain = atelier(&root, "t1", args);
        assert_eq!(plain.code, code, "{args:?}: {}", plain.stderr);
        assert!(plain.stderr.contains(says), "{args:?}: {}", plain.stderr);
        assert!(
            !plain.stderr.contains("ATELIER_SKIP"),
            "{args:?}: {}",
            plain.stderr
        );
        let run = skipping(&root, "t1", REASON, args);
        assert_eq!(run.code, code, "{args:?}: {}", run.stderr);
        assert_eq!(run.stdout, plain.stdout, "{args:?}");
        assert_eq!(run.stderr, plain.stderr + NOT_SKIPPABLE, "{args:?}");
    };
    // An ID that names nothing, a finding that does not exist, an argument
    // missing or malformed.
    refused(
        &["start", "demo-zz99"],
        1,
        "No item demo-zz99 is on the base branch",
    );
    git(&root, &["switch", "-qc", "backlog/settle"]);
    refused(
        &["drop", &format!("{ID}/1-aaaa.9"), "--reason", "x"],
        1,
        "has a finding 1-aaaa.9 (none does)",
    );
    git(&root, &["switch", "-q", SCRATCH]);
    refused(&["start"], 2, "the following required arguments");
    refused(&["start", "Not An Id"], 2, "atelier: ");
    refused(&["drop", ID], 1, "`atelier drop` needs a reason");
    // Run off an item's branch, a command has no item to act on.
    refused(&["submit"], 1, "runs on an item's branch");
    // A record that does not parse, and one that does and is not valid.
    fs::write(root.join(item_path(ID)), "no front matter\n").unwrap();
    write_item(&root, "demo-cd34", "open", &[], &["demo-zz99"], "");
    refused(&["check"], 1, "These do not read as records");
    fs::remove_dir_all(root.join(".atelier/items/demo-cd34")).unwrap();
    git(&root, &["checkout", "-q", "--", "."]);
    // No rule: the branch cannot be switched to while another worktree
    // has it.
    assert_eq!(atelier(&root, "t1", &["start", ID]).code, 0);
    let other = scratch.worktree("other");
    off_base(&root);
    git(&other, &["switch", "-q", ID]);
    let run = skipping(&root, "t2", REASON, &["start", ID]);
    assert_eq!(run.code, 1, "{}", run.stderr);
    assert!(run.stderr.contains("is checked out in"), "{}", run.stderr);
    assert!(run.stderr.ends_with(NOT_SKIPPABLE), "{}", run.stderr);
}
