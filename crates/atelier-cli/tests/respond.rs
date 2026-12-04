//! `respond`, driven in scratch repositories: an item's finding answered
//! on the item's branch, a condition of an approval answered with a commit
//! after the verdict, and a plan review's finding answered in the
//! mission's file.

mod common;

use common::*;
use std::fs;
use std::path::Path;

const MISSION: &str = "demo-m1ss";

/// Two findings as a reviewer appends them: one to fix now, and one that
/// asks for nothing.
const FINDINGS: &str = "\n## Finding 1: No period\nRecommendation: fix now\nEnd the greeting with a period.\n\n## Finding 2: Short\nRecommendation: no action\nIt is short, and may stay so.\n";

fn commit(at: &Path, message: &str) -> String {
    git(at, &["add", "-A"]);
    git(at, &["commit", "-qm", message]);
    git(at, &["rev-parse", "HEAD"])
}

fn head(at: &Path) -> String {
    git(at, &["rev-parse", "HEAD"])
}

/// A submitted item whose round-1 reviewer r1 raised [`FINDINGS`] and gave
/// `verdict`, committed as `verdict` prints: the review's name.
fn reviewed(verdict_given: &str) -> (Scratch, String) {
    let scratch = submitted();
    let root = scratch.root();
    assert_eq!(atelier(&root, "r1", &["review", ID]).code, 0);
    let (stem, path) = review_of(&root, 1);
    append(&root, &path, FINDINGS);
    let run = verdict(&root, "r1", &["verdict", verdict_given]);
    assert_eq!(run.code, 0, "{}{}", run.stdout, run.stderr);
    (scratch, stem)
}

/// t1 fixes the finding in a commit of its own, and gives that commit.
fn fix(root: &Path) -> String {
    fs::write(root.join("hello.txt"), "hello.\n").unwrap();
    commit(root, "End the greeting with a period")
}

/// `respond` as `thread`, which must write its answer.
fn answered(root: &Path, thread: &str, args: &[&str]) -> Run {
    let mut all = vec!["respond"];
    all.extend(args);
    let run = atelier(root, thread, &all);
    assert_eq!(run.code, 0, "{}{}", run.stdout, run.stderr);
    run
}

/// `respond` as `thread`, refused with `said` in what it says, with the
/// record at `path` left as it was.
fn refused(root: &Path, thread: &str, path: &str, args: &[&str], said: &str) -> Run {
    let before = fs::read(root.join(path)).ok();
    let mut all = vec!["respond"];
    all.extend(args);
    let run = atelier(root, thread, &all);
    assert_eq!(run.code, 1, "{}", run.stdout);
    assert!(run.stderr.contains(said), "{said}\n---\n{}", run.stderr);
    assert!(
        run.stderr.contains("refused; nothing changed.\n")
            || run.stderr.contains("refused; nothing written."),
        "{}",
        run.stderr
    );
    assert_eq!(fs::read(root.join(path)).ok(), before);
    run
}

/// The lines of the record at `path` that begin an answer to `finding`.
fn lines_for(root: &Path, path: &str, finding: &str) -> Vec<String> {
    read(root, path)
        .lines()
        .filter(|line| line.starts_with(&format!("- {finding}")))
        .map(str::to_string)
        .collect()
}

