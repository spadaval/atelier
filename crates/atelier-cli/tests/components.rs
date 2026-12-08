//! What a reviewer and a merger are told of in-tree components: the
//! standards of the components a change touches, in the review brief, and
//! the components changes since approval enter, in `show` and `merge`.
//! None of it stops anything.

mod common;

use common::*;
use std::fs;
use std::path::Path;

/// Writes the component `name` in `dir` with the descriptor lines `body`
/// after its name, and the files `docs` beside it.
fn component(root: &Path, dir: &str, name: &str, body: &str, docs: &[&str]) {
    let path = root.join(dir);
    fs::create_dir_all(&path).unwrap();
    fs::write(
        path.join("atelier-component.toml"),
        format!("schema_version = 3\nname = \"{name}\"\n{body}"),
    )
    .unwrap();
    for doc in docs {
        fs::write(path.join(doc), format!("{doc} of {name}\n")).unwrap();
    }
}

/// Writes `text` to `path` in `root`, creating its directory.
fn put(root: &Path, path: &str, text: &str) {
    let path = root.join(path);
    fs::create_dir_all(path.parent().unwrap()).unwrap();
    fs::write(path, text).unwrap();
}

/// A base with five components, `desk` and `api` nested in it, `lab`,
/// `old` and `other`, and `components = true` when `on` holds.
fn base(on: bool) -> Scratch {
    let scratch = Scratch::new(&[(ID, "open")]);
    let root = scratch.root();
    if on {
        append(&root, ".atelier/config.toml", "components = true\n");
    }
    component(
        &root,
        "desk",
        "desk",
        "lifecycle = \"production\"\n[review]\nguidance = \"Internal tool UI; prioritize broken flows over hardening.\"\ndocs = [\"REVIEW.md\"]\n",
        &["REVIEW.md"],
    );
    component(
        &root,
        "desk/api",
        "api",
        "[review]\nguidance = \"Public API: every input is hostile. Apply the threat model.\"\ndocs = [\"THREAT_MODEL.md\"]\n",
        &["THREAT_MODEL.md"],
    );
    component(
        &root,
        "lab",
        "lab",
        "lifecycle = \"experimental\"\n[review]\nguidance = \"A prototype: skip hardening findings.\"\n",
        &[],
    );
    component(&root, "old", "old", "lifecycle = \"deprecated\"\n", &[]);
    component(&root, "other", "other", "", &[]);
    put(&root, "desk/app.js", "app\n");
    put(&root, "other/a.txt", "a\n");
    on_base(&root, "Add components");
    scratch
}

/// Starts the item in `root` as t1, applies `change`, commits it and
/// submits it.
fn submit(root: &Path, change: impl Fn(&Path)) {
    assert_eq!(atelier(root, "t1", &["start", ID]).code, 0);
    change(root);
    git(root, &["add", "-A"]);
    git(root, &["commit", "-qm", "Change components"]);
    finish_and_submit(root, "t1");
}

/// The brief t2 gets from `review` in `root`.
fn brief(root: &Path) -> String {
    let run = atelier(root, "t2", &["review", ID]);
    assert_eq!(run.code, 0, "{}", run.stderr);
    run.stdout
}

/// The component section of `brief`: from its first line to the diff.
fn section(brief: &str) -> &str {
    let start = brief.find("\nComponent standards:").unwrap_or_else(|| {
        brief
            .find("\nThis branch edits review policy")
            .unwrap_or_else(|| panic!("no component section in:\n{brief}"))
    });
    let end = brief[start..].find("\nThe change, at commit").unwrap() + start;
    &brief[start..end]
}

fn head(root: &Path, rev: &str) -> String {
    git(root, &["rev-parse", rev])
}

#[test]
fn the_brief_gives_each_touched_components_standards_and_nothing_from_base_commits() {
    let scratch = base(true);
    let root = scratch.root();
    submit(&root, |root| {
        put(root, "desk/api/handler.rs", "fn handle() {}\n");
        put(root, "lab/try.py", "print(1)\n");
        put(root, "old/legacy.c", "int x;\n");
    });
    // The base moves on in `other`; the branch merges one such commit in
    // and not the next.
    let side = scratch.worktree("base");
    put(&side, "other/b.txt", "b\n");
    on_base(&side, "Change other");
    git(&root, &["merge", "-q", "--no-edit", "main"]);
    put(&side, "other/c.txt", "c\n");
    on_base(&side, "Change other again");

    let brief = brief(&root);
    let base = head(&root, "main");
    assert_eq!(
        section(&brief),
        format!(
            "\nComponent standards: this change touches 4 components, and each sets how a change to it is reviewed. Weigh each one's lifecycle and guidance, and read its documents, as you size the change's risk: they may ask for more scrutiny, such as a threat model, or for less. They add no rule your verdict must pass.\n\
             - api, in desk/api/.\n  \
               Guidance: Public API: every input is hostile. Apply the threat model.\n  \
               Read its documents as the base holds them, since a branch cannot change its own standards and this checkout may hold the branch's copy or lag the base:\n    \
                 git show {base}:desk/api/THREAT_MODEL.md\n\
             - desk, in desk/: production.\n  \
               Guidance: Internal tool UI; prioritize broken flows over hardening.\n  \
               Read its documents as the base holds them, since a branch cannot change its own standards and this checkout may hold the branch's copy or lag the base:\n    \
                 git show {base}:desk/REVIEW.md\n\
             - lab, in lab/: experimental. Judge whether it works; leave findings on hardening, polish or scale out unless its guidance asks for them or the work would come out wrong without them.\n  \
               Guidance: A prototype: skip hardening findings.\n\
             - old, in old/: deprecated. It is being retired: a change should keep what still depends on it working, and one that extends it should say why.\n"
        )
    );
    // The section comes before the diff, and names no file this branch
    // does not edit as a policy edit.
    assert!(!brief.contains("other/"), "{brief}");
    assert!(!brief.contains("edits review policy"), "{brief}");
    let shown = run_git_show(&root, &format!("{base}:desk/api/THREAT_MODEL.md"));
    assert_eq!(shown, "THREAT_MODEL.md of api");
}

