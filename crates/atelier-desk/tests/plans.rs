//! Where the review of a plan stands for its merge, as the Desk serves it:
//! a proposal's first round of two independent verdicts and the planner's
//! answer to each of its fix-now findings, an amendment's one review, and
//! a later round that advises. Each repository is built commit by commit,
//! since a review counts only for a commit its branch holds.

use atelier_desk::{router_for, Config, Desk};
use axum::body::Body;
use axum::http::{Request, StatusCode};
use axum::Router;
use serde_json::{json, Value};
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use tempfile::TempDir;
use tower::ServiceExt;

/// An agreed mission, open on the base.
const AGREED: &str = "demo-aaaa";
/// A plan proposed on its own branch.
const PLAN: &str = "demo-pppp";

fn git(at: &Path, args: &[&str]) -> String {
    let output = Command::new("git").current_dir(at).args(args).output();
    let output = output.unwrap();
    assert!(output.status.success(), "git {args:?}: {output:?}");
    String::from_utf8(output.stdout).unwrap().trim().to_string()
}

fn write(root: &Path, path: &str, text: &str) {
    let path = root.join(path);
    fs::create_dir_all(path.parent().unwrap()).unwrap();
    fs::write(path, text).unwrap();
}

fn mission_path(id: &str) -> String {
    format!(".atelier/missions/{id}/mission.md")
}

/// Mission `id`, planned by `p1`, with `why` as its Why and `rest` after
/// its Outcome.
fn mission(root: &Path, id: &str, why: &str, rest: &str) {
    let text = format!(
        "---\nschema: atelier.mission\nschema_version: 3\nid: {id}\ntitle: Mission {id}\n\
         status: open\nlabels: []\nlead: null\nplanners:\n- p1\n\
         created_at: 2026-12-01T09:00:00Z\n---\n## Why\n\n{why}\n\n## Outcome\n\nIt works.\n{rest}"
    );
    write(root, &mission_path(id), &text);
}

/// Review `name` of mission `id`'s plan, by `reviewer`, of `commit`.
fn review(root: &Path, id: &str, name: &str, reviewer: &str, commit: &str, rest: &str) {
    let (round, _) = name.split_once('-').unwrap();
    let text = format!(
        "---\nschema: atelier.review\nschema_version: 3\nround: {round}\ncommit: {commit}\n\
         reviewers:\n- {reviewer}\nmodel: model-of-{reviewer}\n{rest}"
    );
    let path = format!(".atelier/missions/{id}/reviews/{name}.md");
    write(root, &path, &text);
}

/// Item `id` of `mission`, open.
fn item(root: &Path, id: &str, mission: &str, done_when: &str) {
    let text = format!(
        "---\nschema: atelier.item\nschema_version: 3\nid: {id}\ntitle: Item {id}\n\
         status: open\nmission: {mission}\nlabels: []\npriority: high\nblocked_by: []\n\
         implementers: []\nready: null\ntrivial: null\ncaused_by: null\n\
         created_at: 2026-12-01T09:00:00Z\n---\n\n## Goal\n\nDo {id}.\n\n\
         ## Done when\n\n- [ ] {done_when}\n"
    );
    write(root, &format!(".atelier/items/{id}/item.md"), &text);
}

/// Rewrites mission `id`'s record, `from` to `to`.
fn rewrite(root: &Path, id: &str, from: &str, to: &str) {
    let text = fs::read_to_string(root.join(mission_path(id))).unwrap();
    assert!(text.contains(from), "{text}");
    write(root, &mission_path(id), &text.replace(from, to));
}

fn verdict(verdict: &str, findings: &str) -> String {
    format!("verdict: {verdict}\ncreated_at: 2026-12-01T10:00:00Z\n---\n\n## Summary\n\nRead.\n{findings}")
}

fn commit(root: &Path, message: &str) -> String {
    git(root, &["add", "-A"]);
    git(root, &["commit", "-qm", message]);
    git(root, &["rev-parse", "HEAD"])
}

struct Served {
    _dir: TempDir,
    root: PathBuf,
    app: Router,
}

/// A repository whose `main` holds AGREED, served as `demo` with `main`
/// out.
fn serve() -> Served {
    let dir = TempDir::new().unwrap();
    let root = dir.path().join("repos/demo");
    fs::create_dir_all(&root).unwrap();
    git(&root, &["init", "-q", "-b", "main"]);
    git(&root, &["config", "user.name", "b"]);
    git(&root, &["config", "user.email", "b@b"]);
    let config = "schema_version = 3\nslug = \"demo\"\nbase_branch = \"main\"\n";
    write(&root, ".atelier/config.toml", config);
    mission(&root, AGREED, "Because.", "");
    commit(&root, "Plan");
    let mut config: Config = toml::from_str("caller = \"ada\"\nroots = []\n").unwrap();
    config.roots = vec![dir.path().join("repos")];
    Served {
        app: router_for(Desk::new(config)),
        root,
        _dir: dir,
    }
}

