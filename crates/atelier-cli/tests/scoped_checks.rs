//! Merge checks scoped by what a merge changes (atelier-wtdg): root checks
//! with `name`, `cwd` and `paths`, component checks under `components =
//! true` with their `setup`, and what `merge` and `status` say ran, was
//! skipped, or failed and was passed.

mod common;

use common::*;
use std::fs;
use std::path::{Path, PathBuf};

/// A check that logs `what` and the directory it ran in to `$LOG`.
fn logs(what: &str) -> String {
    format!("echo {what} $(pwd) >> \"$LOG\"")
}

/// `[[merge_check]]` named `name`, running `run`, with `more` lines after.
fn check(name: &str, run: &str, more: &str) -> String {
    format!("\n[[merge_check]]\nname = \"{name}\"\nrun = '{run}'\n{more}")
}

/// A descriptor of the component `name`, with `more` after its header.
fn descriptor(name: &str, more: &str) -> String {
    format!("schema_version = 3\nname = \"{name}\"\n{more}")
}

fn write(root: &Path, path: &str, text: &str) {
    let path = root.join(path);
    fs::create_dir_all(path.parent().unwrap()).unwrap();
    fs::write(path, text).unwrap();
}

/// A scratch repository whose base `base` sets up, and whose item, started
/// by t1, changed with `change`, submitted and approved by t2, waits to
/// merge.
fn approved(base: impl Fn(&Path), change: impl Fn(&Path)) -> Scratch {
    let scratch = Scratch::new(&[(ID, "open")]);
    let root = scratch.root();
    base(&root);
    on_base(&root, "Configure");
    assert_eq!(atelier(&root, "t1", &["start", ID]).code, 0);
    change(&root);
    git(&root, &["add", "-A"]);
    git(&root, &["commit", "-q", "--allow-empty", "-m", "Change"]);
    finish_and_submit(&root, "t1");
    assert_eq!(atelier(&root, "t2", &["review", ID]).code, 0);
    let run = verdict(&root, "t2", &["verdict", "approve"]);
    assert_eq!(run.code, 0, "{}", run.stderr);
    scratch
}

/// The log the checks write.
fn log_path(root: &Path) -> PathBuf {
    root.parent().unwrap().join("log")
}

/// What the checks logged, each line's directory from the merged
/// checkout's root.
fn logged(root: &Path) -> Vec<String> {
    let text = fs::read_to_string(log_path(root)).unwrap_or_default();
    text.lines()
        .map(|line| {
            let (what, dir) = line.split_once(' ').unwrap();
            // The merged checkout is `<git dir>/atelier-merge-<pid>`.
            let at = dir.find("/atelier-merge-").expect(dir);
            let rest = &dir[at + 1..];
            let inside = rest.split_once('/').map_or("", |(_, inside)| inside);
            format!("{what} /{inside}")
        })
        .collect()
}

/// `atelier merge` as t1, with `skip` as `ATELIER_SKIP` where given.
fn merge(root: &Path, skip: Option<&str>) -> Run {
    let mut command = atelier_command(root, "t1", &["merge"]);
    command.env("LOG", log_path(root));
    if let Some(reason) = skip {
        command.env("ATELIER_SKIP", reason);
    }
    let output = command.output().unwrap();
    Run {
        code: output.status.code().unwrap_or(-1),
        stdout: String::from_utf8(output.stdout).unwrap(),
        stderr: String::from_utf8(output.stderr).unwrap(),
    }
}

/// The lines `status` prints between the item's status and its Then line.
fn forecast(root: &Path) -> String {
    let status = atelier(root, "t1", &["status"]).stdout;
    let start = status
        .find("\n`atelier merge`")
        .map_or(status.len(), |at| at + 1);
    let end = status.rfind("Then: ").unwrap_or(status.len());
    status[start.min(end)..end].to_string()
}

fn merged_message(root: &Path) -> String {
    git(root, &["show", "-s", "--format=%B", "main"])
}

fn tip(root: &Path) -> String {
    git(root, &["rev-parse", "--short=7", "main"])
}

/// Every state a merge could change.
fn state(root: &Path) -> [String; 3] {
    [
        git(root, &["rev-parse", "main"]),
        git(root, &["rev-parse", ID]),
        git(root, &["status", "--porcelain"]),
    ]
}

#[test]
fn root_check_paths_and_cwd_work_with_components_off_and_descriptors_left_dormant() {
    let scratch = approved(
        |root| {
            let config = check("rust", &logs("rust"), "paths = [\"crates/**\"]\n")
                + &check(
                    "docs",
                    &logs("docs"),
                    "cwd = \"docs\"\npaths = [\"docs/**\"]\n",
                );
            append(root, ".atelier/config.toml", &config);
            write(root, "docs/index.md", "docs\n");
            // Present, but components are off: its setup and check never run.
            write(
                root,
                "desk/atelier-component.toml",
                &(descriptor("desk", "setup = [\"exit 9\"]\n") + &check("tests", "exit 8", "")),
            );
        },
        |root| {
            write(root, "docs/index.md", "more docs\n");
            write(root, "desk/app.ts", "app\n");
        },
    );
    let root = scratch.root();
    assert_eq!(
        forecast(&root),
        "`atelier merge` runs these merge checks on the tree merging makes:\n  docs\n\
         It skips 1 merge check, since the branch changes no file it watches: `rust`.\n"
    );
    let run = merge(&root, None);
    assert_eq!(run.code, 0, "{}", run.stderr);
    assert!(
        run.stdout.starts_with(&format!(
            "Ran 1 merge check on the merged tree; it passed: `docs`.\n\
             Skipped 1 merge check, since no file it watches changed: `rust`.\n\
             Merged {ID} into main with merge commit {}; it is done.\n",
            tip(&root)
        )),
        "{}",
        run.stdout
    );
    assert_eq!(logged(&root), ["docs /docs"]);
    let message = merged_message(&root);
    assert!(
        message.contains(
            "These merge checks passed on this tree:\n- docs\n\
             These merge checks did not run, since no file they watch changed:\n- rust\n"
        ),
        "{message}"
    );
}

