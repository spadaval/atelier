//! A disputed finding, driven through the new binary: a rebuttal the next
//! reviewer withdraws, or keeps and then lowers; a finding answered `not
//! built`, which waits on the lead until it rules; what `list --disputed`,
//! `show <mission>` and a lead's `status` say of each; and the records
//! that `escalate` and `decide` wrote before they were removed, which still
//! read as they did.

mod common;

use common::*;
use std::fs;
use std::path::Path;

const NO_PERIOD: &str = "\n## Finding 1: No period\nRecommendation: fix now\n\
                         hello.txt says `hello`, without the Goal's period.\n";

const FACT: &str = "the Goal's period ends its sentence";

/// Has t1, on the branch it holds, rebut `finding` and submit again.
fn rebut(root: &Path, finding: &str) {
    append(
        root,
        &item_path(ID),
        &format!("\n### Responses\n\n- {finding}: rebutted: {FACT}\n"),
    );
    let run = atelier(root, "t1", &["submit"]);
    assert_eq!(run.code, 0, "{}", run.stderr);
}

/// A scratch repository whose item t1 submitted and r1 reviewed in round
/// 1, with one fix-now finding, and the finding's name.
fn changes_requested() -> (Scratch, String) {
    let scratch = submitted();
    let root = scratch.root();
    request_changes(&root);
    (scratch, format!("{}.1", review_of(&root, 1).0))
}

/// r1 reviews round 1 of the item in review on `root`, asking for one fix.
fn request_changes(root: &Path) {
    assert_eq!(atelier(root, "r1", &["review", ID]).code, 0);
    let (_, path) = review_of(root, 1);
    append(root, &path, NO_PERIOD);
    let run = verdict(root, "r1", &["verdict", "changes"]);
    assert_eq!(run.code, 0, "{}", run.stderr);
}

/// `round`'s review file, opened by `reviewer`, with its carried finding
/// rewritten by `judge`, and its verdict recorded.
fn judge(root: &Path, reviewer: &str, round: u32, judge: impl Fn(&str) -> String, verdict: &str) {
    assert_eq!(atelier(root, reviewer, &["review", ID]).code, 0);
    let (_, path) = review_of(root, round);
    let text = read(root, &path);
    assert!(
        text.contains(&format!("Response: rebutted: {FACT}\nNow: kept\n")),
        "{text}"
    );
    fs::write(root.join(&path), judge(&text)).unwrap();
    let run = common::verdict(root, reviewer, &["verdict", verdict]);
    assert_eq!(run.code, 0, "{}{}", run.stdout, run.stderr);
}

fn disputed(root: &Path, args: &[&str]) -> String {
    let run = atelier(root, "t9", &[&["list", "--disputed"], args].concat());
    assert_eq!(run.code, 0, "{}", run.stderr);
    run.stdout
}

const HEADING: &str = "Disputed: each open finding not built, which waits on the lead; each \
                       rebutted finding with what the next round made of it; each declined plan finding; and each \
                       plan-review round whose reviewers' verdicts differ.\n";

const NOTHING: &str = "no finding was rebutted or is waiting on the lead as not built, no plan finding was declined, and no \
                       plan-review round's reviewers disagreed.\n";

#[test]
fn a_rebuttal_the_next_reviewer_withdraws_closes_its_finding() {
    let (scratch, finding) = changes_requested();
    let root = scratch.root();
    assert_eq!(
        disputed(&root, &[]),
        format!("Nothing is disputed: {NOTHING}")
    );
    rebut(&root, &finding);
    let rebuttal = |next: &str| {
        format!("{HEADING}  {ID}/{finding} ({next}): No period\n    Rebutted: {FACT}\n")
    };
    assert_eq!(disputed(&root, &[]), rebuttal("not yet reviewed"));

    judge(
        &root,
        "r2",
        2,
        |text| text.replace("Now: kept", "Now: withdrawn"),
        "approve",
    );
    assert_eq!(field(&root, "HEAD", "status"), "approved");
    let carrier = format!("{}.1", review_of(&root, 2).0);
    assert_eq!(
        disputed(&root, &[]),
        rebuttal(&format!("withdrawn in {carrier}"))
    );
    assert_eq!(atelier(&root, "t1", &["merge"]).code, 0);
    // Merged as approved, which on the base reads as done.
    assert_eq!(field(&root, "main", "status"), "approved");
    // A done item's dispute is still listed.
    assert_eq!(
        disputed(&root, &[]),
        rebuttal(&format!("withdrawn in {carrier}"))
    );
}

