//! Component discovery in Git repositories: at a commit, through the
//! cache in the Git common directory, and in a checkout and its index.

use atelier_core::components::{
    at_commit, in_checkout, in_index, Catalog, CACHE_FILE, CACHE_VERSION,
};
use atelier_core::records::{CommitReader, Problem};
use serde_json::Value;
use std::fs;
use std::path::{Path, PathBuf};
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

fn descriptor(name: &str) -> String {
    format!("schema_version = 3\nname = \"{name}\"\n[review]\ndocs = [\"REVIEW.md\"]\n")
}

/// A repository whose one commit holds the component `desk`.
fn repository() -> (TempDir, String) {
    let dir = TempDir::new().unwrap();
    let repo = dir.path();
    git(repo, &["init", "-q", "-b", "main"]);
    write(repo, "desk/atelier-component.toml", &descriptor("desk"));
    write(repo, "desk/REVIEW.md", "Review it.\n");
    git(repo, &["add", "-A"]);
    git(repo, &["commit", "-qm", "desk"]);
    let head = git(repo, &["rev-parse", "HEAD"]);
    (dir, head)
}

fn write(repo: &Path, path: &str, text: &str) {
    let path = repo.join(path);
    fs::create_dir_all(path.parent().unwrap()).unwrap();
    fs::write(path, text).unwrap();
}

fn cache(repo: &Path) -> PathBuf {
    repo.join(".git").join(CACHE_FILE)
}

fn read_cache(repo: &Path) -> Value {
    serde_json::from_slice(&fs::read(cache(repo)).unwrap()).unwrap()
}

fn names(catalog: &Catalog) -> Vec<String> {
    catalog.components().map(|c| c.name().to_string()).collect()
}

fn catalog_at(repo: &Path, commit: &str) -> Catalog {
    let mut reader = CommitReader::new(repo);
    at_commit(repo, &mut reader, commit).unwrap().unwrap()
}

fn tree(repo: &Path, commit: &str) -> String {
    git(repo, &["rev-parse", &format!("{commit}^{{tree}}")])
}

#[test]
fn a_miss_reads_the_commit_and_caches_it_by_tree_and_a_hit_reads_the_cache() {
    let (dir, head) = repository();
    let repo = dir.path();
    assert!(!cache(repo).exists());
    assert_eq!(names(&catalog_at(repo, &head)), ["desk"]);
    let cached = read_cache(repo);
    assert_eq!(cached["cache_version"], CACHE_VERSION);
    assert_eq!(cached["entries"].as_array().unwrap().len(), 1);
    assert_eq!(cached["entries"][0]["tree"], tree(repo, &head));
    assert_eq!(
        cached["entries"][0]["components"][0]["dir"],
        Value::from("desk")
    );
    // A hit is read from the cache alone: renamed there, the component
    // reads renamed.
    let mut edited = cached.clone();
    edited["entries"][0]["components"][0]["descriptor"]["name"] = "from-cache".into();
    fs::write(cache(repo), serde_json::to_vec(&edited).unwrap()).unwrap();
    assert_eq!(names(&catalog_at(repo, &head)), ["from-cache"]);
}

