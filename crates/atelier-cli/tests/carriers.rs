//! Item updates carried by any branch that will merge: `drop` and `close`
//! of an item, a started item's drop, and the settlement of a deferred
//! finding on a backlog, mission or item branch; the refusal on a dropped
//! plan's branch, with what that branch leaves behind; and the merge guards
//! for a stale close and two settlements of one finding.

mod common;

use common::*;
use std::fs;
use std::path::Path;

const CLOSE: &str = "demo-c10s";
const DROP: &str = "demo-dr0p";
const STARTED: &str = "demo-st4r";
const EDIT: &str = "demo-ed1t";
const CARRY: &str = "demo-c4ry";
const DONE: &str = "demo-d0ne";
const REVIEW: &str = ".atelier/items/demo-d0ne/reviews/1-aaaa.md";

/// A repository on `main` holding `items` and the done item `DONE`, whose
/// approving review defers findings 1 and 2.
fn with_done(items: &[(&str, &str)]) -> Scratch {
    let scratch = Scratch::new(items);
    let root = scratch.root();
    write_item(&root, DONE, "done", &["t1"], &[], "Done.");
    let review = root.join(REVIEW);
    fs::create_dir_all(review.parent().unwrap()).unwrap();
    fs::write(
        review,
        "---\nschema: atelier.review\nschema_version: 3\nround: 1\ncommit: abc1234\n\
         reviewers:\n- t2\nmodel: null\nverdict: approve\ncreated_at: 2026-11-10T09:00:00Z\n---\n\
         ## Summary\nFine.\n\n\
         ## Finding 1: The greeting ignores the locale\nRecommendation: defer\n\n\
         ## Finding 2: Old wording in the help\nRecommendation: defer\n",
    )
    .unwrap();
    on_base(&root, "Merge demo-d0ne");
    scratch
}

fn ok(run: &Run) {
    assert_eq!(run.code, 0, "{}{}", run.stdout, run.stderr);
}

/// The ID of the item `new` said it created.
fn created(stdout: &str) -> String {
    let rest = stdout.strip_prefix("Created open item ");
    let id = rest.and_then(|rest| rest.split([',', '.', ' ']).next());
    id.unwrap_or_else(|| panic!("no item in {stdout}"))
        .to_string()
}

fn commit_records(at: &Path, message: &str) {
    git(at, &["add", "-A", ".atelier"]);
    git(at, &["commit", "-qm", message]);
}

fn shown(at: &Path, rev: &str, path: &str) -> String {
    git(at, &["show", &format!("{rev}:{path}")])
}