#[test]
fn an_items_finding_is_answered_fixed_rebutted_or_not_built_on_its_branch() {
    let (scratch, stem) = reviewed("changes");
    let root = scratch.root();
    let (finding, item) = (format!("{stem}.1"), item_path(ID));

    // `status` names the command for each answer, its text in single quotes.
    let status = atelier(&root, "t1", &["status"]).stdout;
    for said in [
        format!("`atelier respond {finding} --fixed` once its fix is committed"),
        format!("`atelier respond {finding} --rebutted '<fact>'` where it is wrong"),
        format!("`atelier respond {finding} --not-built '<reason>'` where it is real"),
    ] {
        assert!(status.contains(&said), "{said}\n---\n{status}");
    }

    // `--fixed` with no commit names the last one, in full, and commits
    // nothing: `submit` commits the item's directory.
    let fixed = fix(&root);
    let run = answered(&root, "t1", &[&finding, "--fixed"]);
    assert_eq!(
        run.stdout,
        format!(
            "Answered {finding} (No period): fixed in {fixed}\nWrote, and did not commit:\n  {item}\n`atelier submit` commits it with the rest of the item's directory.\nThen: atelier submit\n"
        )
    );
    assert!(
        read(&root, &item).ends_with(&format!(
            "\nIt prints hello.\n\n### Responses\n\n- {finding}: fixed in {fixed}\n"
        )),
        "{}",
        read(&root, &item)
    );
    assert_eq!(head(&root), fixed);
    assert_eq!(git(&root, &["status", "--porcelain"]), format!("M {item}"));

    // Before the flag, the finding is still the finding; an abbreviated
    // hash is written in full.
    let run = answered(&root, "t1", &["--fixed", &finding]);
    assert!(run.stdout.contains("nothing changed"), "{}", run.stdout);
    answered(&root, "t1", &[&finding, "--fixed", &fixed[..8]]);
    assert_eq!(
        lines_for(&root, &item, &finding),
        [format!("- {finding}: fixed in {fixed}")]
    );

    // Answered again another way, its one line is replaced.
    answered(
        &root,
        "t1",
        &[&finding, "--rebutted", " the Goal's sentence ends there  "],
    );
    assert_eq!(
        lines_for(&root, &item, &finding),
        [format!(
            "- {finding}: rebutted: the Goal's sentence ends there"
        )]
    );
    answered(
        &root,
        "t1",
        &[&finding, "--not-built", "a period costs a release"],
    );
    assert_eq!(
        lines_for(&root, &item, &finding),
        [format!("- {finding}: not built: a period costs a release")]
    );
    assert_eq!(atelier(&root, "t1", &["check"]).code, 0);

    // The round's review reads the answer.
    answered(&root, "t1", &[&finding, "--fixed"]);
    let run = atelier(&root, "t1", &["submit"]);
    assert_eq!(run.code, 0, "{}", run.stderr);
    let brief = atelier(&root, "r2", &["review", ID]);
    assert_eq!(brief.code, 0, "{}", brief.stderr);
    let (_, second) = review_of(&root, 2);
    assert!(
        read(&root, &second).contains(&format!("Was: {finding}\nResponse: fixed in {fixed}\n")),
        "{}",
        read(&root, &second)
    );
}

#[test]
fn respond_refuses_an_answer_that_does_not_apply_or_would_not_read() {
    let (scratch, stem) = reviewed("changes");
    let root = scratch.root();
    let (finding, item) = (format!("{stem}.1"), item_path(ID));
    let no = |args: &[&str], said: &str| refused(&root, "t1", &item, args, said);

    // A plan review's answer, and a mission, are not an item's.
    no(
        &[&finding, "--declined", "no"],
        &format!("`--declined` answers a finding of a plan review, and this checkout is on the branch of item {ID}."),
    );
    no(
        &[&finding, "--fixed", "--mission", MISSION],
        "`--mission` names the mission whose plan review holds the finding",
    );

    // The finding is one of the item's that is open.
    let open = format!("Those open:\n  {finding}: No period\n");
    let run = no(
        &[&format!("{stem}.2"), "--fixed"],
        &format!("{stem}.2 is not an open fix-now finding of {ID}'s reviews, so nothing waits on an answer to it.\n"),
    );
    assert!(run.stderr.ends_with(&open), "{}", run.stderr);
    let run = no(
        &["1-zzzz.1", "--fixed"],
        &format!("{ID}'s reviews hold no finding 1-zzzz.1.\n"),
    );
    assert!(run.stderr.ends_with(&open), "{}", run.stderr);
    no(&["first", "--fixed"], "`first` is not a finding's name");
    no(&["--fixed"], "Name the finding to answer");

    // The text is one line that says something.
    no(
        &[&finding, "--rebutted", "  "],
        "`--rebutted` needs its fact, and was given none: `--rebutted '<fact>'`, in single quotes.",
    );
    no(
        &[&finding, "--not-built", "too large\nand late"],
        "The reason given to `--not-built` holds a line break, and an answer is one line of the record: give it on one line, in single quotes.",
    );
    // A line break around one line is one too: it is not trimmed away.
    no(
        &[&finding, "--not-built", "\ntoo large\n"],
        "The reason given to `--not-built` holds a line break",
    );
    no(
        &[&finding, "--rebutted", "it is so\r\n"],
        "The fact given to `--rebutted` holds a line break",
    );

    // The commit is one of this branch.
    no(
        &[&finding, "--fixed", "the-fix"],
        "The commit given to `--fixed` is no single commit of this clone: `the-fix` is not a hash",
    );
    no(
        &[&finding, "--fixed", "0123456789abcdef"],
        "is no single commit of this clone",
    );
    git(&root, &["switch", "-q", "-c", "elsewhere", "main"]);
    fs::write(root.join("other.txt"), "other\n").unwrap();
    let other = commit(&root, "Elsewhere");
    git(&root, &["switch", "-q", ID]);
    no(
        &[&finding, "--fixed", &other],
        &format!(
            "is not in this branch's history: {} is a commit of another.",
            &other[..7]
        ),
    );

    // One answer, and only one.
    for args in [
        vec![finding.as_str()],
        vec![finding.as_str(), "--fixed", "--rebutted", "it is so"],
    ] {
        let mut all = vec!["respond"];
        all.extend(args);
        let run = atelier(&root, "t1", &all);
        assert_eq!(run.code, 2, "{}{}", run.stdout, run.stderr);
    }
    assert!(lines_for(&root, &item, &finding).is_empty());
}

