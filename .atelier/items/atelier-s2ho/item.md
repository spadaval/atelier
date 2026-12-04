---
schema: atelier.item
schema_version: 3
id: atelier-s2ho
title: Reuse CI for record-only item-branch diffs and skip CI wait on record-only merges
status: building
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

- [ ] On an item branch, a passing CI run on an ancestor commit counts for `HEAD` whenever every path changed between that commit and `HEAD` is under `.atelier/items/` or `.atelier/missions/` (excluding `.atelier/config.toml` and any path outside `.atelier/`), rechecked under the merge lock against the fresh base.
- [ ] Record-only merges (`backlog/` and plan-only branches) merge without polling the configured CI workflow, while still validating every record on the merged tree locally and returning exit status 3 if the forge reports the pull request blocked by branch protection.
- [ ] CLI integration tests prove: (a) an item branch with a newly filed open item committed after CI passed reuses that CI run; (b) a change to `.atelier/config.toml` or any non-`.atelier/` file after CI still invalidates the earlier run; (c) a record-only `backlog/` merge completes without polling CI while still validating the merged tree and returning exit 3 when the forge reports `BLOCKED`.

## Scope

Merge CI selection and record-only merge flow in `crates/atelier-cli/` and its tests (docs updated in `atelier-l95v`).
