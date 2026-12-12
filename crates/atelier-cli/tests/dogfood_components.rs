//! This repository's own component descriptors, proved before it opts in
//! (atelier-8zsg; the opt-in is atelier-oz72). Each test copies the
//! descriptors this checkout holds, and the documents they name, into a
//! scratch repository that sets `components = true`, and asks the binary
//! what a change touches, which merge checks it runs and what the review
//! brief says.
//!
//! The changes are the cases of `scripts/ci-jobs.test.sh`, read from that
//! file, so CI's path rules and the descriptors are compared case by case.
//! Where the two differ on purpose the difference is listed in
//! [`DIFFERENCES`] with its reason; a difference that is not listed, or one
//! listed that no longer holds, fails the test.

mod common;

use atelier_core::components::{in_checkout, Component};
use common::*;
use std::collections::BTreeSet;
use std::fs;
use std::path::{Path, PathBuf};

/// The component each CI job of `scripts/ci-jobs.sh` tests. The `rust` job
/// tests all three crates.
const JOBS: [(&str, &[&str]); 5] = [
    ("rust", &["atelier-cli", "atelier-core", "atelier-desk"]),
    ("desk", &["desk"]),
    ("extension", &["t3-extension"]),
    ("evals", &["agent-factory-evals"]),
    ("ts", &["atelier-ts"]),
];

/// What each case of `scripts/ci-jobs.test.sh` touches and runs: the
/// components the change touches, by name, and the merge checks
/// `atelier affected` says `merge` runs, by identity.
const CASES: &[(&str, &[&str], &[&str])] = &[
    ("markdown-at-root", &[], &[]),
    ("markdown-in-docs", &[], &[]),
    ("item-markdown", &[], &[]),
    ("item-artifacts", &[], &[]),
    ("mission-markdown", &[], &[]),
    ("mission-artifacts", &[], &[]),
    ("markdown-and-records", &[], &[]),
    ("config", &[TS], ALL_CHECKS),
    ("config-and-records", &[TS], ALL_CHECKS),
    ("markdown-under-crates", &[TS], &[]),
    ("rust-source", &[TS], &[]),
    (
        "lockfile",
        &[CLI, CORE, DESK_SERVER, TS, EXTENSION],
        LOCKFILE,
    ),
    ("workflow-policy", &[], &[]),
    ("github-workflow", &[], &[]),
    ("script", &[], &[]),
    ("skill", &[EVALS, TS], &[]),
    (
        "markdown-and-code",
        &[CLI, CORE, DESK_SERVER, TS, EXTENSION],
        ALL_CHECKS,
    ),
    ("desk-app", &[DESK, EXTENSION], &[]),
    ("desk-api-types", &[DESK_SERVER, TS, DESK, EXTENSION], &[]),
    ("desk-served-types", &[TS, DESK, EXTENSION], &[]),
    ("desk-readme", &[DESK, EXTENSION], &[]),
    ("desk-fixtures", &[DESK, EXTENSION], &[]),
    ("rust-and-desk", &[TS, DESK, EXTENSION], &[]),
    (
        "toolchain",
        &[CLI, CORE, DESK_SERVER, TS, EXTENSION],
        ALL_CHECKS,
    ),
    ("t3-extension", &[EXTENSION], &[]),
    (
        "t3-extension-and-desk-api",
        &[DESK_SERVER, TS, DESK, EXTENSION],
        &[],
    ),
    (
        "desk-server",
        &[DESK_SERVER, TS, EXTENSION],
        &["atelier-desk:fmt"],
    ),
    (
        "core-alone",
        &[CLI, CORE, DESK_SERVER, TS],
        &["atelier-core:fmt"],
    ),
    ("nested-cargo-toml", &[TS], &[]),
    (
        "workspace-cargo-toml",
        &[CLI, CORE, DESK_SERVER, TS, EXTENSION],
        ALL_CHECKS,
    ),
    ("ci-jobs-script", &[], &[]),
    ("ci-jobs-test", &[CLI], &[]),
    ("other-workflow", &[], &[]),
    ("t3-extension-release-script", &[EXTENSION], &[]),
    ("t3-extension-release-test", &[EXTENSION], &[]),
    ("t3-extension-test", &[EXTENSION], &[]),
    ("cli", &[CLI, TS], &["atelier-cli:fmt"]),
    ("ts-desk", &[TS, EXTENSION], &[]),
    ("ts-core", &[TS, EXTENSION], &[]),
    ("ts-lockfile", &[TS, EXTENSION], &[]),
    ("ts-cli", &[TS], &[]),
    ("ts-build", &[TS, EXTENSION], &[]),
    ("ts-install", &[TS], &[]),
    ("ts-readme", &[TS], &[]),
    ("pi-extension", &[TS], &[]),
    ("ts-descriptor", &[CLI, TS], &[]),
    ("desk-descriptor", &[CLI, DESK, EXTENSION], &[]),
    ("eval-scenario", &[EVALS], &[]),
    ("skill-reference", &[EVALS, TS], &[]),
];

