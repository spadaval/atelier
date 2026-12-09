---
schema: atelier.item
schema_version: 3
id: atelier-wtdg
title: Scope merge checks by git diff for components and root config, with truthful ran/skipped reporting
status: approved
mission: atelier-8sic
labels: []
priority: high
blocked_by:
- atelier-g0o7
implementers:
- thread:delegated-task:command%3Amcp%3Acd8001c6-b152-4627-b4b9-2b0887d0990d%3Adelegate-task%3A5fb71103-5387-4208-864c-d34fb28d0f33
ready: null
trivial: null
caused_by: null
created_at: 2026-12-08T22:11:25.442131139Z
---

## Goal

Use the component model from `atelier-g0o7` to replace the temporary fail-closed guard with real diff-scoped merge checks in `atelier merge` and `atelier status`, validating the merged component catalog, supporting component `setup` and `cwd`, skipping `MergedCheckout` creation when zero checks apply, ensuring unambiguous `ATELIER_SKIP` check identities, and reporting passed, skipped, and failed checks truthfully.

## Done when

- [x] Root `[[merge_check]]` extensions (`name`, `cwd`, `paths`) and component loading/execution (`components = true`) activate independently: a repository with a named or path-scoped root check, present `atelier-component.toml` files, and `components = false` runs only its root checks and never activates component setup or checks.
- [x] `atelier merge` validates the merged tree's combined component catalog (even when zero configured checks apply), refusing concurrent branches that independently add duplicate component `name`s under different directories.
- [x] When `components = true` at `base_tip`, `atelier merge` loads descriptors from `base_tip` (skipping a base-tip component removed/moved on the branch whose descriptor no longer exists at that path in the merged tree) plus newly added/moved descriptors from the merged tree, computes changed paths via `git diff --no-renames --name-only <base_tip> <merged_commit>`, and fails closed if diff computation fails.
- [x] Editing `.atelier/config.toml` triggers all checks; editing a component's `atelier-component.toml` triggers that component's checks and counts as code (never record-only); deletions and moves match both old and new paths.
- [x] When zero checks are selected, `merge` skips creating `MergedCheckout` completely and reports how many checks were skipped; when checks are selected, `merge` runs root checks in config order and affected components in sorted name order, running each component's `setup` commands once in its directory before its selected `merge_check`s.
- [x] Failures and `ATELIER_SKIP` use unambiguous check identities (root: slug `name` or `run`; component: `<component>:<name>` or `<component>:<run>`, and `<component>:setup` for setup failures), and `Skip::pass_naming` guarantees a reason naming one check (including root/component prefix overlaps such as `desk` vs `desk:tests`, or reserved `setup`) can never pass another check, while preserving existing unscoped root `ATELIER_SKIP="<run>: <reason>"`.
- [x] `atelier status` (on an approved item, forecasting via virtual `merge-tree` against `base_tip` with `merge-base..HEAD` fallback so it agrees with `merge` on a diverged branch), `atelier merge` stdout, and the merge commit message distinguish ran/passed checks from skipped (unaffected) checks and failed-but-skipped (`ATELIER_SKIP`) checks—never listing a skipped check as passed.
- [x] Deterministic integration tests cover independent root vs. component activation, merged-tree duplicate-name refusal, moved/deleted components, `setup`/`cwd`, skipped-checkout, fail-closed diff, base-tip tamper-resistance, `status` parity on diverged branches, and unambiguous `ATELIER_SKIP` prefix-overlap cases; `cargo fmt -- --check`, `cargo clippy --all-targets -- -D warnings`, `cargo nextest run --workspace`, `target/debug/atelier check`, and `./evals/agent-factory/test.sh target/debug/atelier` pass.

## Scope

In: `crates/atelier-core/` (check selection helpers, `skip.rs` unambiguous matching), `crates/atelier-cli/src/merge.rs`, `crates/atelier-cli/src/output.rs`, `crates/atelier-cli/src/commands.rs` (`status` gates), and integration tests.
Out: Review brief injection (`atelier-s74c`), `atelier affected`/`show`/`log` (`atelier-nxxq`), build/compile artifact caching (no-go), and dogfooding/docs (`atelier-8zsg`).

## Report

### Readings for the lead to rule on