/// A base with root check `root` and components `api` and `web`, where
/// `web` has setup, a check run in `src`, and a check narrowed to
/// `web/lint/**`.
fn two_components(root: &Path) {
    let config = format!("components = true\n{}", check("root", &logs("root"), ""));
    append(root, ".atelier/config.toml", &config);
    write(
        root,
        "api/atelier-component.toml",
        &(descriptor("api", "") + &check("tests", &logs("api-tests"), "")),
    );
    write(root, "api/main.rs", "api\n");
    write(
        root,
        "web/atelier-component.toml",
        &(descriptor(
            "web",
            &format!("setup = ['{}', '{}']\n", logs("setup-1"), logs("setup-2")),
        ) + &check("tests", &logs("web-tests"), "cwd = \"src\"\n")
            + &check("lint", &logs("web-lint"), "paths = [\"web/lint/**\"]\n")),
    );
    write(root, "web/src/app.ts", "app\n");
    write(root, "web/lint/rules", "rules\n");
}

#[test]
fn components_run_in_name_order_after_root_checks_with_setup_once_in_their_directory() {
    let scratch = approved(two_components, |root| {
        write(root, "web/src/app.ts", "app 2\n");
        write(root, "api/main.rs", "api 2\n");
    });
    let root = scratch.root();
    assert_eq!(
        forecast(&root),
        "`atelier merge` runs these merge checks on the tree merging makes:\n  root\n  api:tests\n  web:tests\n\
         It skips 1 merge check, since the branch changes no file it watches: `web:lint`.\n"
    );
    let run = merge(&root, None);
    assert_eq!(run.code, 0, "{}", run.stderr);
    assert!(
        run.stdout.starts_with(
            "Ran 3 merge checks on the merged tree; each passed: `root`, `api:tests`, `web:tests`.\n\
             Skipped 1 merge check, since no file it watches changed: `web:lint`.\n"
        ),
        "{}",
        run.stdout
    );
    assert_eq!(
        logged(&root),
        [
            "root /",
            "api-tests /api",
            "setup-1 /web",
            "setup-2 /web",
            "web-tests /web/src"
        ]
    );
    let message = merged_message(&root);
    assert!(
        message.contains(
            "These merge checks passed on this tree:\n- root\n- api:tests\n- web:tests\n\
             These merge checks did not run, since no file they watch changed:\n- web:lint\n"
        ),
        "{message}"
    );
}

#[test]
fn with_no_check_selected_the_merged_tree_is_never_checked_out() {
    let scratch = approved(
        |root| {
            let config = format!(
                "components = true\n{}",
                check("rust", "exit 1", "paths = [\"crates/**\"]\n")
            );
            append(root, ".atelier/config.toml", &config);
            write(
                root,
                "desk/atelier-component.toml",
                &(descriptor("desk", "setup = [\"exit 1\"]\n") + &check("tests", "exit 1", "")),
            );
        },
        |root| write(root, "notes.txt", "notes\n"),
    );
    let root = scratch.root();
    assert_eq!(
        forecast(&root),
        "`atelier merge` runs none of the 2 merge checks configured, since the branch changes no file they watch: `rust`, `desk:tests`.\n"
    );
    // A checkout cannot be added: where Git keeps them is a file.
    let worktrees = PathBuf::from(git(&root, &["rev-parse", "--git-common-dir"]));
    let worktrees = root.join(worktrees).join("worktrees");
    assert!(!worktrees.exists());
    fs::write(&worktrees, "").unwrap();
    let run = merge(&root, None);
    assert_eq!(run.code, 0, "{}", run.stderr);
    assert!(
        run.stdout.starts_with(&format!(
            "0 merge checks ran (2 skipped: no matching files changed): `rust`, `desk:tests`.\n\
             Merged {ID} into main with merge commit {}; it is done.\n",
            tip(&root)
        )),
        "{}",
        run.stdout
    );
    assert!(merged_message(&root).contains(
        "These merge checks did not run, since no file they watch changed:\n- rust\n- desk:tests\n"
    ));
}

#[test]
fn a_selected_check_needs_the_checkout_that_an_unselected_one_never_makes() {
    // The control for the test above: once a check is selected, the same
    // file stops the merge, so that test shows no checkout was made.
    let scratch = approved(
        |root| append(root, ".atelier/config.toml", &check("rust", "true", "")),
        |root| write(root, "notes.txt", "notes\n"),
    );
    let root = scratch.root();
    let worktrees = PathBuf::from(git(&root, &["rev-parse", "--git-common-dir"]));
    fs::write(root.join(worktrees).join("worktrees"), "").unwrap();
    let before = state(&root);
    let run = merge(&root, None);
    assert_ne!(run.code, 0, "{}", run.stdout);
    assert_eq!(state(&root), before);
}

#[test]
fn merging_refuses_two_branches_that_each_add_a_component_of_one_name() {
    for components in ["", "components = true\n"] {
        let scratch = approved(
            |root| {
                append(root, ".atelier/config.toml", components);
                write(root, "readme", "readme\n");
            },
            |root| write(root, "ui/atelier-component.toml", &descriptor("ui", "")),
        );
        let root = scratch.root();
        // Another branch landed a component of the same name elsewhere.
        let base = scratch.worktree("base");
        write(&base, "web/atelier-component.toml", &descriptor("ui", ""));
        on_base(&base, "Add ui");
        let said = "  ui/atelier-component.toml: name: `ui` names the components in ui and web; each component's name is unique\n  \
                    web/atelier-component.toml: name: `ui` names the components in ui and web; each component's name is unique\n";
        assert_eq!(
            forecast(&root),
            format!("`atelier merge` refuses as things stand: merged into main, the branch leaves component descriptors or merge checks that are not valid:\n{said}"),
            "{components}"
        );
        let before = state(&root);
        let run = merge(&root, None);
        assert_eq!(run.code, 1, "{}", run.stdout);
        assert_eq!(
            run.stderr,
            format!(
                "`atelier merge` refused; nothing changed.\n\
                 Merged into main, the branch leaves component descriptors or merge checks that are not valid:\n{said}\
                 Fix them on the branch, as `atelier check` there says, commit, and merge again.\n"
            )
        );
        assert_eq!(state(&root), before);
    }
}

