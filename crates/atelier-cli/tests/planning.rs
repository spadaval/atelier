//! The planner's commands, `new`, `set`, `drop` and `close`, and the refusal of `ready`,
//! what `start` needs of their planning, and plan reviews, driven in
//! scratch repositories.

mod common;

use common::*;
use std::fs;
use std::path::Path;
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};

const MISSION: &str = "demo-m1ss";

fn mission_path(id: &str) -> String {
    format!(".atelier/missions/{id}/mission.md")
}

fn write_mission(checkout: &Path, id: &str, status: &str) {
    let path = checkout.join(mission_path(id));
    fs::create_dir_all(path.parent().unwrap()).unwrap();
    fs::write(
        path,
        format!(
            "---\nschema: atelier.mission\nschema_version: 3\nid: {id}\ntitle: Greet\n\
             status: {status}\nlabels: []\nlead: null\nplanners:\n- p1\nready: null\n\
             created_at: 2026-11-10T09:00:00Z\n---\n\n## Outcome\n\nGreetings.\n"
        ),
    )
    .unwrap();
}

/// Puts the item `id` in the checkout into `mission`.
fn join_mission(checkout: &Path, id: &str, mission: &str) {
    let path = checkout.join(item_path(id));
    let text = fs::read_to_string(&path).unwrap();
    fs::write(
        &path,
        text.replace("mission: null", &format!("mission: {mission}")),
    )
    .unwrap();
}

/// Commits everything in `root`; on the fixture's branch the base moves to
/// it too, as a backlog branch's merge would move it.
fn commit_all(root: &Path, message: &str) {
    git(root, &["add", "-A"]);
    git(root, &["commit", "-qm", message]);
    if stands_in(root) {
        git(root, &["branch", "-f", "main", "HEAD"]);
    }
}

/// The last line of `output`, which must be a `Then:` line, without its
/// prefix.
fn then(output: &str) -> String {
    let last = output.lines().last().unwrap();
    last.strip_prefix("Then: ")
        .unwrap_or_else(|| panic!("{output}"))
        .to_string()
}

/// Runs `line` in a shell at `root`, as an agent pasting it would.
fn shell(root: &Path, line: &str) {
    let output = identity(Command::new("sh").current_dir(root).args(["-c", line]))
        .output()
        .unwrap();
    assert!(output.status.success(), "{line}: {output:?}");
}

/// The paths a planning command printed under `Wrote`, or under
/// `Committed` where it committed them.
fn wrote(output: &str) -> Vec<String> {
    output
        .lines()
        .skip_while(|line| !line.starts_with("Wrote") && !line.starts_with("Committed"))
        .skip(1)
        .map_while(|line| line.strip_prefix("  "))
        .map(str::to_string)
        .collect()
}

/// Whether the checkout's tracked files and index are as `HEAD` holds them.
fn head_and_index(root: &Path) -> (String, String) {
    (
        git(root, &["rev-parse", "HEAD"]),
        git(root, &["diff", "--cached", "--name-only"]),
    )
}

#[test]
fn new_writes_an_open_item_commits_nothing_and_says_how_to_commit() {
    let scratch = Scratch::new(&[]);
    let root = scratch.root();

    // A mission is made on its own branch, by `start --mission`.
    let refused = atelier(&root, "p1", &["new", "--mission", "Greet everyone"]);
    assert_eq!(refused.code, 1);
    assert_eq!(
        refused.stderr,
        "`atelier new --mission` refused; nothing written.\nA mission is made on a branch of its own, named for it, with: atelier start --mission \"Greet everyone\"\n"
    );
    let mission = atelier(&root, "p1", &["start", "--mission", "Greet everyone"]);
    assert_eq!(mission.code, 0, "{}", mission.stderr);
    let mission_id = mission
        .stdout
        .split_whitespace()
        .nth(3)
        .unwrap()
        .to_string();
    assert!(
        mission.stdout.starts_with(&format!(
            "Created proposed mission {mission_id} on branch {mission_id}, with empty sections to write and you as its planner. It is agreed once that branch merges.\n"
        )),
        "{}",
        mission.stdout
    );
    assert_eq!(git(&root, &["symbolic-ref", "--short", "HEAD"]), mission_id);
    // One commit on the base's tip, holding the mission alone.
    assert_eq!(
        git(&root, &["rev-parse", "HEAD^"]),
        git(&root, &["rev-parse", "main"])
    );
    assert_eq!(
        git(&root, &["show", "--name-only", "--format=%s", "HEAD"]),
        format!("Plan mission {mission_id}\n\n{}", mission_path(&mission_id))
    );
    let text = read(&root, &mission_path(&mission_id));
    assert_eq!(front(&text, "status"), "open");
    assert_eq!(front(&text, "planners"), "p1");
    assert_eq!(front(&text, "title"), "Greet everyone");
    assert!(text.ends_with(
        "---\n\n## Why\n\n## Outcome\n\n## Success criteria\n\n## Scope\n\n## Authority\n\n## Result\n"
    ));

    let before = head_and_index(&root);
    let item = atelier(&root, "p1", &["new", "Say hello", "--in", &mission_id]);
    assert_eq!(item.code, 0, "{}", item.stderr);
    let path = wrote(&item.stdout).pop().unwrap();
    let id = path
        .strip_prefix(".atelier/items/")
        .and_then(|rest| rest.strip_suffix("/item.md"))
        .unwrap()
        .to_string();
    // The config's slug and four characters.
    let suffix = id.strip_prefix("demo-").unwrap();
    assert_eq!(suffix.len(), 4);
    assert!(suffix
        .chars()
        .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit()));
    assert_ne!(id, mission_id);
    let text = read(&root, &path);
    assert_eq!(front(&text, "status"), "open");
    assert_eq!(front(&text, "mission"), mission_id);
    assert!(text.ends_with("---\n\n## Goal\n\n## Ready for review\n\n## Scope\n"));
    assert!(item.stdout.starts_with(&format!(
        "Created open item {id}, with empty Goal, Ready for review and Scope sections to write.\n"
    )));

    assert!(
        item.stdout.contains(
            "\nAfter committing, run `atelier status` to see what the plan needs next.\n"
        ),
        "{}",
        item.stdout
    );
    // Nothing is committed or staged; the Then line commits the file alone.
    assert_eq!(head_and_index(&root), before);
    assert_eq!(
        then(&item.stdout),
        format!("git add -- {path} && git commit -m \"Plan {id}\" -- {path}")
    );
    shell(&root, &then(&item.stdout));
    assert_eq!(
        git(&root, &["show", "--name-only", "--format=", "HEAD"]),
        path
    );
    assert_eq!(
        git(&root, &["show", "-s", "--format=%s", "HEAD"]),
        format!("Plan {id}")
    );
    assert_eq!(git(&root, &["status", "--porcelain", "-uall"]), "");
}

#[test]
fn new_in_a_mission_that_does_not_exist_is_refused_and_writes_nothing() {
    let scratch = Scratch::new(&[(ID, "open")]);
    let root = scratch.root();
    git(&root, &["switch", "-qc", "backlog/plan"]);
    // An item is no mission.
    for missing in ["demo-zzzz", ID] {
        let run = atelier(&root, "p1", &["new", "Say hello", "--in", missing]);
        assert_eq!(run.code, 1);
        assert_eq!(
            run.stderr,
            format!(
                "`atelier new` refused; nothing changed.\nNo mission {missing} is in this \
                 checkout. `atelier start --mission \"<title>\"` creates one, on its own branch.\n"
            )
        );
        assert_eq!(git(&root, &["status", "--porcelain", "-uall"]), "");
    }
}

#[test]
fn planning_commands_refuse_the_base_and_reserve_mission_changes_for_planning_branches() {
    let scratch = Scratch::new(&[(ID, "open"), ("demo-b2b2", "open")]);
    let root = scratch.root();
    let base = scratch.worktree("base");
    git(&base, &["switch", "-q", "main"]);
    let commands = [
        &["new", "Say hello"][..],
        &["set", ID, "--title", "Hi"],
        &["drop", ID, "--reason", "Not needed"],
        &["close", ID, "Not needed"],
        &["lead", "demo-zzzz"],
    ];
    for args in commands {
        let run = atelier(&base, "p1", args);
        assert_eq!(run.code, 1, "{args:?}");
        if args[0] == "new" {
            assert!(run.stderr.contains("atelier start --backlog"));
        } else {
            let command = args
                .iter()
                .map(|arg| atelier_core::say::quoted(arg))
                .collect::<Vec<_>>()
                .join(" ");
            assert!(
                run.stderr.contains(&format!("`atelier publish {command}`")),
                "{}",
                run.stderr
            );
        }
        assert_eq!(git(&base, &["status", "--porcelain", "-uall"]), "");
    }
    // On an item's branch, a change that is not the item's is refused,
    // except for filing, updating, dropping or closing an item.
    assert_eq!(atelier(&root, "t1", &["start", "demo-b2b2"]).code, 0);
    for args in commands
        .iter()
        .filter(|args| !matches!(args[0], "new" | "set" | "drop" | "close"))
    {
        let run = atelier(&root, "p1", args);
        assert_eq!(run.code, 1, "{args:?}");
        assert!(
            run.stderr.starts_with(&format!(
                "`atelier {}` refused; nothing written.\nThis checkout is on demo-b2b2, the branch of item demo-b2b2, and this change is not demo-b2b2's",
                args[0]
            )),
            "{}",
            run.stderr
        );
        assert!(run.stderr.ends_with(SKIP), "{}", run.stderr);
        assert_eq!(git(&root, &["status", "--porcelain", "-uall"]), "");
    }
}

/// An item body with a fence, trailing spaces and no final newline, which
/// exercises normalization when rewriting its front matter.
const BODY: &str =
    "\n## Goal\n\nGreet.  \n\n```yaml\nstatus: done\n---\n```\n\n## Done when\n\n- [ ] It greets.";

#[test]
fn set_changes_each_named_field_and_preserves_the_normalized_body() {
    let scratch = Scratch::new(&[("demo-b10c", "open"), (ID, "open")]);
    let root = scratch.root();
    write_mission(&root, MISSION, "draft");
    let path = root.join(item_path(ID));
    let text = fs::read_to_string(&path).unwrap();
    let (front_matter, _) = text.split_at(text.find("---\n\n## Goal").unwrap() + 4);
    fs::write(&path, format!("{front_matter}{BODY}")).unwrap();
    commit_all(&root, "Plan");
    git(&root, &["switch", "-qc", "backlog/plan"]);
    let before = head_and_index(&root);

    let run = atelier(
        &root,
        "p1",
        &[
            "set",
            ID,
            "--title",
            "Say hello: twice",
            "--priority",
            "low",
            "--labels",
            "cli, greeting",
            "--mission",
            MISSION,
            "--blocked-by",
            "demo-b10c",
            "--caused-by",
            "0123abc",
        ],
    );
    assert_eq!(run.code, 0, "{}", run.stderr);
    let text = fs::read_to_string(&path).unwrap();
    let normalized = BODY.replace("Greet.  \n", "Greet.\n") + "\n";
    assert!(text.ends_with(&format!("\n---\n{normalized}")), "{text}");
    for (key, value) in [
        ("title", "'Say hello: twice'"),
        ("priority", "low"),
        ("labels", "cli greeting"),
        ("mission", MISSION),
        ("blocked_by", "demo-b10c"),
        ("caused_by", "0123abc"),
        ("status", "open"),
    ] {
        assert_eq!(front(&text, key), value, "{key}");
    }
    assert_eq!(wrote(&run.stdout), [item_path(ID)]);
    assert_eq!(
        printed_git(&run.stdout),
        format!(
            "git add -- {p} && git commit -m \"Set fields of {ID}\" -- {p}",
            p = item_path(ID)
        )
    );
    assert_eq!(head_and_index(&root), before);

    // An empty value clears; a field not named stays.
    let run = atelier(
        &root,
        "p1",
        &[
            "set",
            ID,
            "--labels",
            "",
            "--mission",
            "",
            "--caused-by",
            "",
            "--blocked-by",
            "",
        ],
    );
    assert_eq!(run.code, 0, "{}", run.stderr);
    let text = fs::read_to_string(&path).unwrap();
    for (key, value) in [
        ("labels", "[]"),
        ("mission", "null"),
        ("caused_by", "null"),
        ("blocked_by", "[]"),
        ("priority", "low"),
    ] {
        assert_eq!(front(&text, key), value, "{key}");
    }
    assert!(text.ends_with(&format!("\n---\n{normalized}")));

    // A mission's title and labels; its body is kept too.
    let mission = root.join(mission_path(MISSION));
    let body = fs::read_to_string(&mission).unwrap();
    let body = body.split_once("\n---\n").unwrap().1.to_string();
    let run = atelier(
        &root,
        "p1",
        &["set", MISSION, "--title", "Greet all", "--labels", "x"],
    );
    assert_eq!(run.code, 0, "{}", run.stderr);
    let text = fs::read_to_string(&mission).unwrap();
    assert_eq!(front(&text, "title"), "Greet all");
    assert_eq!(front(&text, "labels"), "x");
    assert!(text.ends_with(&format!("\n---\n{body}")));
}