The lead accepted all six as implemented after round 1. Rounds 2 and 3 refined readings 3, 4, 5 and 6, as the lines below say.

1. **The merged tree's descriptors are validated on every merge, `components = false` included.** Architecture section 3 lists "merged-tree check in `merge`" in the validation contract beside `atelier check`, which validates descriptors whether or not the flag is set. Without it, two branches could each land a component named `ui` and leave `atelier check` failing on `master`. A repository with no descriptors sees no difference.
2. **A named root check is passed by its `name` alone.** The identity is `name`, else `run` (section 4), so `ATELIER_SKIP='rust: …'` passes `name = "rust"` and its `run` does not. Unnamed checks pass by `run`, as before.
3. **`ATELIER_SKIP` now needs a space or the end after the colon.** So `desk:tests: flaky` cannot pass a root check `desk`. The one old form this refuses is `ATELIER_SKIP='true:flaky'` with no space; every reason `atelier` prints has the space. Round 3 replaced how a reason names checks with the lead's left-to-right rule (see Round 3).
4. **A setup failure that a skip passes stops its component's checks, and they are reported as not run.** A skip need not name them, since they did not fail. Since round 2, stdout and the merge commit both list them in a section of their own, never as passed or failed.
5. **A component the branch moves is not reported as gone.** It runs from its new directory, with the merged tree's descriptor. Only a base-tip component whose name is nowhere in the merged catalog is reported as not run. Since round 3, a component renamed in place is a new component too (see Round 3).
6. **An unnamed root check whose `run` equals a component check's or setup's identity is refused** (for example `run = "ui:tests"` beside component `ui`'s check `tests`, or `run = "desk:setup"` beside a component `desk` with setup), since `ATELIER_SKIP` could not tell them apart. This is the one cross-file identity rule `check` cannot see. It is enforced in selection, before any check runs, so both `merge` and `status` report it.

### What changed

- `atelier_core::components::select` (new `components/select.rs`) is the one place that answers "what runs for this base and this merged tree": the changed paths (`git diff --no-renames --name-only <base_tip> <merged>`), the merged tree's catalog validated, the root checks selected in config order, and, with `components = true` at the base tip, the components selected by name with their setup, every unselected check's identity, and the components the branch removed. `components::forecast` gives the same answer for a branch head: a virtual `merge-tree` against the base tip, or `merge-base..HEAD` with the head's descriptors when that conflicts. A diff that fails is an `Err`, never an empty selection.
- `Catalog::merging(base, merged)` builds the catalog a merge runs from: the base tip's descriptor for each component the merged tree still holds by its name in its directory (so a branch cannot loosen an existing component's checks), and the merged tree's for each new, moved or renamed one. It refuses two of one name.
- `components::at_tree` reads a tree that no commit holds yet, through the same cache and validation as `at_commit`; `CommitReader` now reads a tree where a commit is named. `git::diff_paths` lists a diff as bytes and decodes lossily, so a non-UTF-8 path still selects its component's directory.
- `merge` selects before it writes the merge commit. It refuses invalid descriptors (base or merged tree) and a diff it cannot read. It checks the merged tree out only when at least one check is selected, runs root checks in their `cwd` in config order, then for each component (by name) its `setup` once in its directory, then its selected checks in their `cwd`. A `cwd` missing from the merged tree fails that check by name.
- Check identities are root `name` or `run`, `<component>:<name|run>`, and `<component>:setup`. Failures, `ATELIER_SKIP` and the trailers use them. Since round 2 they are compared in their one-line form, and what a reason names is resolved once per merge against all of them (`Skip::naming`), by the rule in Round 3.
- `unrunnable_policy` and its output (`policy_unrunnable`, `rule_policy_unrunnable`) are deleted, with their two tests in `crates/atelier-cli/tests/merge.rs`.
- `status` on an approved item forecasts with `components::forecast` in place of listing every root check.

### What `merge` and `status` print

With a policy 0.10.0 could hold (`components` unset and no root check with `name`, `cwd` or `paths`), `merge` and `status` print exactly what they printed before (`Ran 2 merge checks from main's config.toml on the merged tree; each passed.` and the `status` list of commands). Otherwise, from `crates/atelier-cli/tests/scoped_checks.rs`:

`merge`, checks ran and some were skipped:

