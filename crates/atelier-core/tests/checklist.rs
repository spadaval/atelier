//! An item's checklist reads the same under `## Ready for review` and a
//! legacy record's `## Done when`: an unticked box blocks `submit`, `merge`
//! and `merge --trivial` under either; a changed, fully ticked checklist
//! sends an approved item back to `submit`; and a heading renamed with the
//! same content keeps its approval. Approval is judged as `merge` judges
//! it, from the commits of a real repository.

use atelier_core::actions::{check, next, unmet, Action, Condition, Facts, Refusal};
use atelier_core::model::{Status, Thread};
use atelier_core::{Repo, Skip};
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use tempfile::TempDir;

const ID: &str = "demo-ab12";
const CURRENT: &str = "Ready for review";
const LEGACY: &str = "Done when";
const TICKED: &str = "- [x] One.\n- [x] Two.\n";

fn git(at: &Path, args: &[&str]) -> String {
    let output = Command::new("git")
        .current_dir(at)
        .args(args)
        .output()
        .unwrap();
    assert!(output.status.success(), "git {args:?}: {output:?}");
    String::from_utf8(output.stdout).unwrap().trim().to_string()
}

/// An item body whose checklist is `checklist` under `## heading`.
fn body(heading: &str, checklist: &str) -> String {
    format!(
        "\n## Goal\n\nPrint hello.\n\n## {heading}\n\n{checklist}\n## Scope\n\nOnly hello.\n\n\
         ## Report\n\nIt prints hello.\n"
    )
}

fn write_item(root: &Path, status: &str, body: &str) {
    let path = root.join(format!(".atelier/items/{ID}/item.md"));
    fs::create_dir_all(path.parent().unwrap()).unwrap();
    let text = format!(
        "---\nschema: atelier.item\nschema_version: 3\nid: {ID}\ntitle: Say hello\n\
         status: {status}\nmission: null\nlabels: []\npriority: high\nblocked_by: []\n\
         implementers:\n- t1\nready: null\ntrivial: null\ncaused_by: null\n\
         created_at: 2026-11-10T09:00:00Z\n---\n{body}"
    );
    fs::write(path, text).unwrap();
}

fn commit(root: &Path, message: &str) -> String {
    git(root, &["add", "-A"]);
    git(root, &["commit", "-q", "--allow-empty", "-m", message]);
    git(root, &["rev-parse", "HEAD"])
}

/// A repository whose item `ID` was reviewed with `reviewed` as its body,
/// approved in round 1, and then committed with `head` as its body.
fn approved(reviewed: &str, head: &str) -> (TempDir, PathBuf, String) {
    let dir = TempDir::new().unwrap();
    let root = dir.path().join("repo");
    fs::create_dir_all(root.join(".atelier")).unwrap();
    git(&root, &["init", "-q", "-b", "main"]);
    git(&root, &["config", "user.name", "b"]);
    git(&root, &["config", "user.email", "b@b"]);
    fs::write(
        root.join(".atelier/config.toml"),
        "schema_version = 3\nslug = \"demo\"\nbase_branch = \"main\"\n",
    )
    .unwrap();
    commit(&root, "Configure");
    git(&root, &["switch", "-q", "-c", ID]);
    write_item(&root, "in_review", reviewed);
    let pinned = commit(&root, "Submit");
    write_item(&root, "approved", reviewed);
    let review = root.join(format!(".atelier/items/{ID}/reviews/1-k3fa.md"));
    fs::create_dir_all(review.parent().unwrap()).unwrap();
    fs::write(
        review,
        format!(
            "---\nschema: atelier.review\nschema_version: 3\nround: 1\ncommit: {pinned}\n\
             reviewers:\n- t2\nmodel: null\nverdict: approve\ncreated_at: 2026-11-10T09:00:00Z\n---\n\
             ## Summary\nIt prints hello.\n"
        ),
    )
    .unwrap();
    commit(&root, "Approve");
    write_item(&root, "approved", head);
    let head = commit(&root, "Edit the record");
    (dir, root, head)
}

/// What the holder `t1` may do on the approved item, as `merge` and
/// `status` judge it at the branch's committed head: `merge`'s refusal or
/// the status it sets, what `next` offers, and whether `submit` runs.
struct Judged {
    merge: Result<Option<Status>, Refusal>,
    next: Option<Action>,
    submit: Result<Option<Status>, Refusal>,
}

fn judge(reviewed: &str, head: &str) -> Judged {
    let (_dir, root, at) = approved(reviewed, head);
    let skip = Skip::new(None);
    let caller = Thread("t1".into());
    let mut repo = Repo::open(&root, caller.clone(), &skip).unwrap();
    let item = repo.item_at(&at, ID).unwrap().unwrap();
    let checkout = repo.checkout(&item, &at).unwrap();
    let facts = Facts {
        item: &item,
        branch: true,
        blockers: &[],
        mission: None,
        lead: None,
        caller: &caller,
        checkout: Some(&checkout),
        worktree: None,
    };
    Judged {
        merge: check(Action::Merge, &facts),
        next: next(&facts).unwrap(),
        submit: check(Action::Submit, &facts),
    }
}