#[test]
fn set_is_refused_with_nothing_written_for_a_field_or_record_it_cannot_change() {
    let scratch = Scratch::new(&[
        (ID, "open"),
        ("demo-d0ne", "done"),
        ("demo-dr0p", "dropped"),
    ]);
    let root = scratch.root();
    write_mission(&root, MISSION, "draft");
    write_mission(&root, "demo-m2ss", "done");
    commit_all(&root, "Plan");
    git(&root, &["switch", "-qc", "backlog/plan"]);
    let refusals: [(&[&str], &str); 9] = [
        (
            &["set", MISSION, "--priority", "low", "--title", "T"],
            "demo-m1ss is a mission, and --priority only an item has. A mission's fields are --title and --labels.\n",
        ),
        (
            &["set", ID, "--blocked-by", "demo-b10c,demo-d0ne"],
            "  .atelier/items/demo-ab12/item.md: blocked_by: `demo-b10c` names no item\n",
        ),
        (
            &["set", ID, "--mission", "demo-zzzz"],
            "  .atelier/items/demo-ab12/item.md: mission: `demo-zzzz` names no mission\n",
        ),
        (
            &["set", ID, "--mission", "demo-d0ne"],
            "  .atelier/items/demo-ab12/item.md: mission: `demo-d0ne` names no mission\n",
        ),
        (
            &["set", ID, "--caused-by", "abc12"],
            "  .atelier/items/demo-ab12/item.md: caused_by: `abc12` is neither an item ID nor a commit hash\n",
        ),
        (
            &["set", ID, "--caused-by", "not a hash"],
            "caused_by: `not a hash` is neither an item ID nor a commit hash\n",
        ),
        (
            &["set", "demo-d0ne", "--title", "T"],
            "demo-d0ne is done, and its record no longer changes.\n",
        ),
        (
            &["set", "demo-dr0p", "--title", "T"],
            "demo-dr0p is dropped, and its record no longer changes.\n",
        ),
        (
            &["set", "demo-m2ss", "--labels", "x"],
            "demo-m2ss is done, and its record no longer changes.\n",
        ),
    ];
    for (args, says) in refusals {
        let run = atelier(&root, "p1", args);
        assert_eq!(run.code, 1, "{args:?}: {}", run.stdout);
        // A flag a mission lacks is no rule; the rest end offering the skip.
        let end = if says.contains("only an item has") {
            says
        } else {
            SKIP
        };
        assert!(
            run.stderr.starts_with("`atelier set")
                && run.stderr.contains(says)
                && run.stderr.ends_with(end),
            "{args:?}: {}",
            run.stderr
        );
        assert_eq!(
            git(&root, &["status", "--porcelain", "-uall"]),
            "",
            "{args:?}"
        );
    }
}

#[test]
fn an_item_is_open_when_filed_and_starts_once_its_branch_merges_with_no_readying() {
    let scratch = Scratch::new(&[]);
    let root = scratch.root();
    assert_eq!(
        atelier(&root, "p1", &["start", "--backlog", "file"]).code,
        0
    );
    let filed = atelier(&root, "p1", &["new", "Say hello"]);
    assert_eq!(filed.code, 0, "{}", filed.stderr);
    assert!(!filed.stdout.contains("ready"), "{}", filed.stdout);
    let path = wrote(&filed.stdout).pop().unwrap();
    let id = path.split('/').nth(2).unwrap().to_string();
    assert_eq!(front(&read(&root, &path), "status"), "open");
    shell(&root, printed_git(&filed.stdout));

    // On a branch that has not merged it is proposed, and nobody starts it.
    let refused = atelier(&root, "t1", &["start", &id]);
    assert_eq!(refused.code, 1);
    assert!(
        refused.stderr.starts_with(&format!(
            "No item {id} is on the base branch main or on a branch named {id}. Nothing changed.\n"
        )),
        "{}",
        refused.stderr
    );
    let listed = atelier(&root, "t1", &["list", "--proposed"]).stdout;
    assert!(
        listed.contains(&format!(
            "{id} (open, medium, on backlog/file): Say hello\n"
        )),
        "{listed}"
    );

    assert_eq!(atelier(&root, "p1", &["submit"]).code, 0);
    let merged = atelier(&root, "p1", &["merge"]);
    assert_eq!(merged.code, 0, "{}", merged.stderr);
    off_base(&root);
    let shown = atelier(&root, "t1", &["show", &id]).stdout;
    assert!(shown.contains("\nStatus: open, can start now\n"), "{shown}");
    assert!(!shown.contains("ready"), "{shown}");

    // Started with nothing between, and the log holds no go-ahead.
    let started = atelier(&root, "t1", &["start", &id]);
    assert_eq!(started.code, 0, "{}", started.stderr);
    let log = atelier(&root, "t1", &["log", &id]).stdout;
    assert_eq!(log.lines().count(), 1, "{log}");
    assert!(
        log.ends_with(&format!(" {id} start t1 open -> building\n")),
        "{log}"
    );
}

#[test]
fn ready_is_refused_for_an_item_as_for_a_mission_and_no_help_or_status_names_it() {
    let scratch = Scratch::new(&[(ID, "open")]);
    let root = scratch.root();
    write_mission(&root, MISSION, "open");
    commit_all(&root, "Plan");
    for args in [
        &["ready", ID][..],
        &["ready", MISSION],
        &["ready", ID, "--by", "s"],
        &["ready"],
        &["ready", "--help"],
    ] {
        let run = atelier(&root, "p1", args);
        assert_eq!(run.code, 1, "{args:?}: {}", run.stdout);
        assert_eq!(
            run.stderr,
            "`atelier ready` refused; nothing changed.\nItems need no go-ahead, and nor does a \
             mission: `atelier start <id>` takes any open item that is on the base and whose \
             blockers are done, and a mission is agreed when its plan merges.\n",
            "{args:?}"
        );
    }
    assert_eq!(git(&root, &["status", "--porcelain", "-uall"]), "");

    let help = atelier(&root, "p1", &["--help"]).stdout;
    let commands = help
        .lines()
        .filter_map(|line| line.strip_prefix("  ")?.split_whitespace().next());
    for command in commands.filter(|word| word.chars().all(|c| c.is_ascii_lowercase())) {
        assert_ne!(command, "ready", "{help}");
        let shown = atelier(&root, "p1", &[command, "--help"]).stdout;
        assert!(!shown.contains("atelier ready"), "{shown}");
        assert!(!shown.contains("--ready"), "{shown}");
        assert!(!shown.contains("draft"), "{shown}");
    }
    let status = atelier(&root, "p1", &["status"]).stdout;
    assert!(!status.contains("ready"), "{status}");
}

#[test]
fn help_describes_branch_claims_and_optional_plan_review_rounds() {
    let scratch = Scratch::new(&[]);
    let root = scratch.root();
    for args in [&["--help"][..], &["submit", "--help"], &["start", "--help"]] {
        let run = atelier(&root, "p1", args);
        assert_eq!(run.code, 0, "{}", run.stderr);
        let help = &run.stdout;
        if !args.contains(&"start") {
            assert!(
                help.contains("Only the first review round is required for a new plan. An amendment to an agreed plan needs one independent verdict"),
                "{help}"
            );
            assert!(!help.contains("split"), "{help}");
        }
        if !args.contains(&"submit") {
            assert!(
                help.contains("Start an item on its own branch, take one over, or create a mission or backlog branch"),
                "{help}"
            );
            assert!(!help.contains("only command that makes a branch"), "{help}");
        }
    }
}

#[test]
fn an_old_records_status_is_respelled_only_by_a_command_that_changes_it() {
    let scratch = Scratch::new(&[(ID, "draft"), ("demo-r3dy", "ready")]);
    let root = scratch.root();
    let ready = item_path("demo-r3dy");
    let readied = read(&root, &ready).replace(
        "ready: null",
        "ready:\n  by: ada\n  at: 2026-11-10T09:00:00Z",
    );
    fs::write(root.join(&ready), readied).unwrap();
    commit_all(&root, "As written before items were open");

    git(&root, &["switch", "-qc", "backlog/plan"]);
    for id in [ID, "demo-r3dy"] {
        let before = read(&root, &item_path(id));
        // A `set` to what it says already changes nothing.
        let run = atelier(&root, "p1", &["set", id, "--priority", "high"]);
        assert_eq!(run.code, 0, "{}", run.stderr);
        assert_eq!(read(&root, &item_path(id)), before);
        let shown = atelier(&root, "p1", &["show", id]).stdout;
        assert!(shown.contains("\nStatus: open, can start now\n"), "{shown}");
        assert_eq!(
            shown.contains("\nMade ready by ada at 2026-11-10 09:00:00 +00:00\n"),
            id != ID,
            "{shown}"
        );
        assert!(!shown.contains("Not made ready"), "{shown}");
    }
    let run = atelier(&root, "p1", &["set", "demo-r3dy", "--priority", "low"]);
    assert_eq!(run.code, 0, "{}", run.stderr);
    let text = read(&root, &ready);
    assert_eq!(front(&text, "status"), "open");
    assert!(text.contains("ready:\n  by: ada\n"), "{text}");
}

/// A remote `origin`, a bare repository holding the base, which the
/// config names as the forge's remote.
fn with_remote(scratch: &Scratch) -> std::path::PathBuf {
    let root = scratch.root();
    append(
        &root,
        ".atelier/config.toml",
        "\n[forge]\nprovider = \"github\"\nremote = \"origin\"\n",
    );
    on_base(&root, "Configure");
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
    git(
        &root,
        &["remote", "add", "origin", remote.to_str().unwrap()],
    );
    git(&root, &["push", "-q", "origin", "main"]);
    git(&root, &["fetch", "-q", "origin"]);
    remote
}

#[test]
fn status_names_each_record_change_not_committed_and_each_commit_not_pushed() {
    let scratch = Scratch::new(&[(ID, "open")]);
    let root = scratch.root();
    let remote = with_remote(&scratch);
    let run = atelier(&root, "p1", &["start", "--backlog", "plan"]);
    assert_eq!(run.code, 0, "{}", run.stderr);
    assert_eq!(
        git(&root, &["symbolic-ref", "--short", "HEAD"]),
        "backlog/plan"
    );
    // The branch is on the remote already: `start` pushed it.
    assert_eq!(
        git(&remote, &["rev-parse", "backlog/plan"]),
        git(&root, &["rev-parse", "main"])
    );
    let set = atelier(&root, "p1", &["set", ID, "--priority", "low"]);
    assert_eq!(set.code, 0, "{}", set.stderr);
    let new = atelier(&root, "p1", &["new", "Say goodbye"]);
    let added = wrote(&new.stdout).pop().unwrap();
    // Not a record: a change outside them.
    fs::write(root.join("notes.txt"), "x").unwrap();

    let status = atelier(&root, "p1", &["status"]).stdout;
    let mut paths = [added.clone(), item_path(ID)];
    paths.sort();
    let paths = paths.join(" ");
    assert!(
        status.contains(&format!(
            "Record changes not committed, which count only once committed and merged:\n  {}\n  {}\nCommit them with: git add -- {paths} && git commit -m \"<what they change>\" -- {paths}\n",
            paths.split(' ').next().unwrap(),
            paths.split(' ').nth(1).unwrap(),
        )),
        "{status}"
    );
    assert!(!status.contains("not pushed"), "{status}");
    assert!(
        status.starts_with(&format!(
            "{NO_HOOKS}You are thread p1, on branch backlog/plan, a backlog branch for record changes.\n"
        )),
        "{status}"
    );

    shell(
        &root,
        &format!("git add -- {paths} && git commit -qm Plan -- {paths}"),
    );
    git(&root, &["commit", "-q", "--allow-empty", "-m", "Note it"]);
    let (first, second) = (
        git(&root, &["rev-parse", "--short", "HEAD^"]),
        git(&root, &["rev-parse", "--short", "HEAD"]),
    );
    let status = atelier(&root, "p1", &["status"]).stdout;
    assert!(!status.contains("not committed"), "{status}");
    assert!(
        status.contains(&format!(
            "2 commits of backlog/plan not pushed to origin:\n  {first} Plan\n  {second} Note it\nPush with: git push origin backlog/plan\n"
        )),
        "{status}"
    );
    // A change to the config is a record change too.
    append(&root, ".atelier/config.toml", "# note\n");
    let status = atelier(&root, "p1", &["status"]).stdout;
    assert!(
        status.contains("Record changes not committed, which count only once committed and merged:\n  .atelier/config.toml\n"),
        "{status}"
    );
    git(&root, &["checkout", "-q", "--", ".atelier/config.toml"]);
    git(&root, &["push", "-q", "origin", "backlog/plan"]);
    let status = atelier(&root, "p1", &["status"]).stdout;
    assert!(!status.contains("not pushed"), "{status}");
}

#[test]
fn a_mission_stored_as_draft_is_proposed_so_it_cannot_be_led_and_its_items_cannot_start() {
    // An old `draft` on the base is proposed: nobody starts its items.
    let scratch = Scratch::new(&[(ID, "open")]);
    let root = scratch.root();
    write_mission(&root, MISSION, "draft");
    join_mission(&root, ID, MISSION);
    commit_all(&root, "Plan");

    let run = atelier(&root, "t1", &["start", ID]);
    assert_eq!(run.code, 1);
    assert_eq!(
        run.stderr,
        format!(
            "`atelier start {ID}` refused; nothing changed.\nTo start it:\n  [ ] Mission \
             {MISSION} is agreed (its record on the base is an old `draft`, which is proposed: \
             its plan merges once it has two round-1 verdicts and its fix-now findings have answers)\nThen: atelier start {ID}\n{SKIP}"
        )
    );
    assert!(!branch_exists(&root, ID));
    // `status` counts it as an item that cannot start, for the same reason.
    let status = atelier(&root, "t1", &["status"]).stdout;
    assert!(
        status.ends_with(
            "1 open item cannot start yet: 1 is in a mission that is dropped or not agreed. \
             See it with: atelier list\nNo open item can start now.\n"
        ),
        "{status}"
    );
    // It shows as proposed, and nobody leads it.
    let shown = atelier(&root, "t1", &["show", MISSION]).stdout;
    assert!(shown.contains("\nStatus: proposed\n"), "{shown}");
    git(&root, &["switch", "-q", "-c", "backlog/go", "main"]);
    let lead = atelier(&root, "l1", &["lead", MISSION]);
    assert_eq!(lead.code, 1);
    assert!(lead.stderr.ends_with(SKIP), "{}", lead.stderr);
    assert_eq!(git(&root, &["status", "--porcelain"]), "");
    off_base(&root);

    // Open on the base, as once its plan merged, its items start; the old
    // `ready` reads as open.
    for status in ["open", "ready"] {
        write_mission(&root, MISSION, status);
        commit_all(&root, "Agree");
        let run = atelier(&root, "t1", &["start", ID]);
        assert_eq!(run.code, 0, "{status}: {}", run.stderr);
        off_base(&root);
        git(&root, &["branch", "-qD", ID]);
    }
}