async fn ok(app: &Router, uri: &str) -> Value {
    let request = Request::builder().uri(uri).header("host", "localhost:3780");
    let request = request.body(Body::empty()).unwrap();
    let response = app.clone().oneshot(request).await.unwrap();
    let status = response.status();
    let body = axum::body::to_bytes(response.into_body(), usize::MAX).await;
    let body: Value = serde_json::from_slice(&body.unwrap()).unwrap_or(Value::Null);
    assert_eq!(status, StatusCode::OK, "{uri}: {body}");
    body
}

/// The plans `/api/proposed` lists for mission `id`.
async fn plans(app: &Router, id: &str) -> Vec<Value> {
    let proposed = ok(app, "/api/proposed").await;
    let plans = proposed["repos"][0]["plans"].as_array().unwrap().iter();
    plans
        .filter(|p| p["mission"]["id"] == id)
        .cloned()
        .collect()
}

async fn standing(app: &Router, id: &str) -> Value {
    let plans = plans(app, id).await;
    assert_eq!(plans.len(), 1, "{plans:?}");
    plans[0]["standing"].clone()
}

const FINDINGS: &str =
    "\n## Finding 1: The Outcome names no test\nRecommendation: fix now\nName one.\n\
    \n## Finding 2: Split the second item\nRecommendation: fix now\nIt is two.\n\
    \n## Finding 3: Tidy the wording\nRecommendation: defer\nLater.\n";

