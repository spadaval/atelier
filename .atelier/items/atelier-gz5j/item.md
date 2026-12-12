---
schema: atelier.item
schema_version: 3
id: atelier-gz5j
title: 'Port the remaining record operations: set, drop, plan amendments, deferred findings, the lead''s override and the round cap'
status: building
mission: atelier-lbf7
labels: []
priority: medium
blocked_by: []
implementers:
- thread:delegated-task:command%3Amcp%3Add30f13f-a8af-4a7f-b464-e4deb81d1afc%3Adelegate-task%3A8781316b-c7d2-48e2-985e-448b9a2a024a
ready: null
trivial: null
caused_by: null
created_at: 2026-12-12T05:31:05.908153596Z
---

## Goal

Let a lead, planner or implementer change, end and settle work with the new CLI, so nothing in the daily flow still needs the Rust tool's record commands.

## Done when

- [ ] `set`, `drop` (item, mission and deferred finding) and `close` for an open item work as typed operations and `atelier-next` commands on the branches the current tool allows, with wrong actors, done items and stale branch tips refused before anything is written.
- [ ] An amendment to an agreed plan needs one independent verdict and answers to its fix-now findings, `respond` works on an agreed mission, and an edit to Why, Outcome, Success criteria, Scope or Authority leaves the human's go-ahead open again. A deferred finding of a done item can be taken into a new item or dropped.
- [ ] A lead can depart from a rule with a recorded reason, which the commit keeps and the history view prints. A reason cannot pass a failed check unless it names the check. Round 3 or later asking for changes waits on the lead's ruling, and the tests show each ruling's outcome.
- [ ] Disposable-repository tests cover each operation with negative controls, and every branch they write passes the Rust `atelier check`. Record the operations in `ts/README.md`.

## Scope

Record operations only. Pushes, pull requests, merge checks and the merge itself belong to atelier-2463, which calls these operations. Simplify a mechanic where the old shape served no user outcome, and say so in the Report.