#[test]
fn a_cache_of_another_version_or_that_does_not_parse_is_rebuilt() {
    let (dir, head) = repository();
    let repo = dir.path();
    let entries = format!(
        r#"[{{"tree": "{}", "components": [{{"dir": "desk", "descriptor": {{"schema_version": 3, "name": "stale"}}}}]}}]"#,
        tree(repo, &head)
    );
    for written in [
        format!(
            r#"{{"cache_version": {}, "entries": {entries}}}"#,
            CACHE_VERSION + 1
        ),
        format!(r#"{{"cache_version": 0, "entries": {entries}}}"#),
        "not json".to_string(),
        r#"{"cache_version": 1, "entries": [{"tree": 7}]}"#.to_string(),
        String::new(),
    ] {
        fs::write(cache(repo), &written).unwrap();
        assert_eq!(names(&catalog_at(repo, &head)), ["desk"], "{written}");
        let rebuilt = read_cache(repo);
        assert_eq!(rebuilt["cache_version"], CACHE_VERSION, "{written}");
        assert_eq!(rebuilt["entries"].as_array().unwrap().len(), 1);
    }
}

#[test]
fn the_cache_keeps_the_latest_sixteen_trees() {
    let (dir, first) = repository();
    let repo = dir.path();
    catalog_at(repo, &first);
    let mut commits = vec![first];
    for n in 0..16 {
        write(repo, "desk/n.txt", &n.to_string());
        git(repo, &["add", "-A"]);
        git(repo, &["commit", "-qm", &n.to_string()]);
        let commit = git(repo, &["rev-parse", "HEAD"]);
        catalog_at(repo, &commit);
        commits.push(commit);
    }
    let cached = read_cache(repo);
    let trees: Vec<&str> = (cached["entries"].as_array().unwrap().iter())
        .map(|entry| entry["tree"].as_str().unwrap())
        .collect();
    let latest: Vec<String> = commits
        .iter()
        .rev()
        .take(16)
        .map(|c| tree(repo, c))
        .collect();
    assert_eq!(trees, latest);
    // The first, evicted, is read again and put first.
    catalog_at(repo, &commits[0]);
    let cached = read_cache(repo);
    assert_eq!(cached["entries"].as_array().unwrap().len(), 16);
    assert_eq!(cached["entries"][0]["tree"], tree(repo, &commits[0]));
}

#[test]
fn a_cache_that_cannot_be_written_only_costs_the_saving() {
    use std::os::unix::fs::PermissionsExt;
    let (dir, head) = repository();
    let repo = dir.path();
    let git_dir = repo.join(".git");
    fs::set_permissions(&git_dir, fs::Permissions::from_mode(0o555)).unwrap();
    let mut reader = CommitReader::new(repo);
    let read = at_commit(repo, &mut reader, &head);
    fs::set_permissions(&git_dir, fs::Permissions::from_mode(0o755)).unwrap();
    assert_eq!(names(&read.unwrap().unwrap()), ["desk"]);
}

#[test]
fn an_invalid_commit_gives_its_problems_and_is_not_cached() {
    let (dir, _) = repository();
    let repo = dir.path();
    write(repo, "web/atelier-component.toml", &descriptor("desk"));
    git(repo, &["add", "-A"]);
    git(repo, &["commit", "-qm", "again"]);
    let head = git(repo, &["rev-parse", "HEAD"]);
    let mut reader = CommitReader::new(repo);
    let problems = at_commit(repo, &mut reader, &head).unwrap().unwrap_err();
    let said: Vec<String> = problems.iter().map(Problem::to_string).collect();
    assert_eq!(said.len(), 3, "{said:?}");
    assert!(said[0].starts_with(
        "desk/atelier-component.toml: name: `desk` names the components in desk and web"
    ));
    assert_eq!(
        said[1],
        "web/atelier-component.toml: review.docs: `REVIEW.md` names web/REVIEW.md, which is not a file in the tree"
    );
    assert!(said[2].starts_with("web/atelier-component.toml: name:"));
    assert!(!cache(repo).exists());
}

#[test]
fn a_linked_worktree_shares_the_cache_of_the_common_directory() {
    let (dir, head) = repository();
    let repo = dir.path();
    let linked = dir.path().join("linked");
    git(
        repo,
        &[
            "worktree",
            "add",
            "-q",
            "--detach",
            linked.to_str().unwrap(),
        ],
    );
    assert_eq!(names(&catalog_at(&linked, &head)), ["desk"]);
    assert_eq!(read_cache(repo)["entries"][0]["tree"], tree(repo, &head));
}

#[test]
fn a_checkout_is_read_as_it_stands_and_its_index_as_staged() {
    let (dir, _) = repository();
    let repo = dir.path();
    // Untracked and not ignored counts; ignored does not; tracked and
    // deleted does not.
    write(
        repo,
        "api/atelier-component.toml",
        "schema_version = 3\nname = \"api\"\n",
    );
    write(repo, ".gitignore", "build/\n");
    write(repo, "build/atelier-component.toml", "not toml");
    fs::remove_file(repo.join("desk/atelier-component.toml")).unwrap();
    assert_eq!(names(&in_checkout(repo).unwrap().unwrap()), ["api"]);

    // The index still holds desk, and not api until it is staged. A
    // reader's `git cat-file` reads the index it started with, so each
    // read of a changed index takes a new one, as each hook run does.
    let index = || in_index(repo, &mut CommitReader::new(repo)).unwrap();
    assert_eq!(names(&index().unwrap()), ["desk"]);
    git(repo, &["add", "api"]);
    assert_eq!(names(&index().unwrap()), ["api", "desk"]);
    // Staged broken, the checkout fixed: each reads its own.
    write(
        repo,
        "api/atelier-component.toml",
        "schema_version = 3\nname = \"Bad\"\n",
    );
    git(repo, &["add", "api"]);
    write(
        repo,
        "api/atelier-component.toml",
        "schema_version = 3\nname = \"api\"\n",
    );
    assert!(index().is_err());
    assert!(in_checkout(repo).unwrap().is_ok());
    // A review document deleted from the checkout breaks its descriptor
    // there.
    git(repo, &["checkout", "--", "desk/atelier-component.toml"]);
    fs::remove_file(repo.join("desk/REVIEW.md")).unwrap();
    let problems = in_checkout(repo).unwrap().unwrap_err();
    assert!(problems[0]
        .to_string()
        .contains("desk/REVIEW.md, which is not a file"));
}

#[test]
fn a_descriptor_that_is_a_symbolic_link_is_refused() {
    let (dir, _) = repository();
    let repo = dir.path();
    fs::create_dir_all(repo.join("link")).unwrap();
    std::os::unix::fs::symlink(
        "../desk/atelier-component.toml",
        repo.join("link/atelier-component.toml"),
    )
    .unwrap();
    let problems = in_checkout(repo).unwrap().unwrap_err();
    assert_eq!(
        problems[0].to_string(),
        "link/atelier-component.toml: the descriptor is not a regular file"
    );
    git(repo, &["add", "-A"]);
    git(repo, &["commit", "-qm", "link"]);
    let head = git(repo, &["rev-parse", "HEAD"]);
    let mut reader = CommitReader::new(repo);
    let problems = at_commit(repo, &mut reader, &head).unwrap().unwrap_err();
    assert!(
        problems[0]
            .to_string()
            .starts_with("link/atelier-component.toml: link/atelier-component.toml in commit"),
        "{}",
        problems[0]
    );
}

#[test]
fn a_cached_component_whose_paths_leave_the_repository_is_read_again() {
    let (dir, head) = repository();
    let repo = dir.path();
    catalog_at(repo, &head);
    let mut cached = read_cache(repo);
    cached["entries"][0]["components"][0]["descriptor"]["name"] = "from-cache".into();
    cached["entries"][0]["components"][0]["descriptor"]["review"]["docs"][0] = "../../x".into();
    fs::write(cache(repo), serde_json::to_vec(&cached).unwrap()).unwrap();
    assert_eq!(names(&catalog_at(repo, &head)), ["desk"]);
}

/// A change to a cached component.
type Edit = fn(&mut Value);

/// Edits the first cached component with `edit`, then reads `commit`.
fn with_cached(repo: &Path, commit: &str, edit: impl Fn(&mut Value)) -> Catalog {
    catalog_at(repo, commit);
    let mut cached = read_cache(repo);
    edit(&mut cached["entries"][0]["components"][0]);
    fs::write(cache(repo), serde_json::to_vec(&cached).unwrap()).unwrap();
    catalog_at(repo, commit)
}

#[test]
fn a_cached_entry_is_validated_as_a_fresh_read_is_and_read_again_when_it_fails() {
    let (dir, head) = repository();
    let repo = dir.path();
    let edits: [(&str, Edit); 7] = [
        ("an escaping directory", |c| {
            c["dir"] = "../../outside".into()
        }),
        ("a directory not normalized", |c| c["dir"] = "./desk".into()),
        ("the root", |c| c["dir"] = "".into()),
        ("a directory with no descriptor", |c| {
            c["dir"] = "web".into()
        }),
        ("a name that is no slug", |c| {
            c["descriptor"]["name"] = "Not a slug".into()
        }),
        ("an empty run", |c| {
            c["descriptor"]["merge_check"] = serde_json::json!([{ "run": "" }])
        }),
        ("a document not in the tree", |c| {
            c["descriptor"]["review"]["docs"][0] = "GONE.md".into()
        }),
    ];
    catalog_at(repo, &head);
    let fresh = read_cache(repo);
    for (what, edit) in edits {
        let catalog = with_cached(repo, &head, edit);
        assert_eq!(names(&catalog), ["desk"], "{what}");
        let desk = catalog.get("desk").unwrap();
        assert_eq!(desk.dir, "desk", "{what}");
        assert_eq!(desk.review_docs(), ["desk/REVIEW.md"], "{what}");
        assert!(desk.descriptor.merge_checks.is_empty(), "{what}");
        // Read again, the entry is the commit's.
        assert_eq!(read_cache(repo), fresh, "{what}");
    }
}

#[test]
fn a_revision_is_resolved_once_to_its_commit_and_every_read_is_of_that_commit() {
    let (dir, first) = repository();
    let repo = dir.path();
    // An annotated tag names a tag object, which no tree read accepts:
    // read through the tag's name rather than the commit it resolves to,
    // the descriptors would not read.
    git(repo, &["tag", "-a", "-m", "first", "v1"]);
    write(repo, "desk/atelier-component.toml", &descriptor("renamed"));
    git(repo, &["commit", "-qam", "rename"]);
    assert_eq!(names(&catalog_at(repo, "v1")), ["desk"]);
    assert_eq!(read_cache(repo)["entries"][0]["tree"], tree(repo, &first));
    assert_eq!(names(&catalog_at(repo, "HEAD")), ["renamed"]);
    assert_eq!(names(&catalog_at(repo, &first)), ["desk"]);
    // A revision that names no commit is an error.
    let mut reader = CommitReader::new(repo);
    let blob = git(repo, &["rev-parse", "HEAD:desk/REVIEW.md"]);
    assert!(at_commit(repo, &mut reader, &blob).is_err());
}

/// The path `name`, from the root of `repo`, whose bytes need not be
/// UTF-8.
fn raw(repo: &Path, name: &[u8]) -> PathBuf {
    use std::os::unix::ffi::OsStrExt;
    repo.join(std::ffi::OsStr::from_bytes(name))
}

#[test]
fn a_path_that_is_not_utf8_is_passed_over_unless_it_names_a_descriptor() {
    let (dir, _) = repository();
    let repo = dir.path();
    let index = || in_index(repo, &mut CommitReader::new(repo)).unwrap();
    // Untracked, staged and committed, an unrelated name changes nothing.
    fs::write(raw(repo, b"notes-\xff.txt"), "x").unwrap();
    assert_eq!(names(&in_checkout(repo).unwrap().unwrap()), ["desk"]);
    git(repo, &["add", "-A"]);
    assert_eq!(names(&index().unwrap()), ["desk"]);
    git(repo, &["commit", "-qm", "notes"]);
    assert_eq!(names(&catalog_at(repo, "HEAD")), ["desk"]);

    // A descriptor whose own path is not UTF-8 is refused, by its path.
    fs::create_dir(raw(repo, b"web-\xff")).unwrap();
    fs::write(
        raw(repo, b"web-\xff/atelier-component.toml"),
        descriptor("web"),
    )
    .unwrap();
    let said = "web-\u{fffd}/atelier-component.toml: the descriptor's path is not UTF-8, so no component can be read from it: rename its directory";
    let problems = in_checkout(repo).unwrap().unwrap_err();
    assert_eq!(problems[0].to_string(), said);
    git(repo, &["add", "-A"]);
    assert_eq!(index().unwrap_err()[0].to_string(), said);
    git(repo, &["commit", "-qm", "web"]);
    let mut reader = CommitReader::new(repo);
    let problems = at_commit(repo, &mut reader, "HEAD").unwrap().unwrap_err();
    assert_eq!(problems[0].to_string(), said);
}

#[test]
fn a_descriptor_staged_as_a_symbolic_link_is_refused_though_its_target_parses() {
    let (dir, _) = repository();
    let repo = dir.path();
    // A link whose target is itself a valid descriptor.
    write(repo, "payload", "schema_version = 3\nname = \"linked\"\n");
    let blob = git(repo, &["hash-object", "-w", "payload"]);
    fs::remove_file(repo.join("payload")).unwrap();
    git(
        repo,
        &[
            "update-index",
            "--add",
            "--cacheinfo",
            &format!("120000,{blob},component/atelier-component.toml"),
        ],
    );
    let problems = in_index(repo, &mut CommitReader::new(repo))
        .unwrap()
        .unwrap_err();
    let said: Vec<String> = problems.iter().map(Problem::to_string).collect();
    assert_eq!(
        said,
        ["component/atelier-component.toml: the descriptor is not a regular file"]
    );
}