#[tokio::test]
async fn a_proposal_merges_on_two_first_round_verdicts_and_an_answer_to_each_finding() {
    let served = serve();
    let (root, app) = (&served.root, &served.app);
    git(root, &["switch", "-qc", PLAN]);
    mission(root, PLAN, "Ada asked.", "");
    let planned = commit(root, "Plan the plan");
    let none = standing(app, PLAN).await;
    assert_eq!(
        (&none["counted"], &none["required"], &none["ready"]),
        (&json!(0), &json!(2), &json!(false)),
        "{none}"
    );
    assert_eq!(none["amendment"], false);
    assert_eq!(none["branch"], PLAN);

    // One verdict counts, and a planner's own does not.
    review(
        root,
        PLAN,
        "1-aaaa",
        "r1",
        &planned,
        &verdict("approve", ""),
    );
    review(
        root,
        PLAN,
        "1-bbbb",
        "p1",
        &planned,
        &verdict("approve", ""),
    );
    commit(root, "Review");
    let one = standing(app, PLAN).await;
    assert_eq!((&one["counted"], &one["ready"]), (&json!(1), &json!(false)));
    assert_eq!(one["reviews"][0]["not_counted"], Value::Null, "{one}");
    assert_eq!(
        one["reviews"][1]["not_counted"],
        "its reviewer is a planner of the mission"
    );

    // Two count, whatever each says; the fix-now findings hold the merge
    // until each is answered, and the deferred one never does.
    let changes = verdict("changes", FINDINGS);
    review(root, PLAN, "1-bbbb", "r2", &planned, &changes);
    commit(root, "Review again");
    let unanswered = standing(app, PLAN).await;
    assert_eq!(
        (&unanswered["counted"], &unanswered["ready"]),
        (&json!(2), &json!(false)),
        "{unanswered}"
    );
    assert_eq!(
        unanswered["unanswered"],
        json!([
            {"name": "1-bbbb.1", "title": "The Outcome names no test"},
            {"name": "1-bbbb.2", "title": "Split the second item"},
        ])
    );
    let page = ok(app, &format!("/api/repos/demo/missions/{PLAN}")).await;
    let open = |page: &Value| -> Vec<Value> {
        let findings = page["plan_reviews"][1]["findings"].as_array().unwrap();
        findings.iter().map(|f| f["open"].clone()).collect()
    };
    assert_eq!(open(&page), [json!(true), json!(true), json!(false)]);

    // Answered: one fixed, one declined. An unfinished second round
    // advises, and takes nothing back.
    let answers = format!(
        "\n## Plan responses\n\n- 1-bbbb.1: fixed in {planned}\n- 1-bbbb.2: declined: It is one change\n"
    );
    mission(root, PLAN, "Ada asked, and why.", &answers);
    let fixed = commit(root, "Answer the review");
    review(
        root,
        PLAN,
        "2-cccc",
        "r3",
        &fixed,
        "verdict: null\ncreated_at: 2026-12-01T11:00:00Z\n---\n",
    );
    // Another reviewer of that round keeps the declined finding: advice,
    // on its own finding, that leaves the answered one closed.
    let kept = "\n## Finding 1: It is still two\nRecommendation: fix now\nWas: 1-bbbb.2\nNow: kept\nSplit it.\n";
    review(
        root,
        PLAN,
        "2-dddd",
        "r4",
        &fixed,
        &verdict("changes", kept),
    );
    commit(root, "Open a second round");
    let plan = &plans(app, PLAN).await[0];
    let ready = &plan["standing"];
    assert_eq!(
        (&ready["ready"], &ready["round"], &ready["fixed"]),
        (&json!(true), &json!(1), &json!(1)),
        "{ready}"
    );
    assert_eq!(
        ready["declined"],
        json!([{"name": "1-bbbb.2", "title": "Split the second item", "reason": "It is one change"}])
    );
    assert_eq!(ready["unanswered"], json!([]));
    assert_eq!(ready["changed"], json!(["its Why"]), "{ready}");
    assert_eq!(
        plan["round"]["round"], 2,
        "the latest round is shown beside it"
    );

    let page = ok(app, &format!("/api/repos/demo/missions/{PLAN}")).await;
    assert_eq!(page["plan_changes"], json!([ready]), "{page}");
    assert_eq!(open(&page), [json!(false), json!(false), json!(false)]);
    let findings = &page["plan_reviews"][1]["findings"];
    assert_eq!(
        findings[0]["answer"],
        json!({"kind": "fixed", "commit": planned})
    );
    assert_eq!(
        findings[1]["answer"],
        json!({"kind": "declined", "reason": "It is one change"})
    );
    assert_eq!(findings[2].get("answer"), None, "{findings}");

    let disputed = ok(app, "/api/disputed").await;
    let declined = &disputed["repos"][0]["declined"];
    assert_eq!(declined.as_array().unwrap().len(), 1, "{disputed}");
    assert_eq!(
        (
            &declined[0]["mission"],
            &declined[0]["finding"],
            &declined[0]["reason"]
        ),
        (&json!(PLAN), &json!("1-bbbb.2"), &json!("It is one change"))
    );
    assert_eq!(declined[0]["title"], "Split the second item");
    assert_eq!(declined[0]["raised_by"]["identity"], "r2");
    assert_eq!(declined[0]["raised_by"]["model"], "model-of-r2");
    assert_eq!(declined[0]["planner"]["identity"], "p1");

    // Once it merges it is agreed: nothing of its plan waits, and its
    // answered findings stay closed.
    git(root, &["switch", "-q", "main"]);
    git(
        root,
        &["merge", "-q", "--no-ff", "-m", "Merge the plan", PLAN],
    );
    git(root, &["branch", "-qd", PLAN]);
    assert!(plans(app, PLAN).await.is_empty());
    let page = ok(app, &format!("/api/repos/demo/missions/{PLAN}")).await;
    assert_eq!(page["mission"]["state"], "open", "{page}");
    assert_eq!(page["plan_changes"], json!([]));
    assert_eq!(open(&page), [json!(false), json!(false), json!(false)]);
    let findings = &page["plan_reviews"][1]["findings"];
    assert_eq!(findings[1]["answer"]["kind"], "declined", "{findings}");
    // The advising round's finding is the one still open, with no answer.
    let advice = &page["plan_reviews"][3]["findings"][0];
    assert_eq!(
        (&advice["name"], &advice["was"], &advice["open"]),
        (&json!("2-dddd.1"), &json!("1-bbbb.2"), &json!(true)),
        "{page}"
    );
    assert_eq!(advice.get("answer"), None);
    let disputed = ok(app, "/api/disputed").await;
    let declined = disputed["repos"][0]["declined"].as_array().unwrap();
    assert_eq!(declined.len(), 1, "{disputed}");
    assert_eq!(declined[0]["finding"], "1-bbbb.2");
}

