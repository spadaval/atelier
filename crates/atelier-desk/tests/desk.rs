//! The Desk's routes, served from scratch repositories on the new records.

use atelier_core::model::Thread;
use atelier_core::{list, mission_view, Filter, Repo, Skip, LIFECYCLE};
use atelier_desk::{router_for, Config, Desk};
use axum::body::Body;
use axum::http::{Request, StatusCode};
use axum::Router;
use serde_json::Value;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::atomic::Ordering;
use std::sync::Arc;
use tempfile::TempDir;
use tower::ServiceExt;

const ALPHA: &str = "demo-aaaa";
const BETA: &str = "demo-bbbb";
const STARTED: &str = "demo-a003";

fn git(at: &Path, args: &[&str]) -> String {
    let output = Command::new("git")
        .current_dir(at)
        .args(args)
        .output()
        .unwrap();
    assert!(output.status.success(), "git {args:?}: {output:?}");
    String::from_utf8(output.stdout).unwrap().trim().to_string()
}

fn write(root: &Path, path: &str, text: &str) {
    let path = root.join(path);
    fs::create_dir_all(path.parent().unwrap()).unwrap();
    fs::write(path, text).unwrap();
}

fn mission(id: &str, title: &str, status: &str) -> (String, String) {
    let text = format!(
        "---\nschema: atelier.mission\nschema_version: 3\nid: {id}\ntitle: {title}\n\
         status: {status}\nlabels: []\nlead: null\nready: null\n\
         created_at: 2026-11-10T09:00:00Z\n---\n## Why\n\nBecause.\n\n## Outcome\n\nIt works.\n"
    );
    (format!(".atelier/missions/{id}/mission.md"), text)
}

/// Item `id` with `status`, in `mission`, labelled `labels` (YAML), and
/// `body` after its Done when.
fn item(id: &str, status: &str, mission: &str, labels: &str, body: &str) -> (String, String) {
    let text = format!(
        "---\nschema: atelier.item\nschema_version: 3\nid: {id}\ntitle: Item {id}\n\
         status: {status}\nmission: {mission}\nlabels: {labels}\npriority: high\nblocked_by: []\n\
         implementers: []\nready: null\ntrivial: null\ncaused_by: null\n\
         created_at: 2026-11-10T09:00:00Z\n---\n\n## Goal\n\nDo {id}.\n\n\
         ## Done when\n\n- [ ] It is done.\n{body}"
    );
    (format!(".atelier/items/{id}/item.md"), text)
}

fn put(root: &Path, (path, text): (String, String)) {
    write(root, &path, &text);
}

/// A repository on `main` written as before items were open: mission ALPHA,
/// stored `ready`, has open items stored `draft` and `ready` (needs-human),
/// one building on its own branch with a question, and one done; mission
/// BETA is an old draft with one open item; and one item, which needs a
/// human, is in no mission. The checkout has `main` out.
fn scratch(root: &Path) {
    fs::create_dir_all(root).unwrap();
    git(root, &["init", "-q", "-b", "main"]);
    git(root, &["config", "user.name", "b"]);
    git(root, &["config", "user.email", "b@b"]);
    write(
        root,
        ".atelier/config.toml",
        "schema_version = 3\nslug = \"demo\"\nbase_branch = \"main\"\n",
    );
    put(root, mission(ALPHA, "Alpha", "ready"));
    put(root, mission(BETA, "Beta", "draft"));
    write(
        root,
        &format!(".atelier/missions/{ALPHA}/design.md"),
        "# The design\n",
    );
    put(root, item("demo-a001", "draft", ALPHA, "[]", ""));
    put(root, item("demo-a002", "ready", ALPHA, "[needs-human]", ""));
    put(root, item(STARTED, "ready", ALPHA, "[]", ""));
    put(
        root,
        item("demo-a004", "done", ALPHA, "[]", "\n## Report\n\nDone.\n"),
    );
    put(root, item("demo-b001", "ready", BETA, "[]", ""));
    put(
        root,
        item("demo-c001", "ready", "null", "[needs-human]", ""),
    );
    git(root, &["add", "-A"]);
    git(root, &["commit", "-qm", "Plan"]);
    git(root, &["switch", "-qc", STARTED]);
    let question = "\n## Decisions\n\n### 2026-11-10: Which way?\n";
    put(root, item(STARTED, "building", ALPHA, "[]", question));
    git(root, &["commit", "-qam", "Start"]);
    git(root, &["switch", "-q", "main"]);
}

