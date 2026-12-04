mod common;

use common::{hub::ok, *};
use std::{fs, path::Path};

fn put(root: &Path, file: &str) {
    let path = root.join(file);
    fs::create_dir_all(path.parent().unwrap()).unwrap();
    fs::write(path, "local data\n").unwrap();
}

#[test]
fn prune_and_status_agree_on_landed_branches_and_disposable_checkouts() {
    let scratch = Scratch::new(&[
        (ID, "done"),
        ("demo-yyyy", "dropped"),
        ("demo-alias", "done"),
    ]);
    let root = scratch.root();
    let home = scratch.dir.path().join("home");
    let cli = |args: &[&str]| {
        let result = atelier_command(&root, "p", args)
            .env("HOME", &home)
            .output()
            .unwrap();
        assert!(result.status.success(), "{result:?}");
        String::from_utf8(result.stdout).unwrap()
    };
    fs::write(root.join(".gitignore"), "target/\nartifacts/\n.env\n").unwrap();
    on_base(&root, "Ignore build directories and local credentials");
    // Land a real, nonempty backlog branch, leaving it registered locally.
    git(&root, &["switch", "-c", "backlog/landed"]);
    git(&root, &["commit", "--allow-empty", "-qm", "Record changes"]);
    git(&root, &["switch", "main"]);
    git(
        &root,
        &["merge", "--no-ff", "-qm", "Land records", "backlog/landed"],
    );
    for branch in [ID, "demo-yyyy", "backlog/active", "t3/in-use"] {
        git(&root, &["branch", branch, "main"]);
    }
    // Git permits a symbolic local branch. Deleting the landed name must
    // not follow the alias and delete its protected target.
    git(
        &root,
        &["symbolic-ref", "refs/heads/demo-alias", "refs/heads/main"],
    );
    let done = scratch.worktree("done");
    git(&done, &["switch", ID]);
    put(&done, "target/debug/test");
    let detached = scratch.worktree("review");
    put(&detached, "target/debug/test");
    put(&detached, "t3-extension/artifacts/trace");
    for n in 0..8 {
        scratch.worktree(&format!("older-{n}"));
    }
    let config = scratch.worktree("local-config");
    put(&config, ".env");
    let dirty = scratch.worktree("dirty");
    put(&dirty, &item_path(ID));
    let hidden = scratch.worktree("assume-unchanged");
    git(
        &hidden,
        &["update-index", "--assume-unchanged", &item_path(ID)],
    );
    put(&hidden, &item_path(ID));
    let untracked = scratch.worktree("untracked");
    put(&untracked, "notes");
    let locked = scratch.worktree("locked");
    git(&root, &["worktree", "lock", locked.to_str().unwrap()]);
    let active = scratch.worktree("active");
    git(&active, &["switch", "backlog/active"]);
    let spike = scratch.worktree("spike");
    git(&spike, &["switch", "-c", "spike/experiment"]);
    git(&spike, &["commit", "--allow-empty", "-qm", "Unmerged"]);
    let loose = scratch.worktree("loose");
    git(&loose, &["commit", "--allow-empty", "-qm", "Unattached"]);
    let t3 = scratch.worktree("home/.t3/worktrees/task");
    let cache = scratch.worktree("home/.cache/review");
    let missing = scratch.worktree("missing");
    fs::remove_dir_all(&missing).unwrap();

    let list = cli(&["prune"]);
    for path in [&done, &detached] {
        assert!(
            list.contains(&format!("Would remove worktree {}", path.display())),
            "{list}"
        );
        assert!(path.exists());
    }
    for path in [
        &config, &dirty, &hidden, &untracked, &locked, &active, &spike, &loose, &t3, &cache,
        &missing, &root,
    ] {
        assert!(
            list.contains(&format!("Keep worktree {}", path.display())),
            "{list}"
        );
    }
    assert!(list.contains("ignored local file .env"), "{list}");
    assert!(cli(&["status"]).contains("3 landed local branches and 10 clean worktrees"));
    cli(&["prune", "--apply"]);
    for path in [
        &config, &dirty, &hidden, &untracked, &locked, &active, &spike, &loose, &t3, &cache, &root,
    ] {
        assert!(path.exists(), "{}", path.display());
    }
    assert!(!done.exists() && !detached.exists());
    for branch in [ID, "demo-yyyy", "backlog/landed"] {
        assert_eq!(git(&root, &["branch", "--list", branch]), "");
    }
    for branch in [
        "main",
        "demo-alias",
        "backlog/active",
        "t3/in-use",
        "spike/experiment",
    ] {
        assert!(!git(&root, &["branch", "--list", branch]).is_empty());
    }
    assert!(git(&root, &["worktree", "list"]).contains(missing.to_str().unwrap()));
    assert!(!cli(&["status"]).contains("Piled up"));
    assert!(!cli(&["prune"]).contains("Would "));
}

#[test]
fn merge_sweeps_only_landed_unattached_atelier_branches() {
    let scratch = Scratch::new(&[(ID, "open"), ("demo-yyyy", "done")]);
    let root = scratch.root();
    let caller = scratch.worktree("merger");
    let review = scratch.worktree("review");
    for branch in ["demo-yyyy", "backlog/active", "t3/task"] {
        git(&root, &["branch", branch, "main"]);
    }
    git(&caller, &["switch", "-c", "backlog/change"]);
    ok(atelier(&caller, "p", &["set", ID, "--priority", "low"]));
    let run = atelier(&caller, "p", &["publish"]);
    ok(run.clone());
    assert!(
        run.stdout
            .contains(&format!("git worktree remove {}", caller.display())),
        "{}",
        run.stdout
    );
    assert_eq!(git(&root, &["branch", "--list", "demo-yyyy"]), "");
    for branch in ["backlog/active", "t3/task"] {
        assert!(!git(&root, &["branch", "--list", branch]).is_empty());
    }
    assert!(review.exists() && caller.exists());
}

#[test]
fn status_counts_only_landed_branches_toward_the_twenty_branch_threshold() {
    let ids: Vec<_> = (0..20).map(|n| format!("demo-{n:04}")).collect();
    let items: Vec<_> = ids.iter().map(|id| (id.as_str(), "dropped")).collect();
    let scratch = Scratch::new(&items);
    let root = scratch.root();
    git(&root, &["branch", "t3/merged", "main"]);
    for id in &ids[..19] {
        git(&root, &["branch", id, "main"]);
    }
    assert!(!atelier(&root, "p", &["status"]).stdout.contains("Piled up"));
    git(&root, &["branch", &ids[19], "main"]);
    assert!(atelier(&root, "p", &["status"])
        .stdout
        .contains("20 landed local branches and 0 clean worktrees"));
}