#[test]
fn the_same_answer_again_leaves_the_file_untouched() {
    let (scratch, stem) = reviewed("changes");
    let root = scratch.root();
    let (finding, item) = (format!("{stem}.1"), item_path(ID));
    fix(&root);
    answered(
        &root,
        "t1",
        &[&finding, "--rebutted", "the Goal ends there"],
    );
    let path = root.join(&item);
    let written = (
        fs::read(&path).unwrap(),
        fs::metadata(&path).unwrap().modified().unwrap(),
    );
    let run = answered(
        &root,
        "t1",
        &[&finding, "--rebutted", "the Goal ends there"],
    );
    assert_eq!(
        run.stdout,
        format!(
            "Answered {finding} (No period): rebutted: the Goal ends there\n{item} holds that answer already; nothing changed.\n"
        )
    );
    assert_eq!(
        (
            fs::read(&path).unwrap(),
            fs::metadata(&path).unwrap().modified().unwrap()
        ),
        written
    );
}

#[test]
fn an_answer_the_record_already_holds_stays_as_its_author_wrote_it() {
    let (scratch, stem) = reviewed("changes");
    let root = scratch.root();
    let (finding, item) = (format!("{stem}.1"), item_path(ID));
    let fixed = fix(&root);
    // By hand, as records from before the command hold them: no bullet,
    // and the commit abbreviated.
    append(
        &root,
        &item,
        &format!("\n### Responses\n\n{finding}: fixed in {}\n", &fixed[..8]),
    );
    assert_eq!(atelier(&root, "t1", &["check"]).code, 0);
    let before = fs::read(root.join(&item)).unwrap();
    for args in [
        vec![finding.as_str(), "--fixed"],
        vec![finding.as_str(), "--fixed", &fixed],
        vec![finding.as_str(), "--fixed", &fixed[..10]],
    ] {
        let run = answered(&root, "t1", &args);
        assert_eq!(
            run.stdout,
            format!(
                "Answered {finding} (No period): fixed in {}\n{item} holds that answer already; nothing changed.\n",
                &fixed[..8]
            )
        );
        assert_eq!(fs::read(root.join(&item)).unwrap(), before);
    }
    // Another commit is another answer, written the tool's way.
    fs::write(root.join("hello.txt"), "Hello.\n").unwrap();
    let again = commit(&root, "Begin the greeting with a capital");
    answered(&root, "t1", &[&finding, "--fixed"]);
    assert!(
        read(&root, &item).ends_with(&format!(
            "\n### Responses\n\n- {finding}: fixed in {again}\n"
        )),
        "{}",
        read(&root, &item)
    );

    // A plan's answer too, committed and valid without its bullet.
    let scratch = plan_in_review();
    let root = scratch.root();
    let mission = mission_path(MISSION);
    let text = read(&root, &mission).replace(
        "\n## Result\n",
        "\n## Plan responses\n\n1-aaaa.1: declined: Already sized\n\n## Result\n",
    );
    fs::write(root.join(&mission), text).unwrap();
    commit(&root, "Answer by hand");
    assert_eq!(atelier(&root, "p1", &["check"]).code, 0);
    let run = answered(&root, "p1", &["1-aaaa.1", "--declined", "Already sized"]);
    assert_eq!(
        run.stdout,
        format!("Answered 1-aaaa.1 (No sizing): declined: Already sized\n{mission} holds that answer already; nothing changed.\n")
    );
    assert_eq!(git(&root, &["status", "--porcelain"]), "");
}

