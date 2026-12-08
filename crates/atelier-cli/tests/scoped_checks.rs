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
         It does not run component `gone`'s 1 merge check: the merged tree no longer holds gone/atelier-component.toml.\n"
    );
    let run = merge(&root, None);
    assert_eq!(run.code, 0, "{}", run.stderr);
    assert!(
        run.stdout.starts_with(
            "Ran 3 merge checks on the merged tree; each passed: `bin:tests`, `lib:tests`, `mover:tests`.\n\
             Skipped 1 merge check, since no file it watches changed: `quiet:tests`.\n\
             Component `gone`'s 1 merge check did not run: the merged tree no longer holds gone/atelier-component.toml.\n"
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
    assert!(!run.stdout.contains("passed"), "{}", run.stdout);
    let message = merged_message(&root);
    assert!(
        message.contains(
            "These merge checks failed on this tree, and ATELIER_SKIP passed them (see Atelier-Skip):\n\
             - api:setup (exit 4)\n\
             - api:tests (did not run, since api:setup failed)\n\
             - web:tests (its directory web/missing is not in the merged tree)\n"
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
