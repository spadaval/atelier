//! Conditional approval, driven in scratch repositories: `verdict
//! conditional` on an item and its refusals, what `merge` asks of each
//! condition's fix, and how a met condition reads once the item is done.

mod common;

use common::*;
use std::fs;
use std::path::Path;

/// A finding to fix now, as a reviewer appends it to its file.
const FINDING: &str =
    "\n## Finding 1: No period\nRecommendation: fix now\nEnd the greeting with a period.\n";

/// `merge` as `thread`; the scratch repositories configure no forge and no
/// merge check, so it merges at once.
fn merge(at: &Path, thread: &str) -> Run {
    atelier(at, thread, &["merge"])
}

fn commit(at: &Path, message: &str) -> String {
    git(at, &["add", "-A"]);
    git(at, &["commit", "-qm", message]);
    git(at, &["rev-parse", "HEAD"])
}

/// A submitted item whose round-1 reviewer r1 raised one fix-now finding
/// and approved it on that condition, committed as `verdict` prints.
/// Gives the finding's name and the verdict's commit.
fn conditionally_approved() -> (Scratch, String, String) {
    let scratch = submitted();
    let root = scratch.root();
    assert_eq!(atelier(&root, "r1", &["review", ID]).code, 0);
    let (stem, path) = review_of(&root, 1);
    append(&root, &path, FINDING);
    let run = verdict(&root, "r1", &["verdict", "conditional"]);
    assert_eq!(run.code, 0, "{}{}", run.stdout, run.stderr);
    assert!(
        run.stdout.contains("conditionally approved"),
        "{}",
        run.stdout
    );
    assert_eq!(field(&root, "HEAD", "status"), "approved");
    let verdict = git(&root, &["rev-parse", "HEAD"]);
    (scratch, format!("{stem}.1"), verdict)
}

/// t1 writes `lines` as the whole of its Responses, and commits them.
fn respond(root: &Path, lines: &[String]) {
    let path = root.join(item_path(ID));
    let text = fs::read_to_string(&path).unwrap();
    let kept = match text.split_once("\n### Responses\n") {
        Some((before, _)) => before.to_string(),
        None => text,
    };
    let answers: String = lines.iter().map(|line| format!("- {line}\n")).collect();
    fs::write(&path, format!("{kept}\n### Responses\n\n{answers}")).unwrap();
    commit(root, "Answer the review");
}

/// t1 fixes the finding in a commit of its own, and gives that commit.
fn fix(root: &Path) -> String {
    fs::write(root.join("hello.txt"), "hello.\n").unwrap();
    commit(root, "End the greeting with a period")
}

fn short(commit: &str) -> &str {
    &commit[..7]
}

#[test]
fn a_conditional_verdict_needs_an_open_finding_of_its_own_and_approves_the_item() {
    let scratch = submitted();
    let root = scratch.root();
    assert_eq!(atelier(&root, "r1", &["review", ID]).code, 0);
    let refused = atelier(&root, "r1", &["verdict", "conditional"]);
    assert_eq!(refused.code, 1, "{}", refused.stdout);
    assert!(
        refused
            .stderr
            .contains("Your review file holds an open fix-now finding"),
        "{}",
        refused.stderr
    );
    assert_eq!(field(&root, "HEAD", "status"), "in_review");

    let (_, path) = review_of(&root, 1);
    append(&root, &path, FINDING);
    let run = verdict(&root, "r1", &["verdict", "conditional"]);
    assert_eq!(run.code, 0, "{}", run.stderr);
    assert_eq!(front(&read(&root, &path), "verdict"), "conditional");
    assert_eq!(field(&root, "HEAD", "status"), "approved");
    // The reviewer is told what the implementer does next.
    assert!(
        run.stdout.contains("with no second round"),
        "{}",
        run.stdout
    );
}