#[test]
fn a_moved_component_runs_from_its_new_place_and_a_deleted_one_is_said_not_to_run() {
    let scratch = approved(
        |root| {
            append(root, ".atelier/config.toml", "components = true\n");
            write(
                root,
                "old/atelier-component.toml",
                &(descriptor("mover", "") + &check("tests", &logs("mover"), "")),
            );
            write(root, "old/file", "file\n");
            write(
                root,
                "gone/atelier-component.toml",
                &(descriptor("gone", "") + &check("tests", "exit 1", "")),
            );
            write(root, "gone/file", "file\n");
            // A file moved out of `lib` into `bin` touches both.
            write(
                root,
                "lib/atelier-component.toml",
                &(descriptor("lib", "") + &check("tests", &logs("lib"), "")),
            );
            write(root, "lib/moving.rs", "moving\n");
            write(
                root,
                "bin/atelier-component.toml",
                &(descriptor("bin", "") + &check("tests", &logs("bin"), "")),
            );
            write(
                root,
                "quiet/atelier-component.toml",
                &(descriptor("quiet", "") + &check("tests", "exit 1", "")),
            );
        },
        |root| {
            git(root, &["mv", "old", "new"]);
            git(root, &["rm", "-rq", "gone"]);
            git(root, &["mv", "lib/moving.rs", "bin/moving.rs"]);
        },
    );
    let root = scratch.root();
    assert_eq!(
        forecast(&root),
        "`atelier merge` runs these merge checks on the tree merging makes:\n  bin:tests\n  lib:tests\n  mover:tests\n\
         It skips 1 merge check, since the branch changes no file it watches: `quiet:tests`.\n\
         It does not run component `gone`'s 1 merge check: the merged tree no longer holds component `gone` at gone/atelier-component.toml.\n"
    );
    let run = merge(&root, None);
    assert_eq!(run.code, 0, "{}", run.stderr);
    assert!(
        run.stdout.starts_with(
            "Ran 3 merge checks on the merged tree; each passed: `bin:tests`, `lib:tests`, `mover:tests`.\n\
             Skipped 1 merge check, since no file it watches changed: `quiet:tests`.\n\
             Component `gone`'s 1 merge check did not run: the merged tree no longer holds component `gone` at gone/atelier-component.toml.\n"
        ),
        "{}",
        run.stdout
    );
    assert_eq!(logged(&root), ["bin /bin", "lib /lib", "mover /new"]);
    assert!(merged_message(&root).contains(
        "These components left the merged tree, so their merge checks did not run:\n- gone (gone/atelier-component.toml)\n"
    ));
}

#[test]
fn a_component_renamed_in_place_is_said_to_leave_its_path_which_still_holds_a_descriptor() {
    let scratch = approved(
        |root| {
            append(root, ".atelier/config.toml", "components = true\n");
            write(
                root,
                "svc/atelier-component.toml",
                &(descriptor("old", "") + &check("strict", "exit 13", "")),
            );
        },
        |root| {
            write(
                root,
                "svc/atelier-component.toml",
                &(descriptor("new", "") + &check("replacement", "true", "")),
            );
        },
    );
    let root = scratch.root();
    assert_eq!(
        forecast(&root),
        "`atelier merge` runs these merge checks on the tree merging makes:\n  new:replacement\n\
         It does not run component `old`'s 1 merge check: the merged tree no longer holds component `old` at svc/atelier-component.toml.\n"
    );
    let run = merge(&root, None);
    assert_eq!(run.code, 0, "{}", run.stderr);
    assert!(
        run.stdout.starts_with(
            "Ran 1 merge check on the merged tree; it passed: `new:replacement`.\n\
             Component `old`'s 1 merge check did not run: the merged tree no longer holds component `old` at svc/atelier-component.toml.\n"
        ),
        "{}",
        run.stdout
    );
    // The path still holds a descriptor: the renamed component's.
    assert!(git(&root, &["show", "main:svc/atelier-component.toml"]).contains("name = \"new\""));
}

#[test]
fn the_config_runs_every_check_and_a_descriptor_runs_its_components_checks() {
    let base = |root: &Path| {
        let config = format!(
            "components = true\n{}",
            check("scoped", &logs("scoped"), "paths = [\"src/**\"]\n")
        );
        append(root, ".atelier/config.toml", &config);
        write(
            root,
            "web/atelier-component.toml",
            &(descriptor("web", "")
                + &check("narrow", &logs("narrow"), "paths = [\"web/only/**\"]\n")),
        );
        write(
            root,
            "api/atelier-component.toml",
            &(descriptor("api", "") + &check("tests", &logs("api"), "")),
        );
    };
    let scratch = approved(base, |root| {
        append(root, ".atelier/config.toml", "# a comment\n");
    });
    let root = scratch.root();
    let run = merge(&root, None);
    assert_eq!(run.code, 0, "{}", run.stderr);
    assert_eq!(logged(&root), ["scoped /", "api /api", "narrow /web"]);

    let scratch = approved(base, |root| {
        let described = descriptor("web", "description = \"The web app\"\n");
        write(
            root,
            "web/atelier-component.toml",
            &(described + &check("narrow", &logs("narrow"), "paths = [\"web/only/**\"]\n")),
        );
    });
    let root = scratch.root();
    let run = merge(&root, None);
    assert_eq!(run.code, 0, "{}", run.stderr);
    assert_eq!(logged(&root), ["narrow /web"]);
    assert!(
        run.stdout.contains(
            "Skipped 2 merge checks, since no file they watch changed: `scoped`, `api:tests`.\n"
        ),
        "{}",
        run.stdout
    );
}