/// The conditions `merge` was refused for.
fn refused(merge: &Result<Option<Status>, Refusal>) -> &[Condition] {
    match merge {
        Err(Refusal::Unmet(unmet)) => unmet,
        other => panic!("merge was not refused for unmet conditions: {other:?}"),
    }
}

/// The status an action that ran sets; it panics on a refusal, showing it.
fn ran(result: &Result<Option<Status>, Refusal>) -> Option<Status> {
    match result {
        Ok(status) => *status,
        Err(refusal) => panic!("refused: {refusal:?}"),
    }
}

/// The item, as its record alone holds it, with `status`, no reviews, and
/// `body`.
fn record(status: &str, body: &str) -> atelier_core::records::ItemDir {
    let dir = TempDir::new().unwrap();
    write_item(dir.path(), status, body);
    atelier_core::records::Store::new(dir.path().join(".atelier"))
        .item(ID)
        .unwrap()
}

fn record_facts<'a>(item: &'a atelier_core::records::ItemDir, caller: &'a Thread) -> Facts<'a> {
    Facts {
        item,
        branch: true,
        blockers: &[],
        mission: None,
        lead: None,
        caller,
        checkout: None,
        worktree: None,
    }
}

#[test]
fn an_unticked_box_blocks_submit_merge_and_merge_trivial_under_either_heading() {
    let unticked = Condition::Unticked("Two.".into());
    let caller = Thread("t1".into());
    for heading in [CURRENT, LEGACY] {
        let half = body(heading, "- [x] One.\n- [ ] Two.\n");

        let building = record("building", &half);
        let facts = record_facts(&building, &caller);
        for action in [Action::Submit, Action::MergeTrivial] {
            assert_eq!(
                unmet(action, &facts).unwrap(),
                std::slice::from_ref(&unticked),
                "{heading}"
            );
            assert!(check(action, &facts).is_err(), "{heading}");
        }

        // Approved with the box unticked, the merge is still refused, and
        // the holder is sent back to tick it and submit.
        let judged = judge(&half, &half);
        assert_eq!(
            refused(&judged.merge),
            std::slice::from_ref(&unticked),
            "{heading}"
        );
        assert_eq!(judged.next, Some(Action::Submit), "{heading}");
    }
}

#[test]
fn a_changed_fully_ticked_checklist_sends_the_approved_item_back_to_submit() {
    let edited = "- [x] One.\n- [x] Two, and three.\n";
    let prose = "- [x] One.\n- [x] Two.\n\nBoth run in CI.\n";
    let pairs = [
        (CURRENT, CURRENT),
        (LEGACY, LEGACY),
        (LEGACY, CURRENT),
        (CURRENT, LEGACY),
    ];
    for (from, to) in pairs {
        for changed in [edited, prose] {
            let case = format!("{from} -> {to}: {changed:?}");
            let judged = judge(&body(from, TICKED), &body(to, changed));
            let [Condition::ChangedRequirements { round, changed, .. }] = refused(&judged.merge)
            else {
                panic!("{case}: {:?}", judged.merge);
            };
            assert_eq!(
                (*round, changed.as_slice()),
                (1, [CURRENT.to_string()].as_slice())
            );
            assert_eq!(judged.next, Some(Action::Submit), "{case}");
            assert_eq!(ran(&judged.submit), Some(Status::InReview), "{case}");
        }
    }
}

#[test]
fn renaming_the_checklist_heading_with_the_same_content_keeps_the_approval() {
    for (from, to) in [(LEGACY, CURRENT), (CURRENT, LEGACY)] {
        let judged = judge(&body(from, TICKED), &body(to, TICKED));
        assert_eq!(ran(&judged.merge), Some(Status::Done), "{from} -> {to}");
        assert_eq!(judged.next, Some(Action::Merge), "{from} -> {to}");
    }
    // Trailing spaces and blank lines normalize away too.
    let judged = judge(
        &body(LEGACY, TICKED),
        &body(CURRENT, "- [x] One.  \n- [x] Two.\t\n\n\n"),
    );
    assert_eq!(ran(&judged.merge), Some(Status::Done));
}

#[test]
fn merge_trivial_checks_only_that_every_box_is_ticked() {
    let caller = Thread("t1".into());
    for heading in [CURRENT, LEGACY] {
        // No review pinned a revision to compare, so any checklist whose
        // boxes are all ticked passes.
        for checklist in [TICKED, "- [x] Rewritten after the fact.\n\nWith prose.\n"] {
            let item = record("building", &body(heading, checklist));
            let facts = record_facts(&item, &caller);
            assert_eq!(unmet(Action::MergeTrivial, &facts).unwrap(), []);
            let merged = check(Action::MergeTrivial, &facts);
            assert_eq!(ran(&merged), Some(Status::Done), "{heading}");
        }
    }
}