#[test]
fn a_conditional_verdict_cannot_leave_an_earlier_open_finding_uncarried() {
    let scratch = submitted();
    let root = scratch.root();
    assert_eq!(atelier(&root, "r1", &["review", ID]).code, 0);
    let (stem, path) = review_of(&root, 1);
    append(&root, &path, FINDING);
    let run = verdict(&root, "r1", &["verdict", "changes"]);
    assert_eq!(run.code, 0, "{}", run.stderr);
    let earlier = format!("{stem}.1");
    let fixed = fix(&root);
    respond(&root, &[format!("{earlier}: fixed in {}", short(&fixed))]);
    assert_eq!(atelier(&root, "t1", &["submit"]).code, 0);

    // Round 2's file opens carrying the finding; this reviewer drops the
    // carry and raises one of its own.
    assert_eq!(atelier(&root, "r2", &["review", ID]).code, 0);
    let (_, path) = review_of(&root, 2);
    let text = read(&root, &path);
    assert!(text.contains(&format!("Was: {earlier}")), "{text}");
    let own = text.split("\n## Finding").next().unwrap().to_string();
    let other = "\n## Finding 1: No newline\nRecommendation: fix now\nEnd it with a newline.\n";
    fs::write(root.join(&path), own.clone() + other).unwrap();
    let refused = atelier(&root, "r2", &["verdict", "conditional"]);
    assert_eq!(refused.code, 1, "{}", refused.stdout);
    assert!(
        refused.stderr.contains(&format!(
            "Your review file carries {earlier}, which an earlier round left open"
        )),
        "{}",
        refused.stderr
    );

    // Carried as fixed, it no longer stands in the way.
    let carried = format!(
        "{other}\n## Finding 2: No period\nRecommendation: fix now\nWas: {earlier}\nNow: fixed\n"
    );
    fs::write(root.join(&path), own + &carried).unwrap();
    let run = verdict(&root, "r2", &["verdict", "conditional"]);
    assert_eq!(run.code, 0, "{}", run.stderr);
    // A fix a reviewer confirmed reads apart from one still to make.
    let shown = atelier(&root, "t1", &["show", ID]).stdout;
    assert!(
        shown.contains(&format!(
            "{earlier} (fix now, fixed, confirmed in round 2): No period"
        )),
        "{shown}"
    );
    let (stem, _) = review_of(&root, 2);
    assert!(
        shown.contains(&format!("{stem}.1 (fix now, open): No newline")),
        "{shown}"
    );
    assert!(shown.contains("Status: approved, 1 fix to make"), "{shown}");
}

#[test]
fn merge_waits_for_a_fix_committed_after_the_verdict_then_merges_with_no_second_round() {
    let (scratch, finding, verdict) = conditionally_approved();
    let root = scratch.root();
    let condition = format!("Condition {finding} of the approval is fixed: No period");

    // Unanswered: the holder is shown the fix to make, never plain approved.
    let refused = merge(&root, "t1");
    assert_eq!(refused.code, 1, "{}", refused.stdout);
    assert!(refused.stderr.contains(&condition), "{}", refused.stderr);
    // Since the verdict's commit, as for any approval.
    let status = atelier(&root, "t1", &["status"]).stdout;
    let at = git(&root, &["log", "-1", "--format=%cI", &verdict]);
    assert!(
        status.contains(&format!("Status: approved since {at}, 1 fix to make\n")),
        "{status}"
    );
    assert!(status.contains(&condition), "{status}");
    assert!(status.contains("Then: atelier merge\n"), "{status}");

    // The reviewer's own verdict commit is no fix of it.
    respond(&root, &[format!("{finding}: fixed in {}", short(&verdict))]);
    let refused = merge(&root, "t1");
    assert_eq!(refused.code, 1, "{}", refused.stdout);
    assert!(
        refused.stderr.contains(&format!(
            "which is not after {}, the commit that recorded the conditional verdict",
            short(&verdict)
        )),
        "{}",
        refused.stderr
    );
    // Nor is a name of no commit.
    respond(&root, &[format!("{finding}: fixed in HEAD")]);
    let refused = merge(&root, "t1");
    assert!(
        refused
            .stderr
            .contains("`fixed in HEAD` names no single commit in this clone"),
        "{}",
        refused.stderr
    );

    // A commit after the verdict fixes it, and merge needs nothing else.
    let fixed = fix(&root);
    respond(&root, &[format!("{finding}: fixed in {}", short(&fixed))]);
    let status = atelier(&root, "t1", &["status"]).stdout;
    assert!(!status.contains("fix to make"), "{status}");
    let run = merge(&root, "t1");
    assert_eq!(run.code, 0, "{}", run.stderr);

    let summary = "Branch changes since approval:\n  hello.txt\n";
    assert!(run.stdout.contains(summary), "{}", run.stdout);

    // Done, the finding reads as met by that commit, with nobody's review
    // of it, and no longer open.
    let shown = atelier(&root, "t1", &["show", ID]).stdout;
    assert!(shown.contains("Status: done"), "{shown}");
    assert!(
        shown.contains(&format!(
            "{finding} (fix now, fixed in {}, not re-reviewed): No period",
            short(&fixed)
        )),
        "{shown}"
    );
    assert!(shown.ends_with(summary), "{shown}");
    assert!(shown.contains("conditionally approved"), "{shown}");
}

