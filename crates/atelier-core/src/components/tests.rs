use super::*;
use crate::records::{parse_config, render_config};

fn files(paths: &[&str]) -> BTreeSet<String> {
    paths.iter().map(|path| path.to_string()).collect()
}

/// The scan of a tree of `paths`, whose descriptors hold `descriptors`.
fn scanned(paths: &[&str], descriptors: &[(&str, &str)]) -> Result<Catalog, Vec<Problem>> {
    let mut all = files(paths);
    all.extend(descriptors.iter().map(|(path, _)| path.to_string()));
    scan(&all, |path| {
        let text = descriptors.iter().find(|(p, _)| *p == path).unwrap().1;
        Ok(Ok(text.as_bytes().to_vec()))
    })
    .unwrap()
}

fn problems(paths: &[&str], descriptors: &[(&str, &str)]) -> Vec<String> {
    match scanned(paths, descriptors) {
        Ok(_) => panic!("the descriptors are valid"),
        Err(problems) => problems.iter().map(ToString::to_string).collect(),
    }
}

fn changed(paths: &[&str]) -> Vec<String> {
    paths.iter().map(|path| path.to_string()).collect()
}

fn names<'a>(components: impl IntoIterator<Item = &'a Component>) -> Vec<&'a str> {
    components.into_iter().map(Component::name).collect()
}

const FULL: &str = r#"schema_version = 3
name = "desk"
description = "The Desk web application"
lifecycle = "production"
watch = ["Cargo.lock", "!desk/src/api/**"]
setup = ["pnpm install --frozen-lockfile"]

[review]
guidance = "Internal tool UI; prioritize broken flows over hardening."
docs = ["REVIEW.md", "../docs/THREAT_MODEL.md"]

[[merge_check]]
name = "tests"
run = "pnpm test"
cwd = "."
paths = []

[[merge_check]]
run = "pnpm lint"
cwd = "src"
paths = ["desk/src/**", "!desk/src/generated/**"]
"#;

#[test]
fn a_full_descriptor_parses_and_resolves_its_paths_within_the_repository() {
    let catalog = scanned(
        &["desk/REVIEW.md", "docs/THREAT_MODEL.md"],
        &[("desk/atelier-component.toml", FULL)],
    )
    .unwrap();
    let desk = catalog.get("desk").unwrap();
    assert_eq!(desk.dir, "desk");
    assert_eq!(desk.descriptor.lifecycle, Some(Lifecycle::Production));
    assert_eq!(desk.descriptor.setup, ["pnpm install --frozen-lockfile"]);
    assert_eq!(
        desk.review_docs(),
        ["desk/REVIEW.md", "docs/THREAT_MODEL.md"]
    );
    let [tests, lint] = &desk.descriptor.merge_checks[..] else {
        panic!("two checks")
    };
    assert_eq!(desk.check_id(tests), "desk:tests");
    assert_eq!(desk.check_id(lint), "desk:pnpm lint");
    assert_eq!(desk.check_cwd(tests), "desk");
    assert_eq!(desk.check_cwd(lint), "desk/src");
}

#[test]
fn a_minimal_descriptor_needs_only_its_schema_version_and_name() {
    let catalog = scanned(
        &[],
        &[(
            "a/b/atelier-component.toml",
            "schema_version = 3\nname = \"b\"\n",
        )],
    )
    .unwrap();
    let b = catalog.get("b").unwrap();
    assert_eq!(b.dir, "a/b");
    assert_eq!(b.descriptor_path(), "a/b/atelier-component.toml");
    assert!(b.review_docs().is_empty() && b.descriptor.merge_checks.is_empty());
}

#[test]
fn a_descriptor_with_an_unknown_field_or_another_schema_version_does_not_parse() {
    for (text, said) in [
        (
            "schema_version = 3\nname = \"a\"\nowner = \"ada\"\n",
            "unknown field `owner`",
        ),
        (
            "schema_version = 2\nname = \"a\"\n",
            "schema version 2 is not 3",
        ),
        (
            "schema_version = 3\nname = \"a\"\nlifecycle = \"beta\"\n",
            "unknown variant `beta`",
        ),
        (
            "schema_version = 3\nname = \"a\"\n[review]\nrubric = \"x\"\n",
            "unknown field `rubric`",
        ),
        (
            "schema_version = 3\nname = \"a\"\n[[merge_check]]\nrun = \"x\"\ntimeout = 3\n",
            "unknown field `timeout`",
        ),
        ("schema_version = 3\n", "missing field `name`"),
    ] {
        let found = problems(&[], &[("a/atelier-component.toml", text)]);
        assert_eq!(found.len(), 1, "{found:?}");
        assert!(found[0].contains(said), "{text}: {found:?}");
    }
}