#[test]
fn a_descriptor_is_code_so_a_records_branch_cannot_change_one() {
    let scratch = Scratch::new(&[]);
    let root = scratch.root();
    write(&root, "web/atelier-component.toml", &descriptor("web", ""));
    on_base(&root, "Add web");
    assert_eq!(
        atelier(&root, "t1", &["start", "--backlog", "notes"]).code,
        0
    );
    append(
        &root,
        "web/atelier-component.toml",
        "description = \"Web\"\n",
    );
    git(&root, &["commit", "-qam", "Describe web"]);
    let run = merge(&root, None);
    assert_eq!(run.code, 1, "{}", run.stdout);
    assert!(
        run.stderr.contains("web/atelier-component.toml"),
        "{}",
        run.stderr
    );
}

#[test]
fn a_branch_cannot_loosen_an_existing_components_checks_but_a_new_component_runs_its_own() {
    let scratch = approved(
        |root| {
            append(root, ".atelier/config.toml", "components = true\n");
            write(
                root,
                "web/atelier-component.toml",
                &(descriptor("web", "") + &check("tests", "echo strict; exit 3", "")),
            );
        },
        |root| {
            // The branch rewrites the check to pass, and adds a component.
            write(
                root,
                "web/atelier-component.toml",
                &(descriptor("web", "") + &check("tests", "true", "")),
            );
            write(
                root,
                "api/atelier-component.toml",
                &(descriptor("api", "") + &check("tests", &logs("api"), "")),
            );
        },
    );
    let root = scratch.root();
    let before = state(&root);
    let run = merge(&root, None);
    assert_eq!(run.code, 1, "{}", run.stdout);
    assert!(
        run.stderr.starts_with(&format!(
            "`atelier merge` refused: the merge check `web:tests` (`echo strict; exit 3`) failed (exit 3) on {ID} merged into main. Nothing changed.\n\
             The end of its output:\n  strict\n"
        )),
        "{}",
        run.stderr
    );
    assert!(
        run.stderr
            .ends_with("ATELIER_SKIP='web:tests: <why it may fail>' in front of it.\n"),
        "{}",
        run.stderr
    );
    // The new component ran first, being first by name.
    assert_eq!(logged(&root), ["api /api"]);
    assert_eq!(state(&root), before);
}

#[test]
fn a_check_whose_directory_is_missing_fails_and_a_failed_setup_stops_its_components_checks() {
    let scratch = approved(
        |root| {
            append(root, ".atelier/config.toml", "components = true\n");
            write(
                root,
                "web/atelier-component.toml",
                &(descriptor("web", "") + &check("tests", "true", "cwd = \"missing\"\n")),
            );
            write(
                root,
                "api/atelier-component.toml",
                &(descriptor("api", "setup = [\"echo no network; exit 4\"]\n")
                    + &check("tests", &logs("api"), "")),
            );
        },
        |root| {
            write(root, "web/app", "app\n");
            write(root, "api/app", "app\n");
        },
    );
    let root = scratch.root();
    let run = merge(&root, None);
    assert_eq!(run.code, 1, "{}", run.stdout);
    assert!(
        run.stderr.starts_with(&format!(
            "`atelier merge` refused: the merge check `api:setup` (`echo no network; exit 4`) failed (exit 4) on {ID} merged into main. Nothing changed.\n"
        )),
        "{}",
        run.stderr
    );
    let run = merge(&root, Some("api:setup: the registry is down"));
    assert_eq!(run.code, 1, "{}", run.stdout);
    assert!(
        run.stderr.starts_with(&format!(
            "`atelier merge` refused: the merge check `web:tests` (`true`) failed (its directory web/missing is not in the merged tree) on {ID} merged into main. Nothing changed.\n\
             Fix it on branch {ID}"
        )),
        "{}",
        run.stderr
    );
    let reason = "api:setup: the registry is down; web:tests: its directory moves next";
    let run = merge(&root, Some(reason));
    assert_eq!(run.code, 0, "{}", run.stderr);
    // No check of the component whose setup failed ran.
    assert_eq!(logged(&root), Vec::<String>::new());
    assert!(
        run.stdout.ends_with(
            "The merge went ahead past failed merge checks, as ATELIER_SKIP's reason asked: \
             `api:setup` failed (exit 4), and `api:tests` did not run, since `api:setup` failed, \
             and `web:tests` failed (its directory web/missing is not in the merged tree).\n"
        ),
        "{}",
        run.stdout
    );
    // Of the checks that ran, none passed; the one whose setup failed is
    // not counted as run.
    assert!(
        run.stdout
            .contains("\nRan 1 merge check on the merged tree; none passed.\n"),
        "{}",
        run.stdout
    );
    // The commit message files each outcome apart: a check that did not
    // run is not filed as failed.
    let message = merged_message(&root);
    assert!(
        message.contains(
            "These merge checks failed on this tree, and ATELIER_SKIP passed them (see Atelier-Skip):\n\
             - api:setup (exit 4)\n\
             - web:tests (its directory web/missing is not in the merged tree)\n\
             These merge checks did not run, since their component's setup failed:\n\
             - api:tests (api:setup failed)\n"
        ),
        "{message}"
    );
    assert!(!message.contains("passed on this tree"), "{message}");
}

