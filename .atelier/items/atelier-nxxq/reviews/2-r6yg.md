---
schema: atelier.review
schema_version: 3
round: 2
commit: fd605f2f968d242630d8177fd9355dbe7dcb10c8
reviewers:
- thread:delegated-task:command%3Amcp%3Aab1db283-d51c-45b5-ad03-5ab8c61c37e4%3Adelegate-task%3Aaf4fa4a1-ea3f-4dfb-b8ef-3b2265aaae1d
model: gpt-6.1-sol
verdict: approve
created_at: 2026-12-09T01:38:55.369573192Z
---

## Summary

Checked the changes since round 1 (`32e77ae2d..fd605f2f9`), the two earlier findings, the item's first Done when line and Report's round-2 claims, and architecture sections 4 and 6 and component identity ruling A. The remaining round-1 judgments stand. No new finding.

The forecast's whole path uses the shared decisions: CLI opening calls `Repo::open`, so base selection is `repo.base` and `repo.base_tip`; the policy is `repo.base_config()`; the head is `git::head`; records-branch classification is `commands::records_branch`, also used by `merge` and `submit`; selection, conflict fallback, catalogs, touched names and check identities come from `components::forecast` and `components::select`. The already-contained shortcut calls `git::is_ancestor(head, base_tip)`, the same predicate as `merge::read_records`. The item lifecycle decision in `merge::read` is a separate question about whether the item's record is done, not another selection rule for `affected`, which also handles a detached HEAD. The output only renders the returned selection. I found no remaining independent computation of a decision `status` or `merge` makes on this path.

1-vs72.1 is fixed at its cause. The regression `an_untracked_mission_file_on_an_item_branch_changes_nothing_affected_says` passes on the reviewed code. In an archived round-1 source snapshot with only the current test file copied in, it fails with exit 101 on the original successful `Nothing to forecast: this is a mission's branch` answer. No worktree source was edited for that check. The snapshot and failure log are under `/home/supadava/.local/state/atelier-tmp/nxxq-r2-old-source-8o97hley/`.

Reran the original scratch reproduction, `/home/supadava/.local/state/atelier-tmp/nxxq-review-classify.py`, against the reviewed binary. On an approved item branch with an untracked same-ID mission file, `affected` and `status` select `ui:tests`, and `merge` runs only that check and succeeds. With the duplicate `api` name, `affected` exits 1 with empty stdout, `status` describes the invalid catalog, and `merge` exits 1; all name `api2/atelier-component.toml`. Artifacts: `/home/supadava/.local/state/atelier-tmp/nxxq-review-yhudnte_/`. Independently created a real backlog branch and a real mission branch using `start`; both return the accepted `Nothing to forecast` answer and exit 0. Artifacts: `/home/supadava/.local/state/atelier-tmp/nxxq-review-jgvl_fh3/`.

1-vs72.2 is also fixed. Read `show --help` and `log --help` against `views::components`, `Work::of`, `Work::paths`, `Work::head` and the log filter. The new text correctly identifies a started item's fork-point diff and base-tip plus branch-tip catalogs, a merged item's first-parent merge diff and base-tip catalog alone, and no footprint or filtered history for pre-trailer merges. It also correctly places the line after blockers and conditions it on the base's config.

The remaining checkout-file test in `orientation` is harmless for this item: its result only labels the overview's location, and changes no forecast, selection or action.

Validation: `cargo test -p atelier-cli --test affected -j 4` passes all 11 tests, including the regression, cleanly diverged forecast and explicit ranges, conflict fallback, refusals, component removal, components-off root checks, started and merged `show`, and component-filtered `log`. `cargo fmt -- --check`, `cargo clippy --all-targets -j 4 -- -D warnings`, `target/debug/atelier check`, `./evals/agent-factory/test.sh target/debug/atelier` (all eval fixtures and harness tests), and `git diff --check` pass. The record check reports existing advisory warnings about three missions' empty Why sections. PR CI on `fd605f2f9` has no pending or failed checks. I did not rerun the full workspace test suite or repeat round 1's timing and compatibility experiments; those paths were unchanged.

## Finding 1: Critical: An untracked mission file makes an item falsely forecast no merge checks
Recommendation: fix now
Was: 1-vs72.1
Response: fixed in 804c99fae29aa41f234b1ac7d62ab4c2ad608f0c
Now: fixed

`forecast_affected` now calls `records_branch` and removes its checkout-only mission classification. The new regression fails on round-1 code and passes on the reviewed code. Independent scratch runs confirm the same selected check and invalid-catalog refusal as `status` and `merge`, while real backlog and mission branches still return success with no forecast.
