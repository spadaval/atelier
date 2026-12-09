//! The read-only component views (atelier-nxxq): `atelier affected`, the
//! `Components:` line of `show`, and `log --component`. Each reads the
//! selection or the touched components the earlier items compute; these
//! tests pin what each prints and that it agrees with `merge`.

mod common;

use common::*;
use std::fs;
use std::os::unix::ffi::OsStrExt;
use std::path::{Path, PathBuf};

const OTHER: &str = "demo-cd34";

/// A check that logs `what` to `$LOG`.
fn logs(what: &str) -> String {
    format!("echo {what} >> \"$LOG\"")
}

/// `[[merge_check]]` named `name`, running `run`, with `more` lines after.
fn check(name: &str, run: &str, more: &str) -> String {
    format!("\n[[merge_check]]\nname = \"{name}\"\nrun = '{run}'\n{more}")
}

fn write(root: &Path, path: &str, text: &str) {
    let path = root.join(path);
    fs::create_dir_all(path.parent().unwrap()).unwrap();
    fs::write(path, text).unwrap();
}

/// The component `name` in `dir`, with one check, `tests`, that logs it.
fn component(root: &Path, dir: &str, name: &str) {
    write(
        root,
        &format!("{dir}/atelier-component.toml"),
        &(format!("schema_version = 3\nname = \"{name}\"\n") + &check("tests", &logs(name), "")),
    );
}

/// A base with `components = true` and components `api` and `ui`, and the
/// items [`ID`] and [`OTHER`] open.
fn base() -> Scratch {
    let scratch = Scratch::new(&[(ID, "open"), (OTHER, "open")]);
    let root = scratch.root();
    append(&root, ".atelier/config.toml", "components = true\n");
    component(&root, "api", "api");
    component(&root, "ui", "ui");
    write(&root, "shared.txt", "one\n");
    on_base(&root, "Configure");
    scratch
}

/// Starts `id` as t1 and commits `change` on its branch.
fn started(root: &Path, id: &str, change: impl Fn(&Path)) {
    let run = atelier(root, "t1", &["start", id]);
    assert_eq!(run.code, 0, "{}", run.stderr);
    change(root);
    git(root, &["add", "-A"]);
    git(root, &["commit", "-q", "--allow-empty", "-m", "Change"]);
}

/// Ticks `id`'s Done when lines, submits it as t1 and approves it as t2.
fn approve(root: &Path, id: &str) {
    let path = root.join(item_path(id));
    let ticked = fs::read_to_string(&path).unwrap().replace("- [ ]", "- [x]");
    fs::write(&path, ticked + "\nIt is done.\n").unwrap();
    let run = atelier(root, "t1", &["submit"]);
    assert_eq!(run.code, 0, "{}", run.stderr);
    assert_eq!(atelier(root, "t2", &["review", id]).code, 0);
    let run = verdict(root, "t2", &["verdict", "approve"]);
    assert_eq!(run.code, 0, "{}", run.stderr);
}

fn log_path(root: &Path) -> PathBuf {
    root.parent().unwrap().join("log")
}

/// `atelier merge` as t1, its checks logging to [`log_path`].
fn merge(root: &Path) -> Run {
    let output = atelier_command(root, "t1", &["merge"])
        .env("LOG", log_path(root))
        .output()
        .unwrap();
    Run {
        code: output.status.code().unwrap_or(-1),
        stdout: String::from_utf8(output.stdout).unwrap(),
        stderr: String::from_utf8(output.stderr).unwrap(),
    }
}

fn logged(root: &Path) -> String {
    fs::read_to_string(log_path(root)).unwrap_or_default()
}

/// Starts, approves and merges `id`, with `change` on its branch.
fn merged(root: &Path, id: &str, change: impl Fn(&Path)) {
    started(root, id, change);
    approve(root, id);
    let run = merge(root);
    assert_eq!(run.code, 0, "{}{}", run.stdout, run.stderr);
}

fn short(root: &Path, rev: &str) -> String {
    git(root, &["rev-parse", "--short=7", rev])
}