const CORE: &str = "atelier-core";
const CLI: &str = "atelier-cli";
const DESK_SERVER: &str = "atelier-desk";
const DESK: &str = "desk";
const EXTENSION: &str = "t3-extension";
const EVALS: &str = "agent-factory-evals";
const TS: &str = "atelier-ts";

const LOCKFILE: &[&str] = &[
    "atelier-cli:lockfile",
    "atelier-core:lockfile",
    "atelier-desk:lockfile",
];

const ALL_CHECKS: &[&str] = &[
    "atelier-cli:fmt",
    "atelier-cli:lockfile",
    "atelier-core:fmt",
    "atelier-core:lockfile",
    "atelier-desk:fmt",
    "atelier-desk:lockfile",
];

/// Where CI's answer for a job and the components' answer differ, by case
/// and job, with why. CI's `rust` job runs for every path but the ones it
/// names, while a component is its directory and the paths its tests read,
/// so a path no Rust reads reaches no Rust component. The evals go the other
/// way: their tests read the skill, which CI does not count.
const DIFFERENCES: &[(&str, &str, &str)] = &[
    ("markdown-under-crates", "rust", UNDESCRIBED_CRATE),
    ("rust-source", "rust", UNDESCRIBED_CRATE),
    ("nested-cargo-toml", "rust", UNDESCRIBED_CRATE),
    ("rust-and-desk", "rust", UNDESCRIBED_CRATE),
    ("workflow-policy", "rust", NO_RUST_READS_IT),
    ("script", "rust", NO_RUST_READS_IT),
    ("skill", "rust", NO_RUST_READS_IT),
    ("skill", "evals", EVALS_STAGE_THE_SKILL),
    ("skill-reference", "evals", EVALS_STAGE_THE_SKILL),
    ("t3-extension-release-script", "rust", NO_RUST_READS_IT),
    ("t3-extension-release-test", "rust", NO_RUST_READS_IT),
    ("github-workflow", "rust", CI_ITSELF),
    ("github-workflow", "extension", CI_ITSELF),
    ("github-workflow", "evals", CI_ITSELF),
    ("github-workflow", "ts", CI_ITSELF),
    ("ci-jobs-script", "rust", CI_ITSELF),
    ("ci-jobs-script", "extension", CI_ITSELF),
    ("ci-jobs-script", "evals", CI_ITSELF),
    ("ci-jobs-script", "ts", CI_ITSELF),
    ("other-workflow", "rust", CI_ITSELF),
];

const UNDESCRIBED_CRATE: &str =
    "ci-jobs.test.sh's crates/a has no descriptor; a crate added under crates/ brings its own";