#[tokio::test]
async fn an_amendment_is_a_branch_that_changes_an_agreed_plan_and_needs_one_review() {
    let served = serve();
    let (root, app) = (&served.root, &served.app);
    // A backlog branch that changes the agreed plan amends it.
    git(root, &["switch", "-qc", "backlog/amend"]);
    mission(root, AGREED, "Because, and more.", "");
    let amended = commit(root, "Amend the plan");
    // The mission's own branch changes its record and none of its plan.
    git(root, &["switch", "-qc", AGREED, "main"]);
    let led = fs::read_to_string(root.join(mission_path(AGREED))).unwrap();
    write(
        root,
        &mission_path(AGREED),
        &led.replace("lead: null", "lead: t9"),
    );
    commit(root, "Lead");
    git(root, &["switch", "-q", "main"]);

    let waiting = standing(app, AGREED).await;
    assert_eq!(waiting["branch"], "backlog/amend", "{waiting}");
    assert_eq!(
        (
            &waiting["amendment"],
            &waiting["counted"],
            &waiting["required"]
        ),
        (&json!(true), &json!(0), &json!(1))
    );
    assert_eq!(waiting["ready"], false);
    assert_eq!(plans(app, AGREED).await[0]["amends"], true);
    let proposed = ok(app, "/api/proposed").await;
    let changes = proposed["repos"][0]["changes"].as_array().unwrap();
    let own = (changes.iter()).find(|c| c["branch"] == AGREED);
    let own =
        own.unwrap_or_else(|| panic!("the mission's own branch is a record change: {proposed}"));
    assert_eq!(
        own["records"],
        json!([{"kind": "mission", "id": AGREED, "title": format!("Mission {AGREED}"), "change": "changed"}])
    );

    // One independent verdict, with nothing to answer, and it can merge.
    git(root, &["switch", "-q", "backlog/amend"]);
    review(
        root,
        AGREED,
        "1-dddd",
        "r1",
        &amended,
        &verdict("approve", ""),
    );
    commit(root, "Review the amendment");
    git(root, &["switch", "-q", "main"]);
    let reviewed = standing(app, AGREED).await;
    assert_eq!(
        (&reviewed["counted"], &reviewed["ready"], &reviewed["round"]),
        (&json!(1), &json!(true), &json!(1)),
        "{reviewed}"
    );
    // The mission's page reads the base's plan, and says what waits to
    // change it.
    let page = ok(app, &format!("/api/repos/demo/missions/{AGREED}")).await;
    assert_eq!(page["plan_changes"], json!([reviewed]), "{page}");
}

/// The declined findings `/api/disputed` lists, as `mission finding`.
async fn declined(app: &Router) -> Vec<String> {
    let disputed = ok(app, "/api/disputed").await;
    let rows = disputed["repos"][0]["declined"].as_array().unwrap().iter();
    rows.map(|d| {
        let name = |key: &str| d[key].as_str().unwrap().to_string();
        format!("{} {}", name("mission"), name("finding"))
    })
    .collect()
}

#[tokio::test]
async fn each_amendment_is_read_from_its_own_branch_and_its_decline_is_disputed_before_it_merges() {
    let served = serve();
    let (root, app) = (&served.root, &served.app);
    // The agreed plan was reviewed once, and its planner declined a finding.
    let finding = "\n## Finding 1: Name a host\nRecommendation: fix now\nWhich one.\n";
    let base = git(root, &["rev-parse", "HEAD"]);
    review(
        root,
        AGREED,
        "1-base",
        "r0",
        &base,
        &verdict("changes", finding),
    );
    let answer = "\n## Plan responses\n\n- 1-base.1: declined: Any host\n";
    mission(root, AGREED, "Because.", answer);
    commit(root, "Agree the plan");
    assert_eq!(declined(app).await, [format!("{AGREED} 1-base.1")]);

    // Two backlog branches amend it, each with its own title. One is
    // reviewed, and its planner declines that review's finding.
    git(root, &["switch", "-qc", "backlog/second", "main"]);
    rewrite(root, AGREED, "Because.", "Because of the second.");
    rewrite(
        root,
        AGREED,
        "title: Mission demo-aaaa",
        "title: The second title",
    );
    commit(root, "Amend it another way");
    git(root, &["switch", "-qc", "backlog/first", "main"]);
    rewrite(root, AGREED, "Because.", "Because of the first.");
    rewrite(
        root,
        AGREED,
        "title: Mission demo-aaaa",
        "title: The first title",
    );
    let amended = commit(root, "Amend the plan");
    let finding = "\n## Finding 1: Say who runs it\nRecommendation: fix now\nName them.\n";
    let changes = verdict("changes", finding);
    review(root, AGREED, "2-abcd", "r1", &amended, &changes);
    rewrite(
        root,
        AGREED,
        "- 1-base.1: declined: Any host\n",
        "- 1-base.1: declined: Any host\n- 2-abcd.1: declined: The lead runs it\n",
    );
    commit(root, "Review the amendment and answer it");
    git(root, &["switch", "-q", "main"]);

    // Each plan is the mission as its branch holds it.
    let plans = plans(app, AGREED).await;
    let shown: Vec<_> = (plans.iter())
        .map(|p| {
            (
                p["mission"]["title"].as_str().unwrap(),
                p["mission"]["branch"].as_str().unwrap(),
                p["standing"]["branch"].as_str().unwrap(),
                p["standing"]["ready"].as_bool().unwrap(),
            )
        })
        .collect();
    assert_eq!(
        shown,
        [
            ("The first title", "backlog/first", "backlog/first", true),
            (
                "The second title",
                "backlog/second",
                "backlog/second",
                false
            ),
        ],
        "{plans:?}"
    );
    assert_eq!(plans[0]["standing"]["declined"][0]["name"], "2-abcd.1");
    assert_eq!(plans[0]["round"]["round"], 2);
    assert_eq!(
        plans[1]["round"]["round"], 1,
        "the base's round, on that branch"
    );

    // The branch's decline is disputed before it merges, beside the
    // base's, each once.
    let both = [format!("{AGREED} 1-base.1"), format!("{AGREED} 2-abcd.1")];
    assert_eq!(declined(app).await, both);
    let disputed = ok(app, "/api/disputed").await;
    let row = &disputed["repos"][0]["declined"][1];
    assert_eq!(
        (&row["title"], &row["reason"], &row["raised_by"]["identity"]),
        (
            &json!("Say who runs it"),
            &json!("The lead runs it"),
            &json!("r1")
        ),
        "{disputed}"
    );
    assert_eq!(row["raised_by"]["model"], "model-of-r1");
    assert_eq!(row["planner"]["identity"], "p1");

    // Merged, it is the base's, and still listed once.
    git(
        root,
        &[
            "merge",
            "-q",
            "--no-ff",
            "-m",
            "Merge the amendment",
            "backlog/first",
        ],
    );
    git(root, &["branch", "-qd", "backlog/first"]);
    assert_eq!(declined(app).await, both);
}

