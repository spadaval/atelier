---
schema: atelier.item
schema_version: 3
id: atelier-wee0
title: Port component-scoped merge checks to the new CLI as the Rust tool behaves now
status: in_review
mission: atelier-lbf7
labels: []
priority: medium
blocked_by: []
implementers:
- thread:delegated-task:command%3Amcp%3Afaa09e0b-8b0c-4c35-ab54-e99df657654c%3Adelegate-task%3A368e8b1c-5611-48de-ac75-9112871ac072
ready: null
trivial: null
caused_by: null
created_at: 2026-12-12T09:51:58.437152039Z
---

## Goal

A repository with `components = true` gets the same diff-scoped merge checks from the new CLI as from the Rust tool, so the Rust workspace can be removed without losing them.

## Done when

- [x] `ts/packages/delivery` reads `atelier-component.toml` descriptors, selects components by the merged diff and their `watch` globs, validates the merged tree's descriptors on every merge, and runs each selected component's setup and checks, as the Rust tool does now. The Rust tests in `crates/atelier-core/src/components` are ported and pass.
- [x] Descriptors and the setting come from the base resolved by core, so a branch cannot drop or relax a check that judges it by editing a descriptor. A component the branch moves, renames or deletes behaves as it does today and is reported; atelier-w3cd is not decided here.
- [x] Each refusal has a control that fails when its guard is removed. `ts/README.md` records the behaviour and each intended difference from the Rust tool.

## Scope

`ts/packages/delivery`'s check selection and its tests. This repository keeps `components` off (atelier-oz72 is a human's). Split out of atelier-szn3.

## Report

A repository with `components = true` now gets the Rust tool's diff-scoped component checks from `atelier-next merge`. The merge also validates the merged tree's descriptors on every merge, as Rust does, so two branches that each add a component of one name can no longer both land through the new CLI.

### What changed

- `ts/packages/delivery/src/globs.ts` ports globset 0.4.22's parser and expressions with `literal_separator(true)`, as `paths.rs` builds them. Matching is over UTF-8 bytes, as globset's is, so `?` is one byte. It also ports `resolve`. Root checks now use these globs too; before, they used `Bun.Glob`, which accepted `src/[` and matched differently.
- `ts/packages/delivery/src/toml.ts` reads how the top-level `schema_version` is spelled from the document's tokens, since Bun's TOML reader gives `3.0` and `3` as one number (1-hxre.1, 2-z3js.1).
- `ts/packages/delivery/src/components.ts` ports `mod.rs` and `select.rs`:
  - descriptor parsing and every validation rule (`scan`, `checkProblems`);
  - `catalogAt` for a commit or a tree: a symbolic link or a non-UTF-8 path is a problem, never skipped;
  - `Catalog.touched` and `Catalog.selected`;
  - `merging`, where the base keeps a component it holds by name and directory, and the merged tree supplies an added, moved or renamed one;
  - identity clashes;
  - `select`, which returns a `Selection` or `Invalid`. Git failing is an error, never an empty selection.
- `checks.ts`:
  - `parsePolicy` reads `components` and the root checks from the base tip's configuration, with Rust's root-check rules;
  - `runSelection` runs, on one checkout, the root checks and then, for each component by name, its setup once in its directory and then its checks. A failed setup marks the component's checks `notRun`.
- `merge.ts`:
  - The configuration is read at `s.view.baseTip`, core's resolved base, as before.
  - `select` runs for every kind of branch. Invalid merged descriptors refuse for the implementer, and invalid base descriptors for the human. The reason is `invalid input`, which no override passes.
  - Only an item's branch runs checks.
  - `passChecks` reads the reason against every identity of the merge.
  - The message lists checks that did not run and components that are gone. `Merged` gains `gone`, and `CheckOutcome` gains `setup` and `notRun`.
- `ts/packages/core/src/git.ts`: its strict path decoder keeps a leading U+FEFF, which in a file name is part of the name (1-hxre.2). `changedPaths` adds `--ignore-submodules=none`, as Rust's `diff_paths` does. A `.gitmodules` `ignore = all` or a local `diff.ignoreSubmodules` could otherwise hide a submodule pointer from selection, and from `branchChanges`' code rule.
- `ts/README.md`: a "Component checks" section with the behaviour and the differences listed below.
- Filed atelier-2k5x, blocked by this item, for the parts not ported here: descriptor validation in `check` and the pre-commit hook, and the forecast in `status` and `affected`.

### Trust: what comes from the base

The `components` setting, the root checks and the descriptors of components the merged tree keeps come from the base tip that core resolves. The branch's copies are never used for them.
- "a branch cannot loosen an existing component's checks": a branch that rewrites `ui:tests` from `false` to `true` is still refused by the base's `false`.
- "a branch that turns components off in its configuration is still judged by the base's components".
- An unreadable descriptor refuses. Tests cover base descriptors that do not validate, which refuse for the human; merged ones, which refuse for the implementer; a symbolic link; and a non-UTF-8 path.

