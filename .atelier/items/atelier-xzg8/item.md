---
schema: atelier.item
schema_version: 3
id: atelier-xzg8
title: Amend an agreed plan and settle deferred findings with the new CLI
status: building
mission: atelier-lbf7
labels: []
priority: medium
blocked_by:
- atelier-gz5j
implementers:
- thread:delegated-task:command%3Amcp%3A66eaf391-6cfe-4fa5-9c0f-fae109757699%3Adelegate-task%3Afbdbd880-ce43-4ccc-8583-5d6aa8f3ca96
ready: null
trivial: null
caused_by: null
created_at: 2026-12-12T05:33:11.635307809Z
---

## Goal

Let a planner or lead change an agreed plan under review, and let anyone settle a deferred finding, with the new CLI.

## Done when

- [ ] An amendment to an agreed plan on a backlog branch needs one independent verdict and answers to its fix-now findings before `mergeGate` passes, and `respond` works on an agreed mission. The amender's own verdict is refused.
- [ ] An edit to Why, Outcome, Success criteria, Scope or Authority leaves the human's go-ahead open again. An edit elsewhere does not.
- [ ] A deferred finding of a done item can be taken into a new item or dropped, once, on the branches the current tool allows.
- [ ] Disposable-repository tests cover each operation with negative controls that fail when the guard is removed, and every branch they write passes the Rust `atelier check`. Record the operations in `ts/README.md`.

## Scope

Record operations only. Split out of atelier-gz5j. Pushes and merges belong to atelier-2463.
