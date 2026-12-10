mod common;

use common::{
    hub::{ok, Hub},
    *,
};
use std::{
    fs,
    path::Path,
    process::Stdio,
    time::{Duration, Instant},
};

#[test]
fn publish_from_base_fetches_then_lands_and_keeps_the_callers_index() {
    let hub = Hub::new(&[(ID, "open")]);
    let base = hub.clone("base");
    git(&base, &["switch", "main"]);
    let run = hub.atelier(
        &base,
        "writer",
        &["publish", "set", ID, "--title", "Ready to ship"],
    );
    ok(run);
    assert_eq!(hub.field("main", "title"), "Ready to ship");
    assert_eq!(git(&base, &["rev-parse", "HEAD"]), hub.tip("main").unwrap());
    assert_eq!(git(&base, &["worktree", "list"]).lines().count(), 1);
    assert_eq!(git(&base, &["branch", "--list", "*backlog/*"]), "");

    fs::write(base.join("local.txt"), "keep").unwrap();
    git(&base, &["add", "local.txt"]);
    let before = git(&base, &["rev-parse", "HEAD"]);
    ok(hub.atelier(
        &base,
        "writer",
        &["publish", "close", ID, "Already shipped"],
    ));
    assert_eq!(git(&base, &["rev-parse", "HEAD"]), before);
    assert_eq!(
        git(&base, &["diff", "--cached", "--name-only"]),
        "local.txt"
    );
    assert_eq!(hub.field("main", "status"), "done");
}

#[test]
fn bare_publish_lands_authored_records_and_refuses_unrelated_staged_files() {
    let scratch = Scratch::new(&[(ID, "open")]);
    let root = scratch.root();
    let base = scratch.worktree("base");
    git(&base, &["switch", "main"]);
    ok(atelier(&root, "p", &["start", "--backlog", "batch"]));
    let new = "demo-yyyy";
    write_item(&root, new, "open", &[], &[], "");
    let file = root.join(item_path(new));
    let text = fs::read_to_string(&file)
        .unwrap()
        .replace("Only hello.", "Only hello.  ")
        + "\n\n";
    let empty_checklist =
        text.replace("- [ ] `hello` prints hello.\n- [ ] A test covers it.\n", "");
    for heading in ["Done when", "Ready for review"] {
        fs::write(
            &file,
            empty_checklist.replace("## Done when", &format!("## {heading}")),
        )
        .unwrap();
        let unfinished = atelier(&root, "p", &["publish"]);
        assert_eq!(unfinished.code, 1);
        assert!(
            unfinished
                .stderr
                .contains("Write the Ready for review section"),
            "{}",
            unfinished.stderr
        );
    }
    fs::write(&file, text.replace("Only hello.  ", "")).unwrap();
    let unfinished = atelier(&root, "p", &["publish"]);
    assert_eq!(unfinished.code, 1);
    assert!(
        unfinished.stderr.contains("Write the Scope section"),
        "{}",
        unfinished.stderr
    );
    fs::write(&file, text).unwrap();
    ok(atelier(&root, "p", &["set", ID, "--priority", "low"]));
    fs::write(root.join("local"), "unrelated").unwrap();
    git(&root, &["add", "local"]);
    let head = git(&root, &["rev-parse", "HEAD"]);
    assert_ne!(atelier(&root, "p", &["publish"]).code, 0);
    assert_eq!(git(&root, &["rev-parse", "HEAD"]), head);
    assert_eq!(git(&root, &["diff", "--cached", "--name-only"]), "local");
    fs::remove_file(root.join("local")).unwrap();
    git(&root, &["reset", "-q", "--", "local"]);
    ok(atelier(&root, "p", &["publish"]));
    let landed = fs::read_to_string(base.join(item_path(new))).unwrap();
    assert!(landed.contains("Only hello.\n") && !landed.ends_with("\n\n"));
    assert_eq!(git(&root, &["branch", "--list", "backlog/*"]), "");
}

