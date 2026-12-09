//! Which merge checks a merge selects (`components::select` and
//! `components::forecast`), in Git repositories.

use atelier_core::components::{forecast, select, Invalid, Selection};
use atelier_core::git::merge_tree;
use atelier_core::records::{parse_config, CommitReader};
use std::fs;
use std::path::Path;
use std::process::Command;
use tempfile::TempDir;

fn git(repo: &Path, args: &[&str]) -> String {
    let output = Command::new("git")
        .current_dir(repo)
        .args(args)
        .env("GIT_AUTHOR_NAME", "b")
        .env("GIT_AUTHOR_EMAIL", "b@b")
        .env("GIT_COMMITTER_NAME", "b")
        .env("GIT_COMMITTER_EMAIL", "b@b")
        .output()
        .unwrap();
    assert!(output.status.success(), "git {args:?}: {output:?}");
    String::from_utf8(output.stdout).unwrap().trim().to_string()
}

fn write(repo: &Path, path: &str, text: &str) {
    let path = repo.join(path);
    fs::create_dir_all(path.parent().unwrap()).unwrap();
    fs::write(path, text).unwrap();
}

fn commit(repo: &Path, message: &str) -> String {
    git(repo, &["add", "-A"]);
    git(repo, &["commit", "-qm", message]);
    git(repo, &["rev-parse", "HEAD"])
}

const CONFIG: &str = "schema_version = 3\nslug = \"demo\"\nbase_branch = \"main\"\ncomponents = true\n\n[[merge_check]]\nname = \"rust\"\nrun = \"true\"\npaths = [\"crates/**\"]\n";

/// A repository whose base holds `config` and the components `api` and
/// `ui`, each with a check `tests`.
fn repository(config: &str) -> (TempDir, String) {
    let dir = TempDir::new().unwrap();
    let repo = dir.path();
    git(repo, &["init", "-q", "-b", "main"]);
    write(repo, ".atelier/config.toml", config);
    for name in ["api", "ui"] {
        write(
            repo,
            &format!("{name}/atelier-component.toml"),
            &format!("schema_version = 3\nname = \"{name}\"\n\n[[merge_check]]\nname = \"tests\"\nrun = \"true\"\n"),
        );
    }
    let base = commit(repo, "base");
    (dir, base)
}

fn chosen(selection: &Selection) -> (Vec<&str>, Vec<&str>) {
    (
        selection.selected(),
        selection.skipped.iter().map(String::as_str).collect(),
    )
}

fn config(text: &str) -> atelier_core::model::Config {
    parse_config(Path::new(".atelier/config.toml"), text).unwrap()
}

#[test]
fn a_diff_that_fails_is_an_error_and_never_an_empty_selection() {
    let (dir, base) = repository(CONFIG);
    let repo = dir.path();
    write(repo, "ui/file", "ui\n");
    let head = commit(repo, "ui");
    let mut reader = CommitReader::new(repo);
    let config = config(CONFIG);
    let selection = select(repo, &mut reader, &config, &base, &head)
        .unwrap()
        .unwrap();
    assert_eq!(
        chosen(&selection),
        (vec!["ui:tests"], vec!["rust", "api:tests"])
    );

    // The same merge, with every diff that finds a change failing.
    git(repo, &["config", "diff.orderFile", "/nonexistent/order"]);
    let error = select(repo, &mut reader, &config, &base, &head)
        .expect_err("a diff that fails selects nothing");
    assert!(format!("{error:#}").contains("orderfile"), "{error:#}");
    let error = forecast(repo, &mut reader, &config, &base, &head)
        .err()
        .expect("a forecast whose diff fails is no forecast");
    assert!(format!("{error:#}").contains("orderfile"), "{error:#}");
}

#[test]
fn a_virtual_merges_tree_selects_what_its_merge_commit_does() {
    let (dir, _) = repository(CONFIG);
    let repo = dir.path();
    git(repo, &["switch", "-qc", "branch"]);
    write(repo, "ui/file", "ui\n");
    // A component the branch adds is read from the tree no commit holds.
    write(
        repo,
        "web/atelier-component.toml",
        "schema_version = 3\nname = \"web\"\n\n[[merge_check]]\nrun = \"true\"\n",
    );
    let head = commit(repo, "ui and web");
    git(repo, &["switch", "-q", "main"]);
    write(repo, "api/file", "api\n");
    let tip = commit(repo, "api");
    let config = config(CONFIG);
    let mut reader = CommitReader::new(repo);
    let forecast = forecast(repo, &mut reader, &config, &tip, &head).unwrap();
    assert!(!forecast.conflicts);
    let forecast = forecast.selection.unwrap();
    assert_eq!(
        chosen(&forecast),
        (vec!["ui:tests", "web:true"], vec!["rust", "api:tests"])
    );
    let tree = merge_tree(repo, &tip, &head).unwrap().tree;
    let merged = git(
        repo,
        &["commit-tree", &tree, "-p", &tip, "-p", &head, "-m", "merge"],
    );
    let selected = select(repo, &mut reader, &config, &tip, &merged)
        .unwrap()
        .unwrap();
    assert_eq!(selected, forecast);
}