#[test]
fn a_record_that_names_another_id_is_not_answered_and_the_other_is_not_replaced() {
    let other = "demo-0th3";
    // An item's file, copied from another's and never given its own ID.
    let (scratch, stem) = reviewed("changes");
    let root = scratch.root();
    write_item(&root, other, "open", &[], &[], "Its own report.\n");
    let (item, theirs) = (item_path(ID), item_path(other));
    let stale = read(&root, &item).replace(&format!("id: {ID}\n"), &format!("id: {other}\n"));
    fs::write(root.join(&item), stale).unwrap();
    let before = fs::read(root.join(&theirs)).unwrap();
    refused(
        &root,
        "t1",
        &item,
        &[&format!("{stem}.1"), "--rebutted", "it is so"],
        &format!("{item} says its `id` is {other}, and it is {ID}'s file, so an answer written from it would replace {other}'s record. Set its `id` to {ID} first.\n"),
    );
    assert_eq!(fs::read(root.join(&theirs)).unwrap(), before);

    // A mission's file likewise.
    let scratch = plan_in_review();
    let root = scratch.root();
    write_mission(&root, other);
    let (mission, theirs) = (mission_path(MISSION), mission_path(other));
    let stale =
        read(&root, &mission).replace(&format!("id: {MISSION}\n"), &format!("id: {other}\n"));
    fs::write(root.join(&mission), stale).unwrap();
    let before = fs::read(root.join(&theirs)).unwrap();
    refused(
        &root,
        "p1",
        &mission,
        &["1-aaaa.1", "--declined", "Already sized"],
        &format!("{mission} says its `id` is {other}, and it is {MISSION}'s file"),
    );
    assert_eq!(fs::read(root.join(&theirs)).unwrap(), before);
}

#[test]
fn a_missions_branch_answers_only_its_own_plans_findings() {
    let scratch = plan_in_review();
    let root = scratch.root();
    // Another mission is in the checkout, with a review of its own.
    let other = "demo-0th3";
    write_mission(&root, other);
    commit(&root, "Plan another");
    plan_review(&root, other, "1-bbbb", "r2", PLAN_FINDINGS);
    let (mission, theirs) = (mission_path(MISSION), mission_path(other));
    let before = fs::read(root.join(&theirs)).unwrap();

    // Its finding is not this mission's, named or not.
    refused(
        &root,
        "p1",
        &mission,
        &["1-bbbb.1", "--declined", "Already sized"],
        &format!("mission {MISSION}'s plan reviews hold no finding 1-bbbb.1.\nThose open:\n  1-aaaa.1: No sizing\n  1-aaaa.2: No owner\n"),
    );
    refused(
        &root,
        "p1",
        &mission,
        &["1-bbbb.1", "--declined", "Already sized", "--mission", other],
        &format!("This checkout is on the branch of mission {MISSION}, where only its own plan's findings are answered. A finding of mission {other}'s plan review is answered on that mission's branch, or on a backlog branch.\n"),
    );
    assert_eq!(fs::read(root.join(&theirs)).unwrap(), before);
    assert_eq!(git(&root, &["status", "--porcelain"]), "");

    // Even if this branch's own mission.md is missing, neither form writes to another mission.
    let draft = format!(".atelier/missions/{MISSION}/draft.md");
    fs::rename(root.join(&mission), root.join(&draft)).unwrap();
    refused(
        &root,
        "p1",
        &theirs,
        &["1-bbbb.1", "--declined", "Already sized"],
        &format!("No mission {MISSION} is in this checkout.\n"),
    );
    refused(
        &root,
        "p1",
        &theirs,
        &["1-bbbb.1", "--declined", "Already sized", "--mission", other],
        &format!("This checkout is on the branch of mission {MISSION}, where only its own plan's findings are answered. A finding of mission {other}'s plan review is answered on that mission's branch, or on a backlog branch.\n"),
    );
    assert_eq!(fs::read(root.join(&theirs)).unwrap(), before);
    fs::rename(root.join(&draft), root.join(&mission)).unwrap();
    assert_eq!(git(&root, &["status", "--porcelain"]), "");

    // Its own is, with the mission named or not.
    answered(
        &root,
        "p1",
        &[
            "1-aaaa.1",
            "--declined",
            "Already sized",
            "--mission",
            MISSION,
        ],
    );
    answered(
        &root,
        "p1",
        &["1-aaaa.2", "--declined", "Named when agreed"],
    );
    assert_eq!(lines_for(&root, &mission, "1-aaaa").len(), 2);
    assert_eq!(fs::read(root.join(&theirs)).unwrap(), before);
}