/// `show <id>`'s line that starts `Components:`, if it has one.
fn components_line(root: &Path, id: &str) -> Option<String> {
    let run = atelier(root, "t1", &["show", id]);
    assert_eq!(run.code, 0, "{}", run.stderr);
    let lines: Vec<&str> = (run.stdout.lines())
        .filter(|line| line.starts_with("Components:"))
        .collect();
    assert!(lines.len() <= 1, "{}", run.stdout);
    lines.first().map(|line| line.to_string())
}

/// The IDs of the lines `log` prints with `args`.
fn logged_ids(root: &Path, args: &[&str]) -> Vec<String> {
    let run = atelier(root, "t1", &[&["log", "--all"], args].concat());
    assert_eq!(run.code, 0, "{}", run.stderr);
    let mut ids: Vec<String> = (run.stdout.lines())
        .map(|line| line.split(' ').nth(2).unwrap().to_string())
        .collect();
    ids.dedup();
    ids.sort();
    ids.dedup();
    ids
}

#[test]
fn affected_forecasts_what_merge_runs_on_a_branch_the_base_moved_past() {
    let scratch = base();
    let root = scratch.root();
    started(&root, ID, |root| write(root, "ui/file", "ui\n"));
    approve(&root, ID);
    // The base gains a change to api after the branch forked.
    let moved = scratch.worktree("base");
    write(&moved, "api/file", "api\n");
    on_base(&moved, "Change api");

    let run = atelier(&root, "t1", &["affected"]);
    assert_eq!(run.code, 0, "{}", run.stderr);
    let (head, tip) = (short(&root, "HEAD"), short(&root, "main"));
    assert_eq!(
        run.stdout,
        format!(
            "Forecast: HEAD ({head}) merged into main ({tip}), as `atelier merge` would merge it now.\n\
             Changed paths: 3\n\
             Components: ui\n\
             Runs: ui:tests\n\
             Skips: api:tests\n\
             Merge checks: 1 run, 1 skipped, of 2 configured\n"
        )
    );
    // `status` forecasts the same, and `merge` runs just that.
    let status = atelier(&root, "t1", &["status"]).stdout;
    assert!(
        status.contains("runs these merge checks on the tree merging makes:\n  ui:tests\nIt skips 1 merge check, since the branch changes no file it watches: `api:tests`.\n"),
        "{status}"
    );

    // Two revisions are compared directly: from main, the branch lacks
    // api/file and adds ui/file, so both components are touched.
    let explicit = atelier(&root, "t1", &["affected", "main", ID]);
    assert_eq!(explicit.code, 0, "{}", explicit.stderr);
    assert_eq!(
        explicit.stdout,
        format!(
            "Range: main ({tip}) to {ID} ({head}), with the config and components of main, and components {ID} adds.\n\
             Changed paths: 4\n\
             Components: api, ui\n\
             Runs: api:tests\n\
             Runs: ui:tests\n\
             Merge checks: 2 run, 0 skipped, of 2 configured\n"
        )
    );
    // <head> is HEAD unless given.
    let defaulted = atelier(&root, "t1", &["affected", "main"]);
    assert_eq!(
        defaulted.stdout,
        explicit
            .stdout
            .replacen(&format!("to {ID} ("), "to HEAD (", 1)
            .replacen(&format!("components {ID} adds"), "components HEAD adds", 1)
    );

    let run = merge(&root);
    assert_eq!(run.code, 0, "{}{}", run.stdout, run.stderr);
    assert_eq!(logged(&root), "ui\n");
}

#[test]
fn affected_on_a_branch_that_conflicts_forecasts_from_its_own_changes() {
    let scratch = base();
    let root = scratch.root();
    started(&root, ID, |root| write(root, "shared.txt", "branch\n"));
    let moved = scratch.worktree("base");
    write(&moved, "shared.txt", "base\n");
    write(&moved, "api/file", "api\n");
    on_base(&moved, "Change shared and api");
    let run = atelier(&root, "t1", &["affected"]);
    assert_eq!(run.code, 0, "{}", run.stderr);
    let lines: Vec<&str> = run.stdout.lines().skip(1).collect();
    assert_eq!(
        lines,
        [
            "HEAD does not merge cleanly into main, so this forecast is from its changes since it forked.",
            "Changed paths: 2",
            "Components: none touched",
            "Skips: api:tests",
            "Skips: ui:tests",
            "Merge checks: 0 run, 2 skipped, of 2 configured",
        ]
    );
}