#[test]
fn editing_the_review_after_the_verdict_takes_no_condition_away() {
    let (scratch, finding, _) = conditionally_approved();
    let root = scratch.root();
    let (_, path) = review_of(&root, 1);
    let text = read(&root, &path)
        .replace("verdict: conditional", "verdict: approve")
        .replace(FINDING, "\n");
    fs::write(root.join(&path), text).unwrap();
    commit(&root, "Drop the finding");
    let refused = merge(&root, "t1");
    assert_eq!(refused.code, 1, "{}", refused.stdout);
    assert!(
        refused
            .stderr
            .contains(&format!("Condition {finding} of the approval is fixed")),
        "{}",
        refused.stderr
    );
}

#[test]
fn two_different_answers_to_one_condition_hold_the_merge() {
    let (scratch, finding, _) = conditionally_approved();
    let root = scratch.root();
    let one = fix(&root);
    fs::write(root.join("hello.txt"), "hello!\n").unwrap();
    let two = commit(&root, "Exclaim");
    respond(
        &root,
        &[
            format!("{finding}: fixed in {}", short(&one)),
            format!("{finding}: fixed in {}", short(&two)),
        ],
    );
    let refused = merge(&root, "t1");
    assert_eq!(refused.code, 1, "{}", refused.stdout);
    assert!(
        refused
            .stderr
            .contains("Responses answer it more than once, in different ways"),
        "{}",
        refused.stderr
    );
    // The same line twice says one thing.
    let line = format!("{finding}: fixed in {}", short(&two));
    respond(&root, &[line.clone(), line]);
    assert_eq!(merge(&root, "t1").code, 0);
}

#[test]
fn a_rebutted_condition_sends_the_holder_back_to_submit() {
    let (scratch, finding, _) = conditionally_approved();
    let root = scratch.root();
    respond(
        &root,
        &[format!("{finding}: rebutted: the greeting has no sentence")],
    );
    let refused = merge(&root, "t1");
    assert_eq!(refused.code, 1, "{}", refused.stdout);
    let status = atelier(&root, "t1", &["status"]).stdout;
    for text in [&refused.stderr, &status] {
        assert!(text.contains("you rebutted it"), "{text}");
        assert!(text.contains("Then: atelier submit\n"), "{text}");
    }
    let run = atelier(&root, "t1", &["submit"]);
    assert_eq!(run.code, 0, "{}", run.stderr);
    assert_eq!(field(&root, "HEAD", "status"), "in_review");
}

#[test]
fn a_condition_not_built_waits_on_the_lead() {
    let (scratch, finding, verdict) = conditionally_approved();
    let root = scratch.root();
    let waits = format!("No fix-now finding waits on the lead; {finding} does");
    respond(&root, &[format!("{finding}: not built: out of scope")]);
    let refused = merge(&root, "t1");
    assert_eq!(refused.code, 1, "{}", refused.stdout);
    assert_eq!(
        refused.stderr.matches(&waits).count(),
        1,
        "{}",
        refused.stderr
    );
    // The approval is shown qualified, not plain approved.
    let at = git(&root, &["log", "-1", "--format=%cI", &verdict]);
    let status = atelier(&root, "t1", &["status"]).stdout;
    assert!(
        status.contains(&format!(
            "Status: approved since {at}, 1 condition waits on the lead\n"
        )),
        "{status}"
    );
    let shown = atelier(&root, "t1", &["show", ID]).stdout;
    assert!(
        shown.contains("Status: approved, 1 condition waits on the lead,"),
        "{shown}"
    );
}