struct Served {
    _dir: TempDir,
    root: PathBuf,
    desk: Arc<Desk>,
    app: Router,
}

fn config(roots: Vec<PathBuf>, app: Option<PathBuf>) -> Config {
    let text = "caller = \"ada\"\nroots = []\n";
    let mut config: Config = toml::from_str(text).unwrap();
    config.roots = roots;
    config.app = app;
    config
}

fn serve() -> Served {
    let dir = TempDir::new().unwrap();
    let root = dir.path().join("repos/demo");
    scratch(&root);
    let desk = Desk::new(config(vec![dir.path().join("repos")], None));
    Served {
        root,
        app: router_for(desk.clone()),
        desk,
        _dir: dir,
    }
}

async fn get_from(app: &Router, uri: &str, host: &str) -> (StatusCode, Vec<u8>) {
    send(app, "GET", uri, host).await
}

async fn send(app: &Router, method: &str, uri: &str, host: &str) -> (StatusCode, Vec<u8>) {
    let request = Request::builder()
        .method(method)
        .uri(uri)
        .header("host", host);
    let response = app
        .clone()
        .oneshot(request.body(Body::empty()).unwrap())
        .await
        .unwrap();
    let status = response.status();
    let body = axum::body::to_bytes(response.into_body(), usize::MAX)
        .await
        .unwrap();
    (status, body.to_vec())
}

async fn get(app: &Router, uri: &str) -> (StatusCode, Value) {
    let (status, body) = get_from(app, uri, "localhost:3780").await;
    let value = serde_json::from_slice(&body).unwrap_or(Value::Null);
    (status, value)
}

async fn ok(app: &Router, uri: &str) -> Value {
    let (status, body) = get(app, uri).await;
    assert_eq!(status, StatusCode::OK, "{uri}: {body}");
    body
}

fn ids(items: &Value) -> Vec<String> {
    let items = items.as_array().unwrap().iter();
    items
        .map(|item| item["id"].as_str().unwrap().to_string())
        .collect()
}