#[tokio::test]
async fn a_plan_change_on_an_items_branch_is_refused_whatever_its_reviews() {
    let served = serve();
    let (root, app) = (&served.root, &served.app);
    const ITEM: &str = "demo-i001";
    item(root, ITEM, AGREED, "It is done.");
    commit(root, "File the item");
    // The item's own branch changes the mission's Why, and a reviewer
    // approves that as a plan.
    git(root, &["switch", "-qc", ITEM]);
    let path = format!(".atelier/items/{ITEM}/item.md");
    let record = fs::read_to_string(root.join(&path)).unwrap();
    write(
        root,
        &path,
        &record.replace("status: open", "status: building"),
    );
    mission(root, AGREED, "Because the item says so.", "");
    let changed = commit(root, "Start, and change the plan");
    review(
        root,
        AGREED,
        "1-eeee",
        "r1",
        &changed,
        &verdict("approve", ""),
    );
    commit(root, "Review it");
    git(root, &["switch", "-q", "main"]);

    let standing = standing(app, AGREED).await;
    assert_eq!(
        (
            &standing["branch"],
            &standing["amendment"],
            &standing["counted"]
        ),
        (&json!(ITEM), &json!(true), &json!(1)),
        "{standing}"
    );
    assert_eq!(standing["ready"], false, "merge refuses it on that branch");
    let refused = standing["refused"].as_str().unwrap();
    assert!(
        refused.starts_with(
            "It is on the branch of item demo-i001, and an item's branch changes no plan"
        ),
        "{refused}"
    );
    let page = ok(app, &format!("/api/repos/demo/missions/{AGREED}")).await;
    assert_eq!(page["plan_changes"], json!([standing]), "{page}");
    assert!(refused.ends_with("An amendment goes on a backlog branch."));

    // The same branch proposes a mission, and two reviewers approve it:
    // both verdicts count, and it still cannot merge from there.
    const NEW: &str = "demo-nnnn";
    git(root, &["switch", "-q", ITEM]);
    mission(root, NEW, "Ada asked.", "");
    let planned = commit(root, "Plan a mission on the item's branch");
    review(root, NEW, "1-ffff", "r1", &planned, &verdict("approve", ""));
    review(root, NEW, "1-gggg", "r2", &planned, &verdict("approve", ""));
    commit(root, "Review the plan");
    git(root, &["switch", "-q", "main"]);
    let proposal = self::standing(app, NEW).await;
    assert_eq!(
        (
            &proposal["amendment"],
            &proposal["counted"],
            &proposal["required"]
        ),
        (&json!(false), &json!(2), &json!(2)),
        "{proposal}"
    );
    assert_eq!(proposal["ready"], false, "{proposal}");
    assert_eq!(
        proposal["refused"],
        "It is on the branch of item demo-i001, and an item's branch changes no plan: `atelier merge` refuses it there, whatever its reviews. A mission is planned on its own branch or a backlog branch."
    );
    // Its page is read from that branch, and its standing is that branch's.
    let page = ok(app, &format!("/api/repos/demo/missions/{NEW}")).await;
    assert_eq!(page["mission"]["state"], "proposed", "{page}");
    assert_eq!(page["mission"]["branch"], ITEM);
    assert_eq!(page["plan_changes"], json!([proposal]), "{page}");

    // A branch named for an ID that is no record here merges nothing.
    git(root, &["switch", "-qc", "demo-zzzz", "main"]);
    mission(root, AGREED, "Because of nothing.", "");
    commit(root, "Change the plan from nowhere");
    git(root, &["switch", "-q", "main"]);
    let plans = plans(app, AGREED).await;
    let nowhere = (plans.iter()).find(|p| p["standing"]["branch"] == "demo-zzzz");
    let nowhere = &nowhere.unwrap_or_else(|| panic!("{plans:?}"))["standing"];
    assert_eq!(nowhere["ready"], false);
    assert!(
        (nowhere["refused"].as_str().unwrap())
            .starts_with("It is on a branch named for demo-zzzz, which is no item or mission here"),
        "{nowhere}"
    );
}