```
Ran 3 merge checks on the merged tree; each passed: `root`, `api:tests`, `web:tests`.
Skipped 1 merge check, since no file it watches changed: `web:lint`.
```

`merge`, nothing selected (no checkout is made):

```
0 merge checks ran (2 skipped: no matching files changed): `rust`, `desk:tests`.
```

`merge`, a removed component:

```
Component `gone`'s 1 merge check did not run: the merged tree no longer holds component `gone` at gone/atelier-component.toml.
```

`merge`, mixed outcomes with a waived setup failure (round 2; from `merge_reports_every_outcome_apart_in_its_output_and_its_commit`), with `ATELIER_SKIP='failed: expected flaky; api:setup: registry down'`. Root checks `passed` and `failed` ran; component `api`'s setup failed, so `api:tests` did not run; `desk:tests` passed; and `web:tests` was unaffected. stdout:

```
Skipped with ATELIER_SKIP: The merge check `failed` failed (exit 1), and the merge went ahead: failed: expected flaky; api:setup: registry down
Skipped with ATELIER_SKIP: The merge check `api:setup` failed (exit 4), and the merge went ahead: failed: expected flaky; api:setup: registry down
Ran 3 merge checks on the merged tree; 2 passed: `passed`, `desk:tests`.
Skipped 1 merge check, since no file it watches changed: `web:tests`.
Merged demo-ab12 into main with merge commit <sha>; it is done.
…
The merge went ahead past failed merge checks, as ATELIER_SKIP's reason asked: `failed` failed (exit 1), and `api:setup` failed (exit 4), and `api:tests` did not run, since `api:setup` failed.
```

The merge commit message, from the same list of outcomes:

```
These merge checks passed on this tree:
- passed
- desk:tests
These merge checks failed on this tree, and ATELIER_SKIP passed them (see Atelier-Skip):
- failed (exit 1)
- api:setup (exit 4)
These merge checks did not run, since their component's setup failed:
- api:tests (api:setup failed)
These merge checks did not run, since no file they watch changed:
- web:tests
```

A component the branch removed adds a last section:

```
These components left the merged tree, so their merge checks did not run:
- gone (gone/atelier-component.toml)
```

A failing check names its identity and, where that differs, its command: "the merge check `web:tests` (`echo strict; exit 3`) failed (exit 3) on …", with `ATELIER_SKIP='web:tests: <why it may fail>'` as the way past. A directory that cannot be used fails the same way: "failed (its directory web/missing is not in the merged tree)" or "failed (its directory web/out leaves the merged tree through a symbolic link)".

`status` on an approved item:

```
`atelier merge` runs these merge checks on the tree merging makes:
  ui:tests
It skips 1 merge check, since the branch changes no file it watches: `api:tests`.
```

and, with nothing selected, on a conflicting branch:

```
`atelier merge` runs none of the 2 merge checks configured, since the branch changes no file they watch: `api:tests`, `ui:tests`.
The branch does not merge cleanly into main, so this forecast is from its changes since it forked.
```

It also prints "`atelier merge` refuses as things stand: …" with the descriptor problems, or "`atelier merge` cannot tell yet which merge checks it runs, and refuses until it can: <error>".

### Wording changed on purpose

- The last line of a merge past two or more failed checks read "past a failed merge checks"; it now reads "past failed merge checks". No existing test covered the plural.
- `status`'s check list prints each check's identity. For an unnamed root check that is its `run`, so existing output is unchanged.

No existing test needed changing; only the two guard tests were deleted. `atelier-s74c`'s tests in `components.rs` are covered in Round 3.

### For the later items

`atelier-nxxq` (`affected`) should call `atelier_core::components::forecast(root, reader, config, base_tip, head)` for the default mode and `select(root, reader, config, base, head)` for an explicit `<base> <head>`. Both return a `Selection`:

- `root`: the selected root checks.
- `components`: each selected component with its `setup` and checks, each check an `id`, `run` and `cwd`.
- `skipped`: identities.
- `gone`: removed components.
- `changed`: the changed paths.
- `identities`: every check and setup identity of the merge, one-line, which a skip reason is read against.
- `extended`: whether the base's policy goes past 0.10.0's, which chooses the wording.
- `selected()` and `configured()`.