#[test]
fn affected_with_nothing_to_forecast_says_so() {
    let scratch = base();
    let root = scratch.root();
    // The scratch checkout's branch is at main's tip.
    let run = atelier(&root, "t1", &["affected"]);
    assert_eq!(run.code, 0, "{}", run.stderr);
    assert_eq!(
        run.stdout,
        format!("Nothing to forecast: HEAD ({}) is already in main, so merging it changes nothing. `atelier affected <base> [<head>]` compares two revisions.\n", short(&root, "HEAD"))
    );
    git(&root, &["checkout", "-q", "--detach"]);
    assert_eq!(atelier(&root, "t1", &["affected"]).stdout, run.stdout);

    let run = atelier(&root, "t1", &["start", "--backlog", "notes"]);
    assert_eq!(run.code, 0, "{}", run.stderr);
    write(&root, "notes.txt", "x\n");
    git(&root, &["add", "-A"]);
    git(&root, &["commit", "-qm", "Notes"]);
    let run = atelier(&root, "t1", &["affected"]);
    assert_eq!(run.code, 0, "{}", run.stderr);
    assert_eq!(
        run.stdout,
        "Nothing to forecast: backlog/notes holds record changes alone, which `atelier merge` lands with its records checked and no merge check run. `atelier affected <base> [<head>]` compares two revisions.\n"
    );
}

#[test]
fn affected_between_revisions_refuses_rather_than_answer_empty() {
    let scratch = base();
    let root = scratch.root();
    started(&root, ID, |root| {
        write(root, "ui/file", "ui\n");
        // A second component named `api` does not validate.
        component(root, "api2", "api");
    });
    let unknown = atelier(&root, "t1", &["affected", "nowhere"]);
    assert_eq!(unknown.code, 1, "{}", unknown.stdout);
    assert_eq!(
        unknown.stderr,
        "`atelier affected` refused: `nowhere` names no commit in this clone.\n"
    );
    let invalid = atelier(&root, "t1", &["affected", "main", "HEAD"]);
    assert_eq!(invalid.code, 1, "{}", invalid.stdout);
    assert!(invalid.stdout.is_empty(), "{}", invalid.stdout);
    assert!(
        invalid
            .stderr
            .starts_with("`atelier affected` refused: merged into main, the branch leaves component descriptors or merge checks that are not valid:\n"),
        "{}",
        invalid.stderr
    );
    assert!(
        invalid.stderr.contains("api2/atelier-component.toml"),
        "{}",
        invalid.stderr
    );
    // The forecast refuses on the same descriptors.
    let forecast = atelier(&root, "t1", &["affected"]);
    assert_eq!(forecast.code, 1, "{}", forecast.stdout);
    assert!(
        forecast.stderr.contains("api2/atelier-component.toml"),
        "{}",
        forecast.stderr
    );

    // A diff that fails is an error, never an empty answer.
    git(&root, &["config", "diff.orderFile", "/nonexistent/order"]);
    let failed = atelier(&root, "t1", &["affected", "main~1", "main"]);
    assert_ne!(failed.code, 0, "{}", failed.stdout);
    assert!(failed.stdout.is_empty(), "{}", failed.stdout);
    assert!(failed.stderr.contains("orderfile"), "{}", failed.stderr);
}

#[test]
fn affected_without_components_answers_for_root_checks() {
    let scratch = Scratch::new(&[(ID, "open")]);
    let root = scratch.root();
    let config = check("rust", "true", "paths = [\"crates/**\"]\n")
        + &check("docs", "true", "paths = [\"docs/**\"]\n");
    append(&root, ".atelier/config.toml", &config);
    on_base(&root, "Configure");
    started(&root, ID, |root| write(root, "docs/index.md", "docs\n"));
    let run = atelier(&root, "t1", &["affected"]);
    assert_eq!(run.code, 0, "{}", run.stderr);
    let lines: Vec<&str> = run.stdout.lines().skip(1).collect();
    assert_eq!(
        lines,
        [
            "Changed paths: 2",
            "Components: not enabled, since main's .atelier/config.toml does not set components = true",
            "Runs: docs",
            "Skips: rust",
            "Merge checks: 1 run, 1 skipped, of 2 configured",
        ]
    );
}