#[tokio::test]
async fn a_branch_that_changes_only_an_item_changes_a_draft_plan_and_no_agreed_one() {
    let served = serve();
    let (root, app) = (&served.root, &served.app);
    // An old draft on the base is a plan not agreed yet, its items part
    // of it.
    const DRAFT: &str = "demo-dddd";
    mission(root, DRAFT, "Ada asked.", "");
    rewrite(root, DRAFT, "status: open", "status: draft");
    item(root, "demo-i002", DRAFT, "It is done.");
    item(root, "demo-i003", AGREED, "It is done.");
    commit(root, "File a draft and two items");
    let draft = plans(app, DRAFT).await;
    assert_eq!(draft.len(), 1, "{draft:?}");
    assert_eq!(draft[0]["standing"], Value::Null, "no branch changes it");

    // A backlog branch edits a Done when line of each mission's item.
    git(root, &["switch", "-qc", "backlog/items"]);
    item(root, "demo-i002", DRAFT, "It is done, and tested.");
    item(root, "demo-i003", AGREED, "It is done, and tested.");
    commit(root, "Edit two items");
    git(root, &["switch", "-q", "main"]);

    // The draft's plan changed, and waits for its two reviews.
    let standing = standing(app, DRAFT).await;
    assert_eq!(
        (&standing["branch"], &standing["amendment"]),
        (&json!("backlog/items"), &json!(false)),
        "{standing}"
    );
    assert_eq!(
        (
            &standing["counted"],
            &standing["required"],
            &standing["ready"]
        ),
        (&json!(0), &json!(2), &json!(false))
    );
    assert_eq!(standing.get("refused"), None);
    let page = ok(app, &format!("/api/repos/demo/missions/{DRAFT}")).await;
    assert_eq!(page["plan_changes"], json!([standing]), "{page}");

    // The agreed mission's item is an ordinary record change.
    assert!(plans(app, AGREED).await.is_empty());
    let page = ok(app, &format!("/api/repos/demo/missions/{AGREED}")).await;
    assert_eq!(page["plan_changes"], json!([]));
    let proposed = ok(app, "/api/proposed").await;
    let changes = proposed["repos"][0]["changes"].as_array().unwrap();
    let branch = (changes.iter()).find(|c| c["branch"] == "backlog/items");
    let records = branch.unwrap_or_else(|| panic!("{proposed}"))["records"].as_array();
    let ids: Vec<_> = records.unwrap().iter().map(|r| r["id"].clone()).collect();
    assert_eq!(ids, [json!("demo-i002"), json!("demo-i003")], "{proposed}");
}

/// The branches `/api/proposed` and the mission's page each say change
/// mission `id`'s plan, which must agree, with whether each amends it.
async fn changing(app: &Router, id: &str) -> Vec<(String, bool)> {
    let read = |standing: &Value| {
        let branch = standing["branch"].as_str().unwrap().to_string();
        (branch, standing["amendment"].as_bool().unwrap())
    };
    let plans = plans(app, id).await;
    let listed: Vec<_> = (plans.iter())
        .filter(|plan| !plan["standing"].is_null())
        .map(|plan| read(&plan["standing"]))
        .collect();
    let page = ok(app, &format!("/api/repos/demo/missions/{id}")).await;
    let on_page: Vec<_> = (page["plan_changes"].as_array().unwrap().iter())
        .map(read)
        .collect();
    assert_eq!(listed, on_page, "Proposed and the mission's page differ");
    listed
}