#[test]
fn respond_names_the_findings_still_open_and_a_fix_that_no_commit_holds() {
    let scratch = submitted();
    let root = scratch.root();
    assert_eq!(atelier(&root, "r1", &["review", ID]).code, 0);
    let (stem, path) = review_of(&root, 1);
    let second = "\n## Finding 3: No capital\nRecommendation: fix now\nBegin it with a capital.\n";
    append(&root, &path, &format!("{FINDINGS}{second}"));
    let run = verdict(&root, "r1", &["verdict", "changes"]);
    assert_eq!(run.code, 0, "{}{}", run.stdout, run.stderr);
    let item = item_path(ID);

    // The fix is written and not committed, so the last commit is not it.
    fs::write(root.join("hello.txt"), "hello.\n").unwrap();
    let last = head(&root);
    let run = answered(&root, "t1", &[&format!("{stem}.1"), "--fixed"]);
    assert_eq!(
        run.stdout,
        format!(
            "Answered {stem}.1 (No period): fixed in {last}\nIt names the last commit, and these changes are in none: hello.txt. If the fix is among them, commit it and run this again.\nWrote, and did not commit:\n  {item}\n`atelier submit` commits it with the rest of the item's directory.\nStill to answer, the same way:\n  {stem}.3: No capital\n"
        )
    );
    // Committed, it is named, and the last finding answered leaves `submit`.
    let fixed = commit(&root, "End the greeting with a period");
    let run = answered(&root, "t1", &[&format!("{stem}.1"), "--fixed"]);
    assert!(
        run.stdout.starts_with(&format!(
            "Answered {stem}.1 (No period): fixed in {fixed}\nWrote, and did not commit:\n"
        )),
        "{}",
        run.stdout
    );
    let run = answered(
        &root,
        "t1",
        &[&format!("{stem}.3"), "--rebutted", "the Goal's is small"],
    );
    assert!(
        run.stdout.ends_with("Then: atelier submit\n"),
        "{}",
        run.stdout
    );
}

#[test]
fn an_answer_replaces_its_own_lines_beside_lines_that_do_not_read() {
    let (scratch, stem) = reviewed("changes");
    let root = scratch.root();
    let (finding, item) = (format!("{stem}.1"), item_path(ID));
    let fixed = fix(&root);
    // By hand: a line that does not read, and the finding answered twice.
    let bad = format!("- {stem}.2 fixed, more or less");
    append(
        &root,
        &item,
        &format!(
            "\n### Responses\n\n{bad}\n- {finding}: rebutted: it is so\n- {finding}: fixed in {fixed}\n"
        ),
    );
    let run = answered(&root, "t1", &[&finding, "--fixed"]);
    assert!(
        read(&root, &item).ends_with(&format!(
            "\n### Responses\n\n{bad}\n- {finding}: fixed in {fixed}\n"
        )),
        "{}",
        read(&root, &item)
    );
    // It says which lines it left, and `check` still refuses them.
    assert!(
        run.stdout.contains(&format!(
            "Left as they are, since they do not read; delete each under `### Responses` and answer its finding with `atelier respond`:\n  `{bad}` is not `<finding>: fixed in <commit>`"
        )),
        "{}",
        run.stdout
    );
    let check = atelier(&root, "t1", &["check"]);
    assert_eq!(check.code, 1, "{}", check.stdout);
    assert!(check.stderr.contains(&bad), "{}", check.stderr);
}

#[test]
fn a_condition_of_an_approval_is_answered_only_with_a_commit_after_the_verdict() {
    let (scratch, stem) = reviewed("conditional");
    let root = scratch.root();
    let (finding, item) = (format!("{stem}.1"), item_path(ID));
    assert_eq!(field(&root, "HEAD", "status"), "approved");
    let verdict = head(&root);
    let no = |args: &[&str], said: &str| refused(&root, "t1", &item, args, said);

    // The verdict's own commit, and one before it, are not after it.
    no(
        &[&finding, "--fixed"],
        &format!(
            "`--fixed` with no commit names the last one, and that is not after the verdict: {finding} is a condition of the approval, so its fix is a commit after {v}, the one that recorded the conditional verdict, and {v} is not. Commit the fix first.\n",
            v = &verdict[..7]
        ),
    );
    let before = git(&root, &["rev-parse", "HEAD~1"]);
    no(
        &[&finding, "--fixed", &before],
        &format!(
            "The commit given to `--fixed` is not after the verdict: {finding} is a condition"
        ),
    );
    // A commit after the verdict is its fix, and nothing is committed.
    let fixed = fix(&root);
    let run = answered(&root, "t1", &[&finding, "--fixed"]);
    assert!(
        run.stdout.starts_with(&format!(
            "Answered {finding} (No period): fixed in {fixed}\nIt counts for `atelier merge` once it is committed; `atelier status` then says what the approval still waits for.\n"
        )),
        "{}",
        run.stdout
    );
    assert_eq!(head(&root), fixed);
    // The commit it prints holds the answer, and the item merges on it.
    run_then(&root, &run.stdout);
    assert_eq!(
        git(&root, &["show", "--name-only", "--format=%s", "HEAD"]),
        format!("Answer {finding} of {ID}\n\n{item}")
    );
    let merged = atelier(&root, "t1", &["merge"]);
    assert_eq!(merged.code, 0, "{}{}", merged.stdout, merged.stderr);
}