fn wait_for(path: &Path) {
    let start = Instant::now();
    while !path.exists() {
        assert!(
            start.elapsed() < Duration::from_secs(20),
            "waiting for {}",
            path.display()
        );
        std::thread::sleep(Duration::from_millis(20));
    }
}

#[test]
fn pending_private_publish_keeps_its_lock_during_merge_then_resumes_the_same_pr() {
    let hub = Hub::new(&[(ID, "open"), ("demo-bbbb", "open")]);
    let base = hub.clone("base");
    git(&base, &["switch", "main"]);
    let other = hub.dir.path().join("other");
    git(
        &base,
        &[
            "worktree",
            "add",
            "-qb",
            "backlog/other",
            other.to_str().unwrap(),
            "main",
        ],
    );
    ok(hub.atelier(&other, "p", &["set", "demo-bbbb", "--priority", "low"]));
    git(&other, &["commit", "-qam", "Lower the other item"]);
    let release = hub.dir.path().join("release");
    fs::write(hub.gh.join("merge-refused"), "").unwrap();
    fs::write(
        hub.gh.join("view"),
        r#"{"state":"OPEN","mergeStateStatus":"UNKNOWN"}"#,
    )
    .unwrap();
    let publish = hub
        .command(
            &base,
            "p",
            &["publish", "drop", ID, "--reason", "Superseded"],
        )
        .env("ATELIER_TEST_HOLD_AFTER_READ", &release)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .unwrap();
    wait_for(&release.with_extension("held"));
    let branch = git(
        &base,
        &[
            "branch",
            "--format=%(refname:short)",
            "--list",
            "backlog/publish-*",
        ],
    );
    let tip = hub.tip(&branch).unwrap();
    let locked = hub.atelier(&base, "p", &["publish", "--resume", &branch]);
    assert!(locked.stderr.contains("locked"), "{}", locked.stderr);
    let merge = hub
        .command(&other, "p", &["merge"])
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .unwrap();
    fs::write(&release, "").unwrap();
    let pending = publish.wait_with_output().unwrap();
    assert_eq!(pending.status.code(), Some(3), "{pending:?}");
    assert!(String::from_utf8(pending.stdout)
        .unwrap()
        .contains(&format!("atelier publish --resume {branch}")));
    assert_eq!(merge.wait_with_output().unwrap().status.code(), Some(3));
    fs::remove_file(hub.gh.join("merge-refused")).unwrap();
    // The fake forge ordinarily models just one open PR. Pin this one's
    // branch-specific answer while the other PR finishes and clears its own.
    let opened = hub.gh.join("open").join(&branch);
    fs::create_dir_all(opened.parent().unwrap()).unwrap();
    fs::copy(hub.gh.join("pulls"), opened).unwrap();
    ok(hub.atelier(&other, "p", &["merge"]));
    assert_eq!(hub.tip(&branch).unwrap(), tip);
    let before = fs::read_to_string(hub.gh.join("opened")).unwrap();
    ok(hub.atelier(&base, "p", &["publish", "--resume", &branch]));
    assert_eq!(fs::read_to_string(hub.gh.join("opened")).unwrap(), before);
    assert_eq!(git(&base, &["rev-parse", "main^2"]), tip);
    assert_eq!(hub.field("main", "status"), "dropped");
    assert_eq!(hub.tip(&branch), None);
    assert_eq!(git(&base, &["worktree", "list"]).lines().count(), 2);
}

