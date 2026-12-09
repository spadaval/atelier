---
schema: atelier.item
schema_version: 3
id: atelier-nxxq
title: Add atelier affected and diff-derived component views in show and log
status: in_review
mission: atelier-8sic
labels: []
priority: medium
blocked_by:
- atelier-g0o7
- atelier-wtdg
implementers:
- thread:delegated-task:command%3Amcp%3Aa2aae27c-71fa-43fe-b823-112281f40b60%3Adelegate-task%3Aa0b1ca92-6f45-486e-827a-00c87c71e4e9
ready: null
trivial: null
caused_by: null
created_at: 2026-12-08T22:11:25.609937489Z
---

## Goal

Expose diff-derived component footprints across CLI inspection commands—adding `atelier affected [<base> [<head>]]` (plain line-oriented output, no `--json`, keeping ADR 0022) and surfacing touched components in `atelier show` and `atelier log --component <name>`—with zero new fields on `item.md` or `mission.md`.

## Done when

- [x] `atelier affected [<base> [<head>]]` evaluates the same component and check selection logic as `atelier merge` in plain line-oriented output (no `--json` flag): when invoked with no revision arguments, it forecasts the current branch's net merge delta (virtual `git merge-tree <base_tip> HEAD` diffed against `<base_tip>`, falling back to `merge-base..HEAD` on conflict) so it matches `atelier merge` and `atelier status` on a diverged cleanly mergeable branch; when invoked with explicit `<base> [<head>]`, it diffs `<base>..<head>` directly with `--no-renames` and fails closed on diff errors.
- [x] When `components = true`, `atelier show <item>` displays a diff-derived `Components:` line (sorted touched component names) for started and merged items without modifying item record schemas.
- [x] `atelier log --component <name>` filters item history to items whose merge diff (or active branch diff) touched component `<name>` (matched against `base_tip` descriptors), refusing clearly if `<name>` is unknown or components are not enabled.
- [x] Deterministic integration tests cover `atelier affected` (branch-forecast parity with `merge` on a diverged cleanly mergeable branch where base added `api/file` and branch added `ui/file`, plus explicit two-revision mode), `show` component lines on started and merged items, and `log --component` filtering; `cargo fmt -- --check`, `cargo clippy --all-targets -- -D warnings`, `cargo nextest run --workspace`, `target/debug/atelier check`, and `./evals/agent-factory/test.sh target/debug/atelier` pass.

## Scope

In: `crates/atelier-core/` (log/show diff-derived component helper), `crates/atelier-cli/src/main.rs`, `crates/atelier-cli/src/commands.rs`, `crates/atelier-cli/src/history.rs`, `crates/atelier-cli/src/view_output.rs`, and integration tests.
Out: `--json` output mode (preserves ADR 0022), adding `components:` frontmatter to `item.md` or `mission.md` (no-go), Desk UI pages, and replacing `.github/workflows/ci.yml`'s `scripts/ci-jobs.sh` (deferred until post-release binary rollout).

## Report

### Questions for the lead

Each is a reading I chose where the contract left it open. None blocks the merge; each is easy to change.

1. **Which commit is a merged item's merge.** The newest merge on the base's first-parent line whose `Atelier-Merge:` trailer names the item: the merge `log` already shows as its `merge` action. An item merged before that trailer existed (before the 2026-11-11 cutover, "Merge atelier-x into master") or closed without a merge has no footprint. It gets no `Components:` line and is never listed by `log --component`. In this repository 122 of 316 items have such a merge. I did not match merge subjects, since that is title matching.
2. **`show` and `log` read different catalogs for a started item, as you ruled.** `show` counts the base tip's and the branch's components (ruling A), so it can list a component the branch adds. `log --component` reads the base tip's alone, so it refuses that name as unknown until the component reaches the base.
3. **`affected`'s `Components:` line follows ruling A too.** It lists each name the base tip's or the merged tree's catalog finds touched. So a component the branch deletes or moves is listed, beside its `Not run:` line. Counting the merged tree alone would have printed `none touched` for a branch that deletes `api`'s descriptor.
4. **A backlog or mission branch has nothing to forecast.** `merge` runs no merge check for one (`records: true`), so a `Runs:` line would be untrue. `affected` says so and exits 0.

### What changed