#[test]
fn a_condition_is_not_answered_while_no_commit_records_its_verdict() {
    let scratch = submitted();
    let root = scratch.root();
    assert_eq!(atelier(&root, "r1", &["review", ID]).code, 0);
    let (stem, path) = review_of(&root, 1);
    append(&root, &path, FINDINGS);
    // The verdict is written, and its commit is not made.
    assert_eq!(atelier(&root, "r1", &["verdict", "conditional"]).code, 0);
    let finding = format!("{stem}.1");
    refused(
        &root,
        "t1",
        &item_path(ID),
        &[&finding, "--fixed"],
        &format!("cannot be shown to follow the verdict: {finding} is a condition of the approval, and no commit on this branch records the conditional verdict. Commit the review file first.\n"),
    );
}

fn mission_path(id: &str) -> String {
    format!(".atelier/missions/{id}/mission.md")
}

/// A proposed mission `id` in the checkout, as `start --mission` leaves
/// one once its plan is written: its Result empty, and last.
fn write_mission(checkout: &Path, id: &str) {
    let path = checkout.join(mission_path(id));
    fs::create_dir_all(path.parent().unwrap()).unwrap();
    fs::write(
        path,
        format!(
            "---\nschema: atelier.mission\nschema_version: 3\nid: {id}\ntitle: Greet\n\
             status: open\nlabels: []\nlead: null\nplanners:\n- p1\nready: null\n\
             created_at: 2026-11-10T09:00:00Z\n---\n\n## Outcome\n\nGreetings.\n\n\
             ## Success criteria\n\n- hello: it greets.\n\n## Result\n"
        ),
    )
    .unwrap();
}

/// The plan review `name` of mission `id` by `thread`, asking for changes
/// with `findings`, committed.
fn plan_review(at: &Path, id: &str, name: &str, thread: &str, findings: &str) {
    let path = format!(".atelier/missions/{id}/reviews/{name}.md");
    fs::create_dir_all(at.join(&path).parent().unwrap()).unwrap();
    let round = name.split('-').next().unwrap();
    let commit = head(at);
    fs::write(
        at.join(&path),
        format!(
            "---\nschema: atelier.review\nschema_version: 3\nround: {round}\ncommit: {commit}\n\
             reviewers:\n- {thread}\nmodel: null\nverdict: changes\ncreated_at: 2026-11-13T09:00:00Z\n---\n\n\
             ## Summary\n\nNot yet.\n{findings}"
        ),
    )
    .unwrap();
    git(at, &["add", "-A"]);
    git(at, &["commit", "-qm", &format!("Review {id}: {name}")]);
}

const PLAN_FINDINGS: &str = "\n## Finding 1: No sizing\nRecommendation: fix now\nSay how large it is.\n\n## Finding 2: No owner\nRecommendation: fix now\nSay who leads it.\n";

/// A scratch repository on the branch of mission [`MISSION`], planned by
/// p1 and committed, whose round-1 plan review `1-aaaa` by r1 asks for
/// changes with [`PLAN_FINDINGS`].
fn plan_in_review() -> Scratch {
    let scratch = Scratch::new(&[]);
    let root = scratch.root();
    git(&root, &["switch", "-q", "-c", MISSION, "main"]);
    write_mission(&root, MISSION);
    commit(&root, "Plan");
    plan_review(&root, MISSION, "1-aaaa", "r1", PLAN_FINDINGS);
    scratch
}