#[test]
fn lead_from_master_and_publish_a_staged_record_deletion() {
    let scratch = Scratch::new(&[(ID, "open")]);
    let master = scratch.root();
    git(&master, &["switch", "main"]);
    git(&master, &["branch", "-m", "master"]);
    let config = master.join(".atelier/config.toml");
    fs::write(
        &config,
        fs::read_to_string(&config)
            .unwrap()
            .replace("main", "master"),
    )
    .unwrap();
    let mission = master.join(".atelier/missions/demo-aaaa/mission.md");
    fs::create_dir_all(mission.parent().unwrap()).unwrap();
    fs::write(&mission, "---\nschema: atelier.mission\nschema_version: 3\nid: demo-aaaa\ntitle: Make tea\nstatus: open\nlabels: []\nlead: null\nplanners: []\ncreated_at: 2026-11-10T09:00:00Z\n---\n\n## Why\n\nThe team wants tea.\n\n## Outcome\n\nEveryone has a cup.\n").unwrap();
    git(&master, &["add", ".atelier"]);
    git(&master, &["commit", "-qm", "Agree the mission"]);
    let run = atelier(&master, "p", &["publish", "lead", "demo-aaaa"]);
    ok(run.clone());
    assert!(run.stdout.contains("You now lead mission demo-aaaa"));
    assert!(!run.stdout.contains("this checkout is on a detached HEAD"));
    assert!(fs::read_to_string(&mission).unwrap().contains("lead: p"));
    let tip = git(&master, &["rev-parse", "master"]);
    ok(atelier(&master, "p", &["publish", "lead", "demo-aaaa"]));
    assert_eq!(git(&master, &["rev-parse", "master"]), tip);
    let batch = scratch.dir.path().join("batch");
    git(
        &master,
        &[
            "worktree",
            "add",
            "-qb",
            "backlog/batch",
            batch.to_str().unwrap(),
            "master",
        ],
    );
    git(&batch, &["rm", &item_path(ID)]);
    ok(atelier(&batch, "p", &["publish"]));
    assert!(!master.join(item_path(ID)).exists());
}

#[test]
fn a_behind_pr_can_resume_after_the_base_moves() {
    let hub = Hub::new(&[(ID, "open")]);
    let base = hub.clone("base");
    git(&base, &["switch", "main"]);
    fs::write(hub.gh.join("merge-refused"), "").unwrap();
    fs::write(
        hub.gh.join("view"),
        r#"{"state":"OPEN","mergeStateStatus":"BEHIND"}"#,
    )
    .unwrap();
    let run = hub.atelier(&base, "p", &["publish", "set", ID, "--labels", "ready"]);
    assert_eq!(run.code, 3, "{}{}", run.stdout, run.stderr);
    let branch = git(
        &base,
        &["branch", "--format=%(refname:short)", "--list", "backlog/*"],
    );
    let original = hub.tip(&branch).unwrap();
    let seed = hub.dir.path().join("seed");
    fs::write(seed.join("other"), "landed elsewhere").unwrap();
    git(&seed, &["add", "other"]);
    git(&seed, &["commit", "-qm", "Another merge"]);
    git(&seed, &["push", hub.remote.to_str().unwrap(), "main"]);
    let advance = hub.tip("main").unwrap();
    fs::remove_file(hub.gh.join("merge-refused")).unwrap();
    ok(hub.atelier(&base, "p", &["publish", "--resume", &branch]));
    assert_eq!(
        git(&base, &["show", "-s", "--format=%P", "main^2"]),
        format!("{original} {advance}")
    );
    assert_eq!(
        fs::read_to_string(hub.gh.join("opened")).unwrap(),
        "opened\n"
    );
}