#[test]
fn a_rebuttal_the_next_reviewer_keeps_has_had_its_one_try_until_a_reviewer_lowers_it() {
    let (scratch, finding) = changes_requested();
    let root = scratch.root();
    rebut(&root, &finding);
    judge(&root, "r2", 2, |text| text.to_string(), "changes");
    let carrier = format!("{}.1", review_of(&root, 2).0);
    assert!(
        disputed(&root, &[]).contains(&format!("{ID}/{finding} (kept in {carrier}): No period\n")),
        "{}",
        disputed(&root, &[])
    );
    // The implementer is told the rebuttal had its try, and is pointed at
    // nothing but a response.
    let status = atelier(&root, "t1", &["status"]).stdout;
    assert!(
        status.contains(&format!(
            "  [ ] Finding {carrier} (fix now): No period (a reviewer kept its rebuttal, and a \
             rebuttal gets one try: fix it, or answer it with `atelier respond {carrier} \
             --not-built '<reason>'` for your mission's lead to rule on)\n"
        )),
        "{status}"
    );
    assert!(!status.contains("escalate"), "{status}");
    assert!(!status.contains("decide"), "{status}");

    // A third reviewer keeps it, lowered to defer, and says why; the item
    // approves and merges, and the finding waits to be settled.
    append(
        &root,
        &item_path(ID),
        &format!("- {carrier}: rebutted: {FACT}, and the next item adds the period\n"),
    );
    assert_eq!(atelier(&root, "t1", &["submit"]).code, 0);
    assert_eq!(atelier(&root, "r3", &["review", ID]).code, 0);
    let (stem, path) = review_of(&root, 3);
    let text = read(&root, &path);
    assert!(
        text.contains("<!-- Set Now: to fixed, withdrawn or kept. To keep it for later work instead, set Recommendation: to defer or no action and add a line that says why. -->"),
        "{text}"
    );
    let lowered = text.replace("Recommendation: fix now", "Recommendation: defer");
    fs::write(root.join(&path), &lowered).unwrap();
    // Without a reason the file does not read, and nothing is recorded.
    let refused = verdict(&root, "r3", &["verdict", "approve"]);
    assert_eq!(refused.code, 2, "{}{}", refused.stdout, refused.stderr);
    assert!(refused.stderr.contains("says why"), "{}", refused.stderr);
    fs::write(
        root.join(&path),
        lowered + "Right, but it belongs to the next item.\n",
    )
    .unwrap();
    let run = verdict(&root, "r3", &["verdict", "approve"]);
    assert_eq!(run.code, 0, "{}{}", run.stdout, run.stderr);
    assert!(
        disputed(&root, &[]).contains(&format!(
            "{ID}/{carrier} (kept at defer in {stem}.1): No period\n"
        )),
        "{}",
        disputed(&root, &[])
    );
    let merged = atelier(&root, "t1", &["merge"]);
    assert_eq!(merged.code, 0, "{}", merged.stderr);
    off_base(&root);
    assert!(atelier(&root, "t9", &["list", "--deferred"])
        .stdout
        .contains(&format!("  {ID}/{stem}.1: No period\n")),);
}

#[test]
fn escalate_and_decide_are_gone() {
    let (scratch, finding) = changes_requested();
    let root = scratch.root();
    for args in [
        vec!["escalate", "Worth it?", "--finding", finding.as_str()],
        vec!["decide", ID, "No.", "--defer"],
    ] {
        let run = atelier(&root, "t1", &args);
        assert_eq!(run.code, 2, "{args:?}");
        assert!(
            run.stderr
                .contains(&format!("unrecognized subcommand '{}'", args[0])),
            "{}",
            run.stderr
        );
    }
    let help = atelier(&root, "t1", &["--help"]).stdout;
    assert!(
        !help.contains("escalate") && !help.contains("decide"),
        "{help}"
    );
}