Where Rust reads the merged tree's descriptors, this port does the same, unchanged: for a component the branch adds, moves while keeping its name (it runs from its new directory), or renames in place (it runs under its new name). A base component that no component of the merged tree has the name of, deleted or renamed, runs none of its checks. `Merged.gone`, `said` and the merge commit name it. Tests: "a component moved keeping its name runs from its new place, and a deleted one is said not to run" and "a component renamed in place is said to leave". This item does not decide atelier-w3cd.

### Evidence

Run in `ts/` after merging master again for round 2: `bun run typecheck` passes, and `bun test` gives 376 pass, 3 skip, 0 fail (round 3). Two of the skips are the new Rust parity tests, which need `ATELIER_BASELINE`; the installed atelier here is 0.10.0, which has no `affected`. `atelier check` exits 0.

1. Ported Rust tests.
   - `test/components.test.ts` holds every test in `components/tests.rs` except the cache's JSON round trip, since no cache is ported. It also holds every test in `atelier-core/tests/selection.rs`, using `changedPaths` and `select` where Rust has `forecast`; forecasting is atelier-2k5x's.
   - It pins globset's matching (35 glob and path cases) and its refusals (11 patterns), worked out from globset 0.4.22's source in the local Cargo registry.
   - Where CI sets `ATELIER_BASELINE`, "parity with the Rust tool" compares `select` with `atelier affected <base> <head>`. It covers 22 globs over 22 paths, and seven changes: a descriptor edit, a move, a deletion, a rename in place, a config change, an added component with setup, and a root-check path. This is the cross-check on my reading of globset, and CI is its first run.
   - `test/scoped-checks.test.ts` ports `scoped_checks.rs` through `merge`, in 17 tests:
     - name order, setup once in its directory, and outcomes reported apart;
     - the config and descriptor rules;
     - components off;
     - nothing selected;
     - loosening refused, and an added component's checks running;
     - move, delete and rename;
     - two components with one name;
     - base descriptors that do not validate, records branches included;
     - a branch that turns components off;
     - a descriptor as code on a records branch;
     - identity clashes refused before any check runs;
     - a failed setup, with naming;
     - a reason naming `echo ui:tests` not passing `ui:tests`;
     - a missing or linked-out `cwd`;
     - a submodule pointer that `.gitmodules` and `diff.ignoreSubmodules` hide.
2. Negative controls. A script removed each of 39 guards in turn (33 in round 1, the two round-1 findings' fixes, and four rules of the TOML token reader for 2-z3js.1: escaped keys, multi-line strings, arrays and the first table) and ran both new test files, and each removal failed at least one test. The guards:
   - validating the merged tree on every merge, both in `select` and in `merge`;
   - invalid base descriptors;
   - reading the base descriptors and the `components` setting at the base tip, and honouring the setting;
   - the base's copy winning for a kept component;
   - identity clashes, and duplicate identities;
   - not reporting a moved component as gone, and reporting a gone one;
   - the config and descriptor rules, `paths` narrowing, and `watch` exclusions;
   - non-regular descriptors and non-UTF-8 descriptor paths;
   - descriptors under `.atelier/` or at the root;
   - a component check named `setup`, shared names, unknown fields, the schema version, and missing review docs;
   - setup running first, a failed setup stopping its checks, and not-run checks not counted as failures;
   - reading the reason against every identity;
   - `--ignore-submodules=none`;
   - refusing a floating-point `schema_version` (1-hxre.1) and keeping a leading U+FEFF in path names (1-hxre.2);
   - and four glob rules: an unclosed class, `*` staying within a segment, byte-wise matching, and `./` or a trailing `/`.

   One guard has no control: the shared-name refusal inside `merging`. It cannot be reached when the merged tree validates, in Rust as well as here, and it is kept as Rust keeps it.

### Intended differences from the Rust tool

These are also in `ts/README.md`:

- There is no descriptor cache. Rust's `atelier-components-cache.json` is neither read nor written here.
- A descriptor's problem names its field, not a TOML line, and type errors are worded more plainly. The unknown field, missing field, unknown variant and schema version messages match Rust's.
- A changed path that is not UTF-8 is matched as its escaped name (`\xNN`), where Rust matches U+FFFD. The component's directory matches either way.
- Every selected check runs before the refusal, which lists each failure. Rust stops at the first failure the reason does not name. That behaviour predates this item.

### Limitations

- Not ported: `check` and pre-commit validation, the `status` and `affected` forecast (both atelier-2k5x), the review brief's component standards, the post-approval notice, and `show` and `log --component`. These are not merge checks.
- I checked the glob port against globset's source by hand. The parity test against the Rust binary runs only in CI. If it finds a difference, I will fix it before merging.
- This repository keeps `components` off (atelier-oz72). The new code runs here only as validation of the merged tree's descriptors, which all pass.
- The change is about 1,000 lines of source and README plus 950 lines of tests. I kept it as one slice, since selection, running and the merge wiring are reviewed together. The non-merge readers went to atelier-2k5x.

### Responses

- 1-hxre.1: fixed in 44b722fec25e92f1d90ef07240c1f5b08deaf59b
- 1-hxre.2: fixed in 44b722fec25e92f1d90ef07240c1f5b08deaf59b
- 2-z3js.1: fixed in 9e46afe9e9005d5c7900f98ab63776de93a2bdd3