#[tokio::test]
async fn each_mission_agrees_with_show_and_the_inbox_with_list() {
    let served = serve();
    let skip = Skip::new(None);
    let mut repo = Repo::open_committed(&served.root, Thread("ada".into()), &skip).unwrap();
    for id in [ALPHA, BETA] {
        let page = ok(&served.app, &format!("/api/repos/demo/missions/{id}")).await;
        let view = mission_view(&mut repo, id).unwrap().unwrap();
        let mission = &page["mission"];
        assert_eq!(mission["title"], view.dir.mission.title.as_str());
        assert_eq!(
            mission["status"],
            serde_json::to_value(view.dir.mission.status).unwrap()
        );
        let counts: Vec<Value> = (LIFECYCLE.iter())
            .map(|s| (s, view.items.iter().filter(|e| e.status == *s).count()))
            .filter(|(_, count)| *count > 0)
            .map(|(s, count)| serde_json::json!({"status": s, "count": count}))
            .collect();
        assert_eq!(mission["counts"], Value::Array(counts), "{id}");
        assert_eq!(page["commit"], repo.base_tip.as_str());
    }
    // The started item counts as its branch's record says, building.
    let alpha = ok(&served.app, &format!("/api/repos/demo/missions/{ALPHA}")).await;
    let expected = serde_json::json!([
        {"status": "open", "count": 2},
        {"status": "building", "count": 1}, {"status": "done", "count": 1}
    ]);
    assert_eq!(alpha["mission"]["counts"], expected);
    assert_eq!(
        alpha["mission"]["waiting"],
        serde_json::json!(["demo-a002"])
    );
    assert_eq!(alpha["mission"]["state"], "open");
    assert_eq!(alpha["read_at"], repo.base_tip.as_str());
    assert_eq!(alpha["documents"][0]["title"], "The design");
    assert_eq!(alpha["sections"][0]["heading"], "Why");

    let inbox = ok(&served.app, "/api/inbox").await;
    let groups = inbox["repos"][0]["needs_human"].as_array().unwrap();
    let served_ids: Vec<String> = groups.iter().flat_map(|g| ids(&g["items"])).collect();
    let items = repo.everything().unwrap();
    let missions = repo.missions().unwrap();
    let entries = atelier_core::entries(&items, &missions, &repo.caller).unwrap();
    // An old `draft` on the base reads as proposed.
    let beta = ok(&served.app, &format!("/api/repos/demo/missions/{BETA}")).await;
    assert_eq!(beta["mission"]["state"], "proposed");
    let filter = Filter {
        needs_human: true,
        ..Filter::default()
    };
    let listed: Vec<String> = list(&entries, &missions, &[], &repo.caller, &filter)
        .iter()
        .flat_map(|group| group.items.iter().map(|e| e.id.clone()))
        .collect();
    assert_eq!(served_ids, listed);
    assert_eq!(listed, ["demo-a002", "demo-c001"]);
    assert_eq!(ids(&inbox["repos"][0]["proposed"]), [BETA]);

    let rail = ok(&served.app, "/api/repos/demo/missions").await;
    assert_eq!(ids(&rail["missions"]), [ALPHA, BETA]);
    assert_eq!(rail["loose"], 1);
    let done = ok(&served.app, "/api/repos/demo/missions?done=true").await;
    assert_eq!(
        (done["missions"].as_array().unwrap().len(), &done["loose"]),
        (0, &Value::from(0))
    );
}

#[tokio::test]
async fn records_are_read_from_commits_not_the_checkouts() {
    let served = serve();
    let root = &served.root;
    // Uncommitted edits: the base's config and a mission in the checkout of
    // the base, and the started item in a checkout of its branch.
    write(
        root,
        ".atelier/config.toml",
        "schema_version = 3\nslug = \"demo\"\nbase_branch = \"elsewhere\"\n",
    );
    put(root, mission(ALPHA, "Edited", "ready"));
    let branch = root.parent().unwrap().parent().unwrap().join("started");
    git(
        root,
        &["worktree", "add", "-q", branch.to_str().unwrap(), STARTED],
    );
    let edited = "\n## Report\n\nNot committed.\n";
    put(&branch, item(STARTED, "in_review", ALPHA, "[]", edited));

    let page = ok(&served.app, &format!("/api/repos/demo/missions/{ALPHA}")).await;
    assert_eq!(page["mission"]["title"], "Alpha");
    let item = ok(&served.app, &format!("/api/repos/demo/items/{STARTED}")).await;
    assert_eq!(item["row"]["status"], "building");
    assert_eq!(item["read_from"], "branch");
    assert_eq!(item["decisions"][0]["question"], "2026-11-10: Which way?");
    assert_eq!(item["report"], Value::Null);
}

#[tokio::test]
async fn a_new_commit_on_the_base_changes_the_response_without_a_restart() {
    let served = serve();
    let uri = format!("/api/repos/demo/missions/{ALPHA}");
    let built = || served.desk.built.load(Ordering::Relaxed);
    assert_eq!(ok(&served.app, &uri).await["mission"]["title"], "Alpha");
    let after_first = built();
    assert_eq!(ok(&served.app, &uri).await["mission"]["title"], "Alpha");
    assert_eq!(
        built(),
        after_first,
        "an unchanged repository is answered from the cache"
    );

    put(&served.root, mission(ALPHA, "Renamed", "ready"));
    git(&served.root, &["commit", "-qam", "Rename"]);
    assert_eq!(ok(&served.app, &uri).await["mission"]["title"], "Renamed");
    assert_eq!(built(), after_first + 1);

    // A new commit on an item's branch is a new read too.
    let worktree = served.root.parent().unwrap().parent().unwrap().join("b");
    git(
        &served.root,
        &["worktree", "add", "-q", worktree.to_str().unwrap(), STARTED],
    );
    put(
        &worktree,
        item(STARTED, "building", ALPHA, "[needs-human]", ""),
    );
    git(&worktree, &["commit", "-qam", "Label"]);
    let page = ok(&served.app, &uri).await;
    assert_eq!(
        page["mission"]["waiting"],
        serde_json::json!(["demo-a002", STARTED])
    );
}