/// What `escalate` and `decide` wrote, as an item finished before they
/// were removed holds it: a question about the round-1 finding, answered
/// with `Outcome: defer`; a round 2 carrying it with the tool's `Decided:`
/// line and approving; and one question asked and never answered.
fn decided_before_removal(root: &Path, finding: &str) -> String {
    let decisions = format!(
        "\n## Decisions\n\n### 2026-11-10: Is the period worth a round?\n\nFinding: {finding}\n\
         Answer by d1: Not now.\nOutcome: defer\n\n### 2026-11-11: Should it say hello twice?\n"
    );
    let item = read(root, &item_path(ID)).replace("status: changes_requested", "status: done");
    fs::write(root.join(item_path(ID)), item + &decisions).unwrap();
    let carrier = format!("{REVIEWS}/2-dcdd.md");
    let commit = git(root, &["rev-parse", "HEAD"]);
    fs::write(
        root.join(&carrier),
        format!(
            "---\nschema: atelier.review\nschema_version: 3\nround: 2\ncommit: {commit}\n\
             reviewers:\n- r2\nmodel: null\nverdict: approve\ncreated_at: 2026-11-10T10:00:00Z\n---\n\n\
             ## Summary\n\nLooked again.\n\n## Finding 1: No period\nRecommendation: fix now\n\
             Was: {finding}\nDecided: defer\n<!-- A decision settled it, and the tool wrote `Decided:`. Leave this finding as it is. -->\n"
        ),
    )
    .unwrap();
    git(root, &["add", "-A"]);
    git(root, &["commit", "-qm", "Decided"]);
    git(root, &["switch", "-q", "main"]);
    git(root, &["merge", "-q", "--no-ff", ID, "-m", "Merge"]);
    // Nothing is written in the base's own checkout.
    off_base(root);
    "2-dcdd.1".into()
}

#[test]
fn an_item_decided_before_escalate_and_decide_were_removed_reads_as_it_did() {
    let (scratch, finding) = changes_requested();
    let root = scratch.root();
    let carrier = decided_before_removal(&root, &finding);
    let run = atelier(&root, "t9", &["check"]);
    assert_eq!(run.code, 0, "{}{}", run.stdout, run.stderr);
    // Neither finding is open; the carrier is the deferred one.
    let shown = atelier(&root, "t9", &["show", ID]).stdout;
    assert!(
        shown.contains(&format!("    {finding} (fix now, closed): No period\n")),
        "{shown}"
    );
    assert!(
        shown.contains(&format!("    {carrier} (fix now, closed): No period\n")),
        "{shown}"
    );
    assert!(
        shown.contains("### 2026-11-11: Should it say hello twice?"),
        "{shown}"
    );
    let deferred = atelier(&root, "t9", &["list", "--deferred"]).stdout;
    assert!(
        deferred.starts_with(&format!(
            "Deferred findings of done items that nobody has settled:\n  {ID}/{carrier}: No period\n"
        )),
        "{deferred}"
    );
    git(&root, &["switch", "-qc", "backlog/settle"]);
    let run = atelier(
        &root,
        "t9",
        &[
            "drop",
            &format!("{ID}/{carrier}"),
            "--reason",
            "Punctuation.",
        ],
    );
    assert_eq!(run.code, 0, "{}", run.stderr);
    // Nothing was rebutted, so nothing is disputed.
    assert!(disputed(&root, &[]).starts_with("Nothing is disputed"));
}