#[test]
fn a_condition_lowered_after_the_verdict_still_waits_on_the_lead() {
    let (scratch, finding, _) = conditionally_approved();
    let root = scratch.root();
    let (_, path) = review_of(&root, 1);
    let lowered = read(&root, &path).replace("Recommendation: fix now", "Recommendation: defer");
    fs::write(root.join(&path), lowered).unwrap();
    respond(&root, &[format!("{finding}: not built: out of scope")]);
    let refused = merge(&root, "t1");
    assert_eq!(refused.code, 1, "{}", refused.stdout);
    assert!(
        refused.stderr.contains(&format!(
            "No fix-now finding waits on the lead; {finding} does"
        )),
        "{}",
        refused.stderr
    );
    assert!(branch_exists(&root, ID));
}

#[test]
fn show_and_other_threads_check_a_fix_commit_as_merge_does() {
    let (scratch, finding, verdict) = conditionally_approved();
    let root = scratch.root();
    let base = scratch.worktree("base");
    respond(&root, &[format!("{finding}: fixed in {}", short(&verdict))]);
    let shown = atelier(&root, "t1", &["show", ID]).stdout;
    assert!(
        shown.contains("Status: approved, 1 fix to make,"),
        "{shown}"
    );
    let shown = atelier(&base, "t9", &["show", ID]).stdout;
    assert!(
        shown.contains("Status: approved, 1 fix to make,"),
        "{shown}"
    );
    let status = atelier(&base, "t9", &["status"]).stdout;
    assert!(
        status.contains(&format!("{ID} (approved, 1 fix to make, held by t1")),
        "{status}"
    );
    let fixed = fix(&root);
    respond(&root, &[format!("{finding}: fixed in {}", short(&fixed))]);
    let shown = atelier(&base, "t9", &["show", ID]).stdout;
    assert!(!shown.contains("fix to make"), "{shown}");
}

#[test]
fn the_log_names_a_conditional_verdict() {
    let (scratch, finding, _) = conditionally_approved();
    let root = scratch.root();
    let log = atelier(&root, "t1", &["log", ID]);
    assert_eq!(log.code, 0, "{}", log.stderr);
    let stem = finding.rsplit_once('.').unwrap().0;
    assert!(
        log.stdout.contains(&format!("{stem} conditional")),
        "{}",
        log.stdout
    );
}

const MISSION: &str = "demo-m1ss";

/// A scratch repository whose checkout is on mission demo-m1ss's branch,
/// holding its proposed plan, planned by p1 and committed.
fn proposed() -> Scratch {
    let scratch = Scratch::new(&[]);
    let root = scratch.root();
    git(&root, &["switch", "-q", "-c", MISSION, "main"]);
    let path = root.join(format!(".atelier/missions/{MISSION}/mission.md"));
    fs::create_dir_all(path.parent().unwrap()).unwrap();
    fs::write(
        path,
        format!(
            "---\nschema: atelier.mission\nschema_version: 3\nid: {MISSION}\ntitle: Greet\n\
             status: open\nlabels: []\nlead: null\nplanners:\n- p1\nready: null\n\
             created_at: 2026-11-22T09:00:00Z\n---\n\n## Why\n\nAsked for.\n\n\
             ## Outcome\n\nGreetings.\n"
        ),
    )
    .unwrap();
    commit(&root, "Plan");
    scratch
}

/// Writes plan review `name` of the branch's head by a reviewer of its
/// own, with `verdict`.
fn plan_review(root: &Path, name: &str, verdict: &str) {
    let head = git(root, &["rev-parse", "HEAD"]);
    let round = name.split('-').next().unwrap();
    let path = root.join(format!(".atelier/missions/{MISSION}/reviews/{name}.md"));
    fs::create_dir_all(path.parent().unwrap()).unwrap();
    fs::write(
        path,
        format!(
            "---\nschema: atelier.review\nschema_version: 3\nround: {round}\ncommit: {head}\n\
             reviewers:\n- r-{name}\nmodel: null\nverdict: {verdict}\n\
             created_at: 2026-11-22T09:00:00Z\n---\n\n## Summary\n\nRead it.\n\
             \n## Finding 1: Vague\nRecommendation: fix now\nSay who is greeted.\n"
        ),
    )
    .unwrap();
}

