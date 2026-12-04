---
schema: atelier.item
schema_version: 3
id: atelier-s2ho
title: Reuse CI for record-only item-branch diffs and skip CI wait on record-only merges
status: open
mission: atelier-wrwr
labels: []
priority: high
blocked_by: []
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-11-22T18:46:12.708767500Z
---

## Goal

Stop record-only edits from causing needless CI waits at merge time:
1. On an item branch, reuse a passing ancestor CI run when the diff from that run's commit to `HEAD` touches only record-only paths under `.atelier/items/` or `.atelier/missions/` (never `.atelier/config.toml` or code), so filing a follow-up item or settling a finding after CI passed does not trigger up to 9 minutes of redundant waiting.
2. On a record-only (`backlog/` or plan-only) merge, skip Atelier's `ci_workflow` polling wait (matching `docs/product.md`), while still running local merged-tree `atelier check` (`records_at`) and honoring forge branch-protection `BLOCKED` responses.

## Done when

- [ ] `crates/atelier-cli/src/merge.rs::counts()` counts an ancestor CI run for an item branch's `HEAD` when every path in `git::changed(root, commit, head)` is under `.atelier/items/` or `.atelier/missions/` (and never `.atelier/config.toml` or any path outside `.atelier/`), and still rechecks under the merge lock against fresh `base_tip`.
- [ ] `merge.rs` skips `forge.ci_workflow` polling when `judged.records == true` (both in `before_lock` and under the merge lock), while still enforcing `records_at(root, &commit)` on the merged tree and preserving `forge_refused()` exit 3 (`Outcome::NotYet`) if the forge reports `BLOCKED`.
- [ ] CLI integration tests in `crates/atelier-cli/tests/merge.rs` prove: (a) an item branch with a newly filed open item committed after CI passed reuses that CI run; (b) a change to `.atelier/config.toml` or any non-`.atelier/` file after CI still invalidates the earlier run; (c) a record-only `backlog/` merge completes without polling `ci_workflow` while still running merged-tree `atelier check` and returning exit 3 on forge `BLOCKED`.

## Scope

`crates/atelier-cli/src/merge.rs` and `crates/atelier-cli/tests/merge.rs` (docs updated in `atelier-l95v`).