#[test]
fn only_a_clean_unlocked_landed_private_checkout_is_swept() {
    let hub = Hub::new(&[(ID, "open")]);
    let base = hub.clone("base");
    git(&base, &["switch", "main"]);
    fs::write(hub.gh.join("merge-refused"), "").unwrap();
    fs::write(
        hub.gh.join("view"),
        r#"{"state":"OPEN","mergeStateStatus":"BLOCKED"}"#,
    )
    .unwrap();
    assert_eq!(
        hub.atelier(&base, "p", &["publish", "set", ID, "--priority", "low"])
            .code,
        3
    );
    let branch = git(
        &base,
        &["branch", "--format=%(refname:short)", "--list", "backlog/*"],
    );
    let private = base.join(".git").join(format!(
        "atelier-{}",
        branch.strip_prefix("backlog/").unwrap()
    ));
    let admin = git(&private, &["rev-parse", "--absolute-git-dir"]);
    // Model a stopped publisher whose PR has subsequently landed.
    fs::remove_file(hub.gh.join("merge-refused")).unwrap();
    ok(hub.atelier(&private, "p", &["merge"]));
    assert!(private.is_dir());
    fs::write(base.join(".git/info/exclude"), "target/\n").unwrap();
    fs::create_dir(private.join("target")).unwrap();
    fs::write(private.join("target/build"), "ignored").unwrap();
    ok(hub.atelier(&base, "p", &["publish", "set", ID, "--labels", "one"]));
    assert!(
        private.is_dir(),
        "owned worktrees require strict cleanliness"
    );
    fs::remove_dir_all(private.join("target")).unwrap();
    let lock = fs::File::open(Path::new(&admin).join("atelier-publish.lock")).unwrap();
    lock.try_lock().unwrap();
    ok(hub.atelier(&base, "p", &["publish", "set", ID, "--labels", "two"]));
    assert!(private.is_dir());
    drop(lock);
    let fake = base.join(".git/atelier-publish-fake");
    git(
        &base,
        &[
            "worktree",
            "add",
            "-q",
            "--detach",
            fake.to_str().unwrap(),
            "main",
        ],
    );
    ok(hub.atelier(&base, "p", &["publish", "set", ID, "--labels", "three"]));
    assert!(fake.is_dir());
    assert!(!private.exists());
}

#[test]
fn failed_commit_replays_the_command_in_its_private_worktree() {
    use std::os::unix::fs::PermissionsExt;
    let scratch = Scratch::new(&[(ID, "open")]);
    let root = scratch.root();
    let hook = root.join(".git/hooks/pre-commit");
    fs::write(&hook, "#!/bin/sh\nexit 1\n").unwrap();
    fs::set_permissions(&hook, fs::Permissions::from_mode(0o700)).unwrap();
    let first = atelier(
        &root,
        "p",
        &["publish", "drop", ID, "--reason", "Superseded"],
    );
    let branch = git(
        &root,
        &["branch", "--format=%(refname:short)", "--list", "backlog/*"],
    );
    assert!(first
        .stderr
        .contains(&format!("atelier publish --resume {branch}")));
    fs::remove_file(hook).unwrap();
    let private = root.join(".git").join(format!(
        "atelier-{}",
        branch.strip_prefix("backlog/").unwrap()
    ));
    ok(atelier(&root, "p", &["publish", "--resume", &branch]));
    let landed = git(&root, &["show", &format!("main:{}", item_path(ID))]);
    assert_eq!(landed.matches("Dropped: Superseded").count(), 1);
    assert!(!private.exists());
}

#[test]
fn an_unknown_item_leaves_no_private_branch_or_checkout() {
    let scratch = Scratch::new(&[(ID, "open")]);
    let root = scratch.root();
    let run = atelier(
        &root,
        "p",
        &["publish", "set", "demo-zzzz", "--priority", "low"],
    );
    assert_eq!(run.code, 1);
    assert!(
        run.stderr.contains("no item or mission") && !run.stderr.contains("--resume"),
        "{}",
        run.stderr
    );
    assert_eq!(git(&root, &["branch", "--list", "backlog/*"]), "");
    assert_eq!(git(&root, &["worktree", "list"]).lines().count(), 1);
}