#[test]
fn drop_close_and_settlements_land_with_an_item_branch_or_a_backlog_branch() {
    for item_branch in [true, false] {
        let scratch = with_done(&[
            (ID, "open"),
            (CLOSE, "open"),
            (DROP, "open"),
            (STARTED, "open"),
            (EDIT, "open"),
            (CARRY, "open"),
        ]);
        let root = scratch.root();
        let work = scratch.worktree("work");
        ok(&atelier(&work, "t5", &["start", STARTED]));
        // Dropped on its own branch, its base copy is still to drop.
        let gone = scratch.worktree("gone");
        ok(&atelier(&gone, "t6", &["start", CARRY]));
        let run = atelier(&gone, "t6", &["drop", CARRY, "--reason", "Gone"]);
        ok(&run);
        run_then(&gone, &run.stdout);
        let start = match item_branch {
            true => vec!["start", ID],
            false => vec!["start", "--backlog", "carry"],
        };
        ok(&atelier(&root, "t1", &start));

        // An item on the base: the branch carries it, and `publish` could
        // make the same change on its own.
        let run = atelier(&root, "t1", &["close", CLOSE, "Nothing to build"]);
        ok(&run);
        assert!(
            run.stdout.contains(&format!(
                "To publish this change separately, run `atelier publish close {CLOSE} 'Nothing to build'`.\n"
            )),
            "{}",
            run.stdout
        );
        let run = atelier(&root, "t1", &["drop", DROP, "--reason", "Superseded"]);
        ok(&run);
        assert!(
            run.stdout.contains(&format!(
                "`atelier publish drop {DROP} --reason Superseded`"
            )),
            "{}",
            run.stdout
        );
        // A started item's base copy, which closes its pull request too.
        let run = atelier(&root, "t1", &["drop", STARTED, "--reason", "Superseded"]);
        ok(&run);
        assert!(
            run.stdout.starts_with(&format!(
                "Dropped started item {STARTED}: Superseded\nOnce this branch merges, {STARTED}'s `submit`, `merge` and take-over are refused. Branch {STARTED} is left as it is.\n"
            )),
            "{}",
            run.stdout
        );
        assert_eq!(field_of(&root, "HEAD", STARTED), "open");
        assert_eq!(
            front(&read(&root, &item_path(STARTED)), "status"),
            "dropped"
        );
        let run = atelier(&root, "t1", &["drop", CARRY, "--reason", "Ignored"]);
        ok(&run);
        assert!(
            run.stdout
                .starts_with(&format!("Dropped item {CARRY}: Gone\n")),
            "{}",
            run.stdout
        );

        // A finding is settled by any thread, and `publish` does not settle.
        let finding = format!("{DONE}/1-aaaa.2");
        let run = atelier(&root, "t1", &["drop", &finding, "--reason", "Rewritten"]);
        ok(&run);
        assert!(
            !run.stdout.contains("atelier publish drop"),
            "{}",
            run.stdout
        );
        let taken = format!("{DONE}/1-aaaa.1");
        let run = atelier(
            &root,
            "t1",
            &["new", "Greet in the locale", "--from", &taken],
        );
        ok(&run);
        assert!(
            !run.stdout.contains("atelier publish new"),
            "{}",
            run.stdout
        );
        let from = created(&run.stdout);

        // An item filed here is on no base `publish` could start from.
        let run = atelier(&root, "t1", &["new", "Follow up"]);
        ok(&run);
        let follow = created(&run.stdout);
        let run = atelier(&root, "t1", &["close", &follow, "Not needed"]);
        ok(&run);
        assert!(
            !run.stdout.contains("atelier publish close"),
            "{}",
            run.stdout
        );

        // An edit by hand lands the same way.
        let path = item_path(EDIT);
        fs::write(
            root.join(&path),
            read(&root, &path).replace("Print hello.", "Print hello loudly."),
        )
        .unwrap();
        assert_eq!(atelier(&root, "t1", &["check"]).code, 0);
        commit_records(&root, "Carry item updates");

        if item_branch {
            fs::write(root.join("hello.txt"), "hello\n").unwrap();
            git(&root, &["add", "hello.txt"]);
            git(&root, &["commit", "-qm", "Say hello"]);
            finish_and_submit(&root, "t1");
            ok(&atelier(&root, "r1", &["review", ID]));
            ok(&verdict(&root, "r1", &["verdict", "approve"]));
        }
        let run = atelier(&root, "t1", &["merge"]);
        ok(&run);
        for (id, status) in [
            (CLOSE, "done"),
            (DROP, "dropped"),
            (STARTED, "dropped"),
            (CARRY, "dropped"),
            (follow.as_str(), "done"),
            (from.as_str(), "open"),
        ] {
            assert_eq!(field_of(&root, "main", id), status, "{id}");
        }
        let review = shown(&root, "main", REVIEW);
        assert!(review.contains("Dropped by t1: Rewritten"), "{review}");
        assert!(
            review.contains(&format!("Taken: {from} by t1\n")),
            "{review}"
        );
        assert!(shown(&root, "main", &path).contains("Print hello loudly."));
        // The started item's branch is left as it was.
        assert_eq!(field_of(&root, STARTED, STARTED), "building");
    }
}

/// The front-matter field `status` of item `id` at `rev`.
fn field_of(at: &Path, rev: &str, id: &str) -> String {
    front(&shown(at, rev, &item_path(id)), "status")
}

#[test]
fn mission_commands_stay_on_backlog_branches_while_item_ones_go_anywhere() {
    let scratch = with_done(&[(ID, "open"), (CLOSE, "open")]);
    let root = scratch.root();
    let mission = "demo-m1ss";
    write_mission(&root, mission, "open");
    on_base(&root, "Agree the mission");
    ok(&atelier(&root, "t1", &["start", ID]));
    for args in [
        &["drop", mission, "--reason", "Not needed"][..],
        &["close", mission],
        &["set", mission, "--title", "Hi"],
        &["lead", mission],
    ] {
        let run = atelier(&root, "p1", args);
        assert_eq!(run.code, 1, "{args:?}");
        assert!(
            run.stderr.contains("not demo-ab12's") && run.stderr.ends_with(SKIP),
            "{args:?}: {}",
            run.stderr
        );
    }
    assert_eq!(git(&root, &["status", "--porcelain", "-uall"]), "");
}