/// The checklist reaches the Desk's JSON as `done_when` whichever heading
/// the record uses, so older T3 extension builds keep reading it.
#[tokio::test]
async fn an_items_checklist_serializes_alike_under_either_heading() {
    let served = serve();
    let checklist = "\n- [x] One\n  wrapped.\n- [ ] Two.\n";
    let legacy = item("demo-d001", "open", "null", "[]", checklist);
    let current = item("demo-d002", "open", "null", "[]", checklist);
    let current = (
        current.0,
        current.1.replace("## Done when\n", "## Ready for review\n"),
    );
    assert!(current.1.contains("## Ready for review\n") && !current.1.contains("Done when"));
    put(&served.root, legacy);
    put(&served.root, current);
    git(&served.root, &["add", "-A"]);
    git(&served.root, &["commit", "-qm", "File two items"]);

    let legacy = ok(&served.app, "/api/repos/demo/items/demo-d001").await;
    let current = ok(&served.app, "/api/repos/demo/items/demo-d002").await;
    assert_eq!(
        legacy["done_when"],
        serde_json::json!([
            {"ticked": false, "text": "It is done."},
            {"ticked": true, "text": "One wrapped."},
            {"ticked": false, "text": "Two."},
        ])
    );
    assert_eq!(current["done_when"], legacy["done_when"]);
    assert!(current.get("ready_for_review").is_none());
}

#[tokio::test]
async fn the_item_and_document_routes() {
    let served = serve();
    let item = ok(&served.app, "/api/repos/demo/items/demo-a004").await;
    assert_eq!(item["row"]["status"], "done");
    assert_eq!(item["report"], "Done.");
    assert_eq!(item["done_when"][0]["text"], "It is done.");
    let path = format!(".atelier/missions/{ALPHA}/./design.md");
    let doc = ok(&served.app, &format!("/api/repos/demo/doc?path={path}")).await;
    assert_eq!(doc["markdown"], "# The design\n");
    assert_eq!(doc["path"], format!(".atelier/missions/{ALPHA}/design.md"));

    for (uri, status) in [
        ("/api/repos/demo/items/demo-zzzz", StatusCode::NOT_FOUND),
        ("/api/repos/demo/items/..%2Fx", StatusCode::BAD_REQUEST),
        (
            "/api/repos/demo/missions/Not-An-Id",
            StatusCode::BAD_REQUEST,
        ),
        (
            "/api/repos/demo/doc?path=../../etc/passwd.md",
            StatusCode::BAD_REQUEST,
        ),
        (
            "/api/repos/demo/doc?path=.atelier/config.toml",
            StatusCode::BAD_REQUEST,
        ),
        ("/api/repos/demo/doc?path=missing.md", StatusCode::NOT_FOUND),
        ("/api/repos/nowhere/missions", StatusCode::NOT_FOUND),
        // Only the app may reach it, by any method.
        ("/api/action", StatusCode::FORBIDDEN),
        // Rejected by axum's extractors.
        ("/api/repos/demo/doc", StatusCode::BAD_REQUEST),
        (
            "/api/repos/demo/missions?done=maybe",
            StatusCode::BAD_REQUEST,
        ),
    ] {
        let (got, body) = get(&served.app, uri).await;
        assert_eq!(got, status, "{uri}: {body}");
        assert!(body["error"].is_string(), "{uri}: {body}");
    }
    for (method, uri, status) in [
        ("POST", "/api/repos", StatusCode::METHOD_NOT_ALLOWED),
        (
            "DELETE",
            "/api/repos/demo/items/demo-a004",
            StatusCode::METHOD_NOT_ALLOWED,
        ),
        // Without the app's header.
        ("POST", "/api/action", StatusCode::FORBIDDEN),
    ] {
        let (got, body) = send(&served.app, method, uri, "localhost").await;
        let body: Value = serde_json::from_slice(&body).unwrap_or(Value::Null);
        assert_eq!(got, status, "{method} {uri}: {body}");
        assert!(body["error"].is_string(), "{method} {uri}: {body}");
    }
}