/// A ready mission led by `lead1`, holding the item, started by t1, and
/// two plan reviews of its round 1 that disagree.
fn led() -> Scratch {
    let scratch = Scratch::new(&[(ID, "open")]);
    let root = scratch.root();
    let dir = ".atelier/missions/demo-m1ss";
    fs::create_dir_all(root.join(format!("{dir}/reviews"))).unwrap();
    fs::write(
        root.join(format!("{dir}/mission.md")),
        "---\nschema: atelier.mission\nschema_version: 3\nid: demo-m1ss\ntitle: Greet\n\
         status: ready\nlabels: []\nlead: lead1\nready:\n  by: ada\n  at: 2026-11-10T09:00:00Z\n\
         created_at: 2026-11-10T09:00:00Z\n---\n\n## Outcome\n\nGreetings.\n",
    )
    .unwrap();
    let review = |round: u32, verdict: &str, by: &str, model: &str, body: &str| {
        format!(
            "---\nschema: atelier.review\nschema_version: 3\nround: {round}\ncommit: abc1234\n\
             reviewers:\n- {by}\nmodel: {model}\nverdict: {verdict}\n\
             created_at: 2026-11-10T09:00:00Z\n---\n\n## Summary\n\ns\n{body}"
        )
    };
    let reviews = [
        ("1-aaaa", review(1, "approve", "p1", "gpt-6.1-sol", "")),
        ("1-bbbb", review(1, "changes", "p2", "null", NO_PERIOD)),
        ("2-cccc", review(2, "approve", "p2", "null", "")),
    ];
    for (stem, text) in reviews {
        fs::write(root.join(format!("{dir}/reviews/{stem}.md")), text).unwrap();
    }
    let item = read(&root, &item_path(ID)).replace("mission: null", "mission: demo-m1ss");
    fs::write(root.join(item_path(ID)), item).unwrap();
    on_base(&root, "Mission");
    assert_eq!(atelier(&root, "t1", &["start", ID]).code, 0);
    scratch
}

#[test]
fn a_missions_disputes_are_listed_for_it_shown_with_it_and_told_to_its_lead() {
    let scratch = led();
    let root = scratch.root();
    let base = scratch.worktree("base");
    git(&base, &["switch", "-q", "main"]);
    let split = "  demo-m1ss plan, round 1: 1-aaaa approved by p1, gpt-6.1-sol; 1-bbbb changes \
                 requested by p2\n";
    let shown = atelier(&base, "lead1", &["show", "demo-m1ss"]).stdout;
    assert!(
        shown.contains(&format!("\nDisputed:\n{split}\nPlan reviews:\n")),
        "{shown}"
    );

    fs::write(root.join("hello.txt"), "hello\n").unwrap();
    git(&root, &["add", "hello.txt"]);
    git(&root, &["commit", "-qm", "Say hello"]);
    finish_and_submit(&root, "t1");
    request_changes(&root);
    let finding = format!("{}.1", review_of(&root, 1).0);
    rebut(&root, &finding);
    let rebuttal =
        format!("  {ID}/{finding} (not yet reviewed): No period\n    Rebutted: {FACT}\n");

    // Read from the item's branch, from anywhere.
    for at in [&root, &base] {
        assert_eq!(
            disputed(at, &["--mission", "demo-m1ss"]),
            format!("Disputed in mission demo-m1ss: each open finding not built, which waits on the lead; each rebutted finding with what the next round made of it; each declined plan finding; and each plan-review round whose reviewers' verdicts differ.\n{rebuttal}{split}")
        );
    }
    assert_eq!(
        disputed(&base, &["--mission", "demo-zz99"]),
        format!("Nothing is disputed in mission demo-zz99: {NOTHING}")
    );
    let shown = atelier(&base, "lead1", &["show", "demo-m1ss"]).stdout;
    assert!(
        shown.contains(&format!("\nDisputed:\n{rebuttal}{split}")),
        "{shown}"
    );
    let status = atelier(&base, "lead1", &["status"]).stdout;
    assert!(
        status.contains(&format!(
            "Disputed in this mission (nothing waits on these; you settle each, either way, and \
             record your ruling):\n{rebuttal}{split}"
        )),
        "{status}"
    );
    // The implementer's own status is not changed by it.
    assert!(!atelier(&root, "t1", &["status"])
        .stdout
        .contains("Disputed"));
}