fn write_mission(root: &Path, id: &str, status: &str) {
    let path = root.join(format!(".atelier/missions/{id}/mission.md"));
    fs::create_dir_all(path.parent().unwrap()).unwrap();
    fs::write(
        path,
        format!(
            "---\nschema: atelier.mission\nschema_version: 3\nid: {id}\ntitle: Greet\n\
             status: {status}\nlabels: []\nlead: null\nplanners:\n- p1\nready: null\n\
             created_at: 2026-11-10T09:00:00Z\n---\n\n## Why\n\nTo greet.\n\n## Outcome\n\n\
             Greetings.\n\n## Success criteria\n\nIt greets.\n\n## Scope\n\nHello.\n\n\
             ## Authority\n\nAny.\n\n## Result\n"
        ),
    )
    .unwrap();
}

/// The lines of `stdout` that start with `prefix`, indented as a drop
/// prints its recovery commands, without the indent.
fn commands<'a>(stdout: &'a str, prefix: &str) -> Vec<&'a str> {
    (stdout.lines())
        .filter_map(|line| line.strip_prefix("    "))
        .filter(|line| line.starts_with(prefix))
        .collect()
}

fn sh_ok(at: &Path, line: &str) {
    let run = sh(at, "p1", line);
    assert_eq!(run.code, 0, "{line}: {}{}", run.stdout, run.stderr);
}