#[tokio::test]
async fn a_missions_history_is_its_records_actions_kept_until_a_branch_moves() {
    const GAMMA: &str = "demo-cccc";
    let served = serve();
    let root = &served.root;
    let uri = format!("/api/repos/demo/missions/{GAMMA}/history");

    // Proposed on its own branch, with an item of it and a version of that
    // item that does not read.
    git(root, &["switch", "-qc", GAMMA]);
    let (path, text) = mission(GAMMA, "Gamma", "open");
    let text = text.replace(
        "ready: null\ncreated_at: 2026-11-10T09:00:00Z",
        &format!(
            "planners: [p1]\ncreated_at: {}",
            chrono::Utc::now().to_rfc3339()
        ),
    );
    write(root, &path, &text);
    put(root, item("demo-c101", "ready", GAMMA, "[]", ""));
    git(root, &["add", "-A"]);
    git(root, &["commit", "-qm", "Anything at all"]);
    let planned = git(root, &["rev-parse", "--short", "HEAD"]);
    let item_path = ".atelier/items/demo-c101/item.md";
    write(root, item_path, "not a record\n");
    git(root, &["commit", "-qam", "Break it"]);
    let broken = git(root, &["rev-parse", "--short", "HEAD"]);
    put(root, item("demo-c101", "ready", GAMMA, "[]", ""));
    git(root, &["commit", "-qam", "Mend it"]);
    git(root, &["switch", "-q", "main"]);

    let history = ok(&served.app, &uri).await;
    assert_eq!(history["commit"], git(root, &["rev-parse", "main"]));
    let actions = history["actions"].as_array().unwrap();
    // The other missions' and items' actions are not its own.
    assert_eq!(actions.len(), 2, "{history}");
    let plan = &actions[0];
    let at = plan["timestamp"].as_str().unwrap();
    assert!(chrono::DateTime::parse_from_rfc3339(at).is_ok(), "{plan}");
    assert!(at.ends_with('Z'), "{plan}");
    assert_eq!(
        *plan,
        serde_json::json!({
            "timestamp": at,
            "commit": planned,
            "id": GAMMA,
            "action": "plan",
            "thread": "p1",
            "detail": ["new -> open"],
            "skips": [],
            "skipped_by": null,
        })
    );
    assert_eq!(actions[1]["id"], "demo-c101");
    assert_eq!(actions[1]["action"], "ready");
    let passed = &history["passed_over"][0];
    assert_eq!(passed["commit"], broken);
    assert_eq!(passed["id"], "demo-c101");
    assert_eq!(passed["path"], item_path);
    assert!(passed["problem"].is_string(), "{passed}");
    assert!(history["fetched"].is_object(), "{history}");

    // Kept while no branch moves.
    let built = served.desk.built.load(Ordering::Relaxed);
    assert_eq!(ok(&served.app, &uri).await, history);
    assert_eq!(served.desk.built.load(Ordering::Relaxed), built);

    // Read again once the plan merges.
    let message = "Merge the plan\n\nAtelier-Merge: demo-cccc\n\
                   Atelier-Skip: two approvals: Ada agreed it\nAtelier-Skip-By: l1";
    git(root, &["merge", "-q", "--no-ff", "-m", message, GAMMA]);
    let history = ok(&served.app, &uri).await;
    let last = history["actions"].as_array().unwrap().last().unwrap();
    assert_eq!(last["action"], "plan-merge", "{history}");
    assert_eq!(last["id"], GAMMA);
    assert_eq!(last["commit"], git(root, &["rev-parse", "--short", "main"]));
    assert_eq!(last["thread"], "l1");
    assert_eq!(last["detail"], serde_json::json!([]));
    assert_eq!(
        last["skips"],
        serde_json::json!(["two approvals: Ada agreed it"])
    );
    assert_eq!(last["skipped_by"], "l1");

    for (uri, status) in [
        (
            "/api/repos/nowhere/missions/demo-cccc/history",
            StatusCode::NOT_FOUND,
        ),
        (
            "/api/repos/demo/missions/demo-zzzz/history",
            StatusCode::NOT_FOUND,
        ),
        // An item's, on the base or on its branch, is not a mission's.
        (
            "/api/repos/demo/missions/demo-a004/history",
            StatusCode::NOT_FOUND,
        ),
        (
            "/api/repos/demo/missions/demo-a003/history",
            StatusCode::NOT_FOUND,
        ),
        (
            "/api/repos/demo/missions/Not-An-Id/history",
            StatusCode::BAD_REQUEST,
        ),
        (
            "/api/repos/demo/missions/..%2Fx/history",
            StatusCode::BAD_REQUEST,
        ),
    ] {
        let (got, body) = get(&served.app, uri).await;
        assert_eq!(got, status, "{uri}: {body}");
        assert!(body["error"].is_string(), "{uri}: {body}");
    }
}