`Selection.components` holds only components with a selected check. A component footprint (`show`, `log`, `affected`'s touched list) needs `Catalog::touched` as well (the round-1 reviewer's note).

Invalid descriptors return `Invalid::Merged` or `Invalid::Base`, and any Git failure returns an `Err`. For an explicit `<base> <head>`, architecture.md diffs `<base>..<head>` directly; `select(…, base, head)` does exactly that, reading new descriptors from `head`.

### Round 2

Findings from review `1-u5vq`:

- **1-u5vq.1, submodules:** `git::diff_paths` (selection), `git::changed` and `git::changed_from_base` (the records-only classifier, CI reuse, and the plan checks) pass `--ignore-submodules=none`. Tests: a branch hides its pointer change with `.gitmodules` `ignore = all`, and local `diff.ignoreSubmodules=all` does the same. In both, `status` forecasts `vendor` and `merge` refuses on it. A records branch that changes a hidden pointer is refused as code.
- **1-u5vq.2, one reason naming two checks:** implemented as the lead ruled. `Selection.identities` is the merge's whole set: every root, component and setup identity in the effective catalog, in one-line form. `Skip::naming(identities)` resolves once, before checks run, what the reason names. Since round 3 it reads the reason once, left to right, naming the longest identity at each boundary that is followed by `:` and a space or the end (see Round 3). Each failure asks `Skip::pass_named`. `pass_naming` stays as the one-identity form, so `library.rs`'s cases pass unchanged. Validation compares identities in one-line form, keeping only the ruled exception: two unnamed root checks whose `run` is byte-identical. Merge-level tests: root `false` against `desk:printf x; false`; `desk:echo tail:nope; false` against component `tail`'s `nope; false`; a passing `true desk` and a failing `desk`; and two commands that differ only in whitespace, refused. These tests pass unchanged under the round-3 rule.
- **1-u5vq.3, setup identities:** `<component>:setup` is in the identity set for every component with `setup`. An unnamed component check with `run = "setup"` is refused like `name = "setup"`. A root check whose identity equals any component identity, setup included, is refused in selection before any check runs. Setup failure still stops its component's checks.
- **1-u5vq.4, passed checks hidden:** `checks_ran` takes the outcomes. stdout lists the checks that passed beside the ones a skip passed: "Ran 3 merge checks on the merged tree; 2 passed: …", or "none passed". The legacy output is byte-for-byte unchanged, and its tests in `merge.rs` pass unchanged.

Lead direction from the second opinion (no `respond` lines):

5. **One list of outcomes for stdout and the commit message.** `CheckOutcome { id, setup, result: Ran::Passed | Failed(how) | NotRun(setup) }` is what `checked_merge` returns, and `checks_ran`, `merged_past` and `merge_message` all render it. A check stopped by its setup is listed under "did not run, since their component's setup failed", not under failed.
6. **Descriptor under `.atelier/`:** validation refuses it ("a component's descriptor cannot sit under .atelier/: that directory holds the records and config.toml, and no component"). This applies at a commit, in the checkout and in the index. Tested by `atelier check`, by a records branch's merged-tree validation, and as a unit test.
7. **Symlinked `cwd`:** `run_named` canonicalizes the checkout and the check's directory, and runs only where the directory resolves inside the checkout. Otherwise the check fails by name: "its directory web/out leaves the merged tree through a symbolic link". Setup goes through the same function. A link that resolves inside the checkout still runs from its target (tested beside the outside one).
8. **Globs that never match:** `Globs::new` refuses a pattern (or `!` exclusion) starting with `./` or ending in `/`, and says what to write instead: "`./desk/` never matches: Git names a changed file from the repository's root, with no leading `./` and no trailing `/`; write `desk/**`". A leading `/` keeps its existing refusal.

"Equal in one-line form" applies to the legacy exception too: two unnamed root checks whose `run`s differ only in whitespace are now refused, and only byte-identical ones stay allowed.

### Round 3

Master merged in with `atelier-s74c` (merge commit 3a95dbed0; only import lines conflicted).