#[test]
fn a_plan_reviews_finding_is_answered_fixed_or_declined_in_the_missions_file() {
    let scratch = plan_in_review();
    let root = scratch.root();
    let mission = mission_path(MISSION);
    let no = |args: &[&str], said: &str| refused(&root, "p1", &mission, args, said);

    // An item's answers are not a plan's.
    no(
        &["1-aaaa.1", "--rebutted", "it is sized"],
        &format!("`--rebutted` answers a finding of an item's review, on the item's branch, and 1-aaaa.1 is a finding of mission {MISSION}'s plan review. A planner answers one `--fixed`, once the plan is changed and committed, or `--declined '<reason>'`."),
    );
    no(
        &["1-aaaa.1", "--not-built", "too large"],
        "`--not-built` answers a finding of an item's review",
    );
    no(
        &["1-aaaa.3", "--fixed"],
        &format!("mission {MISSION}'s plan reviews hold no finding 1-aaaa.3.\nThose open:\n  1-aaaa.1: No sizing\n  1-aaaa.2: No owner\n"),
    );
    no(
        &["1-aaaa.1", "--declined", ""],
        "`--declined` needs its reason",
    );
    no(
        &["1-aaaa.1", "--declined", "\nAlready sized\n"],
        "The reason given to `--declined` holds a line break",
    );
    no(
        &["1-aaaa.1", "--fixed", "0123456789abcdef"],
        "is no single commit of this clone",
    );

    // The second independent verdict completes the first review round.
    let reviewer = scratch.worktree("reviewer");
    git(&reviewer, &["switch", "--detach", &format!("{MISSION}^")]);
    let review = atelier(&reviewer, "r2", &["review", MISSION]);
    assert_eq!(review.code, 0, "{}", review.stderr);
    let approval = verdict(&reviewer, "r2", &["verdict", "approve"]);
    assert_eq!(approval.code, 0, "{}", approval.stderr);
    git(&root, &["cherry-pick", &head(&reviewer)]);

    // The planner changes the plan, commits, and answers with that commit.
    let text = read(&root, &mission).replace("it greets.", "it greets, in one line.");
    fs::write(root.join(&mission), text).unwrap();
    let fixed = commit(&root, "Size the plan");
    let run = answered(&root, "p1", &["1-aaaa.1", "--fixed"]);
    assert!(
        run.stdout.starts_with(&format!(
            "Answered 1-aaaa.1 (No sizing): fixed in {fixed}\n"
        )),
        "{}",
        run.stdout
    );
    assert_eq!(head(&root), fixed);
    let run = answered(
        &root,
        "p1",
        &[
            "1-aaaa.2",
            "--declined",
            "its lead is named when it is agreed",
        ],
    );
    assert!(
        run.stdout.contains(
            "\nAfter committing, run `atelier status` to see what the plan needs next.\n"
        ),
        "{}",
        run.stdout
    );
    assert!(!run.stdout.contains("atelier submit"), "{}", run.stdout);
    // A section of its own, before a Result that is still empty and last,
    // so that a binary from before the section reads no Result written.
    assert!(
        read(&root, &mission).ends_with(&format!(
            "\n## Success criteria\n\n- hello: it greets, in one line.\n\n## Plan responses\n\n- 1-aaaa.1: fixed in {fixed}\n- 1-aaaa.2: declined: its lead is named when it is agreed\n\n## Result\n"
        )),
        "{}",
        read(&root, &mission)
    );
    assert_eq!(atelier(&root, "p1", &["check"]).code, 0);

    // The same answer again writes nothing; another replaces its line.
    let before = fs::read(root.join(&mission)).unwrap();
    let run = answered(&root, "p1", &["1-aaaa.1", "--fixed", &fixed[..9]]);
    assert!(
        run.stdout.ends_with(&format!(
            "{mission} holds that answer already; nothing changed.\n"
        )),
        "{}",
        run.stdout
    );
    assert_eq!(fs::read(root.join(&mission)).unwrap(), before);
    let run = answered(
        &root,
        "p1",
        &["1-aaaa.1", "--declined", "the plan sizes each item"],
    );
    assert_eq!(
        lines_for(&root, &mission, "1-aaaa.1"),
        ["- 1-aaaa.1: declined: the plan sizes each item"]
    );
    // The commit it prints holds the mission's file alone, and an answer
    // is no change to the plan.
    run_then(&root, &run.stdout);
    assert_eq!(
        git(&root, &["show", "--name-only", "--format=%s", "HEAD"]),
        format!("Answer 1-aaaa.1 of {MISSION}\n\n{mission}")
    );
    let status = atelier(&root, "p1", &["status"]);
    assert!(
        status.stdout.contains("Then: atelier merge"),
        "{}",
        status.stdout
    );
    assert_eq!(atelier(&root, "p1", &["check"]).code, 0);
}

#[test]
fn a_round_one_plan_finding_stays_answerable_after_a_later_round_closes_it() {
    let scratch = plan_in_review();
    let root = scratch.root();
    let mission = mission_path(MISSION);
    // Round 2 says the first is fixed and withdraws the second.
    plan_review(
        &root,
        MISSION,
        "2-bbbb",
        "r2",
        "\n## Finding 1: No sizing\nRecommendation: fix now\nWas: 1-aaaa.1\nNow: fixed\n\n## Finding 2: No owner\nRecommendation: fix now\nWas: 1-aaaa.2\nNow: withdrawn\n",
    );
    assert_eq!(atelier(&root, "p1", &["check"]).code, 0);
    answered(&root, "p1", &["1-aaaa.1", "--fixed"]);
    answered(
        &root,
        "p1",
        &[
            "1-aaaa.2",
            "--declined",
            "its lead is named when it is agreed",
        ],
    );
    assert_eq!(lines_for(&root, &mission, "1-aaaa").len(), 2);
    // The later round's own names are closed, and wait on nothing.
    refused(
        &root,
        "p1",
        &mission,
        &["2-bbbb.1", "--fixed"],
        &format!("2-bbbb.1 is not an open fix-now finding of mission {MISSION}'s plan reviews"),
    );
}