#[tokio::test]
async fn a_repository_that_does_not_read_is_listed_with_its_error() {
    let dir = TempDir::new().unwrap();
    let repos = dir.path().join("repos");
    scratch(&repos.join("demo"));
    // One whose record does not read, and one with no Atelier records,
    // which is not served.
    let broken = repos.join("broken");
    scratch(&broken);
    write(
        &broken,
        ".atelier/items/demo-a001/item.md",
        "not a record\n",
    );
    git(&broken, &["commit", "-qam", "Break"]);
    let plain = repos.join("plain");
    fs::create_dir_all(&plain).unwrap();
    git(&plain, &["init", "-q"]);
    // A second root repeating a name.
    let other = dir.path().join("other");
    scratch(&other.join("demo"));
    let app = router_for(Desk::new(config(vec![repos, other], None)));

    let listed = ok(&app, "/api/repos").await;
    let repos = listed["repos"].as_array().unwrap();
    let names: Vec<&str> = repos.iter().map(|r| r["name"].as_str().unwrap()).collect();
    assert_eq!(names, ["broken", "demo", "demo"]);
    assert!(
        repos[0]["error"].as_str().unwrap().contains("item.md"),
        "{}",
        repos[0]
    );
    assert_eq!(repos[1]["error"], Value::Null);
    assert_eq!(
        (&repos[1]["proposed"], &repos[1]["waiting"]),
        (&Value::from(1), &Value::from(2))
    );
    assert_eq!(repos[1]["in_progress"], 1);
    assert!(repos[2]["error"]
        .as_str()
        .unwrap()
        .contains("already serves"));
    let inbox = ok(&app, "/api/inbox").await;
    assert!(inbox["repos"][0]["error"].is_string());
    assert_eq!(
        inbox["repos"][1]["needs_human"].as_array().unwrap().len(),
        2
    );
}

#[tokio::test]
async fn the_repositories_response_names_the_commit_the_server_was_built_from() {
    let served = serve();
    let listed = ok(&served.app, "/api/repos").await;
    let head = git(
        Path::new(env!("CARGO_MANIFEST_DIR")),
        &["rev-parse", "HEAD"],
    );
    assert_eq!(listed["built_from"], head);
}

#[tokio::test]
async fn a_request_for_another_host_is_refused() {
    let served = serve();
    let (status, _) = get_from(&served.app, "/api/repos", "localhost:3780").await;
    assert_eq!(status, StatusCode::OK);
    let (status, _) = get_from(&served.app, "/api/repos", "attacker.example").await;
    assert_eq!(status, StatusCode::FORBIDDEN);
    let (status, _) = get_from(&served.app, "/", "attacker.example").await;
    assert_eq!(status, StatusCode::FORBIDDEN);
}