- **`atelier-s74c`'s tests needed a fix in my code, not in theirs.** One of them, `a_new_component_reusing_a_reviewed_name_after_approval_is_entered`, failed on the merged branch: the branch renames `svc` to `svc-v2` in place and adds a new `svc` in `newsvc/`, and `merge` refused it as two components named `svc`. Both trees are valid. `Catalog::merging` had kept the base's descriptor wherever the merged tree had any descriptor in that directory. It now keeps it only where the merged tree holds the same name in the same directory, as the identity ruling B defines a component. So a rename in place runs the branch's descriptor, like a move, and the base's old name is reported gone only when no component holds it. Core test: `a_component_renamed_in_place_frees_its_old_name_for_another`. With that, all 15 tests in `components.rs` pass unchanged. I then dropped their `ATELIER_SKIP="component checks run from atelier-wtdg"` and the comments about the guard, since the skip names no check now; they pass without it.
- **2-8cmo.5 and 2-8cmo.6, skip naming.** `Skip::naming` now reads the reason as the lead ruled in architecture.md section 4: once, left to right, in one-line form. A position is a boundary at the start and after a space, a quote or a backtick. At a boundary, of the identities written there and followed by `:` and then a space or the end, the longest is named, and reading resumes after its colon. Otherwise reading moves on one character. Nothing else names a check. The per-identity search and its "inside a longer identity" test are deleted.
  - Unit tests in `skip.rs` cover each case the lead listed: `desk:printf x; false: flaky`, `make desk: flaky`, `desk:tests: flaky`, `false tail: flaky: expected` (and `tail: flaky` alone naming nothing until `tail: flaky: why`), `false # gate` with `false # gate:` and `false` with `false:` (each hint names its own, and one reason names both), `failed: flaky; api:setup: registry down`, `lead ruled 'npm test: flaky'`, `construe: x` and `true:flaky`.
  - Merge-level tests: `a_reason_for_one_check_names_nothing_that_starts_inside_its_identity` (`false tail: flaky: expected` waives `false tail` and `tail: flaky` still refuses, until named with its own colon), and `the_hint_for_each_check_names_it_apart_from_one_that_adds_a_colon`. That one holds four failing checks, `false`, `false:`, `false # gate` and `false # gate:`. For each in turn it runs the printed hint through `sh` to get the reason, shows the merge then refuses at the next check, shows the hint alone still refuses the first, and merges with all four. The round-2 merge-level tests pass unchanged.
  - Before writing it, I tried to break the rule on paper with raw shell-command identities and found no break. Each match names exactly one identity. Any identity X is named by `X: z`: a longer identity written at that spot would have to be `X:` (followed by a space, not a colon) or `X: z` (followed by the end, not a colon). The one way a written name excuses two failures is two unnamed root checks with byte-identical `run`, which the contract keeps on purpose. Text in one check's explanation can still name another check when it starts at a boundary with its own colon (`npm test: flaky: retry` names a check `flaky`), as the rule says.
- **2-8cmo.4, passed checks hidden.** `Selection.extended` is true when `components` is set or any root check has `name`, `cwd` or `paths`, and `checks_ran` keeps 0.10.0's wording only when it is false, whatever one merge selected. Regression: `a_scoped_policy_lists_what_passed_even_where_this_merge_selected_every_check` (components unset, `passed` and `failed` both on `desk/**`, `ATELIER_SKIP='failed: expected flaky'`; stdout says "Ran 2 merge checks on the merged tree; 1 passed: `passed`."). The unscoped tests in `merge.rs` pass unchanged.

### Round 3 condition

- **3-9740.4, a rename said its path was gone:** `status` and `merge` now say "the merged tree no longer holds component `<name>` at <descriptor>", true of a deletion, a move and an in-place rename. Regression: `a_component_renamed_in_place_is_said_to_leave_its_path_which_still_holds_a_descriptor` (`svc/` renamed from `old` to `new`; the forecast and stdout say so, `new:replacement` passes, and `main:svc/atelier-component.toml` still holds `name = "new"`). Checked with `cargo fmt -- --check`, `cargo clippy --all-targets -j 4 -- -D warnings`, `cargo nextest run -p atelier-cli -j 4` (391 passed, 1 skipped), `cargo nextest run -p atelier-core -j 4` (176 passed) and `target/debug/atelier check`.

### Evidence

All commands ran in this worktree with `TMPDIR=/home/supadava/.local/state/atelier-tmp`, on the branch with master merged in (round 3).