#[test]
fn a_lead_rules_for_the_implementer_by_merging_past_a_kept_finding_with_its_reason() {
    const RULING: &str = "The finding asks for a period the Goal does not want; ruled for t1";
    let scratch = led();
    let root = scratch.root();
    fs::write(root.join("hello.txt"), "hello\n").unwrap();
    git(&root, &["add", "hello.txt"]);
    git(&root, &["commit", "-qm", "Say hello"]);
    finish_and_submit(&root, "t1");
    request_changes(&root);
    rebut(&root, &format!("{}.1", review_of(&root, 1).0));
    judge(&root, "r2", 2, |text| text.to_string(), "changes");

    // Without a reason the lead is refused, as anyone would be.
    let refused = atelier(&root, "lead1", &["merge"]);
    assert_eq!(refused.code, 1, "{}{}", refused.stdout, refused.stderr);
    assert_eq!(field(&root, "HEAD", "status"), "changes_requested");

    let output = atelier_command(&root, "lead1", &["merge"])
        .env("ATELIER_SKIP", RULING)
        .output()
        .unwrap();
    let stdout = String::from_utf8(output.stdout.clone()).unwrap();
    assert!(output.status.success(), "{stdout}{output:?}");
    let rules = [
        format!("{ID} is approved (it is changes requested)"),
        "A review of the latest round approves it (none does)".to_string(),
    ];
    for rule in &rules {
        assert!(
            stdout.contains(&format!("Skipped with ATELIER_SKIP: {rule}: {RULING}\n")),
            "{stdout}"
        );
    }
    assert!(atelier(&root, "t9", &["show", ID])
        .stdout
        .contains("Status: done"));
    // The merge commit names the lead beside the rules it passed.
    let message = git(&root, &["log", "-1", "--format=%B", "main"]);
    assert!(message.ends_with("\nAtelier-Skip-By: lead1"), "{message}");
    // The dispute stays listed, and the merge's line in the log is the
    // lead's, and ends with each rule the ruling passed, by the lead.
    assert!(
        disputed(&root, &[]).contains(&format!("{ID}/")),
        "{}",
        disputed(&root, &[])
    );
    let log = atelier(&root, "t9", &["log", "--all", ID]).stdout;
    let merge = log.lines().last().unwrap();
    assert!(
        merge.contains(&format!(
            " {ID} merge lead1 changes_requested -> done; skip "
        )),
        "{log}"
    );
    for rule in &rules {
        assert!(
            merge.contains(&format!("; skip {rule}: {RULING} (by lead1)")),
            "{log}"
        );
    }
    // The mission's page lists each, with the lead that passed it.
    let commit = merge.split(' ').nth(1).unwrap();
    let shown = atelier(&root, "t9", &["show", "demo-m1ss"]).stdout;
    let (_, passed) = shown.split_once("\nRules passed:\n").expect(&shown);
    let (passed, _) = passed.split_once("\n\nPlan reviews:\n").expect(&shown);
    assert_eq!(passed.lines().count(), rules.len(), "{shown}");
    for rule in &rules {
        let line = format!("  {ID}, merge in {commit}, by lead1: {rule}: {RULING}");
        assert!(passed.lines().any(|shown| shown == line), "{shown}");
    }
}

const REASON: &str = "a period needs a style guide this repository does not have";

/// The lead's line of what waits on its ruling in `status`.
const WAITING: &str = "Waiting on your ruling: each finding a reviewer asked to fix now, which \
                       its implementer did not build and says why. `atelier merge` holds the \
                       item until you rule. To have it built, tell the implementer. To merge \
                       without it, run `ATELIER_SKIP=\"<ruling>\" atelier merge` on the \
                       item's branch once a reviewer approves the rest.\n";

/// t1, on the branch it holds, answers `finding` `not built` and submits.
fn not_built(root: &Path, finding: &str) {
    append(
        root,
        &item_path(ID),
        &format!("\n### Responses\n\n- {finding}: not built: {REASON}\n"),
    );
    let run = atelier(root, "t1", &["submit"]);
    assert_eq!(run.code, 0, "{}", run.stderr);
}