#[test]
fn on_a_backlog_branch_the_mission_is_the_one_whose_review_holds_the_finding() {
    let scratch = Scratch::new(&[(ID, "open")]);
    let root = scratch.root();
    let other = "demo-0th3";
    write_mission(&root, MISSION);
    write_mission(&root, other);
    commit(&root, "Plan");
    plan_review(&root, MISSION, "1-aaaa", "r1", PLAN_FINDINGS);
    plan_review(&root, other, "1-bbbb", "r2", PLAN_FINDINGS);
    let (mission, second) = (mission_path(MISSION), mission_path(other));

    git(&root, &["switch", "-qc", "backlog/amendment"]);
    // One mission has a review of that name.
    let run = answered(&root, "p1", &["1-bbbb.1", "--declined", "it is sized"]);
    assert!(
        run.stdout.ends_with("Then: atelier publish\n"),
        "{}",
        run.stdout
    );
    assert_eq!(
        lines_for(&root, &second, "1-bbbb.1"),
        ["- 1-bbbb.1: declined: it is sized"]
    );
    assert!(lines_for(&root, &mission, "1-").is_empty());
    refused(
        &root,
        "p1",
        &mission,
        &["1-cccc.1", "--fixed"],
        "No mission in this checkout has a plan review 1-cccc, which 1-cccc.1 names.",
    );

    // Two do: `--mission` says which.
    plan_review(&root, other, "1-aaaa", "r3", PLAN_FINDINGS);
    refused(
        &root,
        "p1",
        &mission,
        &["1-aaaa.1", "--fixed"],
        &format!("2 missions here have a plan review 1-aaaa: {other}, {MISSION}. Name the one you answer with `--mission <id>`.\n"),
    );
    answered(&root, "p1", &["1-aaaa.1", "--fixed", "--mission", MISSION]);
    assert_eq!(lines_for(&root, &mission, "1-aaaa.1").len(), 1);
    assert!(lines_for(&root, &second, "1-aaaa.1").is_empty());
    refused(
        &root,
        "p1",
        &mission,
        &["1-aaaa.2", "--fixed", "--mission", "demo-n0ne"],
        "No mission demo-n0ne is in this checkout.",
    );

    // Nothing is written in the base's own checkout, as for any record.
    git(&root, &["add", "-A"]);
    git(&root, &["commit", "-qm", "Answer"]);
    git(&root, &["switch", "-q", "main"]);
    git(&root, &["merge", "-q", "--ff-only", SCRATCH]);
    let run = refused(&root, "p1", &mission, &["1-aaaa.2", "--fixed"], "");
    assert!(run.stderr.ends_with(SKIP), "{}", run.stderr);
}

#[test]
fn a_plan_answer_that_does_not_read_fails_check_and_hides_nothing() {
    let scratch = plan_in_review();
    let root = scratch.root();
    let mission = mission_path(MISSION);
    // By hand: one line that does not read, one for no finding, one good.
    let text = read(&root, &mission).replace(
        "\n## Result\n",
        "\n## Plan responses\n\n- 1-aaaa.1 fixed, more or less\n- 1-zzzz.1: declined: no such finding\n- 1-aaaa.2: declined: named when agreed\n\n## Result\n",
    );
    fs::write(root.join(&mission), text).unwrap();
    commit(&root, "Answer by hand");

    let check = atelier(&root, "p1", &["check"]);
    assert_eq!(check.code, 1, "{}", check.stdout);
    for said in [
        "Plan responses: `- 1-aaaa.1 fixed, more or less` is not `<finding>: fixed in <commit>` or `<finding>: declined: <reason>`",
        "Plan responses: `1-zzzz.1` names no finding of this mission's plan reviews",
    ] {
        assert!(check.stderr.contains(said), "{said}\n---\n{}", check.stderr);
    }
    // The mission is still read: `status` and `show` go on.
    let status = atelier(&root, "p1", &["status"]);
    assert_eq!(status.code, 0, "{}", status.stderr);
    let show = atelier(&root, "p1", &["show", MISSION]);
    assert_eq!(show.code, 0, "{}", show.stderr);
    assert!(show.stdout.contains("Greet"), "{}", show.stdout);

    // `respond` writes the line that reads, and leaves the other.
    let run = answered(&root, "p1", &["1-aaaa.1", "--declined", "it is sized"]);
    assert!(
        run.stdout.contains(
            "Left as they are, since they do not read; delete each under `## Plan responses`"
        ),
        "{}",
        run.stdout
    );
    assert!(
        read(&root, &mission).contains(
            "- 1-aaaa.1 fixed, more or less\n- 1-zzzz.1: declined: no such finding\n- 1-aaaa.2: declined: named when agreed\n- 1-aaaa.1: declined: it is sized\n\n## Result\n"
        ),
        "{}",
        read(&root, &mission)
    );
}
