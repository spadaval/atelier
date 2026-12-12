---
schema: atelier.item
schema_version: 3
id: atelier-tjyv
title: Port publish onto the forge merge, and test the assembled workflow from creation to closure
status: open
mission: atelier-lbf7
labels: []
priority: medium
blocked_by:
- atelier-00p7
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-12T09:52:23.646436314Z
---

## Goal

Let `atelier-next publish` land backlog records in one command through the forge, so this repository can deliver with the new CLI, and show the whole workflow works end to end. Split from atelier-00p7, whose forge merge it reuses.

## Done when

- [ ] Port `publish` (lead, set, drop, close and bare publish, with `--resume`) on atelier-00p7's merge path, in a private worktree it records and locks.
- [ ] Test the assembled workflow from creation to closure against the controlled forge, and document in `ts/README.md` each intentional difference from the Rust `atelier merge` and `publish`.

## Scope

`ts/packages/delivery`, the CLI's `publish`, and their tests. No live calls to GitHub from tests.