#[tokio::test]
async fn a_plan_is_changed_through_its_items_as_the_fork_and_the_tip_hold_them() {
    let served = serve();
    let (root, app) = (&served.root, &served.app);
    const DRAFT: &str = "demo-dddd";
    mission(root, DRAFT, "Ada asked.", "");
    rewrite(root, DRAFT, "status: open", "status: draft");
    item(root, "demo-i002", DRAFT, "It is done.");
    item(root, "demo-i003", AGREED, "It is done.");
    commit(root, "File a draft and two items");

    // An item of an agreed mission moves into the draft: the base's copy
    // is the agreed mission's, and the tip's is the draft's, whose plan it
    // changes.
    git(root, &["switch", "-qc", "backlog/move"]);
    item(root, "demo-i003", DRAFT, "It is done.");
    commit(root, "Move an item into the draft");
    git(root, &["switch", "-q", "main"]);
    assert_eq!(changing(app, DRAFT).await, [("backlog/move".into(), false)]);
    assert!(changing(app, AGREED).await.is_empty(), "an ordinary change");
    let moved = standing(app, DRAFT).await;
    assert_eq!(
        (&moved["counted"], &moved["required"], &moved["ready"]),
        (&json!(0), &json!(2), &json!(false)),
        "{moved}"
    );

    // A branch changes only the draft's item, and the base agrees the
    // draft afterwards: the branch forked from a plan not agreed, so it
    // still changes that plan and needs its two reviews.
    git(root, &["switch", "-qc", "backlog/item"]);
    item(root, "demo-i002", DRAFT, "It is done, and tested.");
    commit(root, "Edit the draft's item");
    git(root, &["switch", "-q", "main"]);
    rewrite(root, DRAFT, "status: draft", "status: open");
    commit(root, "Agree the draft");
    let both = [
        ("backlog/item".into(), false),
        ("backlog/move".into(), false),
    ];
    assert_eq!(changing(app, DRAFT).await, both);
    let plans = plans(app, DRAFT).await;
    assert_eq!(
        (
            &plans[0]["standing"]["required"],
            &plans[0]["standing"]["counted"]
        ),
        (&json!(2), &json!(0)),
        "{plans:?}"
    );

    // Forked after the agreement, the same edit is an ordinary record
    // change of an agreed mission's item.
    git(root, &["switch", "-qc", "backlog/later"]);
    item(root, "demo-i002", DRAFT, "It is done, and measured.");
    commit(root, "Edit the agreed mission's item");
    git(root, &["switch", "-q", "main"]);
    assert_eq!(changing(app, DRAFT).await, both);
    let proposed = ok(app, "/api/proposed").await;
    let changes = proposed["repos"][0]["changes"].as_array().unwrap();
    let later = (changes.iter()).find(|c| c["branch"] == "backlog/later");
    let later = later.unwrap_or_else(|| panic!("{proposed}"));
    assert_eq!(later["records"][0]["id"], "demo-i002", "{proposed}");
}

#[tokio::test]
async fn a_finding_stays_open_until_its_planner_answers_it_by_name() {
    let served = serve();
    let (root, app) = (&served.root, &served.app);
    git(root, &["switch", "-qc", PLAN]);
    mission(root, PLAN, "Ada asked.", "");
    let planned = commit(root, "Plan the plan");
    review(
        root,
        PLAN,
        "1-aaaa",
        "r1",
        &planned,
        &verdict("approve", ""),
    );
    let changes = verdict("changes", FINDINGS);
    review(root, PLAN, "1-bbbb", "r2", &planned, &changes);
    let reviewed = commit(root, "Review");
    // A second round advises: it keeps the first finding. The planner
    // answers that advice and the second finding, and not the first.
    let kept = "\n## Finding 1: It still names no test\nRecommendation: fix now\nWas: 1-bbbb.1\nNow: kept\nName one.\n";
    review(
        root,
        PLAN,
        "2-cccc",
        "r3",
        &reviewed,
        &verdict("changes", kept),
    );
    let answers = format!(
        "\n## Plan responses\n\n- 1-bbbb.2: fixed in {planned}\n- 2-cccc.1: declined: Advice only\n"
    );
    mission(root, PLAN, "Ada asked.", &answers);
    commit(root, "Advise, and answer the advice");

    // Merge waits for an answer to the first finding, by its name.
    let waiting = standing(app, PLAN).await;
    assert_eq!(
        (&waiting["counted"], &waiting["ready"]),
        (&json!(2), &json!(false)),
        "{waiting}"
    );
    assert_eq!(
        waiting["unanswered"],
        json!([{"name": "1-bbbb.1", "title": "The Outcome names no test"}])
    );
    // So its row is open and has no answer, and the advice's answer is on
    // the advice alone.
    let row = |page: &Value, review: usize, finding: usize| {
        let row = &page["plan_reviews"][review]["findings"][finding];
        (
            row["name"].clone(),
            row["open"].clone(),
            row.get("answer").cloned(),
        )
    };
    let page = ok(app, &format!("/api/repos/demo/missions/{PLAN}")).await;
    assert_eq!(
        row(&page, 1, 0),
        (json!("1-bbbb.1"), json!(true), None),
        "{page}"
    );
    assert_eq!(row(&page, 1, 1).1, false, "answered by name");
    let advice = json!({"kind": "declined", "reason": "Advice only"});
    assert_eq!(
        row(&page, 2, 0),
        (json!("2-cccc.1"), json!(false), Some(advice.clone()))
    );

    // Answered by name, it closes with its own answer, and the plan can
    // merge.
    rewrite(
        root,
        PLAN,
        "- 2-cccc.1: declined: Advice only\n",
        "- 2-cccc.1: declined: Advice only\n- 1-bbbb.1: declined: The tests are named in the items\n",
    );
    commit(root, "Answer the finding");
    assert_eq!(standing(app, PLAN).await["ready"], true);
    let page = ok(app, &format!("/api/repos/demo/missions/{PLAN}")).await;
    let own = json!({"kind": "declined", "reason": "The tests are named in the items"});
    assert_eq!(
        row(&page, 1, 0),
        (json!("1-bbbb.1"), json!(false), Some(own)),
        "{page}"
    );
    assert_eq!(row(&page, 2, 0).2, Some(advice));
}