#[test]
fn a_reason_naming_one_check_never_passes_another_whose_identity_it_begins_or_ends_with() {
    let scratch = approved(
        |root| {
            let config = format!(
                "components = true\n{}{}",
                check("desk", "exit 3", ""),
                check("setup", "exit 5", "")
            );
            append(root, ".atelier/config.toml", &config);
            write(
                root,
                "desk/atelier-component.toml",
                &(descriptor("desk", "") + &check("tests", "exit 4", "")),
            );
        },
        |root| write(root, "desk/app", "app\n"),
    );
    let root = scratch.root();
    let before = state(&root);
    // Named for the component's check, it does not pass the root check
    // `desk`, which runs first; nor does `desk:setup:` pass the root check
    // `setup`.
    for reason in ["desk:tests: flaky", "desk:setup: down", "desk:tests:flaky"] {
        let run = merge(&root, Some(reason));
        assert_eq!(run.code, 1, "{reason}: {}", run.stdout);
        assert!(
            run.stderr.starts_with(
                "`atelier merge` refused: the merge check `desk` (`exit 3`) failed (exit 3)"
            ),
            "{reason}: {}",
            run.stderr
        );
        assert!(
            run.stderr.contains("its reason does not name this check"),
            "{}",
            run.stderr
        );
        assert_eq!(state(&root), before);
    }
    // Named for the root check, it does not pass the component's.
    let run = merge(&root, Some("desk: flaky; setup: flaky"));
    assert_eq!(run.code, 1, "{}", run.stdout);
    assert!(
        run.stderr.starts_with(
            "`atelier merge` refused: the merge check `desk:tests` (`exit 4`) failed (exit 4)"
        ),
        "{}",
        run.stderr
    );
    assert!(
        run.stderr
            .contains("ATELIER_SKIP='desk:tests: <why it may fail>'"),
        "{}",
        run.stderr
    );
    assert_eq!(state(&root), before);
    // Each named, each passes.
    let run = merge(&root, Some("desk: flaky; setup: flaky; desk:tests: flaky"));
    assert_eq!(run.code, 0, "{}", run.stderr);
    assert!(
        run.stdout.ends_with(
            "as ATELIER_SKIP's reason asked: `desk` failed (exit 3), and `setup` failed (exit 5), and `desk:tests` failed (exit 4).\n"
        ),
        "{}",
        run.stdout
    );
}

#[test]
fn status_and_merge_agree_on_a_branch_the_base_moved_past() {
    let base = |root: &Path| {
        append(root, ".atelier/config.toml", "components = true\n");
        for name in ["api", "ui"] {
            write(
                root,
                &format!("{name}/atelier-component.toml"),
                &(descriptor(name, "") + &check("tests", &logs(name), "")),
            );
        }
        write(root, "shared.txt", "one\n");
    };
    let scratch = approved(base, |root| write(root, "ui/file", "ui\n"));
    let root = scratch.root();
    // The base gains a change to api after the branch forked.
    let moved = scratch.worktree("base");
    write(&moved, "api/file", "api\n");
    on_base(&moved, "Change api");
    let said = "`atelier merge` runs these merge checks on the tree merging makes:\n  ui:tests\n\
                It skips 1 merge check, since the branch changes no file it watches: `api:tests`.\n";
    assert_eq!(forecast(&root), said);
    let run = merge(&root, None);
    assert_eq!(run.code, 0, "{}", run.stderr);
    assert_eq!(logged(&root), ["ui /ui"]);

    // Where the branch conflicts with the base, the forecast is from what
    // the branch changed since it forked, and says so.
    let scratch = approved(base, |root| write(root, "shared.txt", "branch\n"));
    let root = scratch.root();
    let moved = scratch.worktree("base");
    write(&moved, "shared.txt", "base\n");
    write(&moved, "api/file", "api\n");
    on_base(&moved, "Change shared and api");
    assert_eq!(
        forecast(&root),
        "`atelier merge` runs none of the 2 merge checks configured, since the branch changes no file they watch: `api:tests`, `ui:tests`.\n\
         The branch does not merge cleanly into main, so this forecast is from its changes since it forked.\n"
    );
}

#[test]
fn a_diff_that_fails_refuses_the_merge_rather_than_skip_a_check() {
    let scratch = approved(
        |root| {
            append(
                root,
                ".atelier/config.toml",
                &check("rust", "true", "paths = [\"src/**\"]\n"),
            )
        },
        |root| write(root, "src/lib.rs", "lib\n"),
    );
    let root = scratch.root();
    // Every `git diff` with a difference now fails: its order file is not
    // there. (`components::select` failing alone is tested in
    // atelier-core's tests/components.rs.)
    git(&root, &["config", "diff.orderFile", "/nonexistent/order"]);
    let before = state(&root);
    let run = merge(&root, None);
    assert_ne!(run.code, 0, "{}", run.stdout);
    assert!(run.stderr.contains("orderfile"), "{}", run.stderr);
    assert!(!run.stdout.contains("Merged"), "{}", run.stdout);
    assert_eq!(state(&root), before);
}

/// `[[merge_check]]` known by its command `run`, with `more` lines after.
fn unnamed(run: &str, more: &str) -> String {
    format!("\n[[merge_check]]\nrun = '{run}'\n{more}")
}

/// A nested repository at `vendor/lib` with one commit, which `git add`
/// records as a submodule pointer.
fn vendor(root: &Path) {
    let lib = root.join("vendor/lib");
    fs::create_dir_all(&lib).unwrap();
    git(&lib, &["init", "-q", "-b", "main"]);
    fs::write(lib.join("lib.rs"), "one\n").unwrap();
    git(&lib, &["add", "-A"]);
    git(&lib, &["commit", "-qm", "one"]);
}

/// A new commit in the nested repository, staged as its new pointer.
fn bump_vendor(root: &Path) -> String {
    let lib = root.join("vendor/lib");
    fs::write(lib.join("lib.rs"), "two\n").unwrap();
    git(&lib, &["commit", "-qam", "two"]);
    let tip = git(&lib, &["rev-parse", "HEAD"]);
    git(
        root,
        &[
            "update-index",
            "--cacheinfo",
            &format!("160000,{tip},vendor/lib"),
        ],
    );
    tip
}

fn vendor_check(root: &Path) {
    append(
        root,
        ".atelier/config.toml",
        &check("vendor", "exit 12", "paths = [\"vendor/**\"]\n"),
    );
    vendor(root);
}

/// `merge` refuses on the check `vendor`, which a changed submodule
/// pointer selects, and `status` forecasts it.
fn vendor_runs(root: &Path) {
    assert_eq!(
        forecast(root),
        "`atelier merge` runs these merge checks on the tree merging makes:\n  vendor\n"
    );
    let before = state(root);
    let run = merge(root, None);
    assert_eq!(run.code, 1, "{}", run.stdout);
    assert!(
        run.stderr.starts_with(
            "`atelier merge` refused: the merge check `vendor` (`exit 12`) failed (exit 12)"
        ),
        "{}",
        run.stderr
    );
    assert_eq!(state(root), before);
}