#[test]
fn a_changed_path_that_is_not_utf8_still_selects_its_component() {
    use std::os::unix::ffi::OsStrExt;
    let (dir, base) = repository(CONFIG);
    let repo = dir.path();
    let name = std::ffi::OsStr::from_bytes(b"ui/caf\xe9");
    fs::write(repo.join(name), "ui\n").unwrap();
    let head = commit(repo, "ui");
    let mut reader = CommitReader::new(repo);
    let selection = select(repo, &mut reader, &config(CONFIG), &base, &head)
        .unwrap()
        .unwrap();
    assert_eq!(selection.selected(), ["ui:tests"]);
}

#[test]
fn a_root_check_that_shares_a_component_checks_identity_is_refused() {
    let clashing = "schema_version = 3\nslug = \"demo\"\nbase_branch = \"main\"\ncomponents = true\n\n[[merge_check]]\nrun = \"ui:tests\"\n";
    let (dir, base) = repository(clashing);
    let repo = dir.path();
    write(repo, "ui/file", "ui\n");
    let head = commit(repo, "ui");
    let mut reader = CommitReader::new(repo);
    let refused = select(repo, &mut reader, &config(clashing), &base, &head).unwrap();
    let Err(Invalid::Merged(problems)) = refused else {
        panic!("{refused:?}");
    };
    assert_eq!(
        problems[0].to_string(),
        ".atelier/config.toml: merge_check 1: `ui:tests` is also a component check's or setup's identity, so ATELIER_SKIP could not tell them apart; give the root check a `name`"
    );
}

#[test]
fn with_components_off_only_root_checks_are_selected_but_descriptors_are_still_validated() {
    let off = "schema_version = 3\nslug = \"demo\"\nbase_branch = \"main\"\n\n[[merge_check]]\nname = \"rust\"\nrun = \"true\"\npaths = [\"crates/**\"]\n";
    let (dir, base) = repository(off);
    let repo = dir.path();
    write(repo, "ui/file", "ui\n");
    write(repo, "crates/lib.rs", "lib\n");
    let head = commit(repo, "ui and crates");
    let mut reader = CommitReader::new(repo);
    let selection = select(repo, &mut reader, &config(off), &base, &head)
        .unwrap()
        .unwrap();
    assert_eq!(chosen(&selection), (vec!["rust"], vec![]));
    // Its `name` and `paths` go past what 0.10.0 could hold.
    assert!(selection.extended);

    write(
        repo,
        "ui/atelier-component.toml",
        "schema_version = 3\nname = \"api\"\n",
    );
    let broken = commit(repo, "rename ui to api");
    let refused = select(repo, &mut reader, &config(off), &base, &broken).unwrap();
    assert!(matches!(refused, Err(Invalid::Merged(_))), "{refused:?}");
}

#[test]
fn a_component_renamed_in_place_frees_its_old_name_for_another() {
    let (dir, base) = repository(CONFIG);
    let repo = dir.path();
    // `ui` renamed to `ui-v2` in place, and a new `ui` in `web/`.
    write(
        repo,
        "ui/atelier-component.toml",
        "schema_version = 3\nname = \"ui-v2\"\n\n[[merge_check]]\nname = \"tests\"\nrun = \"true\"\n",
    );
    write(
        repo,
        "web/atelier-component.toml",
        "schema_version = 3\nname = \"ui\"\n\n[[merge_check]]\nname = \"web\"\nrun = \"true\"\n",
    );
    let head = commit(repo, "rename ui and reuse its name");
    let mut reader = CommitReader::new(repo);
    let selection = select(repo, &mut reader, &config(CONFIG), &base, &head)
        .unwrap()
        .unwrap();
    assert_eq!(
        chosen(&selection),
        (vec!["ui:web", "ui-v2:tests"], vec!["rust", "api:tests"])
    );
    assert!(selection.gone.is_empty(), "{:?}", selection.gone);
}