#[test]
fn publishing_from_detached_checkout_preserves_it_and_no_op_legacy_bytes() {
    let scratch = Scratch::new(&[(ID, "open")]);
    let root = scratch.root();
    let file = root.join(item_path(ID));
    let text = fs::read_to_string(&file)
        .unwrap()
        .replace("Only hello.", "Only hello.  ");
    fs::write(&file, &text).unwrap();
    on_base(&root, "Legacy whitespace");
    let caller = scratch.worktree("review");
    let before = git(&root, &["rev-parse", "main"]);
    let same = atelier(&caller, "p", &["publish", "set", ID, "--priority", "high"]);
    ok(same.clone());
    assert!(
        same.stdout.contains("already up to date"),
        "{}",
        same.stdout
    );
    assert_eq!(git(&root, &["rev-parse", "main"]), before);
    let run = atelier(&caller, "p", &["publish", "set", ID, "--priority", "low"]);
    ok(run.clone());
    assert!(run.stdout.contains("Set the fields"));
    assert!(
        !run.stdout.contains("git worktree remove")
            && !run.stdout.contains("this checkout is on a detached HEAD"),
        "{}",
        run.stdout
    );
    assert_eq!(git(&caller, &["rev-parse", "HEAD"]), before);
}

#[test]
fn resume_accepts_the_authors_resolution_of_a_conflicting_base_merge() {
    let scratch = Scratch::new(&[(ID, "open")]);
    let root = scratch.root();
    git(&root, &["switch", "main"]);
    let file = root.join(item_path(ID));
    fs::write(
        &file,
        fs::read_to_string(&file)
            .unwrap()
            .replace("Say hello", "Other title"),
    )
    .unwrap();
    let run = atelier(&root, "p", &["publish", "set", ID, "--title", "New title"]);
    assert_ne!(run.code, 0);
    let branch = git(
        &root,
        &["branch", "--format=%(refname:short)", "--list", "backlog/*"],
    );
    let private = root.join(".git").join(format!(
        "atelier-{}",
        branch.strip_prefix("backlog/").unwrap()
    ));
    git(&root, &["commit", "-qam", "Change the same title"]);
    let resume = || atelier(&root, "p", &["publish", "--resume", &branch]);
    let conflict = resume();
    assert!(
        conflict.stderr.contains("conflict") && conflict.stderr.contains(private.to_str().unwrap()),
        "{}",
        conflict.stderr
    );
    assert!(!git_output(&private, &["merge", "main"]).status.success());
    git(&private, &["checkout", "--ours", "--", &item_path(ID)]);
    git(&private, &["add", &item_path(ID)]);
    git(&private, &["commit", "-qm", "Resolve the title"]);
    ok(resume());
    assert!(fs::read_to_string(file).unwrap().contains("New title"));
    assert!(!private.exists());
}

#[test]
fn a_drop_or_close_on_an_item_branch_names_the_publish_that_lands_the_same_record() {
    for (args, status) in [
        (
            &["drop", "demo-bbbb", "--reason", "Superseded"][..],
            "dropped",
        ),
        (&["close", "demo-bbbb", "Already shipped"], "done"),
    ] {
        let hub = Hub::new(&[(ID, "open"), ("demo-bbbb", "open")]);
        let a = hub.clone("a");
        ok(hub.atelier(&a, "t1", &["start", ID]));
        let run = hub.atelier(&a, "t1", args);
        ok(run.clone());
        let quoted: Vec<_> = args.iter().map(|a| atelier_core::say::quoted(a)).collect();
        let publish = format!("atelier publish {}", quoted.join(" "));
        assert!(
            run.stdout.contains(&format!(
                "To publish this change separately, run `{publish}`.\n"
            )),
            "{}",
            run.stdout
        );
        let carried = fs::read_to_string(a.join(item_path("demo-bbbb"))).unwrap();

        // Run from another clone's base, it lands the record the branch
        // carries, so that branch's merge changes nothing more of it.
        let base = hub.clone("base");
        git(&base, &["switch", "main"]);
        let mut published = vec!["publish"];
        published.extend(args);
        ok(hub.atelier(&base, "p", &published));
        let landed = git(
            &hub.remote,
            &["show", &format!("main:{}", item_path("demo-bbbb"))],
        );
        assert_eq!(landed, carried.trim_end(), "{status}");
        assert_eq!(front(&landed, "status"), status);
    }
}