#[test]
fn status_names_the_ten_most_urgent_that_can_start_and_a_leads_own_items_whole() {
    let scratch = Scratch::new(&[]);
    let root = scratch.root();
    write_mission(&root, MISSION, "open");
    let ids: Vec<String> = (0..10).map(|n| format!("demo-i{n:03}")).collect();
    for id in &ids {
        write_item(&root, id, "open", &[], &[], "");
        join_mission(&root, id, MISSION);
    }
    commit_all(&root, "Plan ten");
    // Ten can start: all are named, and no line counts more.
    let status = atelier(&root, "t1", &["status"]).stdout;
    assert_eq!(status.matches(" (high): Say hello").count(), 10, "{status}");
    assert!(!status.contains(" more: "), "{status}");

    // Two more, the first by priority though not by ID.
    for id in ["demo-z998", "demo-z999"] {
        write_item(&root, id, "open", &[], &[], "");
        join_mission(&root, id, MISSION);
    }
    let path = root.join(item_path("demo-z999"));
    let urgent = fs::read_to_string(&path)
        .unwrap()
        .replace("priority: high", "priority: critical");
    fs::write(&path, urgent).unwrap();
    commit_all(&root, "Plan two more");
    let mut listed = "Can start now:\n  demo-z999 (critical): Say hello\n".to_string();
    for id in &ids[..9] {
        listed += &format!("  {id} (high): Say hello\n");
    }
    listed += "  and 2 more: atelier list --startable\n";
    let status = atelier(&root, "t1", &["status"]).stdout;
    assert!(status.contains(&listed), "{status}");
    // The flag it names lists them all.
    let all = atelier(&root, "t1", &["list", "--startable"]).stdout;
    assert_eq!(all.matches("can start now").count(), 12, "{all}");

    // The lead of their mission still sees each of them, in its handoff
    // and in its mission, and the backlog does not repeat them.
    assert_eq!(planned(&root, "lead1", &["lead", MISSION]).code, 0);
    let status = atelier(&root, "lead1", &["status"]).stdout;
    let (waits, led) = status.split_once("Holder, blockers").unwrap();
    assert_eq!(
        waits.matches("  Run atelier start ").count(),
        12,
        "{status}"
    );
    assert_eq!(
        led.matches(", can start now): Say hello").count(),
        12,
        "{status}"
    );
    assert!(!status.contains("Can start now:"), "{status}");
}

#[test]
fn status_on_the_base_lists_only_what_can_start_and_counts_the_rest_by_cause() {
    let scratch = Scratch::new(&[("demo-a1aa", "open"), ("demo-c3cc", "dropped")]);
    let root = scratch.root();
    write_item(&root, "demo-b2bb", "open", &[], &["demo-c3cc"], "");
    write_item(&root, "demo-d4dd", "open", &[], &[], "");
    write_mission(&root, MISSION, "draft");
    join_mission(&root, "demo-d4dd", MISSION);
    commit_all(&root, "Plan");

    let others = "2 other open items cannot start yet: 1 waits on a blocker that is not done, \
                  1 is in a mission that is dropped or not agreed. See them with: atelier list\n";
    assert_eq!(
        atelier(&root, "t1", &["status"]).stdout,
        format!(
            "{NO_HOOKS}You are thread t1, on branch {SCRATCH}, which is no item's.\nCan start now:\n  \
             demo-a1aa (high): Say hello\n{others}{MAY_START}"
        )
    );
    for id in ["demo-b2bb", "demo-d4dd"] {
        assert_eq!(atelier(&root, "t1", &["start", id]).code, 1);
    }

    // Once t1 holds the one that could, nothing can start: a thread
    // holding nothing is told so and offered no start, and t1 is sent to
    // the checkout its item is in before it is shown the backlog.
    assert_eq!(atelier(&root, "t1", &["start", "demo-a1aa"]).code, 0);
    let base = scratch.worktree("base");
    git(&base, &["switch", "-q", "main"]);
    let count = "2 open items cannot start yet: 1 waits on a blocker that is not done, \
                 1 is in a mission that is dropped or not agreed. See them with: atelier list\n";
    assert_eq!(
        atelier(&base, "t2", &["status"]).stdout,
        format!(
            "{NO_HOOKS}You are thread t2, on the base branch main.\n{count}Held by other \
             threads:\n  demo-a1aa (building, held by t1): Say hello\nNo open item can start now.\n"
        )
    );
    assert_eq!(
        atelier(&base, "t1", &["status"]).stdout,
        format!(
            "{NO_HOOKS}You are thread t1, on the base branch main.\nYou hold:\n  demo-a1aa \
             (building): Say hello\ndemo-a1aa's branch is checked out in {0}; work there.\n\
             Then: cd {0}\nThe backlog, which waits on nobody in particular:\n{count}",
            git(&root, &["rev-parse", "--show-toplevel"])
        )
    );
}

/// The ID `start --new` made, from what it printed.
fn started_id(stdout: &str) -> String {
    let rest = stdout.strip_prefix("Created ").unwrap();
    rest.split(' ').next().unwrap().to_string()
}

#[test]
fn start_new_creates_an_item_building_on_its_own_branch_in_one_commit() {
    let scratch = Scratch::new(&[]);
    let root = scratch.root();
    let base = git(&root, &["rev-parse", "main"]);

    let run = atelier(&root, "t1", &["start", "--new", "Fix the greeting"]);
    assert_eq!(run.code, 0, "{}", run.stderr);
    let id = started_id(&run.stdout);
    assert!(
        id.starts_with("demo-") && id.len() == "demo-".len() + 4,
        "{id}"
    );

    // One commit on the base's tip, holding the item alone, on its branch.
    assert_eq!(git(&root, &["rev-parse", &format!("{id}^")]), base);
    assert_eq!(git(&root, &["rev-parse", "main"]), base);
    assert_eq!(
        git(&root, &["diff", "--name-only", "main", &id]),
        item_path(&id)
    );
    assert_eq!(git(&root, &["symbolic-ref", "--short", "HEAD"]), id);
    assert_eq!(git(&root, &["status", "--porcelain"]), "");
    let text = git(&root, &["show", &format!("{id}:{}", item_path(&id))]);
    assert_eq!(front(&text, "status"), "building");
    assert_eq!(front(&text, "implementers"), "t1");
    assert_eq!(front(&text, "title"), "Fix the greeting");
    assert_eq!(front(&text, "ready"), "null");

    // `status` tells the implementer to define it first, which is no
    // condition of `submit`.
    let path = item_path(&id);
    let write_first = format!(
        "Status: building\nWrite its Goal and its Ready for review lines in {path} first: they say \
         what the change must do, and the reviewer judges it against them.\nTo submit it for \
         review:\n  [ ] Report: written under `## Report`\n"
    );
    let status = atelier(&root, "t1", &["status"]).stdout;
    assert!(status.contains(&write_first), "{status}");
    assert!(run.stdout.contains(&write_first), "{}", run.stdout);
    append(&root, &path, "\n## Report\n\nNothing yet.\n");
    let submitted = atelier(&root, "t1", &["submit"]);
    assert_eq!(submitted.code, 0, "{}", submitted.stderr);

    // With its Goal written and its Ready for review in prose, as many records
    // converted from the old layout are, the line asks only for the
    // lines, in the form they take.
    let scratch = Scratch::new(&[]);
    let root = scratch.root();
    let id = started_id(&atelier(&root, "t1", &["start", "--new", "Fix it"]).stdout);
    let path = item_path(&id);
    let text = read(&root, &path).replace("## Goal\n", "## Goal\n\nFix it.\n");
    fs::write(
        root.join(&path),
        text.replace(
            "## Ready for review\n",
            "## Ready for review\n\nIt is fixed.\n",
        ),
    )
    .unwrap();
    let status = atelier(&root, "t1", &["status"]).stdout;
    assert!(
        status.contains(&format!(
            "Status: building\nWrite its Ready for review lines in {path} first, each as `- [ ] <result>`: \
             they say what the change must do, and the reviewer judges it against them.\n"
        )),
        "{status}"
    );

    // Once a Ready for review line is written, the line goes.
    let text = read(&root, &path).replace("It is fixed.\n", "- [ ] Fixed.\n");
    fs::write(root.join(&path), text).unwrap();
    let status = atelier(&root, "t1", &["status"]).stdout;
    assert!(!status.contains("Write its"), "{status}");
}

#[test]
fn a_start_new_stopped_before_its_branch_leaves_no_branch_and_no_item() {
    let scratch = Scratch::new(&[]);
    let root = scratch.root();
    let release = scratch.dir.path().join("release");
    let mut child = atelier_command(&root, "t1", &["start", "--new", "Fix it"])
        .env("ATELIER_TEST_HOLD_BEFORE_BRANCH", &release)
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .unwrap();
    let since = Instant::now();
    while !release.with_extension("held").exists() {
        assert!(
            since.elapsed() < Duration::from_secs(30),
            "start never held"
        );
        std::thread::sleep(Duration::from_millis(20));
    }
    child.kill().unwrap();
    child.wait().unwrap();

    let branches = git(
        &root,
        &["for-each-ref", "--format=%(refname:short)", "refs/heads/"],
    );
    assert_eq!(branches, format!("main\n{SCRATCH}"));
    assert_eq!(git(&root, &["rev-parse", "--abbrev-ref", "HEAD"]), SCRATCH);
    assert_eq!(git(&root, &["status", "--porcelain", "-uall"]), "");
    let status = atelier(&root, "t1", &["status"]).stdout;
    assert_eq!(
        status,
        format!("{NO_HOOKS}You are thread t1, on branch {SCRATCH}, which is no item's.\nNothing is open to start.\n")
    );
}

#[test]
fn the_printed_commit_works_from_a_subdirectory_and_with_paths_a_shell_would_split() {
    // From a subdirectory, the Then line names the checkout's root.
    let scratch = Scratch::new(&[]);
    let root = scratch.root();
    git(&root, &["switch", "-qc", "backlog/plan"]);
    let sub = root.join("src");
    fs::create_dir_all(&sub).unwrap();
    let new = atelier(&sub, "p1", &["new", "Say hello"]);
    assert_eq!(new.code, 0, "{}", new.stderr);
    let line = printed_git(&new.stdout);
    assert!(
        line.starts_with(&format!("git -C {} add -- ", root.display())),
        "{line}"
    );
    shell(&sub, line);
    assert_eq!(git(&root, &["status", "--porcelain", "-uall"]), "");

    // A backlog branch checked out at a path with a space, with an
    // uncommitted mission document whose name has a space and a quote;
    // `status` is run from a directory under it.
    let scratch = Scratch::new(&[(ID, "open")]);
    let root = scratch.root();
    let base = scratch.dir.path().join("base copy");
    git(
        &root,
        &[
            "worktree",
            "add",
            "-q",
            "-b",
            "backlog/plan",
            base.to_str().unwrap(),
            "main",
        ],
    );
    write_mission(&base, MISSION, "open");
    join_mission(&base, ID, MISSION);
    commit_all(&base, "Plan");
    let run = atelier(&base, "p1", &["set", ID, "--priority", "low"]);
    assert_eq!(run.code, 0, "{}", run.stderr);
    shell(&base, printed_git(&run.stdout));
    let document = format!(".atelier/missions/{MISSION}/design notes 'v2'.md");
    fs::write(base.join(&document), "# Design\n").unwrap();
    let under = base.join("src");
    fs::create_dir_all(&under).unwrap();

    let status = atelier(&under, "p1", &["status"]).stdout;
    let line = status
        .lines()
        .find_map(|l| l.strip_prefix("Commit them with: "))
        .unwrap();
    assert!(
        line.contains("'.atelier/missions/demo-m1ss/design notes '\\''v2'\\''.md'"),
        "{line}"
    );
    assert!(
        line.starts_with(&format!("git -C '{}' add -- ", base.display())),
        "{line}"
    );
    shell(&under, line);
    assert_eq!(git(&base, &["status", "--porcelain", "-uall"]), "");
    assert!(
        git(&base, &["show", "--name-only", "--format=", "HEAD"]).contains("design notes 'v2'.md")
    );
}

/// The ID of the record a planning command created.
fn created(run: &Run) -> String {
    assert_eq!(run.code, 0, "{}", run.stderr);
    let path = wrote(&run.stdout).pop().unwrap();
    path.split('/').nth(2).unwrap().to_string()
}

/// Runs a planning command as `p1`, and commits what it wrote with the
/// line it printed; on the fixture's branch it runs on a backlog branch
/// there, and the base and the fixture's branch move to that commit, as
/// that branch's merge would move them.
fn plan(root: &Path, args: &[&str]) -> Run {
    let stand_in = git(root, &["branch", "--show-current"]) == SCRATCH;
    if stand_in {
        git(root, &["switch", "-qC", "backlog/stand-in"]);
    }
    let run = atelier(root, "p1", args);
    assert_eq!(run.code, 0, "{args:?}: {}", run.stderr);
    shell(root, printed_git(&run.stdout));
    if stand_in {
        git(root, &["branch", "-f", "main", "HEAD"]);
        git(root, &["switch", "-qC", SCRATCH]);
        git(root, &["branch", "-qD", "backlog/stand-in"]);
    } else if stands_in(root) {
        git(root, &["branch", "-f", "main", "HEAD"]);
    }
    run
}

/// A review file of finding `title`, recommended fix now.
fn finding(title: &str) -> String {
    format!("\n## Finding 1: {title}\nRecommendation: fix now\nIt is wrong.\n")
}