const NO_RUST_READS_IT: &str = "no Rust code or test reads this path";
const EVALS_STAGE_THE_SKILL: &str =
    "the evals' harness tests stage the skill from this repository, and CI runs them only when evals/ changes";
const CI_ITSELF: &str =
    "CI runs every job when its own workflow or routing changes; that is CI's rule, not a component's";

/// This checkout's root.
fn this_repository() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../..")
}

/// The components this checkout holds, validated as `atelier check`
/// validates them.
fn components() -> Vec<Component> {
    let catalog = in_checkout(&this_repository())
        .expect("git lists the checkout")
        .unwrap_or_else(|problems| panic!("this checkout's descriptors are invalid: {problems:?}"));
    catalog.components().cloned().collect()
}

fn put(root: &Path, path: &str, text: &str) {
    let path = root.join(path);
    fs::create_dir_all(path.parent().unwrap()).unwrap();
    fs::write(path, text).unwrap();
}

/// A scratch repository with `components = true`, holding this checkout's
/// descriptors and the documents they name, and no root merge check.
fn dogfood() -> Scratch {
    let scratch = Scratch::new(&[(ID, "open")]);
    let root = scratch.root();
    append(&root, ".atelier/config.toml", "components = true\n");
    let here = this_repository();
    for component in components() {
        for path in [component.descriptor_path()]
            .into_iter()
            .chain(component.review_docs())
        {
            put(&root, &path, &fs::read_to_string(here.join(&path)).unwrap());
        }
    }
    on_base(&root, "Copy this repository's components");
    scratch
}

/// Each `expect` line of `scripts/ci-jobs.test.sh`: its case's name, the
/// jobs it expects to run, and the paths it changes.
fn ci_cases() -> Vec<(String, BTreeSet<String>, Vec<String>)> {
    let script = fs::read_to_string(this_repository().join("scripts/ci-jobs.test.sh")).unwrap();
    let cases = script.lines().filter_map(|line| {
        let words: Vec<&str> = line.strip_prefix("expect ")?.split_whitespace().collect();
        let jobs = (JOBS.iter().zip(&words[..JOBS.len()]))
            .filter(|(_, value)| **value == "true")
            .map(|((job, _), _)| job.to_string())
            .collect();
        let paths = (words[JOBS.len() + 1..].iter())
            .map(|path| path.to_string())
            .collect();
        Some((words[JOBS.len()].to_string(), jobs, paths))
    });
    cases.collect()
}

/// What `atelier affected main HEAD` says of a commit on a branch from
/// `main` that changes each of `paths`: the components it lists, the checks
/// it runs, and its last line.
fn affected(root: &Path, case: &str, paths: &[String]) -> (Vec<String>, Vec<String>, String) {
    git(root, &["checkout", "-q", "-B", case, "main"]);
    for path in paths {
        let file = root.join(path);
        let before = fs::read_to_string(&file).unwrap_or_default();
        // A comment line, so a changed .atelier/config.toml still parses.
        put(root, path, &(before + "# change\n"));
    }
    git(root, &["add", "-A"]);
    git(root, &["commit", "-qm", case]);
    let run = atelier(root, "t1", &["affected", "main", "HEAD"]);
    assert_eq!(run.code, 0, "{case}: {}{}", run.stdout, run.stderr);
    let line = |prefix: &str| -> Vec<String> {
        (run.stdout.lines())
            .filter_map(|line| line.strip_prefix(prefix))
            .map(str::to_string)
            .collect()
    };
    let [listed] = &line("Components: ")[..] else {
        panic!("{case}: one Components line in:\n{}", run.stdout);
    };
    let touched = match listed.as_str() {
        "none touched" => vec![],
        names => names.split(", ").map(str::to_string).collect(),
    };
    let total = run.stdout.lines().last().unwrap().to_string();
    (touched, line("Runs: "), total)
}

