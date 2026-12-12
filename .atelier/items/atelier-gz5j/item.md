---
schema: atelier.item
schema_version: 3
id: atelier-gz5j
title: 'Let leads, planners and implementers change and end work with set, drop and close in the new CLI'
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

Let a lead, planner or implementer change an item's or mission's fields, end work that will not be done, and close an open item with the new CLI, so the daily flow no longer needs the Rust tool's `set`, `drop` and `close`.

## Done when

- [ ] `set` changes an item's title, priority, labels, mission, blockers and cause, and a mission's title and labels, as a typed operation and an `atelier-next` command, on the branches the current tool allows: an item on any branch that will merge (its own started branch edits its working copy, another branch its base copy), an agreed mission on a backlog branch and a proposed one on its own branch. Moving an item into or out of a proposed mission is refused off that plan's branch.
- [ ] `drop` ends an open item, a started item on its own branch or carried on another branch that will merge (including one already dropped on its branch), an agreed mission on a backlog branch and a proposed plan on its own branch, with `Dropped: <reason>` first in its Report or Result. A drop of a started item or a plan names each other item its branch adds or changes, with the command that carries it over.
- [ ] `close` of an open item works on any branch that will merge, and is refused for an item with a branch.
- [ ] Wrong actors, done or merged items, finished or dropped carrier branches, the base, and stale branch tips are refused before anything is written. Each refusal has a test that fails when its guard is removed.
- [ ] Every branch the tests write passes the Rust `atelier check`. `ts/README.md` records the operations.

## Scope

Record operations only: `set`, `drop` of items and missions, and `close` of an open item. The lead split atelier-gz5j on 2026-12-12: plan amendments and deferred findings (including `drop` of a finding) are atelier-xzg8, and the lead's override and the round cap are atelier-6tem. Pushes, pull requests and merges belong to atelier-2463. Simplify a mechanic where the old shape served no user outcome, and say so in the Report.