#[test]
fn a_branch_cannot_hide_its_submodule_change_with_gitmodules() {
    let scratch = approved(vendor_check, |root| {
        write(
            root,
            ".gitmodules",
            "[submodule \"vendor/lib\"]\n\tpath = vendor/lib\n\turl = ./vendor/lib\n\tignore = all\n",
        );
        let tip = bump_vendor(root);
        // The branch's commit holds the new pointer.
        assert!(git(root, &["ls-files", "-s", "vendor/lib"]).contains(&tip));
    });
    let root = scratch.root();
    let pointer = git(&root, &["ls-tree", "HEAD", "vendor/lib"]);
    assert_ne!(pointer, git(&root, &["ls-tree", "main", "vendor/lib"]));
    vendor_runs(&root);
}

#[test]
fn local_config_cannot_hide_a_submodule_change_from_selection() {
    let scratch = approved(vendor_check, |root| {
        bump_vendor(root);
    });
    let root = scratch.root();
    git(&root, &["config", "diff.ignoreSubmodules", "all"]);
    vendor_runs(&root);
}

#[test]
fn a_records_branch_that_changes_a_hidden_submodule_pointer_is_refused_as_code() {
    let scratch = Scratch::new(&[]);
    let root = scratch.root();
    vendor(&root);
    on_base(&root, "Add vendor");
    assert_eq!(
        atelier(&root, "t1", &["start", "--backlog", "notes"]).code,
        0
    );
    bump_vendor(&root);
    git(&root, &["commit", "-qm", "Bump vendor"]);
    git(&root, &["config", "diff.ignoreSubmodules", "all"]);
    let run = merge(&root, None);
    assert_eq!(run.code, 1, "{}", run.stdout);
    assert!(
        run.stderr
            .contains("changes these against main:\n  vendor/lib\n"),
        "{}",
        run.stderr
    );
}

#[test]
fn one_reason_names_one_check_even_where_its_command_holds_another_identity() {
    // A root check `false`, and a component's unnamed check whose command
    // ends in `false`: the reason naming the component's names only it.
    let scratch = approved(
        |root| {
            let config = format!("components = true\n{}", check("false", "exit 3", ""));
            append(root, ".atelier/config.toml", &config);
            write(
                root,
                "desk/atelier-component.toml",
                &(descriptor("desk", "") + &unnamed("printf x; false", "")),
            );
        },
        |root| write(root, "desk/app", "app\n"),
    );
    let root = scratch.root();
    let before = state(&root);
    let run = merge(&root, Some("desk:printf x; false: expected flaky"));
    assert_eq!(run.code, 1, "{}", run.stdout);
    assert!(
        run.stderr.starts_with(
            "`atelier merge` refused: the merge check `false` (`exit 3`) failed (exit 3)"
        ),
        "{}",
        run.stderr
    );
    assert_eq!(state(&root), before);
    // Named apart, both pass.
    let run = merge(
        &root,
        Some("false: ruled flaky; desk:printf x; false: expected flaky"),
    );
    assert_eq!(run.code, 0, "{}", run.stderr);

    // Across components: `desk:echo tail:nope; false` holds `tail:nope;
    // false`, component tail's check.
    let scratch = approved(
        |root| {
            append(root, ".atelier/config.toml", "components = true\n");
            write(
                root,
                "desk/atelier-component.toml",
                &(descriptor("desk", "") + &unnamed("echo tail:nope; false", "")),
            );
            write(
                root,
                "tail/atelier-component.toml",
                &(descriptor("tail", "") + &unnamed("nope; false", "")),
            );
        },
        |root| {
            write(root, "desk/app", "app\n");
            write(root, "tail/app", "app\n");
        },
    );
    let root = scratch.root();
    let before = state(&root);
    let run = merge(&root, Some("desk:echo tail:nope; false: flaky"));
    assert_eq!(run.code, 1, "{}", run.stdout);
    assert!(
        run.stderr.starts_with(
            "`atelier merge` refused: the merge check `tail:nope; false` (`nope; false`) failed"
        ),
        "{}",
        run.stderr
    );
    assert_eq!(state(&root), before);

    // Text inside a named identity names nothing: `true desk` passes,
    // `desk` fails, and a reason naming `true desk` does not name `desk`.
    let scratch = approved(
        |root| {
            let config = unnamed("true desk", "") + &check("desk", "exit 3", "");
            append(root, ".atelier/config.toml", &config);
        },
        |root| write(root, "app", "app\n"),
    );
    let root = scratch.root();
    let before = state(&root);
    let run = merge(&root, Some("true desk: flaky"));
    assert_eq!(run.code, 1, "{}", run.stdout);
    assert!(
        run.stderr.starts_with(
            "`atelier merge` refused: the merge check `desk` (`exit 3`) failed (exit 3)"
        ),
        "{}",
        run.stderr
    );
    assert_eq!(state(&root), before);
}

#[test]
fn a_reason_for_one_check_names_nothing_that_starts_inside_its_identity() {
    // `tail: flaky` starts inside `false tail: flaky: expected`, the reason
    // written for `false tail`.
    let scratch = approved(
        |root| {
            let config = unnamed("false tail", "") + &unnamed("tail: flaky", "");
            append(root, ".atelier/config.toml", &config);
        },
        |root| write(root, "app", "app\n"),
    );
    let root = scratch.root();
    let before = state(&root);
    let run = merge(&root, Some("false tail: flaky: expected"));
    assert_eq!(run.code, 1, "{}", run.stdout);
    assert!(
        run.stdout
            .starts_with("Skipped with ATELIER_SKIP: The merge check `false tail` failed (exit 1)"),
        "{}",
        run.stdout
    );
    assert!(
        run.stderr
            .starts_with("`atelier merge` refused: the merge check `tail: flaky` failed"),
        "{}",
        run.stderr
    );
    assert!(
        run.stderr.contains("its reason does not name this check"),
        "{}",
        run.stderr
    );
    assert_eq!(state(&root), before);
    let run = merge(&root, Some("false tail: expected; tail: flaky: expected"));
    assert_eq!(run.code, 0, "{}", run.stderr);
}