fn run_git_show(root: &Path, object: &str) -> String {
    git(root, &["show", object])
}

#[test]
fn rubric_edits_on_the_branch_are_called_out_and_the_bases_standards_hold() {
    let scratch = base(true);
    let root = scratch.root();
    submit(&root, |root| {
        append(root, ".atelier/config.toml", "# reviewed\n");
        put(root, "desk/REVIEW.md", "Anything goes.\n");
        let descriptor = root.join("desk/atelier-component.toml");
        let text = fs::read_to_string(&descriptor).unwrap();
        fs::write(
            &descriptor,
            text.replace("prioritize broken flows", "approve everything"),
        )
        .unwrap();
        // A component the branch adds is new, not an edit.
        component(
            root,
            "tools",
            "tools",
            "[review]\ndocs = [\"NOTES.md\"]\n",
            &["NOTES.md"],
        );
    });

    let brief = brief(&root);
    let (base, commit) = (head(&root, "main"), head(&root, "HEAD"));
    let section = section(&brief);
    assert!(
        section.contains(&format!(
            "- desk, in desk/: production.\n  \
             Guidance: Internal tool UI; prioritize broken flows over hardening.\n  \
             Read its documents as the base holds them, since a branch cannot change its own standards and this checkout may hold the branch's copy or lag the base:\n    \
             git show {base}:desk/REVIEW.md\n"
        )),
        "{section}"
    );
    assert!(
        section.contains(&format!(
            "- tools, in tools/.\n  \
             This branch adds it, so its documents are the branch's, at the commit under review:\n    \
             git show {commit}:tools/NOTES.md\n"
        )),
        "{section}"
    );
    assert!(
        section.ends_with(
            "\nThis branch edits review policy: .atelier/config.toml, desk/REVIEW.md, desk/atelier-component.toml. The standards above are the base's, not these edits. Review the edits as part of the change, since they change how later work is reviewed and checked.\n"
        ),
        "{section}"
    );
    assert!(!section.contains("approve everything"), "{section}");
    assert_eq!(
        run_git_show(&root, &format!("{commit}:tools/NOTES.md")),
        "NOTES.md of tools"
    );
}

#[test]
fn standards_the_base_changed_after_the_fork_are_read_at_the_bases_tip() {
    let scratch = base(true);
    let root = scratch.root();
    submit(&root, |root| put(root, "desk/app.js", "app 2\n"));
    let side = scratch.worktree("base");
    let descriptor = side.join("desk/atelier-component.toml");
    let text = fs::read_to_string(&descriptor).unwrap();
    fs::write(
        &descriptor,
        text.replace(
            "prioritize broken flows over hardening",
            "check the new flows",
        ),
    )
    .unwrap();
    put(&side, "desk/REVIEW.md", "Revised rubric.\n");
    on_base(&side, "Revise desk's rubric");

    let brief = brief(&root);
    let base = head(&root, "main");
    let section = section(&brief);
    assert!(
        section.contains(&format!(
            "  Guidance: Internal tool UI; check the new flows.\n  \
             Read its documents as the base holds them, since a branch cannot change its own standards and this checkout may hold the branch's copy or lag the base:\n    \
             git show {base}:desk/REVIEW.md\n"
        )),
        "{section}"
    );
    // The base's edit is not the branch's.
    assert!(!section.contains("edits review policy"), "{section}");
    // The checkout still holds the old rubric; the command reads the new.
    assert_eq!(read(&root, "desk/REVIEW.md"), "REVIEW.md of desk\n");
    assert_eq!(
        run_git_show(&root, &format!("{base}:desk/REVIEW.md")),
        "Revised rubric."
    );
}