#[test]
fn a_descriptor_at_the_root_is_refused() {
    let found = problems(
        &[],
        &[(
            "atelier-component.toml",
            "schema_version = 3\nname = \"a\"\n",
        )],
    );
    assert_eq!(found.len(), 1);
    assert!(
        found[0].starts_with(
            "atelier-component.toml: a component's descriptor sits in the component's directory"
        ),
        "{found:?}"
    );
}

#[test]
fn each_field_is_validated_and_every_problem_is_reported() {
    let text = r#"schema_version = 3
name = "Desk UI"
watch = ["/abs", "src/[", "!"]
setup = ["  "]

[review]
docs = ["/etc/passwd", "../../outside.md", "MISSING.md"]

[[merge_check]]
name = "setup"
run = ""
cwd = "../.."

[[merge_check]]
name = "a:b"
run = "x"
paths = ["../x"]

[[merge_check]]
run = "same"

[[merge_check]]
run = "same"
"#;
    let found = problems(&[], &[("ui/atelier-component.toml", text)]);
    let expected = [
        "ui/atelier-component.toml: name: `Desk UI` is not a slug",
        "ui/atelier-component.toml: watch: `/abs` is not a glob from the repository's root",
        "ui/atelier-component.toml: setup: a setup command is empty",
        "ui/atelier-component.toml: review.docs: `/etc/passwd` starts with `/`: give it relative to the component's directory, ui",
        "ui/atelier-component.toml: review.docs: `../../outside.md` leaves the repository",
        "ui/atelier-component.toml: review.docs: `MISSING.md` names ui/MISSING.md, which is not a file in the tree",
        "ui/atelier-component.toml: merge_check 1: `run` is empty",
        "ui/atelier-component.toml: merge_check 1: name: `setup` names a component's setup commands",
        "ui/atelier-component.toml: merge_check 1: cwd: `../..` leaves the repository",
        "ui/atelier-component.toml: merge_check 2: name: `a:b` is not a slug",
        "ui/atelier-component.toml: merge_check 2: paths: `../x` is not a glob from the repository's root",
        "ui/atelier-component.toml: merge_check 4: `same` names another check too",
    ];
    assert_eq!(found.len(), expected.len(), "{found:#?}");
    for (found, expected) in found.iter().zip(expected) {
        assert!(found.starts_with(expected), "{found}\nis not\n{expected}");
    }
    // A glob that does not compile, and an empty one.
    let found = problems(
        &[],
        &[(
            "ui/atelier-component.toml",
            "schema_version = 3\nname = \"ui\"\nwatch = [\"src/[\"]\n",
        )],
    );
    assert!(found[0].contains("`src/[` is not a glob"), "{found:?}");
    let found = problems(
        &[],
        &[(
            "ui/atelier-component.toml",
            "schema_version = 3\nname = \"ui\"\nwatch = [\"!\"]\n",
        )],
    );
    assert!(
        found[0].contains("`!` is not a glob: it is empty"),
        "{found:?}"
    );
}

#[test]
fn two_components_of_one_name_are_both_refused() {
    let text = "schema_version = 3\nname = \"api\"\n";
    let found = problems(
        &[],
        &[
            ("server/api/atelier-component.toml", text),
            ("client/api/atelier-component.toml", text),
        ],
    );
    assert_eq!(
        found,
        [
            "client/api/atelier-component.toml: name: `api` names the components in client/api and server/api; each component's name is unique",
            "server/api/atelier-component.toml: name: `api` names the components in client/api and server/api; each component's name is unique",
        ]
    );
}