#[test]
fn a_finding_not_built_waits_on_the_lead_until_it_rules_and_its_reviewer_does_not_judge_it() {
    const RULING: &str = "No style guide yet; it merges without the period";
    let scratch = led();
    let root = scratch.root();
    let base = scratch.worktree("base");
    git(&base, &["switch", "-q", "main"]);
    fs::write(root.join("hello.txt"), "hello\n").unwrap();
    git(&root, &["add", "hello.txt"]);
    git(&root, &["commit", "-qm", "Say hello"]);
    finish_and_submit(&root, "t1");
    request_changes(&root);
    let finding = format!("{}.1", review_of(&root, 1).0);
    not_built(&root, &finding);
    assert_eq!(field(&root, "HEAD", "status"), "in_review");

    // The lead is shown the line as soon as it is submitted, apart from
    // what is merely disputed, and so is anyone who lists the disputes.
    let waits = |name: &str| {
        format!("  {ID}/{name} (waits on the lead): No period\n    Not built: {REASON}\n")
    };
    let status = atelier(&base, "lead1", &["status"]).stdout;
    assert!(
        status.contains(&format!("{WAITING}{}", waits(&finding))),
        "{status}"
    );
    assert!(
        disputed(&base, &["--mission", "demo-m1ss"]).contains(&waits(&finding)),
        "{}",
        disputed(&base, &["--mission", "demo-m1ss"])
    );
    assert!(!atelier(&root, "t1", &["status"])
        .stdout
        .contains("Waiting on your ruling"));

    // The next round's reviewer is told it waits on the lead, and does not
    // judge it: it can neither ask for changes on it nor is stopped from
    // approving the rest by it.
    let brief = atelier(&root, "r2", &["review", ID]);
    assert_eq!(brief.code, 0, "{}", brief.stderr);
    assert!(
        brief.stdout.contains(
            "A finding the author answered `not built` is real by the author's own word and was \
             taken to the mission's lead, who rules on it. Leave it as your file has it and do \
             not judge it again: it does not stop `atelier verdict approve`, and `atelier merge` \
             holds it until the lead rules.\n"
        ),
        "{}",
        brief.stdout
    );
    assert!(
        (brief.stdout).contains(&format!("  The author's response: not built: {REASON}\n")),
        "{}",
        brief.stdout
    );
    let (stem, path) = review_of(&root, 2);
    let text = read(&root, &path);
    assert!(
        text.contains(&format!(
            "Was: {finding}\nResponse: not built: {REASON}\nNow: kept\n<!-- It waits on the \
             mission's lead, who rules on it: leave it as it is. -->\n"
        )),
        "{text}"
    );
    // The reviewer's status points at approve, the verdict it can record.
    let status = atelier(&root, "r2", &["status"]).stdout;
    assert!(
        status.ends_with("Then: atelier verdict approve (or `atelier verdict changes`, once your file holds a fix-now finding)\n"),
        "{status}"
    );
    assert!(!status.contains("[ ]"), "{status}");
    let refused = verdict(&root, "r2", &["verdict", "changes"]);
    assert_eq!(refused.code, 1, "{}{}", refused.stdout, refused.stderr);
    assert!(
        refused
            .stderr
            .contains("Your review file holds an open fix-now finding"),
        "{}",
        refused.stderr
    );
    let run = verdict(&root, "r2", &["verdict", "approve"]);
    assert_eq!(run.code, 0, "{}{}", run.stdout, run.stderr);
    assert_eq!(field(&root, "HEAD", "status"), "approved");

    // Approved, it still waits, under its carrier's name. The implementer
    // is told why merge holds it and whose ruling it waits on, and its
    // merge is refused.
    let carrier = format!("{stem}.1");
    let rule = format!(
        "No fix-now finding waits on the lead; {carrier} does: No period (not built: {REASON})"
    );
    let status = atelier(&root, "t1", &["status"]).stdout;
    assert!(
        status.contains(&format!("To merge it:\n  [ ] {rule}\n")),
        "{status}"
    );
    assert!(
        status.contains(
            "A finding answered `not built` waits on the lead of the item's mission, or with no \
             mission on the thread that started its implementer; the implementer passes no rule \
             on its own work. The lead rules: to have it built, it tells the implementer, who \
             fixes it and runs `atelier submit`; to merge without it, it gives its ruling as the \
             reason on this branch: `ATELIER_SKIP=\"<ruling>\" atelier merge`.\n"
        ),
        "{status}"
    );
    let refused = atelier(&root, "t1", &["merge"]);
    assert_eq!(refused.code, 1, "{}{}", refused.stdout, refused.stderr);
    assert!(refused.stderr.contains(&rule), "{}", refused.stderr);
    assert_eq!(field(&root, "HEAD", "status"), "approved");
    let status = atelier(&base, "lead1", &["status"]).stdout;
    assert!(
        status.contains(&format!("{WAITING}{}", waits(&carrier))),
        "{status}"
    );

    // The lead's ruling is its reason, and passes the rule.
    let output = atelier_command(&root, "lead1", &["merge"])
        .env("ATELIER_SKIP", RULING)
        .output()
        .unwrap();
    let stdout = String::from_utf8(output.stdout.clone()).unwrap();
    assert!(output.status.success(), "{stdout}{output:?}");
    assert!(
        stdout.contains(&format!("Skipped with ATELIER_SKIP: {rule}: {RULING}\n")),
        "{stdout}"
    );
    assert!(atelier(&root, "t9", &["show", ID])
        .stdout
        .contains("Status: done"));
    let status = atelier(&base, "lead1", &["status"]).stdout;
    assert!(!status.contains("Waiting on your ruling"), "{status}");
}