#[test]
fn show_names_the_components_of_a_started_and_a_merged_item() {
    let scratch = base();
    let root = scratch.root();
    // Not started: no change to read, so no line.
    assert_eq!(components_line(&root, ID), None);
    // Started: its branch since it forked, with a component it adds.
    started(&root, ID, |root| {
        write(root, "ui/file", "ui\n");
        component(root, "web", "web");
    });
    // What the base changes after the fork is not the item's.
    let moved = scratch.worktree("base");
    write(&moved, "api/file", "api\n");
    on_base(&moved, "Change api");
    assert_eq!(
        components_line(&root, ID).as_deref(),
        Some("Components: ui, web")
    );
    // Its line sits after Blocked by, before the body.
    let shown = atelier(&root, "t1", &["show", ID]).stdout;
    assert!(
        shown.contains("\nBlocked by: none\nComponents: ui, web\n"),
        "{shown}"
    );
    approve(&root, ID);
    let run = merge(&root);
    assert_eq!(run.code, 0, "{}{}", run.stdout, run.stderr);
    // Merged: its merge against the base before it.
    assert_eq!(
        components_line(&root, ID).as_deref(),
        Some("Components: ui, web")
    );
    // An item that changes no component's file.
    started(&root, OTHER, |root| write(root, "shared.txt", "two\n"));
    assert_eq!(
        components_line(&root, OTHER).as_deref(),
        Some("Components: none touched")
    );
    // A file name that is not UTF-8 breaks nothing.
    let name = std::ffi::OsStr::from_bytes(b"api/bad-\xff-name");
    fs::write(root.join(name), "x\n").unwrap();
    git(&root, &["add", "-A"]);
    git(&root, &["commit", "-qm", "Odd name"]);
    assert_eq!(
        components_line(&root, OTHER).as_deref(),
        Some("Components: api")
    );
}

#[test]
fn show_prints_no_components_line_without_components() {
    let scratch = Scratch::new(&[(ID, "open")]);
    let root = scratch.root();
    component(&root, "ui", "ui");
    on_base(&root, "Configure");
    started(&root, ID, |root| write(root, "ui/file", "ui\n"));
    assert_eq!(components_line(&root, ID), None);
}

#[test]
fn log_filters_items_by_the_components_their_changes_touch_today() {
    let scratch = base();
    let root = scratch.root();
    write(
        &root,
        "svc/atelier-component.toml",
        "schema_version = 3\nname = \"svc\"\n",
    );
    on_base(&root, "Add svc");
    merged(&root, ID, |root| write(root, "api/file", "api\n"));
    merged(&root, OTHER, |root| {
        write(root, "svc/query.sql", "select 1;\n")
    });
    // The started item touches ui.
    let third = "demo-ef56";
    let base_checkout = scratch.worktree("planning");
    write_item(&base_checkout, third, "open", &[], &[], "");
    on_base(&base_checkout, "Plan another");
    started(&root, third, |root| write(root, "ui/file", "ui\n"));

    assert_eq!(logged_ids(&root, &["--component", "api"]), [ID]);
    assert_eq!(logged_ids(&root, &["--component", "svc"]), [OTHER]);
    assert_eq!(logged_ids(&root, &["--component", "ui"]), [third]);
    // With an ID, only its actions, and only if it touches the component.
    assert_eq!(logged_ids(&root, &[ID, "--component", "api"]), [ID]);
    assert!(logged_ids(&root, &[ID, "--component", "ui"]).is_empty());
    // Without --component, every item, as before.
    assert_eq!(logged_ids(&root, &[]), [ID, OTHER, third]);

    // Read against today's components: once the base moves svc, the
    // change to its old directory no longer counts.
    let moved = scratch.worktree("move");
    git(&moved, &["mv", "svc", "backend"]);
    on_base(&moved, "Move svc");
    assert!(logged_ids(&root, &["--component", "svc"]).is_empty());

    let unknown = atelier(&root, "t1", &["log", "--component", "desk"]);
    assert_eq!(unknown.code, 1, "{}", unknown.stdout);
    assert_eq!(
        unknown.stderr,
        "`atelier log --component desk` refused: main's last commit has no component named `desk`. Its components: api, svc, ui.\n"
    );
}