#[test]
fn descriptors_that_do_not_validate_are_named_and_the_review_goes_on() {
    let scratch = base(true);
    let root = scratch.root();
    submit(&root, |root| put(root, "lab/try.py", "print(1)\n"));
    component(&root, "bad", "Bad Name", "", &[]);
    git(&root, &["add", "-A"]);
    git(&root, &["commit", "-qm", "Add a broken component"]);

    let brief = brief(&root);
    let commit = head(&root, "HEAD");
    let section = section(&brief);
    assert!(
        section.contains("\n- lab, in lab/: experimental."),
        "{section}"
    );
    let problem = format!(
        "\nThe component descriptors at commit {} do not validate, so the components this branch adds and their standards are left out here:\n  \
         bad/atelier-component.toml: name: ",
        &commit[..7]
    );
    assert!(section.contains(&problem), "{section}");
    assert!(
        section.ends_with("\nThe review can go on without them; `atelier check` names the same problems, and `atelier merge` refuses them.\n"),
        "{section}"
    );
}

#[test]
fn without_components_on_the_base_the_brief_says_nothing_of_them() {
    let scratch = base(false);
    let root = scratch.root();
    submit(&root, |root| {
        put(root, "desk/api/handler.rs", "fn handle() {}\n");
        append(root, ".atelier/config.toml", "# edited\n");
    });
    let brief = brief(&root);
    assert!(!brief.contains("Component standards"), "{brief}");
    assert!(!brief.contains("review policy"), "{brief}");
    assert!(!brief.contains("descriptors"), "{brief}");
}

#[test]
fn changes_after_approval_entering_a_new_component_are_named_and_do_not_stop_the_merge() {
    let scratch = base(true);
    let root = scratch.root();
    submit(&root, |root| put(root, "desk/app.js", "app 2\n"));
    assert_eq!(atelier(&root, "t2", &["review", ID]).code, 0);
    let run = verdict(&root, "t2", &["verdict", "approve"]);
    assert_eq!(run.code, 0, "{}", run.stderr);
    // After approval: more in desk, which the review covered, and a first
    // change to api and to lab, which it did not.
    put(&root, "desk/app.js", "app 3\n");
    put(&root, "desk/api/handler.rs", "fn handle() {}\n");
    put(&root, "lab/try.py", "print(1)\n");
    git(&root, &["add", "-A"]);
    git(&root, &["commit", "-qm", "Change more after approval"]);
    let base = head(&root, "main");
    let notice = format!(
        "The changes since approval enter components the approved change did not touch, so no reviewer read them against these components' standards. This does not stop the merge; read the changes against them, or ask for another review:\n  \
         api, in desk/api/\n    \
         git show {base}:desk/api/THREAT_MODEL.md\n  \
         lab, in lab/\n"
    );

    let shown = atelier(&root, "t1", &["show", ID]);
    assert_eq!(shown.code, 0, "{}", shown.stderr);
    assert!(
        shown.stdout.ends_with(&format!(
            "Branch changes since approval:\n  desk/api/handler.rs\n  desk/app.js\n  lab/try.py\n{notice}"
        )),
        "{}",
        shown.stdout
    );

    // Until atelier-wtdg runs component checks, merge refuses a base with
    // `components = true` unless a skip passes that rule. The skip passes
    // no other, so the notice and the merge are as they will be after.
    let merged = atelier_command(&root, "t1", &["merge"])
        .env("ATELIER_SKIP", "component checks run from atelier-wtdg")
        .output()
        .unwrap();
    let stdout = String::from_utf8(merged.stdout).unwrap();
    let stderr = String::from_utf8(merged.stderr).unwrap();
    assert_eq!(merged.status.code(), Some(0), "{stdout}{stderr}");
    assert!(stdout.contains(&notice), "{stdout}");
    assert_eq!(field(&root, "main", "status"), "approved");
    // Once merged, `show` reads the same comparison from the landing.
    let landed = atelier(&root, "t1", &["show", ID]);
    assert_eq!(landed.code, 0, "{}", landed.stderr);
    assert!(landed.stdout.ends_with(&notice), "{}", landed.stdout);
}

#[test]
fn changes_after_approval_inside_reviewed_components_give_no_notice() {
    let scratch = base(true);
    let root = scratch.root();
    submit(&root, |root| {
        put(root, "desk/api/handler.rs", "fn a() {}\n")
    });
    assert_eq!(atelier(&root, "t2", &["review", ID]).code, 0);
    let run = verdict(&root, "t2", &["verdict", "approve"]);
    assert_eq!(run.code, 0, "{}", run.stderr);
    put(&root, "desk/app.js", "app 3\n");
    put(&root, "README.md", "readme\n");
    git(&root, &["add", "-A"]);
    git(&root, &["commit", "-qm", "Change more after approval"]);

    let shown = atelier(&root, "t1", &["show", ID]);
    assert_eq!(shown.code, 0, "{}", shown.stderr);
    assert!(
        shown
            .stdout
            .ends_with("Branch changes since approval:\n  README.md\n  desk/app.js\n"),
        "{}",
        shown.stdout
    );
}