/// The review files under `dir` in the checkout, by name.
fn files_in(root: &Path, dir: &str) -> Vec<String> {
    let Ok(listing) = fs::read_dir(root.join(dir)) else {
        return Vec::new();
    };
    let mut names: Vec<String> = listing
        .map(|entry| {
            format!(
                "{dir}/{}",
                entry.unwrap().file_name().into_string().unwrap()
            )
        })
        .collect();
    names.sort();
    names
}

fn plan_reviews(mission: &str) -> String {
    format!(".atelier/missions/{mission}/reviews")
}

fn tip(root: &Path, rev: &str) -> String {
    git(root, &["rev-parse", rev])
}

#[test]
fn drop_puts_its_reason_first_in_the_report_and_needs_a_reason_and_a_record_not_done() {
    let scratch = Scratch::new(&[(ID, "open"), ("demo-d0ne", "done")]);
    let root = scratch.root();
    // The item has a Report with text and Responses to a finding of its review.
    let report = "It half works.\n\n### Responses\n\n- 1-aaaa.1: fixed in abc1234\n";
    write_item(&root, ID, "open", &[], &[], report);
    let review = format!(
        "---\nschema: atelier.review\nschema_version: 3\nround: 1\ncommit: abc1234\n\
         reviewers:\n- r1\nmodel: null\nverdict: changes\ncreated_at: 2026-11-10T09:00:00Z\n---\n\
         ## Summary\ns\n{}",
        finding("Wrong")
    );
    fs::create_dir_all(root.join(".atelier/items").join(ID).join("reviews")).unwrap();
    fs::write(
        root.join(format!(".atelier/items/{ID}/reviews/1-aaaa.md")),
        review,
    )
    .unwrap();
    commit_all(&root, "Plan");
    let before = read(&root, &item_path(ID));

    for reason in [None, Some("  "), Some("one\ntwo")] {
        let mut args = vec!["drop", ID];
        args.extend(reason.iter().flat_map(|r| ["--reason", r]));
        let run = atelier(&root, "p1", &args);
        assert_eq!(run.code, 1, "{reason:?}");
        assert_eq!(
            run.stderr,
            format!(
                "`atelier drop` needs a reason, on one line. Nothing changed.\nThen: atelier drop \
                 {ID} --reason \"<why it will not be done>\"\n"
            )
        );
        assert_eq!(read(&root, &item_path(ID)), before);
    }

    let run = plan(&root, &["drop", ID, "--reason", "The site greets instead"]);
    assert!(
        run.stdout.starts_with(&format!(
            "Dropped item {ID}: The site greets instead\nTo publish this change separately, run `atelier publish drop {ID} --reason 'The site greets instead'`.\nWrote, and did not commit:\n"
        )),
        "{}",
        run.stdout
    );
    let text = read(&root, &item_path(ID));
    assert_eq!(front(&text, "status"), "dropped");
    // Saved only once it validated against the review its Responses name.
    assert!(text.ends_with(
        "## Report\n\nDropped: The site greets instead\n\nIt half works.\n\n### Responses\n\n\
         - 1-aaaa.1: fixed in abc1234\n"
    ));
    assert_eq!(
        git(&root, &["show", "--name-only", "--format=", "HEAD"]),
        item_path(ID)
    );

    // Dropped or done, it is refused, and nothing is written.
    git(&root, &["switch", "-qc", "backlog/again"]);
    for (id, status) in [(ID, "dropped"), ("demo-d0ne", "done")] {
        let before = read(&root, &item_path(id));
        let run = planned(&root, "p1", &["drop", id, "--reason", "again"]);
        assert_eq!(run.code, 1);
        assert!(
            run.stderr.starts_with(&format!(
                "{id} is {status}, and `atelier drop` runs on an item that is open, \
                 building, in review, changes requested, approved. Nothing changed.\n"
            )),
            "{}",
            run.stderr
        );
        assert_eq!(read(&root, &item_path(id)), before);
    }
}

#[test]
fn a_dropped_mission_changes_no_item_and_start_on_one_says_it_was_dropped() {
    const STARTED: &str = "demo-st4r";
    let scratch = Scratch::new(&[(ID, "open"), (STARTED, "open")]);
    let root = scratch.root();
    write_mission(&root, MISSION, "ready");
    join_mission(&root, ID, MISSION);
    join_mission(&root, STARTED, MISSION);
    commit_all(&root, "Plan");
    let item = read(&root, &item_path(ID));
    // One of its items is started before the mission is dropped.
    let work = scratch.worktree("work");
    assert_eq!(atelier(&work, "t1", &["start", STARTED]).code, 0);
    let branch = tip(&root, STARTED);

    let run = plan(
        &root,
        &["drop", MISSION, "--reason", "No time this quarter"],
    );
    assert_eq!(wrote(&run.stdout), [mission_path(MISSION)]);
    let text = read(&root, &mission_path(MISSION));
    assert_eq!(front(&text, "status"), "dropped");
    // It had no Result section, so one is added, holding the reason.
    assert!(
        text.ends_with("## Outcome\n\nGreetings.\n\n## Result\n\nDropped: No time this quarter\n")
    );
    assert_eq!(read(&root, &item_path(ID)), item);

    // Neither an open item nor a started one is started, or taken over.
    for id in [ID, STARTED] {
        let run = atelier(&root, "t2", &["start", id]);
        assert_eq!(run.code, 1, "{id}");
        assert!(
            run.stderr.contains(&format!(
                "  [ ] Mission {MISSION} is not dropped (it was stopped, so none of its items starts or merges)\n"
            )),
            "{}",
            run.stderr
        );
    }
    assert_eq!(tip(&root, STARTED), branch);
    assert_eq!(git(&root, &["branch", "--show-current"]), SCRATCH);
    let run = planned(&root, "p1", &["drop", MISSION, "--reason", "again"]);
    assert_eq!(run.code, 1);
    assert_eq!(
        run.stderr,
        format!(
            "Mission {MISSION} is dropped, and `atelier drop` runs on a mission that is draft \
             or open. Nothing changed.\nNothing is left to do on it.\n{SKIP}"
        )
    );
}

#[test]
fn a_started_item_is_dropped_on_its_branch_and_then_refused_everywhere_with_its_reason() {
    let scratch = Scratch::new(&[(ID, "open")]);
    let root = scratch.root();
    let work = scratch.worktree("work");
    assert_eq!(atelier(&work, "t1", &["start", ID]).code, 0);
    fs::write(work.join("hello.txt"), "hello\n").unwrap();
    git(&work, &["add", "hello.txt"]);
    git(&work, &["commit", "-qm", "Say hello"]);
    finish_and_submit(&work, "t1");
    // Approved, so only the drop stands between it and its merge.
    assert_eq!(atelier(&work, "t2", &["review", ID]).code, 0);
    assert_eq!(verdict(&work, "t2", &["verdict", "approve"]).code, 0);

    // On neither its own branch nor one that will merge, the drop is
    // refused.
    let reason = "The site greets instead";
    let run = atelier(&root, "p1", &["drop", ID, "--reason", reason]);
    assert_eq!(run.code, 1);
    assert!(
        run.stderr.starts_with(&format!(
            "`atelier drop {ID}` refused; nothing written.\n{ID} is started, so it is dropped on its own branch {ID} or on a branch that will merge. Atelier cannot merge branch {SCRATCH}.\nRun it on a backlog branch, made with `atelier start --backlog drop-{ID}`, or in {}, which has {ID} checked out.\n",
            work.display()
        )),
        "{}",
        run.stderr
    );
    assert_eq!(git(&root, &["status", "--porcelain"]), "");

    // In the branch's checkout any thread drops it, and commits it.
    let run = atelier(&work, "p1", &["drop", ID, "--reason", reason]);
    assert_eq!(run.code, 0, "{}", run.stderr);
    assert!(
        run.stdout.starts_with(&format!(
            "Dropped item {ID} on its branch {ID}: {reason}\nOnce it is committed, `submit`, `merge` and a take-over of {ID} are refused.\nThe base's copy of {ID} is dropped on a backlog branch after that: `atelier start --backlog drop-{ID}`, then there `atelier drop {ID} --reason \"{reason}\"`, commit, `atelier submit` and `atelier merge`. Until then `status` and `list` say the drop has not reached the base.\nWrote, and did not commit:\n  {}\n",
            item_path(ID)
        )),
        "{}",
        run.stdout
    );
    let text = read(&work, &item_path(ID));
    assert_eq!(front(&text, "status"), "dropped");
    assert_eq!(front(&text, "implementers"), "t1");
    shell(&work, &then(&run.stdout));
    let branch = tip(&work, ID);
    let base = tip(&root, "main");

    // Until the base's copy is dropped too, `status` and `list` say so.
    let listed = atelier(&root, "t3", &["status"]).stdout;
    assert!(
        listed.contains(&format!(
            "Dropped on their branch, and the drop has not reached the base; carry it on a backlog branch with `atelier drop <id> --reason \"<why>\"` there, then `submit` and `merge`:\n  {ID}: {reason}\n"
        )),
        "{listed}"
    );
    let list = atelier(&root, "t3", &["list"]).stdout;
    assert!(
        list.contains(&format!(
            "{ID} (dropped on its branch; the drop has not reached the base"
        )),
        "{list}"
    );
    let why = format!("It was dropped: {reason}\nNothing is left to do on it.\n");
    // On the item's branch, `status` names the step still to come.
    let status = atelier(&work, "t1", &["status"]).stdout;
    assert!(
        status.ends_with(&format!(
            "Status: dropped\nIt was dropped: {reason}\nThe drop has not reached the base: once it is committed and pushed, drop the base's copy on a backlog branch with `atelier start --backlog drop-{ID}`, then there `atelier drop {ID} --reason \"<why>\"`, commit, `atelier submit` and `atelier merge`.\n"
        )),
        "{status}"
    );
    for (at, thread, command, skip) in [
        (&work, "t1", "submit", SKIP),
        (&work, "t1", "merge", SKIP),
        (&root, "t3", "start", ""),
    ] {
        let args: Vec<&str> = match command {
            "start" => vec!["start", ID],
            _ => vec![command],
        };
        let run = atelier(at, thread, &args);
        assert_eq!(run.code, 1, "{command}: {}", run.stderr);
        assert!(
            run.stderr
                .starts_with(&format!("{ID} is dropped, and `atelier {command}` runs on"))
                && run
                    .stderr
                    .ends_with(&format!("Nothing changed.\n{why}{skip}")),
            "{command}: {}",
            run.stderr
        );
        assert_eq!(
            (tip(&work, ID), tip(&root, "main")),
            (branch.clone(), base.clone())
        );
        assert_eq!(git(&work, &["status", "--porcelain"]), "");
    }

    // The base's copy, on a backlog branch: once it merges, nothing says
    // the drop is waiting, and the branch can go.
    assert_eq!(
        atelier(&root, "p1", &["start", "--backlog", "drop-it"]).code,
        0
    );
    let run = plan(&root, &["drop", ID, "--reason", reason]);
    assert_eq!(wrote(&run.stdout), [item_path(ID)]);
    let merged = atelier(&root, "p1", &["merge"]);
    assert_eq!(merged.code, 0, "{}", merged.stderr);
    assert_eq!(field(&root, "main", "status"), "dropped");
    let listed = atelier(&root, "t3", &["status"]).stdout;
    assert!(!listed.contains("has not reached the base"), "{listed}");
    git(&work, &["checkout", "-q", "--detach"]);
    git(&root, &["branch", "-qD", ID]);
    assert_eq!(field(&root, "main", "status"), "dropped");
    let shown = atelier(&root, "t3", &["show", ID]).stdout;
    assert!(shown.contains("Status: dropped\n"), "{shown}");
}

#[test]
fn a_terminal_status_on_the_base_wins_over_a_branch_record_that_does_not_parse() {
    for terminal in ["dropped", "done"] {
        let scratch = Scratch::new(&[(ID, "open")]);
        let root = scratch.root();
        let work = scratch.worktree("work");
        assert_eq!(atelier(&work, "t1", &["start", ID]).code, 0);
        let reason = "The site greets instead";
        // The base's copy is final, as its backlog branch's merge or the
        // item's own merge left it.
        let report = match terminal {
            "dropped" => format!("Dropped: {reason}\n"),
            _ => String::new(),
        };
        write_item(&root, ID, terminal, &[], &[], &report);
        commit_all(&root, terminal);
        // The branch then holds a record that does not parse.
        let path = work.join(item_path(ID));
        let broken = read(&work, &item_path(ID)).replace("status: building", "status: broken");
        fs::write(&path, broken).unwrap();
        git(&work, &["commit", "-qam", "Broken"]);

        let why = match terminal {
            "dropped" => format!("It was dropped: {reason}\nNothing is left to do on it.\n"),
            _ => "Nothing is left to do on it.\n".to_string(),
        };
        let status = atelier(&work, "t1", &["status"]);
        assert_eq!(status.code, 0, "{}", status.stderr);
        assert!(
            status
                .stdout
                .ends_with(&format!("Status: {terminal}\n{why}")),
            "{}",
            status.stdout
        );
        let shown = atelier(&work, "t1", &["show", ID]);
        assert_eq!(shown.code, 0, "{}", shown.stderr);
        assert!(
            shown.stdout.contains(&format!("Status: {terminal}\n")),
            "{}",
            shown.stdout
        );
        if terminal == "dropped" {
            assert!(
                shown.stdout.contains(&format!("Dropped: {reason}\n")),
                "{}",
                shown.stdout
            );
        }
        for (at, thread, command) in [
            (&work, "t1", "submit"),
            (&work, "t1", "merge"),
            (&root, "t2", "start"),
        ] {
            let args: Vec<&str> = match command {
                "start" => vec!["start", ID],
                _ => vec![command],
            };
            let run = atelier(at, thread, &args);
            assert_eq!(run.code, 1, "{command}: {}", run.stderr);
            assert!(
                run.stderr.starts_with(&format!(
                    "{ID} is {terminal}, and `atelier {command}` runs on"
                )) && run.stderr.contains(&format!("Nothing changed.\n{why}")),
                "{command}: {}",
                run.stderr
            );
        }

        let listed = atelier(&root, "t3", &["status"]);
        assert_eq!(listed.code, 0, "{}", listed.stderr);
        let named = listed.stdout.contains(&format!(
            "Dropped on the base while started; nothing is left to do on them:\n  {ID}: {reason}\n"
        ));
        assert_eq!(named, terminal == "dropped", "{}", listed.stdout);
        let open = atelier(&root, "t3", &["list"]);
        assert_eq!(open.code, 0, "{}", open.stderr);
        assert!(!open.stdout.contains(ID), "{}", open.stdout);
        let done = atelier(&root, "t3", &["list", "--done"]);
        assert_eq!(done.code, 0, "{}", done.stderr);
        assert!(
            done.stdout
                .contains(&format!("    {ID} ({terminal}, high): Say hello\n")),
            "{}",
            done.stdout
        );
        // `check` on the branch still reports the record it cannot read.
        let check = atelier(&work, "t1", &["check"]);
        let said = check.stdout + &check.stderr;
        assert_eq!(check.code, 1, "{said}");
        assert!(said.contains("unknown variant `broken`"), "{said}");

        // Once the branch is merged, its checkout still holds the broken
        // record, and `show` there still reads the base's.
        if terminal == "done" {
            git(
                &root,
                &["merge", "-q", "--no-ff", "-s", "ours", "-m", "Merge", ID],
            );
            let shown = atelier(&work, "t1", &["show", ID]);
            assert_eq!(shown.code, 0, "{}", shown.stderr);
            assert!(shown.stdout.contains("Status: done\n"), "{}", shown.stdout);
        }
    }
}