#[test]
fn a_dropped_plan_names_what_else_its_branch_changed_and_refuses_more() {
    let scratch = with_done(&[
        (ID, "open"),
        (CLOSE, "open"),
        (DROP, "open"),
        (STARTED, "open"),
    ]);
    let root = scratch.root();
    let work = scratch.worktree("work");
    ok(&atelier(&work, "t5", &["start", STARTED]));
    ok(&atelier(&root, "p1", &["start", "--mission", "Greet"]));
    let mission = git(&root, &["branch", "--show-current"]);
    // The plan's own item, and what the branch changes besides.
    let planned_item =
        created(&atelier(&root, "p1", &["new", "Plan step", "--in", &mission]).stdout);
    ok(&atelier(&root, "p1", &["close", CLOSE, "Nothing to build"]));
    ok(&atelier(&root, "p1", &["set", ID, "--priority", "low"]));
    ok(&atelier(
        &root,
        "p1",
        &["drop", DROP, "--reason", "Superseded"],
    ));
    ok(&atelier(
        &root,
        "p1",
        &["drop", STARTED, "--reason", "Superseded"],
    ));
    let settled = format!("{DONE}/1-aaaa.2");
    ok(&atelier(
        &root,
        "p1",
        &["drop", &settled, "--reason", "Rewritten"],
    ));
    let taken = format!("{DONE}/1-aaaa.1");
    let from = created(
        &atelier(
            &root,
            "p1",
            &["new", "Greet in the locale", "--from", &taken],
        )
        .stdout,
    );
    commit_records(&root, "Plan and more");
    // Filed and not committed.
    let loose = created(&atelier(&root, "p1", &["new", "Loose end"]).stdout);

    let run = atelier(&root, "p1", &["drop", &mission, "--reason", "Not now"]);
    ok(&run);
    let out = &run.stdout;
    assert!(
        out.contains(&format!(
            "Branch {mission} also adds items that are not on main, and dropping {mission} leaves them behind."
        )),
        "{out}"
    );
    assert!(
        out.contains(&format!("  {from}: Greet in the locale\n")),
        "{out}"
    );
    assert!(
        out.contains(&format!(
            "    git checkout {mission} -- .atelier/items/{from}\n"
        )),
        "{out}"
    );
    assert!(
        out.contains(&format!(
            "  {loose}: Loose end\n    It is not committed as it stands. Before its checkout leaves {mission}, commit it there:\n"
        )),
        "{out}"
    );
    assert!(
        out.contains(&format!(
            "Branch {mission} also changes items that main holds, and dropping {mission} leaves those changes behind."
        )),
        "{out}"
    );
    for line in [
        format!("  {CLOSE}: Say hello (its record)\n"),
        format!("  {ID}: Say hello (its record)\n"),
        format!("  {DROP}: Say hello (its record)\n"),
        format!("  {STARTED}: Say hello (its record)\n"),
        format!("  {DONE}: Say hello (findings settled in review 1-aaaa)\n"),
    ] {
        assert!(out.contains(&line), "{line}: {out}");
    }
    assert!(!out.contains(&format!("{planned_item}:")), "{out}");
    // Never a checkout over an item the base holds.
    for id in [CLOSE, ID, DROP, STARTED, DONE] {
        assert!(
            !out.contains(&format!("git checkout {mission} -- .atelier/items/{id}\n")),
            "{out}"
        );
    }

    // Commit what it says to, and the drop.
    for line in commands(out, "git -C ") {
        sh_ok(&root, line);
    }
    run_then(&root, out);
    assert_eq!(git(&root, &["status", "--porcelain", "-uall"]), "");

    // Nothing else is written on the dropped plan's branch.
    for args in [
        &["new", "Another"][..],
        &["set", ID, "--labels", "cli"],
        &["drop", ID, "--reason", "No"],
        &["close", ID, "No"],
        &["drop", &format!("{DONE}/1-aaaa.9"), "--reason", "No"],
        &["new", "T", "--from", &format!("{DONE}/1-aaaa.9")],
    ] {
        let run = atelier(&root, "p1", args);
        assert_eq!(run.code, 1, "{args:?}");
        assert!(
            run.stderr
                .contains(&format!("Mission {mission} is dropped."))
                && run.stderr.contains("atelier start --backlog")
                && run.stderr.ends_with(SKIP),
            "{args:?}: {}",
            run.stderr
        );
    }
    assert_eq!(git(&root, &["status", "--porcelain", "-uall"]), "");

    // The base changes one of those items meanwhile; the commands carry
    // the branch's changes over and keep the base's.
    let base = scratch.worktree("base");
    let path = item_path(CLOSE);
    fs::write(
        base.join(&path),
        read(&base, &path).replace("Only hello.", "Only hello, in English."),
    )
    .unwrap();
    on_base(&base, "Narrow the scope");
    let carry = scratch.worktree("carry");
    ok(&atelier(&carry, "p1", &["start", "--backlog", "carry"]));
    for line in commands(out, "git checkout ")
        .into_iter()
        .chain(commands(out, "git diff "))
    {
        sh_ok(&carry, line);
    }
    let close = read(&carry, &path);
    assert!(close.contains("Only hello, in English."), "{close}");
    assert_eq!(front(&close, "status"), "done");
    assert!(close.contains("## Report\n\nNothing to build\n"), "{close}");
    assert_eq!(front(&read(&carry, &item_path(ID)), "priority"), "low");
    for id in [DROP, STARTED] {
        assert_eq!(front(&read(&carry, &item_path(id)), "status"), "dropped");
    }
    let review = read(&carry, REVIEW);
    assert!(review.contains("Dropped by p1: Rewritten\n"), "{review}");
    assert!(
        review.contains(&format!("Taken: {from} by p1\n")),
        "{review}"
    );
    assert!(carry.join(item_path(&loose)).exists());
    assert!(!carry.join(item_path(&planned_item)).exists());
    let check = atelier(&carry, "p1", &["check"]);
    assert_eq!(check.code, 0, "{}{}", check.stdout, check.stderr);
}