- **Core, `crates/atelier-core/src/footprint.rs` (new).** `Merges::read(root, base_tip)` reads every Atelier merge on the base's first-parent line in one `git log`. `Work::of(located, merges)` takes an item's merge, else its own unmerged branch's tip, else nothing. `Work::paths` is the merge against its first parent (`<merge>^1 <merge>`), or the branch since it forked (`<base tip>...<tip>`). Both go through `git::diff_paths`, as `select` does, so a file name that is not UTF-8 is decoded lossily and breaks nothing (tested). `Work::head` is the commit whose own components count beside the base tip's: the branch tip, or the base tip for a merge.
- **Core, extended rather than duplicated.** `Selection` gains `touched`: the names of the touched components, computed in `choose` from the same catalogs it selects from. `Touch` gains `base_components()`, the base's components, which `log --component` checks a name against. Nothing else in `components` changed.
- **`affected` (`commands.rs`, `view_output.rs`, `main.rs`).** With no revision it calls `components::forecast`, the call `status` makes. With `<base> [<head>]` it resolves both to commits, reads `<base>`'s `config.toml`, and calls `components::select(…, base, head)`. A revision that names no commit, a missing config and an invalid catalog are refusals with exit 1. A Git or diff failure is an error with exit 2. Neither gives an empty answer. To share the refusal wording with `status`, `output::invalid_components` became `pub(crate)`; that is the one edit to `output.rs`, a file outside the Scope list.
- **`show` (`views.rs`, `view_output.rs`).** When the base tip sets `components = true` and the item has a merge or a branch, `show` adds one line after `Blocked by:`, read by `Touch::read(base tip, Work::head)` and `Touch::touched(Work::paths)`. With components off, or an item with no change in Git, the output is unchanged.
- **`log --component <name>` (`history.rs`, `main.rs`).** The flag reads `Touch::read(base tip, base tip)` before walking the history. It refuses when `components` is not `true` there, when the descriptors do not validate (listing the problems), or when no component has that name (listing the names). After the walk it keeps the actions of items whose `Work::paths` touch `<name>`, reading one diff per item. It conflicts with `--summary`, and without it `log` is unchanged.

### Which catalog each view reads

These are also in the doc comments and the `--help` text.

- `affected` with no revision: the base tip's config and components, plus the components the merged tree adds, exactly as `status` and `merge` read them (`forecast`). Where the branch conflicts, the head's components, over its changes since it forked.
- `affected <base> [<head>]`: `<base>`'s config and components, plus the components `<head>` adds (`select`). `<head>` defaults to `HEAD`.
- `show <item>`: a started item's branch diff since it forked, against the base tip's components and its branch tip's (ruling A). A merged item's merge diff, against the base tip's components alone.
- `log --component <name>`: each item's diff, taken the same two ways, against the base tip's components alone. The help says: "History is read against today's components, so a change to a directory before it joined the component counts, and one to a component's old directory before a move does not."

### Samples (verbatim, scratch repository; `api` and `ui` each have a `tests` check, the branch changed `ui/file`, the base then changed `api/file`)

```
$ atelier affected
Forecast: HEAD (075f0e4) merged into main (65e5f16), as `atelier merge` would merge it now.
Changed paths: 2
Components: ui
Runs: ui:tests
Skips: api:tests
Merge checks: 1 run, 1 skipped, of 2 configured
$ atelier affected main
Range: main (65e5f16) to HEAD (075f0e4), with the config and components of main, and components HEAD adds.
Changed paths: 3
Components: api, ui
Runs: api:tests
Runs: ui:tests
Merge checks: 2 run, 0 skipped, of 2 configured
$ atelier show demo-ab12 | sed -n 1,8p
Item demo-ab12: Change the ui
Read from: demo-ab12
Status: building, held by t1
Mission: none
Labels: none
Priority: medium
Blocked by: none
Components: ui
$ atelier log --component ui
2026-12-09T01:12:12Z fa70837 demo-ab12 start t1 open -> building
$ atelier log --component web
`atelier log --component web` refused: main's last commit has no component named `web`. Its components: api, ui.
```

The other lines, as the tests pin them:

```
HEAD does not merge cleanly into main, so this forecast is from its changes since it forked.
Components: none touched
Components: not enabled, since main's .atelier/config.toml does not set components = true
Not run: component api's 1 merge check, since the merged tree no longer holds component api at api/atelier-component.toml
Nothing to forecast: HEAD (<short>) is already in main, so merging it changes nothing. `atelier affected <base> [<head>]` compares two revisions.
Nothing to forecast: backlog/notes holds record changes alone, which `atelier merge` lands with its records checked and no merge check run. `atelier affected <base> [<head>]` compares two revisions.
`atelier affected` refused: `nowhere` names no commit in this clone.
`atelier log --component ui` refused: main's .atelier/config.toml does not set components = true, so no item touches a component.
```

Every `Runs:` and `Skips:` value is the identity in its one-line form, as `merge` prints it, so `<id>: <why>` names it in `ATELIER_SKIP`.

### Cost

The timing run used a scratch clone of this repository (2,091 first-parent commits, 316 items) with one commit setting `components = true` and adding five components (`core`, `cli`, `desk`, `extension`, `skill`). `target/debug/atelier log --all --component <name>` took 1.68 to 1.72 s per component, with a peak RSS of 26 MB. Plain `log --all` took 0.58 s, so the per-item diffs add about 1.1 s. `show` of a merged item took 0.07 to 0.14 s. There is no cache. `affected` with no revision runs the same calls as `status`'s forecast.

### Evidence

All commands ran in the worktree with `TMPDIR=/home/supadava/.local/state/atelier-tmp`, after `origin/master` (99325aa71) was merged in.