#[tokio::test]
async fn the_app_is_served_with_its_index_for_its_own_paths() {
    let dir = TempDir::new().unwrap();
    let app_dir = dir.path().join("dist");
    write(&app_dir, "index.html", "<p>the app</p>");
    write(&app_dir, "assets/app.js", "run()");
    let with_app = router_for(Desk::new(config(vec![], Some(app_dir))));
    for (uri, body) in [
        ("/", "<p>the app</p>"),
        ("/assets/app.js", "run()"),
        ("/r/demo/m/x", "<p>the app</p>"),
    ] {
        let (status, got) = get_from(&with_app, uri, "localhost").await;
        assert_eq!(
            (status, String::from_utf8(got).unwrap().as_str()),
            (StatusCode::OK, body),
            "{uri}"
        );
    }
    // No spelling of a path under /api reaches the app's files.
    for uri in [
        "/api",
        "/api/",
        "/api/nothing",
        "/api//repos",
        "/api/repos/demo/missions/x/nothing",
    ] {
        let (status, body) = get(&with_app, uri).await;
        assert_eq!(status, StatusCode::NOT_FOUND, "{uri}: {body}");
        assert!(body["error"].is_string(), "{uri}: {body}");
    }

    let api_only = router_for(Desk::new(config(vec![], None)));
    assert_eq!(get(&api_only, "/").await.0, StatusCode::NOT_FOUND);
    assert_eq!(
        ok(&api_only, "/api/repos").await["repos"],
        serde_json::json!([])
    );
}

/// Review `name` of round `round`, by `reviewer`, with `verdict` and
/// `findings` after its summary.
fn review_file(name: &str, round: u32, reviewer: &str, verdict: &str, findings: &str) -> String {
    let _ = name;
    format!(
        "---\nschema: atelier.review\nschema_version: 3\nround: {round}\n\
         commit: 0000000000000000000000000000000000000000\nreviewers:\n- {reviewer}\n\
         model: model-of-{reviewer}\nverdict: {verdict}\ncreated_at: 2026-11-10T10:00:00Z\n---\n\n\
         ## Summary\n\nRead.\n{findings}"
    )
}