#[test]
fn an_item_only_on_its_branch_is_dropped_with_its_definition_and_not_its_reviews() {
    let scratch = Scratch::new(&[]);
    let root = scratch.root();
    let work = scratch.worktree("work");
    let started = atelier(&work, "t1", &["start", "--new", "Sneeze"]);
    assert_eq!(started.code, 0, "{}", started.stderr);
    let id = git(&work, &["branch", "--show-current"]);
    let path = item_path(&id);
    // A legacy definition keeps its heading when the drop copies it to the base.
    let text = read(&work, &path)
        .replace("## Goal\n", "## Goal\n\nSneeze.\n")
        .replace(
            "## Ready for review\n",
            "## Done when\n\n- [x] It sneezes.\n",
        );
    fs::write(work.join(&path), text + "\n## Report\n\nIt sneezes.\n").unwrap();
    git(&work, &["commit", "-qam", "Sneeze"]);
    assert_eq!(atelier(&work, "t1", &["submit"]).code, 0);
    // Reviewed, with a fix-now finding the Report answers.
    assert_eq!(atelier(&work, "t2", &["review", &id]).code, 0);
    let review = files_in(&work, &format!(".atelier/items/{id}/reviews")).remove(0);
    append(&work, &review, &finding("Too loud"));
    assert_eq!(verdict(&work, "t2", &["verdict", "changes"]).code, 0);
    let stem = review
        .rsplit('/')
        .next()
        .unwrap()
        .strip_suffix(".md")
        .unwrap();
    append(
        &work,
        &path,
        &format!("\n### Responses\n\n- {stem}.1: fixed in abc1234\n"),
    );
    git(&work, &["commit", "-qam", "Answer"]);
    // Dropped on its branch first, by a thread in its checkout.
    let run = atelier(
        &work,
        "p1",
        &["drop", &id, "--reason", "Nobody asked for it"],
    );
    assert_eq!(run.code, 0, "{}", run.stderr);
    shell(&work, &then(&run.stdout));
    let branch = tip(&work, &id);

    // Then the base's copy, which no commit on the base held before.
    let run = plan(&root, &["drop", &id, "--reason", "Nobody asked for it"]);
    assert_eq!(wrote(&run.stdout), std::slice::from_ref(&path));
    // It commits the base record it wrote, which no commit held before.
    assert_eq!(
        git(&root, &["show", "--name-only", "--format=%s", "HEAD"]),
        format!("Drop {id}\n\n{path}")
    );
    assert_eq!(git(&root, &["status", "--porcelain", "-uall"]), "");
    let text = read(&root, &path);
    assert_eq!(front(&text, "status"), "dropped");
    assert_eq!(front(&text, "implementers"), "t1");
    assert!(
        text.ends_with(
            "\n## Goal\n\nSneeze.\n\n## Done when\n\n- [x] It sneezes.\n\n## Scope\n\n## Report\n\n\
             Dropped: Nobody asked for it\n"
        ),
        "{text}"
    );
    assert!(files_in(&root, &format!(".atelier/items/{id}/reviews")).is_empty());
    assert_eq!(tip(&work, &id), branch);
    let status = atelier(&work, "t1", &["status"]).stdout;
    assert!(
        status.contains("It was dropped: Nobody asked for it\n"),
        "{status}"
    );
}

#[test]
fn close_ends_an_item_with_no_branch_with_its_result_and_names_merge_for_a_started_one() {
    let scratch = Scratch::new(&[(ID, "open"), ("demo-st4r", "open"), ("demo-d0ne", "done")]);
    let root = scratch.root();
    assert_eq!(
        atelier(&scratch.worktree("work"), "t1", &["start", "demo-st4r"]).code,
        0
    );
    let before = read(&root, &item_path(ID));

    git(&root, &["switch", "-qc", "backlog/close"]);
    let run = planned(&root, "p1", &["close", ID]);
    assert_eq!(run.code, 1);
    assert_eq!(
        run.stderr,
        format!(
            "`atelier close {ID}` needs the item's result, the text its Report gets. Nothing \
             changed.\nThen: atelier close {ID} \"<what came of it>\"\n"
        )
    );
    let run = planned(&root, "p1", &["close", "demo-st4r", "Nothing to do"]);
    assert_eq!(run.code, 1);
    assert_eq!(
        run.stderr,
        "`atelier close demo-st4r` refused; nothing changed.\nBranch demo-st4r exists, so \
         demo-st4r was started, and a started item ends when `atelier merge` merges it from that \
         branch. If it will not be done, drop it instead.\nThen: atelier drop demo-st4r --reason \
         \"<why>\"\n"
            .to_string()
            + SKIP
    );
    let run = planned(&root, "p1", &["close", "demo-d0ne", "Again"]);
    assert_eq!(run.code, 1);
    assert!(run.stderr.starts_with(
        "demo-d0ne is done, and `atelier close` runs on an item that is open. Nothing changed.\n"
    ));
    assert_eq!(read(&root, &item_path(ID)), before);
    git(&root, &["switch", "-q", SCRATCH]);

    // An item with no files to change is done on the base, with its result.
    let result = "Nothing to change: the greeting is already printed.";
    let run = plan(&root, &["close", ID, result]);
    assert!(run
        .stdout
        .starts_with(&format!("Closed item {ID}: it is done.\n")));
    // In one commit of its one path.
    assert_eq!(
        git(&root, &["show", "--name-only", "--format=%s", "HEAD"]),
        format!("Close {ID}\n\n{}", item_path(ID))
    );
    let text = read(&root, &item_path(ID));
    assert_eq!(front(&text, "status"), "done");
    assert!(
        text.ends_with(&format!("## Report\n\n{result}\n")),
        "{text}"
    );
    assert_eq!(field(&root, "main", "status"), "done");
    assert!(!branch_exists(&root, ID));
}

/// The command the line of `output` that starts with `prefix` gives
/// after its last `: `.
fn command_after(output: &str, prefix: &str) -> String {
    let line = output
        .lines()
        .find(|line| line.starts_with(prefix))
        .unwrap_or_else(|| panic!("no line {prefix:?} in {output}"));
    line.rsplit_once(": ").unwrap().1.to_string()
}

/// Reviews mission `id`'s plan as `thread` in `at`, a checkout of its own
/// at the commit submitted, approves it and commits the file with the line
/// `verdict` printed, and lands it on the mission's branch with the
/// commands it printed: the push, and where the other reviewer got there
/// first, the one after it. Returns whether that second one was needed.
fn review_and_land(at: &Path, thread: &str, id: &str) -> bool {
    let run = atelier(at, thread, &["review", id]);
    assert_eq!(run.code, 0, "{}", run.stderr);
    assert!(
        run.stdout
            .contains("No command commits or pushes your review: you do, with Git."),
        "{}",
        run.stdout
    );
    let run = common::verdict(at, thread, &["verdict", "approve"]);
    assert_eq!(run.code, 0, "{}", run.stderr);
    let push = command_after(&run.stdout, &format!("Push it to {id}: "));
    let pushed = identity(Command::new("sh").current_dir(at).args(["-c", &push]))
        .output()
        .unwrap();
    if pushed.status.success() {
        return false;
    }
    let again = command_after(
        &run.stdout,
        "If that is refused because the other reviewer got there first",
    );
    shell(at, &again);
    true
}

#[test]
fn a_mission_goes_from_its_branch_through_two_plan_reviews_and_its_items_to_closed() {
    let scratch = Scratch::new(&[]);
    let root = scratch.root();
    let started = atelier(&root, "p1", &["start", "--mission", "Greet everyone"]);
    assert_eq!(started.code, 0, "{}", started.stderr);
    let mission = started
        .stdout
        .split_whitespace()
        .nth(3)
        .unwrap()
        .to_string();
    // Its items are planned on its branch.
    let a = created(&plan(&root, &["new", "Say hello", "--in", &mission]));
    let b = created(&plan(&root, &["new", "Say goodbye", "--in", &mission]));
    let path = root.join(item_path(&a));
    let text = fs::read_to_string(&path).unwrap();
    let defined = text
        .replace("## Goal\n", "## Goal\n\nSay hello.\n")
        .replace(
            "## Ready for review\n",
            "## Ready for review\n\n- [ ] `hello.txt` says hello.\n",
        );
    fs::write(&path, defined).unwrap();
    let why = root.join(mission_path(&mission));
    let text = fs::read_to_string(&why).unwrap();
    fs::write(
        &why,
        text.replace("## Why\n", "## Why\n\nAda asked, in conversation.\n")
            .replace("## Outcome\n", "## Outcome\n\nEveryone is greeted.\n"),
    )
    .unwrap();
    commit_all(&root, "Define it");

    // Unreviewed, it does not merge, and says what it lacks.
    let refused = atelier(&root, "p1", &["merge"]);
    assert_eq!(refused.code, 1, "{}", refused.stdout);
    assert!(
        refused.stderr.contains(&format!(
            "  Mission {mission}: {mission} adds the mission.\n    Its plan has no review.\n    0 of 2 count.\n"
        )),
        "{}",
        refused.stderr
    );
    // Proposed, it is neither led nor closed.
    for command in ["lead", "close"] {
        let run = atelier(&root, "p1", &[command, &mission]);
        assert_eq!(run.code, 1, "{command}");
        assert!(
            run.stderr.contains(&format!(
                "Mission {mission} is proposed: main's last commit does not have it open."
            )),
            "{}",
            run.stderr
        );
    }

    // Submitted, it names the round and starts two reviewers.
    let submitted = atelier(&root, "p1", &["submit"]);
    assert_eq!(submitted.code, 0, "{}", submitted.stderr);
    let head = tip(&root, "HEAD");
    assert!(
        submitted.stdout.starts_with(&format!(
            "Submitted the plan of mission {mission} on {mission}, at commit {}, for round 1 of plan review.",
            &head[..7]
        )),
        "{}",
        submitted.stdout
    );
    assert!(
        submitted.stdout.contains(&format!(
            "  In a checkout of your own detached at commit {head}, run atelier review {mission} and follow what it prints.\n"
        )),
        "{}",
        submitted.stdout
    );
    // A planner never reviews its own plan.
    let own = atelier(&root, "p1", &["review", &mission]);
    assert_eq!(own.code, 1);
    assert!(
        own.stderr
            .contains(&format!("You (p1) are a planner of mission {mission}")),
        "{}",
        own.stderr
    );

    // Two reviewers, each in a checkout of its own at the commit submitted,
    // land their files on the branch; the second after the first.
    let mut after = Vec::new();
    for (name, thread) in [("r1-at", "r1"), ("r2-at", "r2")] {
        let at = scratch.dir.path().join(name);
        git(
            &root,
            &[
                "worktree",
                "add",
                "-q",
                "--detach",
                at.to_str().unwrap(),
                &head,
            ],
        );
        let run = atelier(&at, thread, &["review", &mission]);
        assert_eq!(run.code, 0, "{}", run.stderr);
        // It says what a plan review is for, and when it stops.
        assert!(
            run.stdout.contains(
                "A plan review is for what the mission will make true: whether it is what the \
                 human asked for, whether each criterion can be checked, and whether the items, \
                 their order and what is out reach the Outcome. How an item is built is for its \
                 implementer and its reviewer: record a finding about a mechanism, or about a \
                 case the plan does not state, as `defer` and name the item it concerns, unless \
                 the plan cannot reach its Outcome without it."
            ),
            "{}",
            run.stdout
        );
        after.push(at);
    }
    let landed: Vec<bool> = after
        .iter()
        .zip(["r1", "r2"])
        .map(|(at, thread)| review_and_land(at, thread, &mission))
        .collect();
    assert_eq!(landed, [false, true]);
    assert_eq!(files_in(&root, &plan_reviews(&mission)).len(), 2);
    assert_eq!(git(&root, &["status", "--porcelain"]), "");

    let merged = atelier(&root, "p1", &["merge"]);
    assert_eq!(merged.code, 0, "{}{}", merged.stdout, merged.stderr);
    off_base(&root);
    let text = git(
        &root,
        &["show", &format!("main:{}", mission_path(&mission))],
    );
    assert_eq!(front(&text, "status"), "open");
    // Agreed, its items start with nothing between.

    // The item's work, through review to its merge.
    let work = scratch.worktree("work");
    assert_eq!(atelier(&work, "t1", &["start", &a]).code, 0);
    fs::write(work.join("hello.txt"), "hello\n").unwrap();
    let done = fs::read_to_string(work.join(item_path(&a)))
        .unwrap()
        .replace("- [ ]", "- [x]");
    fs::write(
        work.join(item_path(&a)),
        done + "\n## Report\n\nIt says hello.\n",
    )
    .unwrap();
    git(&work, &["add", "-A"]);
    git(&work, &["commit", "-qm", "Say hello"]);
    assert_eq!(atelier(&work, "t1", &["submit"]).code, 0);
    // Its reviewer weighs its Ready for review against the mission's Outcome.
    let review = atelier(&work, "t2", &["review", &a]);
    assert_eq!(review.code, 0, "{}", review.stderr);
    assert!(
        review.stdout.contains(&format!(
            "\nThe Outcome of mission {mission}, which this item serves:\nEveryone is greeted.\n\
             A Ready for review line that asks for more than that Outcome needs is not a box to tick: \
             record a `Shrink:` finding against the item that names the line.\n"
        )),
        "{}",
        review.stdout
    );
    assert_eq!(verdict(&work, "t2", &["verdict", "approve"]).code, 0);
    let merged = atelier(&work, "t1", &["merge"]);
    assert_eq!(merged.code, 0, "{}", merged.stderr);
    // Planning goes on from the base the merge left.
    off_base(&root);

    // The other item is open and the Result empty: close lists both.
    let run = planned(&root, "p1", &["close", &mission]);
    assert_eq!(run.code, 1);
    assert_eq!(
        run.stderr,
        format!(
            "`atelier close {mission}` refused; nothing changed.\nTo close it:\n  [ ] {b} is done \
             or dropped (it is open)\n  [ ] Result: written under `## Result`\nThen: atelier \
             close {mission}\n{SKIP}"
        )
    );
    plan(&root, &["drop", &b, "--reason", "Nobody leaves"]);
    let path = root.join(mission_path(&mission));
    let text = fs::read_to_string(&path).unwrap();
    fs::write(&path, text + "\nEveryone is greeted.\n").unwrap();
    commit_all(&root, "Result");
    let run = planned(&root, "p1", &["close", &mission, "text"]);
    assert_eq!(run.code, 1);
    assert!(
        run.stderr.contains("whose result is written in"),
        "{}",
        run.stderr
    );

    let run = plan(&root, &["close", &mission]);
    assert!(run
        .stdout
        .starts_with(&format!("Closed mission {mission}: it is done.\n")));
    let text = git(
        &root,
        &["show", &format!("HEAD:{}", mission_path(&mission))],
    );
    assert_eq!(front(&text, "status"), "done");
}