- `cargo fmt -- --check`: clean.
- `cargo clippy --all-targets -j 4 -- -D warnings`: clean. `view_output::item` gained an eighth argument and an `#[allow(clippy::too_many_arguments)]`, as `output::overview` has.
- `cargo nextest run --workspace -j 4`: 658 passed, 1 skipped, in round 1; 659 passed, 1 skipped, in round 2.
- `target/debug/atelier check`: "Every record is valid: 316 items, 21 missions and config.toml."
- `./evals/agent-factory/test.sh target/debug/atelier`: "All eval fixtures and harness tests pass." (exit 0).
- New tests, `crates/atelier-cli/tests/affected.rs` (10):
  - Forecast parity: the base adds `api/file` after the fork and the branch adds `ui/file`. `affected` prints `Runs: ui:tests` and `Skips: api:tests`, `status` says the same, and `merge` runs only `ui`. On the same branch, `affected main <item>` and `affected main` compare directly and touch both.
  - A conflicting branch forecasts from its own changes and says so.
  - Nothing to forecast: at the base's tip, on a detached HEAD, and on a backlog branch.
  - Refusals with a non-zero exit and empty stdout: a revision that names no commit, a duplicate component name at the head (both modes), and a failing `git diff` (`diff.orderFile` set to a missing file).
  - With components off, root checks with `paths` are selected and the `Components:` line says it is not enabled.
  - A branch that deletes a descriptor: `Components: api` and its `Not run:` line.
  - `show`: no line before the item starts. `ui, web` for a started branch that adds `web`, with the base's later change to `api` not counted. `ui, web` again once merged. `none touched`. `api` for a branch holding a file name that is not UTF-8. No line with components off.
  - `log --component`: one merged item each for `api` and `svc`, and a started one for `ui`. With an ID, only that item's actions are kept. Without the flag, every item. After the base moves `svc` to `backend/`, the old change no longer counts. An unknown name is refused with the list of names, and components off is refused.

### Left out, and filed

- **`atelier-cpfn`, filed on this branch.** `atelier merge` exits 2 with a bare "invalid utf-8 sequence" when the branch holds a file name that is not UTF-8. My `show` test hit it while merging, so that case is tested on an unmerged item instead. The cause is the strict listings in `atelier-core/src/git.rs`, which this item does not use.
- **`log --summary --component` is refused by clap.** Filtering the summary's metrics is a different question.

### Round 2

Review `1-vs72` asked for changes with one fix-now finding and one deferred. Both are fixed in 804c99fae, and the lead accepted the four readings above as implemented.

- **1-vs72.1, `affected` told a mission's branch its own way.** It called any branch with `.atelier/missions/<id>/mission.md` in the checkout a mission's branch. So an untracked file of that name on an item branch made it answer "Nothing to forecast" with exit 0, while `status` selected `ui:tests` and `merge` ran it, and it hid an invalid-catalog refusal. The cause was a second answer to "is this a records branch". `forecast_affected` now calls `commands::records_branch`, the function `merge` and `submit` already use, and the local test is deleted. `records_branch` needed no change. The answer for a real backlog or mission branch now names the branch: "Nothing to forecast: backlog/notes holds record changes alone, …". Regression: `an_untracked_mission_file_on_an_item_branch_changes_nothing_affected_says` leaves the file untracked on an approved item branch. `affected`, `status` and `merge` all select or run `ui:tests`. With a duplicate component name on the branch, all three refuse on `api2/atelier-component.toml`. It fails on round 1's `commands.rs` and passes now.
- **1-vs72.2 (deferred), `show --help` said nothing of the line.** Its long help now ends: "Where the base's config sets components = true, an item also shows a `Components:` line after its blockers: for a started item, the components its branch's diff since it forked from the base's tip touches, among the base tip's components and its branch tip's; for a merged item, those its merge's diff against its first parent touches, among the base tip's components alone. An item not started, or merged before merges carried the `Atelier-Merge:` trailer, shows no such line." `log --component`'s help now adds that such an item is never listed. `affected --help` already named the catalog for each mode.
- **The other decisions on `affected`'s path, checked as the lead asked.**
  - *Which base:* `repo.base` and `repo.base_tip`, which `status` and `merge` also read. `merge` takes `config` from `repo.base_config()`, and so does the forecast.
  - *Which head:* `git::head`, as `merge`'s `read` and `status` take it.
  - *What is selected:* `components::forecast`, the call `status` makes.
  - *Already merged:* `git::is_ancestor(head, base_tip)`, the predicate `merge`'s `read_records` uses for a records branch. For an item, `merge` judges "already merged" from the record (`Done` and its branch merged). That is a different question, about an item rather than a commit. `affected` also runs on a detached HEAD, which has no item.
  - *Record-only items:* `merge` runs selected checks for every item, whatever paths it changes (`records: false`), and `affected` does the same, so there is no second rule.
  - I found no other computation of its own. Outside `affected`, `status`'s base-branch overview still labels "the branch of a mission's plan" from the checkout's file alone (`orientation`, `commands.rs`). It only picks a label shown away from an item's branch, so I left it.

### Responses

- 1-vs72.1: fixed in 804c99fae29aa41f234b1ac7d62ab4c2ad608f0c