#[test]
fn a_dropped_started_item_names_the_edits_and_settlements_on_its_branch() {
    let scratch = with_done(&[(ID, "open"), (CLOSE, "open"), (EDIT, "open")]);
    let root = scratch.root();
    ok(&atelier(&root, "t1", &["start", ID]));
    ok(&atelier(&root, "t1", &["close", CLOSE, "Nothing to build"]));
    let settled = format!("{DONE}/1-aaaa.2");
    ok(&atelier(
        &root,
        "t1",
        &["drop", &settled, "--reason", "Rewritten"],
    ));
    commit_records(&root, "Carry");
    // Changed and not committed.
    ok(&atelier(&root, "t1", &["set", EDIT, "--priority", "low"]));

    // Dropped elsewhere, the branch's commits are named; from its own
    // checkout, what it has not committed too.
    let carrier = scratch.worktree("carrier");
    ok(&atelier(&carrier, "p1", &["start", "--backlog", "drop-it"]));
    let elsewhere = atelier(&carrier, "p1", &["drop", ID, "--reason", "Not needed"]);
    ok(&elsewhere);
    let own = atelier(&root, "t1", &["drop", ID, "--reason", "Not needed"]);
    ok(&own);
    for out in [&elsewhere.stdout, &own.stdout] {
        assert!(
            out.contains(&format!(
                "Branch {ID} also changes items that main holds, and dropping {ID} leaves those changes behind."
            )),
            "{out}"
        );
        for line in [
            format!("  {CLOSE}: Say hello (its record)\n"),
            format!("  {DONE}: Say hello (findings settled in review 1-aaaa)\n"),
        ] {
            assert!(out.contains(&line), "{line}: {out}");
        }
        assert!(
            out.contains(&format!(
                " {ID} -- .atelier/items/{CLOSE} | git apply --3way\n"
            )),
            "{out}"
        );
        assert!(!out.contains(&format!("git checkout {ID} -- ")), "{out}");
        assert!(!out.contains("also adds items"), "{out}");
    }
    // The uncommitted edit is the branch checkout's, which the other one
    // still names where it reads that checkout.
    assert!(
        own.stdout.contains(&format!(
            "  {EDIT}: Say hello (its record)\n    It is not committed as it stands. Before its checkout leaves {ID}, commit it there:\n"
        )),
        "{}",
        own.stdout
    );
}

#[test]
fn merge_refuses_a_close_of_an_item_that_started_or_ended_since() {
    for later in ["started", "dropped"] {
        let scratch = Scratch::new(&[(ID, "open"), (CLOSE, "open")]);
        let root = scratch.root();
        ok(&atelier(&root, "p1", &["start", "--backlog", "close"]));
        let run = atelier(&root, "p1", &["close", CLOSE, "Nothing to build"]);
        ok(&run);
        commit_records(&root, "Close it");
        let other = scratch.worktree("other");
        if later == "started" {
            ok(&atelier(&other, "t5", &["start", CLOSE]));
        } else {
            let path = item_path(CLOSE);
            fs::write(
                other.join(&path),
                read(&other, &path).replace("status: open", "status: dropped"),
            )
            .unwrap();
            on_base(&other, "Drop it");
        }
        let before = git(&root, &["rev-parse", "main"]);
        let refused = atelier(&root, "p1", &["merge"]);
        assert_eq!(refused.code, 1, "{later}: {}", refused.stdout);
        let says = match later {
            "started" => format!("closes {CLOSE}, which has started since on branch {CLOSE}"),
            _ => format!("closes {CLOSE}, which is already dropped on main"),
        };
        assert!(
            refused.stderr.contains(&says) && refused.stderr.ends_with(SKIP),
            "{later}: {}",
            refused.stderr
        );
        assert_eq!(git(&root, &["rev-parse", "main"]), before);
        if later == "started" {
            // A rule: the lead may pass it on purpose.
            let output = atelier_command(&root, "p1", &["merge"])
                .env("ATELIER_SKIP", "Ada closes it anyway")
                .output()
                .unwrap();
            let stderr = String::from_utf8(output.stderr).unwrap();
            assert_eq!(output.status.code(), Some(0), "{stderr}");
        }
    }
}

#[test]
fn two_branches_settling_one_finding_conflict_at_the_second_merge() {
    let scratch = with_done(&[(ID, "open")]);
    let finding = format!("{DONE}/1-aaaa.2");
    let (a, b) = (scratch.worktree("a"), scratch.worktree("b"));
    ok(&atelier(&a, "p1", &["start", "--backlog", "settle-a"]));
    ok(&atelier(
        &a,
        "p1",
        &["drop", &finding, "--reason", "Rewritten"],
    ));
    commit_records(&a, "Drop the finding");
    ok(&atelier(&b, "t1", &["start", ID]));
    ok(&atelier(
        &b,
        "t1",
        &["new", "Reword the help", "--from", &finding],
    ));
    commit_records(&b, "Take the finding");

    ok(&atelier(&a, "p1", &["merge"]));
    let landed = git(&a, &["rev-parse", "main"]);
    fs::write(b.join("hello.txt"), "hello\n").unwrap();
    git(&b, &["add", "hello.txt"]);
    git(&b, &["commit", "-qm", "Say hello"]);
    finish_and_submit(&b, "t1");
    ok(&atelier(&b, "r1", &["review", ID]));
    ok(&verdict(&b, "r1", &["verdict", "approve"]));
    let refused = atelier(&b, "t1", &["merge"]);
    assert_eq!(refused.code, 1, "{}", refused.stdout);
    assert!(
        refused.stderr.contains("does not merge cleanly") && refused.stderr.contains(REVIEW),
        "{}",
        refused.stderr
    );
    assert_eq!(git(&b, &["rev-parse", "main"]), landed);
    assert!(shown(&b, "main", REVIEW).contains("Dropped by p1: Rewritten"));
}