#[test]
fn review_of_a_mission_opens_a_plan_review_and_its_verdict_commits_only_that_file() {
    let scratch = Scratch::new(&[(ID, "open")]);
    let root = scratch.root();
    write_mission(&root, MISSION, "draft");
    join_mission(&root, ID, MISSION);
    fs::write(
        root.join(format!(".atelier/missions/{MISSION}/design.md")),
        "Shape\n",
    )
    .unwrap();
    commit_all(&root, "Plan");
    let head = tip(&root, "HEAD");
    let reviews = plan_reviews(MISSION);

    // Not on an item's branch, where `verdict` is the item's.
    git(&root, &["branch", ID]);
    let on_item = scratch.dir.path().join("on-item");
    git(
        &root,
        &["worktree", "add", "-q", on_item.to_str().unwrap(), ID],
    );
    let refused = atelier(&on_item, "r1", &["review", MISSION]);
    assert_eq!(refused.code, 1);
    assert!(
        refused
            .stderr
            .ends_with(&format!("Then: atelier review {MISSION}\n")),
        "{}",
        refused.stderr
    );
    assert!(files_in(&on_item, &reviews).is_empty());

    let first = atelier(&root, "r1", &["review", MISSION]);
    assert_eq!(first.code, 0, "{}", first.stderr);
    let files = files_in(&root, &reviews);
    assert_eq!(files.len(), 1);
    let file = &files[0];
    let stem = file
        .rsplit('/')
        .next()
        .unwrap()
        .strip_suffix(".md")
        .unwrap()
        .to_string();
    assert!(stem.starts_with("1-"), "{stem}");
    let text = read(&root, file);
    assert_eq!(
        (
            front(&text, "round"),
            front(&text, "commit"),
            front(&text, "reviewers"),
            front(&text, "verdict")
        ),
        ("1".into(), head.clone(), "r1".into(), "null".into())
    );
    for shown in [
        format!("You are a reviewer of the plan of mission {MISSION} (thread r1), round 1.\n"),
        "\n## Outcome\n\nGreetings.\n".to_string(),
        format!("Its other documents:\n  .atelier/missions/{MISSION}/design.md\n"),
        format!("Its items:\n  {} (open): Say hello\n", item_path(ID)),
        format!("Your review file: {file}\n"),
        "  atelier verdict changes --model <your model>   if the file holds an open fix-now finding\n".into(),
        "  atelier verdict approve --model <your model>   if it holds none\n".into(),
    ] {
        assert!(first.stdout.contains(&shown), "{shown}\n---\n{}", first.stdout);
    }
    // A plan review cannot approve on conditions, so its brief offers none.
    assert!(!first.stdout.contains("conditional"), "{}", first.stdout);
    // Run again by its reviewer, it prints the brief and opens nothing.
    let again = atelier(&root, "r1", &["review", MISSION]);
    assert_eq!((again.code, &again.stdout), (0, &first.stdout));
    assert_eq!(files_in(&root, &reviews), files);

    // Another thread takes over the file with no verdict, keeping it.
    let taken = atelier(&root, "r2", &["review", MISSION]);
    assert!(
        taken.stdout.starts_with(&format!(
            "Took over round 1's review of {MISSION}; r1 held it."
        )),
        "{}",
        taken.stdout
    );
    assert_eq!(front(&read(&root, file), "reviewers"), "r1 r2");
    assert_eq!(files_in(&root, &reviews), files);

    // An open fix-now finding refuses approve; changes commits the file alone.
    append(&root, file, &finding("No sizing"));
    fs::write(root.join("notes.txt"), "not the review's\n").unwrap();
    let refused = verdict(&root, "r2", &["verdict", "approve"]);
    assert_eq!(refused.code, 1);
    assert!(
        refused.stderr.contains(&format!(
            "  [ ] No fix-now finding is open; {stem}.1 is: No sizing\n"
        )),
        "{}",
        refused.stderr
    );
    assert_eq!(tip(&root, "HEAD"), head);
    let run = atelier(
        &root,
        "r2",
        &["verdict", "changes", "--model", "gpt-6.1-sol"],
    );
    assert_eq!(run.code, 0, "{}", run.stderr);
    let message = format!("Review the plan of {MISSION}, round 1: changes requested");
    assert_eq!(
        run.stdout,
        format!(
            "Recorded your verdict on the plan of mission {MISSION}, round 1: changes requested. \
             Wrote, and did not commit:\n  {file}\nCommit it alone, and push it to the branch of \
             the plan you reviewed; your review is done once it is there. Tell whoever started \
             you the commit, and stop.\nThen: git add -- {file} && git commit -m \"{message}\" -- {file}\n\
             Push it to {MISSION}: git push . HEAD:refs/heads/{MISSION}\nIf that is refused because \
             the other reviewer got there first, put your commit after theirs and push again; your \
             files differ, so this cannot conflict: git rebase {MISSION} && git push . \
             HEAD:refs/heads/{MISSION}\n\
             Only once that push is made, you may file a problem unrelated to the plan, on a branch of its own so that the plan and your verdict stay as they are: run `atelier start --backlog <slug>`, then on that branch `atelier new \"<title>\"`, write it, run the Git command it prints, then `atelier submit` and `atelier merge`.\n"
        )
    );
    // Nothing is committed until the reviewer runs that line.
    assert_eq!(tip(&root, "HEAD"), head);
    run_then(&root, &run.stdout);
    assert_eq!(
        git(&root, &["show", "--name-only", "--format=", "HEAD"]),
        *file
    );
    assert_eq!(
        front(&read(&root, &mission_path(MISSION)), "status"),
        "draft"
    );
    assert_eq!(front(&read(&root, file), "verdict"), "changes");

    // One verdict leaves the second independent reviewer at the original
    // snapshot. The submit handoff names that SHA exactly once.
    git(&root, &["switch", "-qc", MISSION]);
    let missing = atelier(&root, "p1", &["submit"]);
    assert_eq!(missing.code, 0, "{}", missing.stderr);
    assert_eq!(
        missing
            .stdout
            .matches(&format!("detached at commit {head}, run atelier review"))
            .count(),
        1
    );
    let next = atelier(&root, "r3", &["review", MISSION]);
    assert_eq!(next.code, 1);
    assert!(next.stderr.contains(&head), "{}", next.stderr);
    assert!(atelier(&root, "p1", &["status"]).stdout.contains(&head));
    assert_eq!(files_in(&root, &reviews), files);
    approve(&root, MISSION, "1-next", "r3", &head);
    let next = atelier(&root, "r4", &["review", MISSION]);
    assert_eq!(next.code, 0, "{}", next.stderr);
    let round2: Vec<String> = files_in(&root, &reviews)
        .into_iter()
        .filter(|f| f.contains("/reviews/2-"))
        .collect();
    assert_eq!(round2.len(), 1);
    assert!(round2[0].contains("/reviews/2-"), "{round2:?}");
    let text = read(&root, &round2[0]);
    assert!(
        text.contains(&format!(
            "## Finding 1: No sizing\nRecommendation: fix now\nWas: {stem}.1\nNow: kept\n"
        )),
        "{text}"
    );
    assert!(next
        .stdout
        .contains(&format!("\n{stem}.1, carried as Finding 1: No sizing\n")));
}

#[test]
fn a_plan_review_shows_the_plan_as_its_commit_holds_it_and_names_what_is_not_committed() {
    let scratch = Scratch::new(&[(ID, "open")]);
    let root = scratch.root();
    write_mission(&root, MISSION, "draft");
    join_mission(&root, ID, MISSION);
    let design = format!(".atelier/missions/{MISSION}/design.md");
    fs::write(root.join(&design), "Shape\n").unwrap();
    commit_all(&root, "Plan");
    let head = tip(&root, "HEAD");

    // Edited and not committed: the Outcome, an item's title and a new
    // document.
    let mission = read(&root, &mission_path(MISSION)).replace("Greetings.", "Farewells.");
    fs::write(root.join(mission_path(MISSION)), mission).unwrap();
    let item = read(&root, &item_path(ID)).replace("title: Say hello", "title: Say goodbye");
    fs::write(root.join(item_path(ID)), item).unwrap();
    let sizing = format!(".atelier/missions/{MISSION}/sizing.md");
    fs::write(root.join(&sizing), "Small\n").unwrap();

    let run = atelier(&root, "r1", &["review", MISSION]);
    assert_eq!(run.code, 0, "{}", run.stderr);
    let brief = run.stdout;
    for shown in [
        format!("Review the plan as commit {} holds it", &head[..7]),
        "\n## Outcome\n\nGreetings.\n".to_string(),
        format!(
            "Its other documents:\n  {design}\nIts items:\n  {} (open): Say hello\n",
            item_path(ID)
        ),
        format!(
            "This checkout changes the plan from commit {}, and this review does not cover those \
             changes: {}, {}, {sizing}\n",
            &head[..7],
            item_path(ID),
            mission_path(MISSION)
        ),
    ] {
        assert!(brief.contains(&shown), "{shown}\n---\n{brief}");
    }
    assert!(
        !brief.contains("Farewells") && !brief.contains("Say goodbye"),
        "{brief}"
    );
    let files = files_in(&root, &plan_reviews(MISSION));
    assert_eq!(front(&read(&root, &files[0]), "commit"), head);

    // A change only the index holds, with the file in the checkout put back
    // as committed, is named too.
    git(&root, &["checkout", "HEAD", "--", &mission_path(MISSION)]);
    fs::remove_file(root.join(&sizing)).unwrap();
    git(&root, &["add", "--", &item_path(ID)]);
    let committed = git_output(&root, &["show", &format!("HEAD:{}", item_path(ID))]).stdout;
    fs::write(root.join(item_path(ID)), committed).unwrap();
    let staged = atelier(&root, "r1", &["review", MISSION]);
    assert_eq!(staged.code, 0, "{}", staged.stderr);
    assert!(
        staged.stdout.contains(&format!(
            "this review does not cover those changes: {}\n",
            item_path(ID)
        )),
        "{}",
        staged.stdout
    );
    git(&root, &["checkout", "HEAD", "--", &item_path(ID)]);

    // An item of the plan whose record here does not parse is named, and the
    // brief still reads the commit.
    let broken = read(&root, &item_path(ID)).replace("status: open", "status: broken");
    fs::write(root.join(item_path(ID)), broken).unwrap();
    let unread = atelier(&root, "r1", &["review", MISSION]);
    assert_eq!(unread.code, 0, "{}", unread.stderr);
    for shown in [
        format!("  {} (open): Say hello\n", item_path(ID)),
        format!(
            "this review does not cover those changes: {}\n",
            item_path(ID)
        ),
    ] {
        assert!(
            unread.stdout.contains(&shown),
            "{shown}\n---\n{}",
            unread.stdout
        );
    }
    git(&root, &["checkout", "HEAD", "--", &item_path(ID)]);

    // A mission no commit holds has no plan to review.
    let other = "demo-m2ss";
    write_mission(&root, other, "draft");
    let refused = atelier(&root, "r1", &["review", other]);
    assert_eq!(refused.code, 1);
    assert_eq!(
        refused.stderr,
        format!(
            "`atelier review {other}` reviews the plan as a commit holds it, and commit {} holds \
             no mission {other}. Nothing changed.\nCommit the plan first: git add -- \
             .atelier/missions/{other} && git commit -m \"Plan {other}\" -- .atelier/missions/{other}\n\
             Then: atelier review {other}\n",
            &head[..7]
        )
    );
    assert!(files_in(&root, &plan_reviews(other)).is_empty());
}