- `cargo fmt -- --check`: clean.
- `cargo clippy --all-targets -- -D warnings` (`-j 4`): clean.
- `cargo nextest run --workspace -j 4`: 647 passed, 1 skipped (round 3; 626 in round 2, 615 in round 1).
- `target/debug/atelier check`: "Every record is valid: 314 items, 21 missions and config.toml."
- `./evals/agent-factory/test.sh target/debug/atelier`: "All eval fixtures and harness tests pass." (exit 0).
- New CLI tests, `crates/atelier-cli/tests/scoped_checks.rs` (24 after round 3), cover:
  - Root `name`/`cwd`/`paths` with `components = false` and a dormant descriptor whose setup and check would fail.
  - Root-then-component order, setup once in the component's directory, check `cwd`, and per-check `paths` narrowing.
  - Zero selected: the merge succeeds even where Git cannot add a worktree. A control test shows the same block stops a merge that selects a check.
  - Merged-tree duplicate-name refusal, with components off and on.
  - A moved component, a deleted one, and a file moved between two components.
  - The `.atelier/config.toml` trigger and the own-descriptor trigger.
  - A descriptor is code to a records branch.
  - Base-tip tamper resistance: a branch rewriting `web:tests` to pass still runs the base's failing check, while its new component runs its own.
  - A missing `cwd`, a failing setup, and their skips.
  - `ATELIER_SKIP` prefix overlaps: root `desk` and `setup` against `desk:tests` and `desk:setup`.
  - `status` matches `merge` on a diverged branch, and the conflict fallback.
  - A failing `git diff` refuses the merge with nothing changed.
  - Round 3: the left-to-right naming rule at merge level, each printed hint run through `sh`, and a scoped policy's passed checks listed.
  - Round 2: hidden submodule pointers (`.gitmodules` and local config, and a records branch); identities inside longer identities, at merge level; whitespace and setup identity clashes refused before any check runs; every outcome reported apart in stdout and the commit; a descriptor under `.atelier/`; a `cwd` linking out of the checkout.
- New core tests:
  - `crates/atelier-core/tests/selection.rs` (5 in round 2): `select` and `forecast` return an error, never an empty selection, when the diff fails; a virtual merge's tree selects exactly what its merge commit does; a non-UTF-8 changed path still selects its component; a root check clashing with a component check's identity is refused; with components off only root checks are selected, but descriptors are still validated.
  - Unit tests in `skip.rs`: the left-to-right naming rule and each case the lead listed (Round 3).
  - `selection.rs` (6 after round 3): a component renamed in place frees its old name.
  - Unit tests in `components/tests.rs`: globs that never match, and a descriptor under `.atelier/`.

### Left out

- `status` rendering the "cannot tell" line has no CLI test. A `git diff` failure that hits only that diff cannot be produced without fault injection; `diff.orderFile` also breaks the diffs `status` runs earlier. `forecast` returning the error is tested in `selection.rs`, and `merge` refusing on it is tested in `scoped_checks.rs`.
- `status` does not list setup commands; they run only when a component's checks do, and a failure names `<component>:setup`.
- architecture.md and the docs are not updated here. The plan is the lead's, and docs belong to `atelier-8zsg`.
- Declined by the lead: changed paths are decoded lossily before glob matching, so a `?` over a non-UTF-8 byte can miss. The component's directory still matches, and the fix would move every matcher to bytes.

### Responses

- 1-u5vq.1: fixed in 9d60b181cd96ed54abc84530668c7cb8ce253086
- 1-u5vq.2: fixed in 9d60b181cd96ed54abc84530668c7cb8ce253086
- 1-u5vq.3: fixed in 9d60b181cd96ed54abc84530668c7cb8ce253086
- 1-u5vq.4: fixed in 9d60b181cd96ed54abc84530668c7cb8ce253086
- 2-8cmo.4: fixed in c59ef69efcad81b6556806c17c203667413046f1
- 2-8cmo.5: fixed in 546f6318d62d009acf471db95d39c42f51ad0ee6
- 2-8cmo.6: fixed in 546f6318d62d009acf471db95d39c42f51ad0ee6
- 3-9740.4: fixed in 5e615885def8d3db24bf1421bded2c624e3ce108