fn wait_for(path: &Path) {
    let start = std::time::Instant::now();
    while !path.exists() {
        assert!(
            start.elapsed() < std::time::Duration::from_secs(20),
            "waiting for {}",
            path.display()
        );
        std::thread::sleep(std::time::Duration::from_millis(20));
    }
}

/// A backlog branch in `scratch` that closes `CLOSE`, committed, and its
/// `merge` held once it has read what it checks.
fn closing_merge_held(scratch: &Scratch) -> (std::process::Child, std::path::PathBuf) {
    let root = scratch.root();
    ok(&atelier(&root, "p1", &["start", "--backlog", "close"]));
    ok(&atelier(&root, "p1", &["close", CLOSE, "Nothing to build"]));
    commit_records(&root, "Close it");
    let release = root.parent().unwrap().join("release");
    let merge = atelier_command(&root, "p1", &["merge"])
        .env("ATELIER_TEST_HOLD_AFTER_READ", &release)
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::piped())
        .spawn()
        .unwrap();
    wait_for(&release.with_extension("held"));
    (merge, release)
}

#[test]
fn a_start_during_a_closing_merge_waits_for_it_and_then_sees_the_item_done() {
    let scratch = Scratch::new(&[(ID, "open"), (CLOSE, "open")]);
    let (merge, release) = closing_merge_held(&scratch);
    let other = scratch.worktree("other");
    let start = atelier_command(&other, "t5", &["start", CLOSE])
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::piped())
        .spawn()
        .unwrap();
    // It waits for the merge's lock rather than claim the item now.
    std::thread::sleep(std::time::Duration::from_millis(500));
    assert!(!branch_exists(&other, CLOSE));
    fs::write(&release, "").unwrap();
    let merged = merge.wait_with_output().unwrap();
    assert!(
        merged.status.success(),
        "{}",
        String::from_utf8_lossy(&merged.stderr)
    );
    let started = start.wait_with_output().unwrap();
    let stderr = String::from_utf8(started.stderr).unwrap();
    assert_eq!(started.status.code(), Some(1), "{stderr}");
    assert!(
        stderr.contains(&format!(
            "{CLOSE} became done on main while this command waited for a merge to finish."
        )),
        "{stderr}"
    );
    assert!(!branch_exists(&other, CLOSE));
    assert_eq!(field_of(&other, "main", CLOSE), "done");
}

#[test]
fn a_claim_made_while_a_closing_merge_runs_its_checks_stops_that_merge() {
    let scratch = Scratch::new(&[(ID, "open"), (CLOSE, "open")]);
    let (merge, release) = closing_merge_held(&scratch);
    // A claim that took no lock here, as one pushed from another clone and
    // fetched: the item's branch, with its record started.
    let other = scratch.worktree("other");
    write_item(&other, CLOSE, "building", &["t5"], &[], "");
    git(&other, &["commit", "-qam", "Start demo-c10s"]);
    git(&other, &["branch", CLOSE, "HEAD"]);
    let before = git(&other, &["rev-parse", "main"]);
    fs::write(&release, "").unwrap();
    let merged = merge.wait_with_output().unwrap();
    let stderr = String::from_utf8(merged.stderr).unwrap();
    assert_eq!(merged.status.code(), Some(1), "{stderr}");
    assert!(
        stderr.contains(&format!(
            "closes {CLOSE}, which has started since on branch {CLOSE}"
        )) && stderr.ends_with(SKIP),
        "{stderr}"
    );
    assert_eq!(git(&other, &["rev-parse", "main"]), before);
}