#[tokio::test]
async fn what_is_proposed_in_motion_and_disputed_is_read_from_the_branches() {
    let served = serve();
    let root = &served.root;
    // A plan on its own branch, with a round whose reviewers disagree.
    git(root, &["switch", "-qc", "demo-pppp", "main"]);
    put(root, mission("demo-pppp", "Proposed", "open"));
    let plan = ".atelier/missions/demo-pppp/reviews";
    write(
        root,
        &format!("{plan}/1-aaaa.md"),
        &review_file("1-aaaa", 1, "r1", "approve", ""),
    );
    write(
        root,
        &format!("{plan}/1-bbbb.md"),
        &review_file("1-bbbb", 1, "r2", "changes", ""),
    );
    git(root, &["add", "-A"]);
    git(root, &["commit", "-qm", "Plan"]);
    // A backlog branch that adds an item and changes another.
    git(root, &["switch", "-qc", "backlog/more", "main"]);
    put(root, item("demo-c002", "open", "null", "[]", ""));
    put(root, item("demo-a001", "open", ALPHA, "[urgent]", ""));
    git(root, &["add", "-A"]);
    git(root, &["commit", "-qm", "More"]);
    // The started item: held by t1, with a finding it rebutted.
    git(root, &["switch", "-q", STARTED]);
    let held = fs::read_to_string(root.join(format!(".atelier/items/{STARTED}/item.md")))
        .unwrap()
        .replace("implementers: []", "implementers:\n- t1")
        .replace("status: building", "status: changes_requested")
        + "\n## Report\n\nDone.\n\n### Responses\n\n- 1-cccc.1: rebutted: it is right\n";
    write(root, &format!(".atelier/items/{STARTED}/item.md"), &held);
    let finding = "\n## Finding 1: Wrong\nRecommendation: fix now\nIt is wrong.\n";
    let reviews = format!(".atelier/items/{STARTED}/reviews");
    write(
        root,
        &format!("{reviews}/1-cccc.md"),
        &review_file("1-cccc", 1, "r3", "changes", finding),
    );
    git(root, &["add", "-A"]);
    git(root, &["commit", "-qm", "Rebut"]);
    git(root, &["switch", "-q", "main"]);

    let proposed = ok(&served.app, "/api/proposed").await;
    let repo = &proposed["repos"][0];
    let plans: Vec<&str> = (repo["plans"].as_array().unwrap().iter())
        .map(|p| p["mission"]["id"].as_str().unwrap())
        .collect();
    assert_eq!(plans, [BETA, "demo-pppp"], "{repo}");
    let pppp = &repo["plans"][1];
    assert_eq!(pppp["mission"]["branch"], "demo-pppp");
    assert_eq!(pppp["round"]["round"], 1);
    assert_eq!(pppp["round"]["reviews"][1]["verdict"], "changes");
    assert_eq!(repo["changes"][0]["branch"], "backlog/more", "{repo}");
    let records: Vec<(String, String)> = (repo["changes"][0]["records"].as_array().unwrap().iter())
        .map(|r| {
            (
                r["id"].as_str().unwrap().into(),
                r["change"].as_str().unwrap().into(),
            )
        })
        .collect();
    assert_eq!(
        records,
        [
            ("demo-a001".into(), "changed".into()),
            ("demo-c002".into(), "added".into())
        ]
    );
    assert_eq!(
        repo["changes"].as_array().unwrap().len(),
        1,
        "a started item's branch is in motion, not proposed"
    );

    let motion = ok(&served.app, "/api/motion").await;
    let items = &motion["repos"][0]["items"];
    assert_eq!(items[0]["id"], STARTED, "{motion}");
    assert_eq!(items[0]["status"], "changes_requested");
    assert_eq!(items[0]["branch"], STARTED);
    assert_eq!(items[0]["holder"]["identity"], "t1");
    assert_eq!(items[0]["holder"]["thread"], Value::Null);
    assert_eq!(motion["repos"][0]["missions"][0]["mission"]["id"], ALPHA);
    assert_eq!(motion["t3"]["reachable"], false);

    let disputed = ok(&served.app, "/api/disputed").await;
    let repo = &disputed["repos"][0];
    let rebuttal = &repo["rebuttals"][0];
    assert_eq!(rebuttal["item"], STARTED, "{repo}");
    assert_eq!(rebuttal["finding"], "1-cccc.1");
    assert_eq!(rebuttal["fact"], "it is right");
    assert_eq!(rebuttal["implementer"]["identity"], "t1");
    assert_eq!(rebuttal["raised_by"]["identity"], "r3");
    assert_eq!(rebuttal["raised_by"]["model"], "model-of-r3");
    let split = &repo["plans"][0];
    assert_eq!(split["mission"], "demo-pppp");
    assert_eq!(split["reviews"][0]["reviewer"]["model"], "model-of-r1");

    // A proposed plan's documents are read at its branch's tip.
    let page = ok(&served.app, "/api/repos/demo/missions/demo-pppp").await;
    assert_eq!(page["read_at"], git(root, &["rev-parse", "demo-pppp"]));
    assert_eq!(
        page["can_stop"], false,
        "no forge: the Desk cannot publish a stop"
    );
}

#[tokio::test]
async fn the_app_learns_which_origins_may_frame_it() {
    let served = serve();
    assert_eq!(
        ok(&served.app, "/api/embed").await,
        serde_json::json!({ "origins": [] })
    );
    let mut listed = config(vec![], None);
    listed.embed_origins = vec!["t3code://app".into()];
    let app = router_for(Desk::new(listed));
    assert_eq!(
        ok(&app, "/api/embed").await,
        serde_json::json!({ "origins": ["t3code://app"] })
    );
}