/// The value the shell gives `ATELIER_SKIP` when the hint at the end of
/// `stderr`, `ATELIER_SKIP=<word> in front of it.`, is typed as printed.
fn hinted_reason(stderr: &str) -> String {
    let at = stderr.rfind("ATELIER_SKIP=").expect(stderr);
    let hint = &stderr[at..];
    let assignment = &hint[..hint.find(" in front of it.").expect(stderr)];
    let output = std::process::Command::new("sh")
        .arg("-c")
        .arg(format!(r#"{assignment} sh -c 'printf %s "$ATELIER_SKIP"'"#))
        .output()
        .unwrap();
    assert!(output.status.success(), "{output:?}");
    String::from_utf8(output.stdout).unwrap()
}

#[test]
fn the_hint_for_each_check_names_it_apart_from_one_that_adds_a_colon() {
    // Each fails, `false:` as a command not found. Each hint, typed as
    // printed, names its check alone: the next check still refuses the
    // merge, and all four hints together pass.
    let checks = ["false", "false:", "false # gate", "false # gate:"];
    let scratch = approved(
        |root| {
            let config: String = checks.iter().map(|run| unnamed(run, "")).collect();
            append(root, ".atelier/config.toml", &config);
        },
        |root| write(root, "app", "app\n"),
    );
    let root = scratch.root();
    let before = state(&root);
    let mut reasons: Vec<String> = Vec::new();
    for (index, check) in checks.iter().enumerate() {
        let joined = reasons.join("; ");
        let run = merge(&root, (!joined.is_empty()).then_some(joined.as_str()));
        assert_eq!(run.code, 1, "{}", run.stdout);
        assert!(
            run.stderr.starts_with(&format!(
                "`atelier merge` refused: the merge check `{check}` failed (exit"
            )),
            "{check}: {}",
            run.stderr
        );
        assert_eq!(state(&root), before);
        let reason = hinted_reason(&run.stderr);
        assert_eq!(reason, format!("{check}: <why it may fail>"));
        // Alone, the hint names its own check and no other: the checks
        // before it fail again, refused by name.
        if index > 0 {
            let run = merge(&root, Some(&reason));
            assert!(
                run.stderr.starts_with(&format!(
                    "`atelier merge` refused: the merge check `{}` failed",
                    checks[0]
                )),
                "{reason}: {}",
                run.stderr
            );
        }
        reasons.push(reason);
    }
    let run = merge(&root, Some(&reasons.join("; ")));
    assert_eq!(run.code, 0, "{}", run.stderr);
    assert!(
        run.stdout.ends_with(
            "as ATELIER_SKIP's reason asked: `false` failed (exit 1), and `false:` failed (exit 127), \
             and `false # gate` failed (exit 1), and `false # gate:` failed (exit 1).\n"
        ),
        "{}",
        run.stdout
    );
}

#[test]
fn identities_equal_once_whitespace_is_one_line_or_taken_by_setup_are_refused_before_any_check_runs(
) {
    let cases: [(&str, String, &str); 4] = [
        // Two commands that differ only in whitespace.
        (
            "components = true\n",
            descriptor("desk", "") + &unnamed(&logs("a"), "") + &unnamed(&logs("a").replace(' ', "  "), ""),
            "desk/atelier-component.toml: merge_check 2: `echo a $(pwd) >> \"$LOG\"` names another check too, so ATELIER_SKIP could not tell them apart; give each a distinct `name`",
        ),
        // An unnamed component check whose command is `setup`.
        (
            "components = true\n",
            descriptor("desk", "") + &unnamed("setup", ""),
            "desk/atelier-component.toml: merge_check 1: run: an unnamed check is known by its command, and `setup` names a component's setup commands; give the check a `name`",
        ),
        // A root check whose command is a component's setup identity.
        (
            "components = true\n\n[[merge_check]]\nrun = \"desk:setup\"\n",
            descriptor("desk", "setup = [\"exit 4\"]\n") + &check("tests", &logs("tests"), ""),
            ".atelier/config.toml: merge_check 1: `desk:setup` is also a component check's or setup's identity, so ATELIER_SKIP could not tell them apart; give the root check a `name`",
        ),
        // The same, whitespace apart.
        (
            "components = true\n\n[[merge_check]]\nrun = \"desk:tests  \"\n",
            descriptor("desk", "") + &check("tests", &logs("tests"), ""),
            ".atelier/config.toml: merge_check 1: `desk:tests` is also a component check's or setup's identity, so ATELIER_SKIP could not tell them apart; give the root check a `name`",
        ),
    ];
    for (config, desk, problem) in cases {
        let scratch = approved(
            |root| append(root, ".atelier/config.toml", config),
            |root| {
                write(root, "desk/atelier-component.toml", &desk);
                write(root, "desk/app", "app\n");
            },
        );
        let root = scratch.root();
        let before = state(&root);
        let run = merge(&root, Some("desk:setup: down"));
        assert_eq!(run.code, 1, "{config}{desk}: {}", run.stdout);
        assert!(
            run.stderr.contains(&format!("\n  {problem}\n")),
            "{}",
            run.stderr
        );
        assert_eq!(logged(&root), Vec::<String>::new());
        assert_eq!(state(&root), before);
    }
}

#[test]
fn merge_reports_every_outcome_apart_in_its_output_and_its_commit() {
    let scratch = approved(
        |root| {
            let config = format!(
                "components = true\n{}{}",
                check("passed", "true", ""),
                check("failed", "false", "")
            );
            append(root, ".atelier/config.toml", &config);
            write(
                root,
                "desk/atelier-component.toml",
                &(descriptor("desk", "") + &check("tests", "true", "")),
            );
            write(
                root,
                "api/atelier-component.toml",
                &(descriptor("api", "setup = [\"exit 4\"]\n") + &check("tests", "true", "")),
            );
            write(
                root,
                "web/atelier-component.toml",
                &(descriptor("web", "") + &check("tests", "true", "")),
            );
        },
        |root| {
            write(root, "desk/app", "app\n");
            write(root, "api/app", "app\n");
        },
    );
    let root = scratch.root();
    let run = merge(
        &root,
        Some("failed: expected flaky; api:setup: registry down"),
    );
    assert_eq!(run.code, 0, "{}", run.stderr);
    let skip = |rule: &str| {
        format!(
            "Skipped with ATELIER_SKIP: {rule}: failed: expected flaky; api:setup: registry down\n"
        )
    };
    assert!(
        run.stdout.starts_with(&format!(
            "{}{}Ran 3 merge checks on the merged tree; 2 passed: `passed`, `desk:tests`.\n\
             Skipped 1 merge check, since no file it watches changed: `web:tests`.\n\
             Merged {ID} into main with merge commit {}; it is done.\n",
            skip("The merge check `failed` failed (exit 1), and the merge went ahead"),
            skip("The merge check `api:setup` failed (exit 4), and the merge went ahead"),
            tip(&root)
        )),
        "{}",
        run.stdout
    );
    assert!(
        run.stdout.ends_with(
            "The merge went ahead past failed merge checks, as ATELIER_SKIP's reason asked: \
             `failed` failed (exit 1), and `api:setup` failed (exit 4), and `api:tests` did not run, since `api:setup` failed.\n"
        ),
        "{}",
        run.stdout
    );
    let message = merged_message(&root);
    assert!(
        message.contains(
            "These merge checks passed on this tree:\n- passed\n- desk:tests\n\
             These merge checks failed on this tree, and ATELIER_SKIP passed them (see Atelier-Skip):\n\
             - failed (exit 1)\n- api:setup (exit 4)\n\
             These merge checks did not run, since their component's setup failed:\n\
             - api:tests (api:setup failed)\n\
             These merge checks did not run, since no file they watch changed:\n- web:tests\n"
        ),
        "{message}"
    );
}

#[test]
fn a_scoped_policy_lists_what_passed_even_where_this_merge_selected_every_check() {
    // Components unset, but the root checks have `paths`, so the policy is
    // past 0.10.0's: its outcome list is said, though both checks ran.
    let scratch = approved(
        |root| {
            let config = check("passed", "true", "paths = [\"desk/**\"]\n")
                + &check("failed", "false", "paths = [\"desk/**\"]\n");
            append(root, ".atelier/config.toml", &config);
        },
        |root| write(root, "desk/file", "file\n"),
    );
    let root = scratch.root();
    let run = merge(&root, Some("failed: expected flaky"));
    assert_eq!(run.code, 0, "{}", run.stderr);
    assert!(
        run.stdout.contains(&format!(
            "Ran 2 merge checks on the merged tree; 1 passed: `passed`.\n\
             Merged {ID} into main with merge commit {}; it is done.\n",
            tip(&root)
        )),
        "{}",
        run.stdout
    );
}

#[test]
fn a_descriptor_under_the_records_directory_is_refused() {
    let problem = ".atelier/notes/atelier-component.toml: a component's descriptor cannot sit under .atelier/: that directory holds the records and config.toml, and no component";
    // By `atelier check` in the checkout.
    let scratch = Scratch::new(&[]);
    let root = scratch.root();
    write(
        &root,
        ".atelier/notes/atelier-component.toml",
        &descriptor("notes", ""),
    );
    let run = atelier(&root, "t1", &["check"]);
    assert_ne!(run.code, 0, "{}", run.stdout);
    assert!(
        format!("{}{}", run.stdout, run.stderr).contains(problem),
        "{}{}",
        run.stdout,
        run.stderr
    );
    // And by the merged tree's validation, on a records branch.
    let scratch = Scratch::new(&[]);
    let root = scratch.root();
    assert_eq!(
        atelier(&root, "t1", &["start", "--backlog", "notes"]).code,
        0
    );
    write(
        &root,
        ".atelier/notes/atelier-component.toml",
        &descriptor("notes", ""),
    );
    git(&root, &["add", "-A"]);
    git(&root, &["commit", "-qm", "A component among the records"]);
    let before = git(&root, &["rev-parse", "main"]);
    let run = merge(&root, None);
    assert_eq!(run.code, 1, "{}", run.stdout);
    assert!(
        run.stderr.contains(&format!("\n  {problem}\n")),
        "{}",
        run.stderr
    );
    assert_eq!(git(&root, &["rev-parse", "main"]), before);
}

#[test]
fn a_check_whose_directory_links_out_of_the_merged_tree_fails_by_name() {
    let outside = TempDirOutside::new();
    let target = outside.0.path().to_path_buf();
    let scratch = approved(
        |root| {
            append(root, ".atelier/config.toml", "components = true\n");
            write(
                root,
                "web/atelier-component.toml",
                &(descriptor("web", "") + &check("tests", &logs("web"), "cwd = \"out\"\n")),
            );
            std::os::unix::fs::symlink(&target, root.join("web/out")).unwrap();
            // One that resolves inside the tree stays allowed.
            write(
                root,
                "api/atelier-component.toml",
                &(descriptor("api", "") + &check("tests", &logs("api"), "cwd = \"in\"\n")),
            );
            fs::create_dir_all(root.join("api/real")).unwrap();
            write(root, "api/real/file", "file\n");
            std::os::unix::fs::symlink("real", root.join("api/in")).unwrap();
        },
        |root| {
            write(root, "web/app", "app\n");
            write(root, "api/app", "app\n");
        },
    );
    let root = scratch.root();
    let before = state(&root);
    let run = merge(&root, None);
    assert_eq!(run.code, 1, "{}", run.stdout);
    assert!(
        run.stderr.starts_with(&format!(
            "`atelier merge` refused: the merge check `web:tests` (`{}`) failed (its directory web/out leaves the merged tree through a symbolic link) on {ID} merged into main. Nothing changed.\n",
            logs("web")
        )),
        "{}",
        run.stderr
    );
    // The check inside ran from the link's target; the one outside never ran.
    assert_eq!(logged(&root), ["api /api/real"]);
    assert_eq!(state(&root), before);
}

/// A directory outside every repository, removed when dropped.
struct TempDirOutside(tempfile::TempDir);

impl TempDirOutside {
    fn new() -> Self {
        TempDirOutside(tempfile::TempDir::new().unwrap())
    }
}