#[test]
fn a_descriptor_that_cannot_be_read_as_one_is_a_problem_of_its_own() {
    let all = files(&["a/atelier-component.toml", "b/atelier-component.toml"]);
    let found = scan(&all, |path| {
        Ok(match path {
            "a/atelier-component.toml" => Err("the descriptor is not a regular file".into()),
            _ => Ok(vec![0xff, 0xfe]),
        })
    })
    .unwrap()
    .unwrap_err();
    let found: Vec<String> = found.iter().map(ToString::to_string).collect();
    assert_eq!(
        found,
        [
            "a/atelier-component.toml: the descriptor is not a regular file",
            "b/atelier-component.toml: the file is not UTF-8",
        ]
    );
}

/// `desk` with a nested `desk/api`, and `rust` watching the lock file
/// and everything under `crates/` but its generated code.
fn nested() -> Catalog {
    scanned(
        &[],
        &[
            (
                "desk/atelier-component.toml",
                r#"schema_version = 3
name = "desk"
watch = ["Cargo.lock", "!desk/vendor/**"]

[[merge_check]]
name = "tests"
run = "pnpm test"

[[merge_check]]
name = "types"
run = "pnpm typecheck"
paths = ["desk/src/**/*.ts", "!desk/src/legacy/**"]
"#,
            ),
            (
                "desk/api/atelier-component.toml",
                "schema_version = 3\nname = \"desk-api\"\n[[merge_check]]\nrun = \"cargo test\"\n",
            ),
            (
                "crates/gen/atelier-component.toml",
                "schema_version = 3\nname = \"gen\"\nwatch = [\"!crates/gen/out/**\"]\n",
            ),
            (
                "tools/atelier-component.toml",
                "schema_version = 3\nname = \"tools\"\nwatch = [\"crates/*/build.rs\", \"**/*.sh\"]\n",
            ),
        ],
    )
    .unwrap()
}

#[test]
fn a_path_touches_each_component_whose_directory_or_watch_holds_it_less_its_exclusions() {
    let catalog = nested();
    assert_eq!(
        names(catalog.components()),
        ["desk", "desk-api", "gen", "tools"]
    );
    for (paths, touched) in [
        (&["desk/src/app.ts"][..], &["desk"][..]),
        // Nested: the inner path is in both.
        (&["desk/api/routes.rs"], &["desk", "desk-api"]),
        (&["Cargo.lock"], &["desk"]),
        // Excluded from desk, though inside its directory.
        (&["desk/vendor/lib.js"], &[]),
        // Its own exclusion leaves generated output out.
        (&["crates/gen/out/a.rs"], &[]),
        (&["crates/gen/src/lib.rs"], &["gen"]),
        // `*` stays in one segment; `**` crosses them.
        (&["crates/gen/build.rs"], &["gen", "tools"]),
        (&["crates/a/b/build.rs"], &[]),
        (&["scripts/ci/run.sh"], &["tools"]),
        // A sibling whose name starts with the directory's is outside it.
        (&["desk-old/x"], &[]),
        (&["README.md"], &[]),
        (&[], &[]),
    ] {
        assert_eq!(
            names(catalog.touched(&changed(paths))),
            touched,
            "{paths:?}"
        );
    }
}

/// The selected checks of `changed`, each as `<component>:<id>`.
fn selected(catalog: &Catalog, paths: &[&str]) -> Vec<String> {
    let mut ids = Vec::new();
    for (component, checks) in catalog.selected(&changed(paths)) {
        ids.extend(checks.into_iter().map(|check| component.check_id(check)));
    }
    ids
}

#[test]
fn a_check_with_paths_runs_only_when_a_changed_path_in_its_component_matches_them() {
    let catalog = nested();
    for (paths, checks) in [
        (&["desk/src/app.ts"][..], &["desk:tests", "desk:types"][..]),
        (&["desk/README.md"], &["desk:tests"]),
        (&["desk/src/legacy/old.ts"], &["desk:tests"]),
        (&["Cargo.lock"], &["desk:tests"]),
        (
            &["desk/api/routes.rs"],
            &["desk:tests", "desk-api:cargo test"],
        ),
        (&["README.md"], &[]),
    ] {
        assert_eq!(selected(&catalog, paths), checks, "{paths:?}");
    }
}