#[test]
fn log_by_component_refuses_without_components() {
    let scratch = Scratch::new(&[(ID, "open")]);
    let root = scratch.root();
    let run = atelier(&root, "t1", &["log", "--component", "ui"]);
    assert_eq!(run.code, 1, "{}", run.stdout);
    assert_eq!(
        run.stderr,
        "`atelier log --component ui` refused: main's .atelier/config.toml does not set components = true, so no item touches a component.\n"
    );
}

#[test]
fn affected_names_the_checks_of_a_component_the_branch_removes() {
    let scratch = base();
    let root = scratch.root();
    started(&root, ID, |root| {
        fs::remove_file(root.join("api/atelier-component.toml")).unwrap();
    });
    let run = atelier(&root, "t1", &["affected"]);
    assert_eq!(run.code, 0, "{}", run.stderr);
    let lines: Vec<&str> = run.stdout.lines().skip(1).collect();
    assert_eq!(
        lines,
        [
            "Changed paths: 2",
            "Components: api",
            "Skips: ui:tests",
            "Not run: component api's 1 merge check, since the merged tree no longer holds component api at api/atelier-component.toml",
            "Merge checks: 0 run, 1 skipped, of 1 configured",
        ]
    );
}

/// A file left untracked in the checkout where a mission of the item's ID
/// would keep its record does not make the item's branch a mission's:
/// `affected` asks `merge`'s own question, so it forecasts what `status`
/// forecasts and `merge` runs, and refuses what they refuse.
#[test]
fn an_untracked_mission_file_on_an_item_branch_changes_nothing_affected_says() {
    let stray = |root: &Path| {
        write(
            root,
            &format!(".atelier/missions/{ID}/mission.md"),
            "stray\n",
        )
    };
    let scratch = base();
    let root = scratch.root();
    started(&root, ID, |root| write(root, "ui/new", "ui\n"));
    approve(&root, ID);
    stray(&root);
    let run = atelier(&root, "t1", &["affected"]);
    assert_eq!(run.code, 0, "{}", run.stderr);
    assert!(
        run.stdout.contains("\nRuns: ui:tests\nSkips: api:tests\n"),
        "{}",
        run.stdout
    );
    let status = atelier(&root, "t1", &["status"]).stdout;
    assert!(status.contains("merging makes:\n  ui:tests\n"), "{status}");
    let merged = merge(&root);
    assert_eq!(merged.code, 0, "{}{}", merged.stdout, merged.stderr);
    assert_eq!(logged(&root), "ui\n");

    // With a catalog that does not validate, all three refuse it.
    let scratch = base();
    let root = scratch.root();
    started(&root, ID, |root| {
        write(root, "ui/new", "ui\n");
        component(root, "api2", "api");
    });
    approve(&root, ID);
    stray(&root);
    let run = atelier(&root, "t1", &["affected"]);
    assert_eq!(run.code, 1, "{}", run.stdout);
    assert!(run.stdout.is_empty(), "{}", run.stdout);
    assert!(
        run.stderr.contains("api2/atelier-component.toml"),
        "{}",
        run.stderr
    );
    let status = atelier(&root, "t1", &["status"]).stdout;
    assert!(
        status.contains("`atelier merge` refuses as things stand"),
        "{status}"
    );
    let merged = merge(&root);
    assert_ne!(merged.code, 0, "{}", merged.stdout);
    assert!(
        merged.stderr.contains("api2/atelier-component.toml"),
        "{}",
        merged.stderr
    );
}