#[tokio::test]
async fn a_decline_is_its_branchs_planners_and_a_stale_branch_declines_nothing_anew() {
    for branch in ["backlog/amend", AGREED] {
        let served = serve();
        let (root, app) = (&served.root, &served.app);
        // The agreed plan has two findings of a round that advised: its
        // planner p1 declined the second, and nobody answered the first.
        let findings = "\n## Finding 1: Name a host\nRecommendation: fix now\nWhich one.\n\
            \n## Finding 2: Name a port\nRecommendation: fix now\nWhich one.\n";
        let base = git(root, &["rev-parse", "HEAD"]);
        review(
            root,
            AGREED,
            "1-base",
            "r0",
            &base,
            &verdict("changes", findings),
        );
        let answer = "\n## Plan responses\n\n- 1-base.2: declined: Any port\n";
        mission(root, AGREED, "Because.", answer);
        commit(root, "Agree the plan");

        // A new planner amends it on a backlog or mission-named branch, and
        // declines the finding the base left unanswered.
        git(root, &["switch", "-qc", branch]);
        rewrite(root, AGREED, "Because.", "Because, and more.");
        rewrite(root, AGREED, "planners:\n- p1\n", "planners:\n- p1\n- p2\n");
        rewrite(
            root,
            AGREED,
            "- 1-base.2: declined: Any port\n",
            "- 1-base.2: declined: Any port\n- 1-base.1: declined: Not now\n",
        );
        commit(root, "Amend, and decline the old finding");
        git(root, &["switch", "-q", "main"]);

        let sides = |row: &Value| {
            let name = |key: &str| row[key]["identity"].as_str().unwrap().to_string();
            let said = |key: &str| row[key].as_str().unwrap().to_string();
            (
                said("finding"),
                said("reason"),
                name("raised_by"),
                name("planner"),
            )
        };
        let rows = |disputed: &Value| -> Vec<_> {
            let rows = disputed["repos"][0]["declined"].as_array().unwrap();
            rows.iter().map(sides).collect()
        };
        let side = |finding: &str, reason: &str, planner: &str| {
            (
                finding.to_string(),
                reason.to_string(),
                "r0".to_string(),
                planner.to_string(),
            )
        };
        // The inherited decline is the base planner's, once; the pending one
        // is the amendment's planner's.
        let disputed = ok(app, "/api/disputed").await;
        assert_eq!(
            rows(&disputed),
            [
                side("1-base.2", "Any port", "p1"),
                side("1-base.1", "Not now", "p2")
            ],
            "{branch}: {disputed}"
        );
        assert_eq!(disputed["repos"][0]["declined"][1]["title"], "Name a host");

        // The base answers its decline another way. The branch forked before
        // that and still holds the old line, which is not its own: it
        // declines only what it added.
        rewrite(
            root,
            AGREED,
            "- 1-base.2: declined: Any port\n",
            &format!("- 1-base.2: fixed in {base}\n"),
        );
        commit(root, "Fix what was declined");
        let disputed = ok(app, "/api/disputed").await;
        assert_eq!(
            rows(&disputed),
            [side("1-base.1", "Not now", "p2")],
            "{branch}: {disputed}"
        );
    }
}