#[test]
fn this_repository_describes_its_seven_subsystems() {
    let found: Vec<(String, String)> = (components().iter())
        .map(|c| (c.name().to_string(), c.dir.clone()))
        .collect();
    let want = [
        (EVALS, "evals/agent-factory"),
        (CLI, "crates/atelier-cli"),
        (CORE, "crates/atelier-core"),
        (DESK_SERVER, "crates/atelier-desk"),
        (TS, "ts"),
        (DESK, "desk"),
        (EXTENSION, "t3-extension"),
    ];
    let want: Vec<(String, String)> = (want.iter())
        .map(|(name, dir)| (name.to_string(), dir.to_string()))
        .collect();
    assert_eq!(found, want);
}

#[test]
fn every_ci_jobs_case_touches_and_runs_what_its_components_say() {
    let scratch = dogfood();
    let root = scratch.root();
    let cases = ci_cases();
    let named: Vec<&str> = cases.iter().map(|(name, _, _)| name.as_str()).collect();
    let tabled: Vec<&str> = CASES.iter().map(|(name, _, _)| *name).collect();
    assert_eq!(
        named, tabled,
        "CASES must list scripts/ci-jobs.test.sh's cases in its order"
    );

    let mut wrong = Vec::new();
    for ((case, ci_jobs, paths), (_, want_touched, want_runs)) in cases.iter().zip(CASES) {
        let (touched, runs, total) = affected(&root, case, paths);
        if touched != *want_touched || runs != *want_runs {
            wrong.push(format!(
                "{case}: touched {touched:?} and ran {runs:?}, not {want_touched:?} and {want_runs:?}"
            ));
        }
        let skipped = ALL_CHECKS.len() - runs.len();
        let counts = format!(
            "Merge checks: {} run, {skipped} skipped, of {} configured",
            runs.len(),
            ALL_CHECKS.len()
        );
        if total != counts {
            wrong.push(format!("{case}: said {total:?}, not {counts:?}"));
        }
        for (job, tested) in JOBS {
            let ours = tested.iter().any(|name| {
                touched.iter().any(|t| t == name)
                    || runs.iter().any(|id| id.starts_with(&format!("{name}:")))
            });
            let ci = ci_jobs.contains(job);
            let listed = DIFFERENCES.iter().any(|(c, j, _)| c == case && *j == job);
            if (ours != ci) != listed {
                let how = if listed {
                    "no longer differs"
                } else {
                    "differs"
                };
                wrong.push(format!(
                    "{case}: the {job} job {how}: CI runs it {ci}, the components say {ours}"
                ));
            }
        }
    }
    assert!(wrong.is_empty(), "{}", wrong.join("\n"));
}

#[test]
fn a_file_moved_out_of_a_crate_still_touches_that_crate() {
    let scratch = dogfood();
    let root = scratch.root();
    put(
        &root,
        "crates/atelier-core/tests/fixtures/f.md",
        "fixture\n",
    );
    on_base(&root, "Add a fixture");
    git(&root, &["checkout", "-q", "-B", "move", "main"]);
    git(
        &root,
        &["mv", "crates/atelier-core/tests/fixtures/f.md", "docs/f.md"],
    );
    git(&root, &["commit", "-qm", "Move the fixture"]);
    let run = atelier(&root, "t1", &["affected", "main", "HEAD"]);
    assert_eq!(run.code, 0, "{}", run.stderr);
    assert!(
        (run.stdout)
            .contains("\nComponents: atelier-cli, atelier-core, atelier-desk, atelier-ts\n"),
        "{}",
        run.stdout
    );
    assert!(
        run.stdout.contains("\nRuns: atelier-core:fmt\n"),
        "{}",
        run.stdout
    );
}