#[test]
fn a_change_to_the_config_or_a_descriptor_selects_every_check_it_governs() {
    let catalog = nested();
    assert_eq!(
        selected(&catalog, &[".atelier/config.toml"]),
        ["desk:tests", "desk:types", "desk-api:cargo test"]
    );
    assert_eq!(
        selected(&catalog, &["desk/atelier-component.toml"]),
        ["desk:tests", "desk:types"]
    );
    // A descriptor touches its component even where `watch` excludes it.
    let catalog = scanned(
        &[],
        &[(
            "x/atelier-component.toml",
            "schema_version = 3\nname = \"x\"\nwatch = [\"!x/**\"]\n[[merge_check]]\nrun = \"t\"\npaths = [\"x/src/**\"]\n",
        )],
    )
    .unwrap();
    let own = changed(&["x/atelier-component.toml"]);
    assert_eq!(names(catalog.touched(&own)), ["x"]);
    assert_eq!(selected(&catalog, &["x/atelier-component.toml"]), ["x:t"]);
    assert!(selected(&catalog, &["x/src/a"]).is_empty());
}

fn config(checks: &str) -> Config {
    let text = format!("schema_version = 3\nslug = \"demo\"\nbase_branch = \"main\"\n{checks}");
    parse_config(Path::new(CONFIG), &text).unwrap()
}

#[test]
fn a_root_check_with_paths_runs_only_when_they_match_or_the_config_changes() {
    let config = config(
        "[[merge_check]]\nrun = \"always\"\n\n[[merge_check]]\nname = \"rust\"\nrun = \"cargo test\"\ncwd = \"crates\"\npaths = [\"crates/**\", \"Cargo.*\", \"!crates/**/*.md\"]\n",
    );
    let ids = |paths: &[&str]| -> Vec<String> {
        selected_root_checks(&config, &changed(paths))
            .unwrap()
            .into_iter()
            .map(|check| check.id().to_string())
            .collect()
    };
    assert_eq!(ids(&["desk/a.ts"]), ["always"]);
    assert_eq!(ids(&["crates/a/src/lib.rs"]), ["always", "rust"]);
    assert_eq!(ids(&["Cargo.lock"]), ["always", "rust"]);
    assert_eq!(ids(&["crates/a/README.md"]), ["always"]);
    assert_eq!(ids(&[".atelier/config.toml"]), ["always", "rust"]);
    assert_eq!(root_check_cwd(&config.merge_checks[0]), "");
    assert_eq!(root_check_cwd(&config.merge_checks[1]), "crates");
}

#[test]
fn a_config_with_invalid_root_check_fields_does_not_read() {
    for (checks, said) in [
        ("[[merge_check]]\nname = \"Rust Tests\"\nrun = \"x\"\n", "merge_check 1: name: `Rust Tests` is not a slug"),
        ("[[merge_check]]\nrun = \"x\"\ncwd = \"/srv\"\n", "merge_check 1: cwd: `/srv` starts with `/`"),
        ("[[merge_check]]\nrun = \"x\"\ncwd = \"a/../..\"\n", "merge_check 1: cwd: `a/../..` leaves the repository"),
        ("[[merge_check]]\nrun = \"x\"\npaths = [\"a/[\"]\n", "merge_check 1: paths: `a/[` is not a glob"),
        ("[[merge_check]]\nrun = \" \"\n", "merge_check 1: `run` is empty"),
        (
            "[[merge_check]]\nname = \"t\"\nrun = \"x\"\n\n[[merge_check]]\nname = \"t\"\nrun = \"y\"\n",
            "merge_check 2: `t` names another check too",
        ),
        (
            "[[merge_check]]\nrun = \"t\"\n\n[[merge_check]]\nname = \"t\"\nrun = \"y\"\n",
            "merge_check 2: `t` names another check too",
        ),
        ("[[merge_check]]\nrun = \"x\"\ntimeout = 1\n", "unknown field `timeout`"),
        ("components = \"yes\"\n", "invalid type"),
    ] {
        let text = format!("schema_version = 3\nslug = \"demo\"\nbase_branch = \"main\"\n{checks}");
        let problem = parse_config(Path::new(CONFIG), &text).unwrap_err().to_string();
        assert!(problem.contains(said), "{checks}: {problem}");
    }
    // A root check may be named `setup`, and two unnamed checks may run
    // the same command, as configs written before names may.
    config("[[merge_check]]\nname = \"setup\"\nrun = \"x\"\n");
    config("[[merge_check]]\nrun = \"x\"\n\n[[merge_check]]\nrun = \"x\"\n");
}