#[test]
fn two_blind_plan_reviews_each_commit_their_file_and_merge_counts_only_what_still_holds() {
    let scratch = Scratch::new(&[]);
    let root = scratch.root();
    git(&root, &["switch", "-q", "-c", MISSION, "main"]);
    write_mission(&root, MISSION, "open");
    write_item(&root, ID, "open", &[], &[], "");
    join_mission(&root, ID, MISSION);
    commit_all(&root, "Plan");
    let reviewed = tip(&root, "HEAD");

    // Each reviewer in a detached worktree of the same commit, blind.
    let mut commits = Vec::new();
    for (name, thread, verdict) in [("a", "r1", "approve"), ("b", "r2", "changes")] {
        let at = scratch.dir.path().join(name);
        git(
            &root,
            &[
                "worktree",
                "add",
                "-q",
                "--detach",
                at.to_str().unwrap(),
                &reviewed,
            ],
        );
        let run = atelier(&at, thread, &["review", MISSION]);
        assert_eq!(run.code, 0, "{}", run.stderr);
        let files = files_in(&at, &plan_reviews(MISSION));
        assert_eq!(files.len(), 1, "{name} sees only its own");
        if verdict == "changes" {
            append(&at, &files[0], &finding("No sizing"));
        }
        // The reviewer commits its file with the line `verdict` printed.
        let run = common::verdict(&at, thread, &["verdict", verdict]);
        assert_eq!(run.code, 0, "{}", run.stderr);
        let commit = tip(&at, "HEAD");
        assert_eq!(git(&at, &["rev-parse", "HEAD^"]), reviewed);
        commits.push(commit);
    }
    git(&root, &["cherry-pick", &commits[0], &commits[1]]);
    let files = files_in(&root, &plan_reviews(MISSION));
    assert_eq!(files.len(), 2);
    for file in &files {
        assert_eq!(front(&read(&root, file), "round"), "1", "{file}");
    }

    // Both verdicts count after the plan changes. The outstanding finding
    // still needs the planner's answer.
    let path = root.join(item_path(ID));
    let text = fs::read_to_string(&path).unwrap();
    fs::write(&path, text.replace("Print hello.", "Print hello twice.")).unwrap();
    commit_all(&root, "Twice");
    plan_refused(&root, "    2 of 2 count.");
    plan_refused(&root, "No sizing");
    // Round 1 is over, so a submit after the changes opens round 2.
    let run = atelier(&root, "p1", &["submit"]);
    assert_eq!(run.code, 0, "{}", run.stderr);
    assert!(
        run.stdout.contains(&format!(
            "Submitted the plan of mission {MISSION} on {MISSION}, at commit {}, for round 2 of plan review.",
            &tip(&root, "HEAD")[..7]
        )),
        "{}",
        run.stdout
    );
}

#[test]
fn check_says_when_a_missions_why_is_empty() {
    let scratch = Scratch::new(&[]);
    let root = scratch.root();
    let run = atelier(&root, "p1", &["start", "--mission", "Greet"]);
    assert_eq!(run.code, 0, "{}", run.stderr);
    let id = run.stdout.split_whitespace().nth(3).unwrap().to_string();
    let note = format!("Mission {id}'s Why is empty: it says why the mission is wanted and whose direction it started from: the conversation or the agreed proposal it came from.\n");
    let run = atelier(&root, "p1", &["check"]);
    assert_eq!(run.code, 0, "{}", run.stderr);
    assert!(run.stdout.ends_with(&note), "{}", run.stdout);
    let path = root.join(mission_path(&id));
    let text = fs::read_to_string(&path).unwrap();
    fs::write(
        &path,
        text.replace("## Why\n", "## Why\n\nAda asked, in conversation.\n"),
    )
    .unwrap();
    let run = atelier(&root, "p1", &["check"]);
    assert_eq!(run.code, 0, "{}", run.stderr);
    assert!(!run.stdout.contains("Why is empty"), "{}", run.stdout);
}

/// Writes an approving plan review `name` of mission `id` by `thread`, of
/// the commit `commit`, in `at`, and commits it.
fn approve(at: &Path, id: &str, name: &str, thread: &str, commit: &str) {
    let path = format!(".atelier/missions/{id}/reviews/{name}.md");
    fs::create_dir_all(at.join(&path).parent().unwrap()).unwrap();
    let round = name.split('-').next().unwrap();
    fs::write(
        at.join(&path),
        format!(
            "---\nschema: atelier.review\nschema_version: 3\nround: {round}\ncommit: {commit}\n\
             reviewers:\n- {thread}\nmodel: null\nverdict: approve\ncreated_at: 2026-11-13T09:00:00Z\n---\n\n\
             ## Summary\n\nGood.\n"
        ),
    )
    .unwrap();
    git(at, &["add", "-A"]);
    git(at, &["commit", "-qm", &format!("Review {id}: {name}")]);
}

/// A scratch repository whose checkout is on branch `MISSION`, holding
/// the mission planned by p1 with a `design.md` beside it and item `ID` in
/// it, committed, and approved by r1 and r2 at that commit: the commit.
fn approved_plan(scratch: &Scratch) -> String {
    let root = scratch.root();
    git(&root, &["switch", "-q", "-c", MISSION, "main"]);
    write_mission(&root, MISSION, "open");
    let path = root.join(mission_path(MISSION));
    let text = fs::read_to_string(&path).unwrap();
    fs::write(
        &path,
        text + "\n## Success criteria\n\n- hello: it greets.\n\n## Result\n",
    )
    .unwrap();
    fs::write(
        root.join(format!(".atelier/missions/{MISSION}/design.md")),
        "Shape\n",
    )
    .unwrap();
    write_item(&root, ID, "open", &[], &[], "");
    join_mission(&root, ID, MISSION);
    commit_all(&root, "Plan");
    let commit = tip(&root, "HEAD");
    approve(&root, MISSION, "1-aaaa", "r1", &commit);
    approve(&root, MISSION, "1-bbbb", "r2", &commit);
    commit
}

/// `atelier merge` as p1 in `root`, refused for the plan, with `said` in
/// what it says; nothing merges.
fn plan_refused(root: &Path, said: &str) {
    let base = tip(root, "main");
    let run = atelier(root, "p1", &["merge"]);
    assert_eq!(run.code, 1, "{}", run.stdout);
    assert!(run.stderr.contains(said), "{said}\n---\n{}", run.stderr);
    assert!(run.stderr.ends_with(SKIP), "{}", run.stderr);
    assert_eq!(tip(root, "main"), base);
}

#[test]
fn a_proposed_plan_shows_plan_edits_after_review_and_still_merges() {
    // Each plan edit appears in status without reopening review.
    let changes: [(&str, &str, &str, &str); 3] = [
        (
            ".atelier/missions/demo-m1ss/mission.md",
            "it greets.",
            "it greets twice.",
            "its Success criteria",
        ),
        (
            ".atelier/missions/demo-m1ss/design.md",
            "Shape",
            "Another shape",
            ".atelier/missions/demo-m1ss/design.md",
        ),
        (
            ".atelier/items/demo-ab12/item.md",
            "`hello` prints hello.",
            "`hello` prints hi.",
            ".atelier/items/demo-ab12/item.md",
        ),
    ];
    for (path, from, to, named) in changes {
        let scratch = Scratch::new(&[]);
        let root = scratch.root();
        approved_plan(&scratch);
        let text = read(&root, path);
        assert!(text.contains(from), "{path}");
        fs::write(root.join(path), text.replace(from, to)).unwrap();
        commit_all(&root, "Change it");
        let shown = atelier(&root, "p1", &["status"]).stdout;
        assert!(
            shown.contains(named) && shown.contains("Then: atelier merge"),
            "{shown}"
        );
        let merge = atelier(&root, "p1", &["merge"]);
        assert_eq!(merge.code, 0, "{}", merge.stderr);
    }

    // Notes, architecture.md, decisions.md, the Result, the lead and a review
    // file are not the plan: it merges with the approvals it has.
    let scratch = Scratch::new(&[]);
    let root = scratch.root();
    approved_plan(&scratch);
    for doc in ["notes.md", "architecture.md", "decisions.md"] {
        fs::write(
            root.join(format!(".atelier/missions/{MISSION}/{doc}")),
            format!("Living doc: {doc}.\n"),
        )
        .unwrap();
    }
    let path = root.join(mission_path(MISSION));
    let text = fs::read_to_string(&path).unwrap();
    fs::write(&path, text + "\nNot yet.\n").unwrap();
    commit_all(&root, "Update living docs");
    let run = atelier(&root, "p1", &["merge"]);
    assert_eq!(run.code, 0, "{}{}", run.stdout, run.stderr);
    assert!(run.stdout.contains("Merged"), "{}", run.stdout);
    let merged = git(&root, &["show", &format!("main:{}", mission_path(MISSION))]);
    assert_eq!(front(&merged, "status"), "open");

    // On an agreed mission, editing architecture.md and decisions.md on a
    // backlog branch merges as a record-only change without plan reviews.
    let start = atelier(&root, "l1", &["start", "--backlog", "update-arch"]);
    assert_eq!(start.code, 0, "{}{}", start.stdout, start.stderr);
    fs::write(
        root.join(format!(".atelier/missions/{MISSION}/architecture.md")),
        "Updated architecture.\n",
    )
    .unwrap();
    fs::write(
        root.join(format!(".atelier/missions/{MISSION}/decisions.md")),
        "Updated DACI decisions.\n",
    )
    .unwrap();
    commit_all(&root, "Update living architecture and decisions");
    let merge = atelier(&root, "l1", &["merge"]);
    assert_eq!(merge.code, 0, "{}{}", merge.stdout, merge.stderr);
    assert!(merge.stdout.contains("Merged"), "{}", merge.stdout);
}

#[test]
fn a_plan_reviewed_by_a_planner_or_twice_by_one_thread_or_dropped_does_not_merge() {
    // A planner's approval does not count, nor a second by the same thread.
    let scratch = Scratch::new(&[]);
    let root = scratch.root();
    git(&root, &["switch", "-q", "-c", MISSION, "main"]);
    write_mission(&root, MISSION, "open");
    commit_all(&root, "Plan");
    let commit = tip(&root, "HEAD");
    approve(&root, MISSION, "1-aaaa", "p1", &commit);
    approve(&root, MISSION, "1-bbbb", "r1", &commit);
    approve(&root, MISSION, "1-cccc", "r1", &commit);
    plan_refused(&root, "its reviewer is a planner");
    plan_refused(&root, "its reviewer's other verdict counts already");
    // Advisory verdicts cannot supply the missing round-1 reviewer.
    approve(&root, MISSION, "2-dddd", "r2", &commit);
    plan_refused(&root, "    1 of 2 count.");
    // A thread that is not a planner does not merge it; one that submits
    // it takes the plan over and is added to its planners.
    approve(&root, MISSION, "1-eeee", "r3", &commit);
    let run = atelier(&root, "p2", &["merge"]);
    assert_eq!(run.code, 1);
    assert!(
        run.stderr.contains(&format!(
            "`atelier merge` on mission {MISSION}'s branch is a planner's, and you have not planned it, last p1."
        )),
        "{}",
        run.stderr
    );
    let run = atelier(&root, "p2", &["submit"]);
    assert_eq!(run.code, 0, "{}", run.stderr);
    assert_eq!(
        front(&read(&root, &mission_path(MISSION)), "planners"),
        "p1 p2"
    );
    assert_eq!(
        git(&root, &["log", "-1", "--format=%s"]),
        format!("Take over the plan of {MISSION} from p1")
    );
    // The commit that recorded p2 changed no plan, so both still count.
    let run = atelier(&root, "p2", &["merge"]);
    assert_eq!(run.code, 0, "{}{}", run.stdout, run.stderr);

    // A plan dropped on its branch, with two approvals, never merges.
    let scratch = Scratch::new(&[]);
    let root = scratch.root();
    approved_plan(&scratch);
    let run = atelier(&root, "p1", &["drop", MISSION, "--reason", "Not now"]);
    assert_eq!(run.code, 0, "{}", run.stderr);
    assert!(
        run.stdout.starts_with(&format!(
            "Dropped the proposed plan of mission {MISSION}: Not now\nIt stops nothing until it is committed. Its branch is never merged.\nWrote, and did not commit:\n"
        )),
        "{}",
        run.stdout
    );
    // Until it is committed, `status` and `show` say the stop is not
    // published.
    let unpublished = format!(
        "Stop not published: mission {MISSION}'s plan is dropped in this checkout and not committed on {MISSION}. Commit it.\n"
    );
    for args in [&["status"][..], &["show", MISSION]] {
        let run = atelier(&root, "p1", args);
        assert!(
            run.stdout.contains(&unpublished),
            "{args:?}: {}",
            run.stdout
        );
    }
    run_then(&root, &run.stdout);
    for args in [&["status"][..], &["show", MISSION]] {
        let run = atelier(&root, "p1", args);
        assert!(
            !run.stdout.contains("Stop not published"),
            "{args:?}: {}",
            run.stdout
        );
    }
    let base = tip(&root, "main");
    let run = atelier(&root, "p1", &["merge"]);
    assert_eq!(run.code, 1);
    assert!(
        run.stderr.starts_with(&format!(
            "Mission {MISSION} is dropped, and `atelier merge` runs on a mission that is open. Nothing changed.\nA plan dropped on its branch is not merged"
        )),
        "{}",
        run.stderr
    );
    assert_eq!(tip(&root, "main"), base);
    let run = atelier(&root, "p1", &["submit"]);
    assert_eq!(run.code, 1, "{}", run.stdout);
}