/// The review brief t2 gets for the item after t1 changes `paths`.
fn brief(root: &Path, paths: &[&str]) -> String {
    assert_eq!(atelier(root, "t1", &["start", ID]).code, 0);
    for path in paths {
        put(root, path, "change\n");
    }
    git(root, &["add", "-A"]);
    git(root, &["commit", "-qm", "Change"]);
    finish_and_submit(root, "t1");
    let run = atelier(root, "t2", &["review", ID]);
    assert_eq!(run.code, 0, "{}", run.stderr);
    run.stdout
}

/// The names the brief's Component standards section lists, in order.
fn listed(brief: &str) -> Vec<String> {
    let Some(start) = brief.find("\nComponent standards:") else {
        return vec![];
    };
    let end = brief[start..].find("\nThe change, at commit").unwrap() + start;
    (brief[start..end].lines())
        .filter_map(|line| line.strip_prefix("- ")?.split(',').next())
        .map(str::to_string)
        .collect()
}

#[test]
fn the_brief_gives_each_touched_subsystems_own_guidance_and_documents() {
    let scratch = dogfood();
    let root = scratch.root();
    let brief = brief(
        &root,
        &[
            "desk/src/api/MissionPage.ts",
            "crates/atelier-core/src/repo.rs",
        ],
    );
    let names = [CLI, CORE, DESK_SERVER, TS, DESK, EXTENSION];
    assert_eq!(listed(&brief), names, "{brief}");
    let base = git(&root, &["rev-parse", "main"]);
    for component in components().iter().filter(|c| names.contains(&c.name())) {
        let entry = format!(
            "\n- {}, in {}/: production.\n",
            component.name(),
            component.dir
        );
        assert!(brief.contains(&entry), "{entry} in:\n{brief}");
        let review = component.descriptor.review.as_ref().unwrap();
        let guidance = format!("\n  Guidance: {}\n", review.guidance.as_ref().unwrap());
        assert!(brief.contains(&guidance), "{guidance} in:\n{brief}");
        assert!(
            !review.docs.is_empty(),
            "{} names no document",
            component.name()
        );
        for doc in component.review_docs() {
            let show = format!("\n    git show {base}:{doc}\n");
            assert!(brief.contains(&show), "{show} in:\n{brief}");
            let object = format!("{base}:{doc}");
            assert_eq!(
                git_output(&root, &["cat-file", "-e", &object])
                    .status
                    .code(),
                Some(0)
            );
        }
    }
}

#[test]
fn the_brief_calls_the_evals_experimental() {
    let scratch = dogfood();
    let root = scratch.root();
    let text = brief(
        &root,
        &["evals/agent-factory/scenarios/x/setup.sh", "README.md"],
    );
    assert_eq!(listed(&text), [EVALS], "{text}");
    let entry =
        "\n- agent-factory-evals, in evals/agent-factory/: experimental. Judge whether it works;";
    assert!(text.contains(entry), "{text}");
}

#[test]
fn the_brief_of_a_docs_change_names_no_component() {
    let scratch = dogfood();
    let root = scratch.root();
    let text = brief(&root, &["README.md", "docs/index.md"]);
    assert!(text.contains("\nThe change, at commit"), "{text}");
    assert!(!text.contains("Component standards"), "{text}");
}

#[test]
fn an_edit_to_any_descriptor_touches_the_cli_whose_test_reads_it() {
    let scratch = dogfood();
    let root = scratch.root();
    git(&root, &["checkout", "-q", "-B", "rename", "main"]);
    let path = root.join("desk/atelier-component.toml");
    let text = fs::read_to_string(&path).unwrap();
    fs::write(
        &path,
        text.replace("name = \"desk\"", "name = \"desk-app\""),
    )
    .unwrap();
    git(&root, &["commit", "-qam", "Rename desk"]);
    let run = atelier(&root, "t1", &["affected", "main", "HEAD"]);
    assert_eq!(run.code, 0, "{}", run.stderr);
    assert!(
        (run.stdout).contains("\nComponents: atelier-cli, desk, desk-app, t3-extension\n"),
        "{}",
        run.stdout
    );
}
