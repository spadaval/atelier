---
schema: atelier.item
schema_version: 3
id: atelier-2k5x
title: Validate component descriptors in check and pre-commit, and forecast scoped checks in status and affected, with the new CLI
status: open
mission: atelier-lbf7
labels: []
priority: medium
blocked_by:
- atelier-wee0
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-12T10:34:03.263858564Z
---

## Goal

Before cutover, the new CLI catches a broken component descriptor where the Rust tool does: at `check` and in the pre-commit hook, not first at merge. An agent can also see which merge checks its branch would run before it merges. atelier-wee0 ported only the merge's half (`select` in `@atelier/delivery`).

## Done when

- [ ] `atelier-next check` validates every descriptor in the checkout, tracked or not yet added, and the pre-commit path validates every descriptor in the index, as `in_checkout` and `in_index` in `crates/atelier-core/src/components/worktree.rs` do, using delivery's `scan`.
- [ ] `status` on an approved item and `affected [<base> [<head>]]` forecast the selection as `forecast` in `select.rs` does: a virtual merge, or the branch's changes since it forked where that conflicts.
- [ ] The Rust tests for these paths are ported, and `ts/README.md` records any difference.

## Scope

The CLI's `check`, the hook it runs, `status` and a new `affected`. The review brief's component standards (`touch.rs`) and `show`/`log --component` stay out unless the cutover needs them; say which in the Report.