#[test]
fn a_plan_review_never_approves_on_conditions() {
    let scratch = proposed();
    let root = scratch.root();
    let at = scratch.dir.path().join("reviewer");
    let head = git(&root, &["rev-parse", "HEAD"]);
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
    assert_eq!(atelier(&at, "r1", &["review", MISSION]).code, 0);
    let run = atelier(&at, "r1", &["verdict", "conditional"]);
    assert_eq!(run.code, 1, "{}", run.stdout);
    assert!(
        run.stderr
            .contains("Only an item's review approves on conditions"),
        "{}",
        run.stderr
    );
    let reviews = at.join(format!(".atelier/missions/{MISSION}/reviews"));
    let file = fs::read_dir(reviews)
        .unwrap()
        .next()
        .unwrap()
        .unwrap()
        .path();
    assert_eq!(front(&fs::read_to_string(file).unwrap(), "verdict"), "null");

    // Written by hand, the record is invalid, and no plan merge counts it.
    plan_review(&root, "1-aaaa", "conditional");
    plan_review(&root, "1-bbbb", "conditional");
    commit(&root, "Review the plan");
    let check = atelier(&root, "p1", &["check"]);
    assert_ne!(check.code, 0, "{}", check.stdout);
    assert!(
        format!("{}{}", check.stdout, check.stderr)
            .contains("conditional, which only an item's review gives"),
        "{}{}",
        check.stdout,
        check.stderr
    );
    let merge = atelier(&root, "p1", &["merge"]);
    assert_ne!(merge.code, 0, "{}", merge.stdout);
    assert!(
        merge
            .stderr
            .contains("approves on conditions, which a plan review cannot"),
        "{}",
        merge.stderr
    );
}

/// As [`conditionally_approved`], with the item in a mission lead1 leads.
fn led_conditionally_approved() -> (Scratch, String, String) {
    let scratch = Scratch::new(&[(ID, "open")]);
    let root = scratch.root();
    let path = root.join(".atelier/missions/demo-m1ss/mission.md");
    fs::create_dir_all(path.parent().unwrap()).unwrap();
    fs::write(
        path,
        "---\nschema: atelier.mission\nschema_version: 3\nid: demo-m1ss\ntitle: Greet\n\
         status: open\nlabels: []\nlead: lead1\nplanners:\n- p1\nready: null\n\
         created_at: 2026-11-10T09:00:00Z\n---\n\n## Outcome\n\nGreetings.\n",
    )
    .unwrap();
    let item = read(&root, &item_path(ID)).replace("mission: null", "mission: demo-m1ss");
    fs::write(root.join(item_path(ID)), item).unwrap();
    on_base(&root, "Mission");
    assert_eq!(atelier(&root, "t1", &["start", ID]).code, 0);
    fs::write(root.join("hello.txt"), "hello\n").unwrap();
    commit(&root, "Say hello");
    finish_and_submit(&root, "t1");
    assert_eq!(atelier(&root, "r1", &["review", ID]).code, 0);
    let (stem, path) = review_of(&root, 1);
    append(&root, &path, FINDING);
    let run = verdict(&root, "r1", &["verdict", "conditional"]);
    assert_eq!(run.code, 0, "{}", run.stderr);
    let verdict = git(&root, &["rev-parse", "HEAD"]);
    (scratch, format!("{stem}.1"), verdict)
}

#[test]
fn a_lead_sees_the_fixes_left_as_merge_checks_them() {
    let (scratch, finding, verdict) = led_conditionally_approved();
    let root = scratch.root();
    let base = scratch.worktree("base");
    let lead = || {
        let run = atelier(&base, "lead1", &["status"]);
        assert_eq!(run.code, 0, "{}", run.stderr);
        run.stdout
    };
    let status = lead();
    assert!(
        status.contains(&format!("{ID} (approved, 1 fix to make")),
        "{status}"
    );
    // Not merged yet, it is no conditional approval merged with no
    // further round.
    assert!(
        !status.contains("merged on a conditional approval"),
        "{status}"
    );
    // A fix that names the verdict's own commit still leaves it to make,
    // as `merge` would say.
    respond(&root, &[format!("{finding}: fixed in {}", short(&verdict))]);
    let status = lead();
    assert!(
        status.contains(&format!("{ID} (approved, 1 fix to make")),
        "{status}"
    );
    let fixed = fix(&root);
    respond(&root, &[format!("{finding}: fixed in {}", short(&fixed))]);
    let status = lead();
    assert!(!status.contains("fix to make"), "{status}");
    assert_eq!(merge(&root, "t1").code, 0);
    let status = lead();
    assert!(
        status.contains("1 merged on a conditional approval, with no further round"),
        "{status}"
    );
}