#[test]
fn a_finding_not_built_and_then_fixed_no_longer_waits_on_the_lead() {
    let (scratch, finding) = changes_requested();
    let root = scratch.root();
    not_built(&root, &finding);
    assert!(disputed(&root, &[]).contains("(waits on the lead)"));
    // The next round's reviewer approves the rest past it.
    assert_eq!(atelier(&root, "r2", &["review", ID]).code, 0);
    let run = verdict(&root, "r2", &["verdict", "approve"]);
    assert_eq!(run.code, 0, "{}{}", run.stdout, run.stderr);
    let carrier = format!("{}.1", review_of(&root, 2).0);
    // Told to build it after all, the implementer fixes it, and its answer
    // is its own line now, which the next round judges.
    fs::write(root.join("hello.txt"), "hello.\n").unwrap();
    git(&root, &["add", "hello.txt"]);
    git(&root, &["commit", "-qm", "Add the period"]);
    let fix = git(&root, &["rev-parse", "--short", "HEAD"]);
    append(
        &root,
        &item_path(ID),
        &format!("- {carrier}: fixed in {fix}\n"),
    );
    let run = atelier(&root, "t1", &["submit"]);
    assert_eq!(run.code, 0, "{}", run.stderr);
    assert!(!disputed(&root, &[]).contains("(waits on the lead)"));
    assert_eq!(atelier(&root, "r3", &["review", ID]).code, 0);
    let (_, path) = review_of(&root, 3);
    let text = read(&root, &path);
    assert!(
        text.contains(&format!(
            "Was: {carrier}\nResponse: fixed in {fix}\nNow: kept\n<!-- Set Now:"
        )),
        "{text}"
    );
}

#[test]
fn a_lead_is_shown_a_malformed_not_built_line_of_an_item_in_review() {
    let scratch = led();
    let root = scratch.root();
    let base = scratch.worktree("base");
    finish_and_submit(&root, "t1");
    let bad = "- 1-aaaa.1 not built: too large";
    append(
        &root,
        &item_path(ID),
        &format!("\n### Responses\n\n{bad}\n"),
    );
    git(&root, &["commit", "-qam", "Answer"]);
    let status = atelier(&base, "lead1", &["status"]).stdout;
    assert!(
        status.contains(&format!("Responses: `{bad}` is not")),
        "{status}"
    );
}
