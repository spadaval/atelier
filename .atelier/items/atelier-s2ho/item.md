---
schema: atelier.item
schema_version: 3
id: atelier-s2ho
title: Reuse CI for record-only item-branch diffs and skip CI wait on record-only merges
status: in_review
mission: atelier-wrwr
labels: []
priority: high
blocked_by: []
implementers:
- thread:delegated-task:command%3Amcp%3A5d096ad4-7f38-4d7e-ab43-e35a8e69fffc%3Adelegate-task%3A9cfc2654-3a50-49b5-9ad6-f99ba78bc04b
ready: null
trivial: null
caused_by: null
created_at: 2026-11-22T18:46:12.708767500Z
---

## Goal

Stop record-only edits from causing needless CI waits at merge time:
1. On an item branch, reuse a passing ancestor CI run when the commits since that run touch only record-only paths under `.atelier/items/` or `.atelier/missions/` (never `.atelier/config.toml` or code), so filing a follow-up item or settling a finding after CI passed does not trigger up to 9 minutes of redundant waiting.
2. On a record-only (`backlog/` or plan-only) merge, skip Atelier's CI workflow polling wait (matching `docs/product.md`), while still running local merged-tree `atelier check` and honoring forge branch-protection `BLOCKED` responses.

## Done when

- [x] On an item branch, a passing CI run on an ancestor commit counts for `HEAD` whenever every path changed between that commit and `HEAD` is under `.atelier/items/` or `.atelier/missions/` (excluding `.atelier/config.toml` and any path outside `.atelier/`), rechecked under the merge lock against the fresh base.
- [x] Record-only merges (`backlog/` and plan-only branches) merge without polling the configured CI workflow, while still validating every record on the merged tree locally and returning exit status 3 if the forge reports the pull request blocked by branch protection.
- [x] CLI integration tests prove: (a) an item branch with a newly filed open item committed after CI passed reuses that CI run; (b) a change to `.atelier/config.toml` or any non-`.atelier/` file after CI still invalidates the earlier run; (c) a record-only `backlog/` merge completes without polling CI while still validating the merged tree and returning exit 3 when the forge reports `BLOCKED`.

## Scope

Merge CI selection and record-only merge flow in `crates/atelier-cli/` and its tests (docs updated in `atelier-l95v`).

## Report

`atelier merge` no longer waits on CI for changes CI has nothing to judge. Both changes are in `crates/atelier-cli/src/merge.rs`.

- **Item branches reuse a passing run across record commits.** `counts` now accepts a run on an earlier commit of the branch when every path that differs between that commit and the head is under `.atelier/items/` or `.atelier/missions/`. Before, only the item's own directory counted, so filing a follow-up item after CI passed cost a new run. `.atelier/config.toml`, any other file under `.atelier/`, and everything outside it still need a run on the head. The rule is applied twice, as before: in the wait before the lock, and again under the merge lock to the head read there, after which `checked_merge` runs `atelier check` on the tree merged with the base's tip as read under the lock.
- **Record-only merges do not ask for the workflow's runs.** A new helper, `waited_for`, returns the workflow to wait for, and returns none for a `backlog/` or mission branch. `before_lock` returns after the push and the pull request, and the look under the lock is skipped. `records_at` still validates every record of the merged tree, and a forge that refuses because the base's protection is not met still gives exit status 3 through `forge_refused`.
- `ci` and `counts` lost their `own` parameter. Only an item's branch reaches them now, and its own directory is inside the record directories.

One change beyond the ask, in `crates/atelier-cli/src/output.rs`: the "not yet" line for a required check ended "Run `atelier merge` again once it is given", which fits a review and not a check. It now ends "once it passes" (and "once that reviewer approves" for requested changes). A record-only merge on a host whose base requires a check now reaches this line routinely, so it should read correctly.

### Tests

All in `crates/atelier-cli/tests/merge.rs`, through the fake `gh`:

- (a) `a_run_that_passed_before_an_item_was_filed_on_the_branch_still_counts`: after approval and a passing run, `atelier new` files an open item and the mission's `notes.md` is committed, with a newer run still in progress on the head. `merge` exits 0 within the first poll and the new item is on the base.
- (b) `a_run_that_passed_before_a_change_to_the_config_or_to_code_does_not_count`: for `.atelier/config.toml`, `.atelier/notes.md` and `code.txt` in turn, a commit after the passing run makes `merge` exit 3 with "no run of it has started" and change nothing; a passing run on the new head then merges.
- (c) `a_backlog_branch_merges_with_no_look_at_ci_once_its_records_are_valid_and_the_forge_agrees`: with `ci_workflow` configured, a `backlog/` branch whose merged tree holds an invalid record is refused with exit 1; made valid, it exits 3 while the forge reports `BLOCKED`; then it merges. Across the three merges the fake `gh` log holds no call for the workflow's runs.
- `an_item_filed_during_the_wait_needs_no_new_run_and_merges_once_pushed` covers the recheck under the lock: an item filed while `merge` waits does not send it back to "CI has not finished". The forge refuses that run because its copy of the branch is still the commit pushed before the wait, and the next `atelier merge` pushes and merges on the same run.

Test (c) uses a `backlog/` branch only. A mission's branch takes the same path (`read_records` sets `records` for both), and I did not add a second fixture with two plan reviews to prove it separately.

### Left for others

- `docs/product.md` (the numbered merge conditions and the paragraph on what `merge` pushes) and `docs/design.md` ("The merge checks pass") still say a run counts only where the head differs "inside the item's directory", and that a records branch waits for CI. The Scope leaves these to `atelier-l95v`, whose first Done when line names them.
- Not verified against GitHub: a record-only merge now asks the forge to merge within a second or two of the push. The tests use a fake `gh`, so I could not see whether GitHub ever answers such a request with a mergeability it has not computed yet. If it does, `forge_refused` turns it into a refusal, not exit 3, and running `merge` again works. This matters most to `atelier-gwq5`, where `publish` pushes, opens the pull request and merges in one command.

### Validation

- `cargo fmt -- --check`: passed.
- `cargo clippy --all-targets --locked -- -D warnings`: passed.
- `cargo nextest run --locked -p atelier-cli`: 313 passed, 1 skipped. `atelier-core` is unchanged.
- `target/debug/atelier check` (0.9.0, built from this branch): `Every record is valid: 304 items, 20 missions and config.toml.`