#[test]
fn an_agreed_missions_record_changes_merge_on_check_and_its_plan_needs_one_review() {
    let scratch = Scratch::new(&[]);
    let root = scratch.root();
    write_mission(&root, MISSION, "open");
    let path = root.join(mission_path(MISSION));
    let text = fs::read_to_string(&path).unwrap();
    fs::write(
        &path,
        text.replace("## Outcome", "## Why\n\nAsked for.\n\n## Outcome") + "\n## Result\n",
    )
    .unwrap();
    commit_all(&root, "Agree");

    // A note, a Result, an added item and the lead each merge on `check`.
    let notes = format!(".atelier/missions/{MISSION}/notes.md");
    type Change<'a> = (&'a str, &'a dyn Fn(&Path));
    let changes: [Change; 4] = [
        ("note", &|at: &Path| {
            fs::write(at.join(&notes), "A note.\n").unwrap()
        }),
        ("result", &|at: &Path| {
            let path = at.join(mission_path(MISSION));
            let text = fs::read_to_string(&path).unwrap();
            fs::write(&path, text + "\nHalf done.\n").unwrap();
        }),
        ("item", &|at: &Path| {
            let run = atelier(at, "p1", &["new", "Say bye", "--in", MISSION]);
            assert_eq!(run.code, 0, "{}", run.stderr);
        }),
        ("lead", &|at: &Path| {
            let run = atelier(at, "l1", &["lead", MISSION]);
            assert_eq!(run.code, 0, "{}", run.stderr);
        }),
    ];
    for (slug, change) in changes {
        off_base(&root);
        assert_eq!(atelier(&root, "p1", &["start", "--backlog", slug]).code, 0);
        change(&root);
        git(&root, &["add", "-A"]);
        git(&root, &["commit", "-qm", slug]);
        let run = atelier(&root, "p1", &["merge"]);
        assert_eq!(run.code, 0, "{slug}: {}{}", run.stdout, run.stderr);
    }
    let merged = git(&root, &["show", &format!("main:{}", mission_path(MISSION))]);
    assert_eq!(front(&merged, "lead"), "l1");

    // A change to its Why requires a review of the amendment.
    off_base(&root);
    assert_eq!(atelier(&root, "p1", &["start", "--backlog", "why"]).code, 0);
    let path = root.join(mission_path(MISSION));
    let text = fs::read_to_string(&path).unwrap();
    fs::write(&path, text.replace("Asked for.", "Asked for twice.")).unwrap();
    commit_all(&root, "Why");
    plan_refused(
        &root,
        &format!("  Mission {MISSION}: backlog/why changes its plan: its Why.\n"),
    );
    // The thread that submits it becomes a planner.
    let run = atelier(&root, "p3", &["submit"]);
    assert_eq!(run.code, 0, "{}", run.stderr);
    assert!(
        run.stdout.contains("for round 1 of plan review"),
        "{}",
        run.stdout
    );
    assert_eq!(
        front(&read(&root, &mission_path(MISSION)), "planners"),
        "p1 p3"
    );
    let commit = tip(&root, "HEAD");
    approve(&root, MISSION, "1-aaaa", "r1", &commit);
    let run = atelier(&root, "p3", &["merge"]);
    assert_eq!(run.code, 0, "{}{}", run.stdout, run.stderr);
}

#[test]
fn an_items_branch_that_changes_a_plan_does_not_merge_on_its_code_review() {
    let scratch = Scratch::new(&[(ID, "open")]);
    let root = scratch.root();
    write_mission(&root, MISSION, "open");
    join_mission(&root, ID, MISSION);
    commit_all(&root, "Agree");
    let base = tip(&root, "main");
    let work = scratch.worktree("work");
    assert_eq!(atelier(&work, "t1", &["start", ID]).code, 0);
    fs::write(work.join("hello.txt"), "hello\n").unwrap();
    let path = work.join(mission_path(MISSION));
    let text = fs::read_to_string(&path).unwrap();
    fs::write(&path, text.replace("Greetings.", "Greetings, and more.")).unwrap();
    git(&work, &["add", "-A"]);
    git(&work, &["commit", "-qm", "Say hello, and widen the plan"]);
    finish_and_submit(&work, "t1");
    assert_eq!(atelier(&work, "t2", &["review", ID]).code, 0);
    assert_eq!(verdict(&work, "t2", &["verdict", "approve"]).code, 0);
    let run = atelier(&work, "t1", &["merge"]);
    assert_eq!(run.code, 1, "{}", run.stdout);
    assert!(
        run.stderr.contains(&format!(
            "so an item's branch changes no mission's plan, and {ID}'s does:\n  Mission {MISSION}: it changes its plan: its Outcome.\n"
        )),
        "{}",
        run.stderr
    );
    assert!(run.stderr.ends_with(SKIP), "{}", run.stderr);
    assert_eq!(tip(&root, "main"), base);
}

#[test]
fn an_old_draft_on_the_base_is_agreed_only_by_two_plan_reviews() {
    let scratch = Scratch::new(&[]);
    let root = scratch.root();
    write_mission(&root, MISSION, "draft");
    commit_all(&root, "Plan it as before");
    git(&root, &["switch", "-q", "-c", MISSION, "main"]);
    let run = atelier(&root, "p1", &["submit"]);
    assert_eq!(run.code, 0, "{}", run.stderr);
    assert_eq!(
        front(&read(&root, &mission_path(MISSION)), "status"),
        "open"
    );
    plan_refused(
        &root,
        &format!("  Mission {MISSION}: {MISSION} agrees the mission, whose record on the base is an old draft.\n    Its plan has no review.\n"),
    );
    let commit = tip(&root, "HEAD");
    approve(&root, MISSION, "1-aaaa", "r1", &commit);
    plan_refused(&root, "    1 of 2 count.\n");
    approve(&root, MISSION, "1-bbbb", "r2", &commit);
    let run = atelier(&root, "p1", &["merge"]);
    assert_eq!(run.code, 0, "{}{}", run.stdout, run.stderr);
    let merged = git(&root, &["show", &format!("main:{}", mission_path(MISSION))]);
    assert_eq!(front(&merged, "status"), "open");
}

#[test]
fn an_items_reviewer_weighs_its_done_when_against_the_missions_outcome_in_every_round() {
    let scratch = Scratch::new(&[(ID, "open")]);
    let root = scratch.root();
    write_mission(&root, MISSION, "open");
    join_mission(&root, ID, MISSION);
    commit_all(&root, "Plan");
    assert_eq!(atelier(&root, "t1", &["start", ID]).code, 0);
    fs::write(root.join("hello.txt"), "hello\n").unwrap();
    git(&root, &["add", "hello.txt"]);
    git(&root, &["commit", "-qm", "Say hello"]);
    finish_and_submit(&root, "t1");
    let outcome =
        format!("\nThe Outcome of mission {MISSION}, which this item serves:\nGreetings.\n");
    let tail = "that asks for more than that Outcome needs is not a box to tick: record a \
                `Shrink:` finding against the item that names the line.\n";

    // Round 1 weighs every line.
    let run = atelier(&root, "t2", &["review", ID]);
    assert_eq!(run.code, 0, "{}", run.stderr);
    assert!(
        run.stdout
            .contains(&format!("{outcome}A Ready for review line {tail}")),
        "{}",
        run.stdout
    );
    let (first, path) = review_of(&root, 1);
    append(
        &root,
        &path,
        "\n## Finding 1: No period\nRecommendation: fix now\nIt lacks one.\n",
    );
    assert_eq!(verdict(&root, "t2", &["verdict", "changes"]).code, 0);

    // A later round weighs the lines its commits add or change.
    fs::write(root.join("hello.txt"), "hello.\n").unwrap();
    git(&root, &["commit", "-qam", "Add the period"]);
    let fix = git(&root, &["rev-parse", "--short", "HEAD"]);
    let item = item_path(ID);
    let text = read(&root, &item).replace(
        "## Scope",
        "- [x] `hello.txt` ends with a period.\n\n## Scope",
    );
    fs::write(root.join(&item), text).unwrap();
    append(
        &root,
        &item,
        &format!("\n### Responses\n\n- {first}.1: fixed in {fix}\n"),
    );
    assert_eq!(atelier(&root, "t1", &["submit"]).code, 0);
    let run = atelier(&root, "t3", &["review", ID]);
    assert_eq!(run.code, 0, "{}", run.stderr);
    assert!(
        run.stdout.contains(&format!(
            "{outcome}A Ready for review line that the commits since the last round's review add or \
             change, and {tail}"
        )),
        "{}",
        run.stdout
    );
}

#[test]
fn leading_a_legacy_mission_with_inner_trailing_spaces_needs_no_plan_review() {
    let scratch = Scratch::new(&[(ID, "open")]);
    let root = scratch.root();
    write_mission(&root, MISSION, "open");
    let path = mission_path(MISSION);
    let legacy = read(&root, &path).replace(
        "## Outcome\n",
        "## Why\n\nFirst line with trailing space.   \nSecond line.\n\n## Outcome\n",
    );
    fs::write(root.join(&path), legacy).unwrap();
    commit_all(&root, "Legacy mission with trailing space in Why");

    let started = atelier(&root, "t-lead", &["start", "--backlog", "lead-legacy"]);
    assert_eq!(started.code, 0, "{}", started.stderr);
    let led = atelier(&root, "t-lead", &["lead", MISSION]);
    assert_eq!(led.code, 0, "{}", led.stderr);
    git(&root, &["add", "--", &path]);
    git(&root, &["commit", "-qm", &format!("Lead {MISSION}")]);
    let merged = atelier(&root, "t-lead", &["merge"]);
    assert_eq!(
        merged.code, 0,
        "stdout: {}\nstderr: {}",
        merged.stdout, merged.stderr
    );
    assert!(
        !read(&root, &path).contains("trailing space.   "),
        "normalized mission should drop trailing spaces"
    );
}

#[test]
fn new_and_set_need_a_branch_that_can_carry_the_change() {
    let scratch = Scratch::new(&[(ID, "open")]);
    let root = scratch.root();
    for branch in ["topic", "backlog/nested/bad", "demo-empty", MISSION] {
        git(&root, &["switch", "-qc", branch, "main"]);
        if branch == MISSION {
            write_mission(&root, MISSION, "dropped");
            commit_all(&root, "Stop the proposed plan");
        }
        for args in [&["new", "Follow up"][..], &["set", ID, "--labels", "cli"]] {
            let run = atelier(&root, "p1", args);
            assert_eq!(run.code, 1);
            assert!(
                run.stderr.contains(branch)
                    && run.stderr.contains("atelier start --backlog")
                    && run.stderr.ends_with(SKIP),
                "{}",
                run.stderr
            );
        }
        assert!(git(&root, &["status", "--porcelain"]).is_empty());
    }
}

#[test]
fn set_needs_a_checkout_copy_and_names_the_owner_of_a_branch_only_item() {
    let scratch = Scratch::new(&[]);
    let root = scratch.root();
    git(&root, &["switch", "-qc", "backlog/updates"]);
    let planner = scratch.worktree("planner");
    write_item(&planner, ID, "open", &[], &[], "");
    on_base(&planner, "File work");
    let stale = atelier(&root, "p1", &["set", ID, "--priority", "low"]);
    assert_eq!(stale.code, 1);
    assert!(
        stale.stderr.contains("Sync") && stale.stderr.contains("main"),
        "{}",
        stale.stderr
    );
    let new = atelier(&planner, "t1", &["start", "--new", "Fresh item"]);
    assert_eq!(new.code, 0, "{}", new.stderr);
    let branch = git(&planner, &["branch", "--show-current"]);
    let foreign = atelier(&root, "p1", &["set", &branch, "--priority", "low"]);
    assert_eq!(foreign.code, 1);
    assert!(
        foreign
            .stderr
            .contains(&format!("only on its owner branch {branch}")),
        "{}",
        foreign.stderr
    );
    assert!(git(&root, &["status", "--porcelain"]).is_empty());
}

#[test]
fn set_on_an_item_branch_allows_only_agreed_mission_moves() {
    let scratch = Scratch::new(&[(ID, "open")]);
    let root = scratch.root();
    write_mission(&root, MISSION, "open");
    let draft = "demo-draf";
    write_mission(&root, draft, "draft");
    on_base(&root, "Seed the agreed and draft plans");
    assert_eq!(atelier(&root, "t1", &["start", ID]).code, 0);
    for mission in [MISSION, ""] {
        let result = atelier(&root, "t1", &["set", ID, "--mission", mission]);
        assert_eq!(result.code, 0, "{}", result.stderr);
        assert_eq!(
            front(&read(&root, &item_path(ID)), "mission"),
            if mission.is_empty() { "null" } else { mission }
        );
    }
    for mission in [draft, ""] {
        if mission.is_empty() {
            join_mission(&root, ID, draft);
        }
        let before = read(&root, &item_path(ID));
        let result = atelier(&root, "t1", &["set", ID, "--mission", mission]);
        assert_eq!(result.code, 1);
        assert!(
            result.stderr.contains(&format!("mission branch {draft}"))
                && result.stderr.ends_with(SKIP),
            "{}",
            result.stderr
        );
        assert_eq!(read(&root, &item_path(ID)), before);
    }
}

#[test]
fn set_preserves_ongoing_work_at_each_started_status() {
    let scratch = Scratch::new(&[(ID, "open")]);
    let root = scratch.root();
    assert_eq!(atelier(&root, "t1", &["start", ID]).code, 0);
    let path = item_path(ID);
    let building = read(&root, &path);
    for status in ["building", "in_review", "changes_requested", "approved"] {
        let dirty = building.replace("status: building", &format!("status: {status}"))
            + "An uncommitted report edit.\n";
        fs::write(root.join(&path), &dirty).unwrap();
        let set = atelier(&root, "t1", &["set", ID, "--priority", "low"]);
        assert_eq!(set.code, 0, "{}", set.stderr);
        assert_eq!(
            read(&root, &path),
            dirty.replace("priority: high", "priority: low")
        );
    }
}