#[test]
fn a_config_without_the_new_fields_renders_as_it_always_has() {
    // `render_config` before this change wrote these bytes for this config.
    let text = "schema_version = 3\nslug = \"demo\"\nbase_branch = \"main\"\n\n[[merge_check]]\nrun = \"cargo fmt -- --check\"\n\n[forge]\nprovider = \"github\"\nremote = \"origin\"\nci_workflow = \"ci.yml\"\n";
    let config = parse_config(Path::new(CONFIG), text).unwrap();
    assert!(!config.components);
    assert_eq!(
        config.merge_checks[0],
        MergeCheck {
            name: None,
            run: "cargo fmt -- --check".into(),
            cwd: None,
            paths: Vec::new(),
        }
    );
    assert_eq!(render_config(&config), text);
    // Set, each new field is written, and reads back.
    let text = "schema_version = 3\nslug = \"demo\"\nbase_branch = \"main\"\ncomponents = true\n\n[[merge_check]]\nname = \"rust\"\nrun = \"cargo test\"\ncwd = \"crates\"\npaths = [\"crates/**\"]\n";
    let config = parse_config(Path::new(CONFIG), text).unwrap();
    assert!(config.components);
    assert_eq!(render_config(&config), text);
}

#[test]
fn resolve_keeps_a_path_inside_the_repository() {
    assert_eq!(resolve("a/b", ".").unwrap(), "a/b");
    assert_eq!(resolve("a/b", "./c//d/").unwrap(), "a/b/c/d");
    assert_eq!(resolve("a/b", "../../x").unwrap(), "x");
    assert_eq!(resolve("a/b", "../..").unwrap(), "");
    assert_eq!(resolve("", ".").unwrap(), "");
    assert!(resolve("a/b", "../../../x").is_err());
    assert!(resolve("", "..").is_err());
    assert!(resolve("a", "/a").is_err());
    assert!(resolve("a", "").is_err());
}

#[test]
fn a_catalog_round_trips_through_json_as_the_cache_holds_it() {
    let catalog = nested();
    let components: Vec<Component> = catalog.components().cloned().collect();
    let json = serde_json::to_string(&components).unwrap();
    let back: Vec<Component> = serde_json::from_str(&json).unwrap();
    assert_eq!(back, components);
}

#[test]
fn a_glob_git_could_never_report_a_path_for_is_refused_with_what_to_write() {
    let refused = |pattern: &str| Globs::new(&[pattern.to_string()]).err().unwrap();
    assert_eq!(
        refused("./desk/"),
        "`./desk/` never matches: Git names a changed file from the repository's root, with no leading `./` and no trailing `/`; write `desk/**`"
    );
    assert!(refused("desk/").ends_with("write `desk/**`"));
    assert!(refused("./desk/*.rs").ends_with("write `desk/*.rs`"));
    assert!(refused("!./desk/gen/").ends_with("write `!desk/gen/**`"));
    // A leading `/` keeps its own refusal.
    assert!(refused("/desk/**").contains("drop the leading `/`"));
    assert!(Globs::new(&["desk/**".into(), "!desk/gen/**".into()]).is_ok());
    // In a descriptor, it is a problem of the field.
    let found = problems(
        &[],
        &[(
            "desk/atelier-component.toml",
            "schema_version = 3\nname = \"desk\"\nwatch = [\"./api/\"]\n",
        )],
    );
    assert!(
        found[0].starts_with("desk/atelier-component.toml: watch: `./api/` never matches"),
        "{found:?}"
    );
}

#[test]
fn a_descriptor_under_the_records_directory_is_refused() {
    assert_eq!(
        problems(
            &[],
            &[(
                ".atelier/items/x/atelier-component.toml",
                "schema_version = 3\nname = \"x\"\n"
            )]
        ),
        [".atelier/items/x/atelier-component.toml: a component's descriptor cannot sit under .atelier/: that directory holds the records and config.toml, and no component"]
    );
}
