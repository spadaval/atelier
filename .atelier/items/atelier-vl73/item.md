---
schema: atelier.item
schema_version: 3
id: atelier-vl73
title: Make the shared model say what can happen next, how work ended and who owns a branch, so clients stop re-deriving it
status: building
mission: atelier-lbf7
labels: []
priority: medium
blocked_by:
- atelier-6tem
- atelier-xzg8
implementers:
- thread:delegated-task:command%3Amcp%3A3ecfc50f-7c6f-4e96-b45e-11041144400e%3Adelegate-task%3A3bda3fe8-74a7-4d7e-9755-6b107ad6e6f3
ready: null
trivial: null
caused_by: null
created_at: 2026-12-12T06:10:53.481118355Z
---

## Goal

One place in the shared model answers what a caller can do next, how an item ended and which record a branch belongs to, so the CLI, Desk, the T3 extension and Pi show the same answer.

## Done when

- [ ] `next` and `unmet` agree with what the operations refuse. An item proposed on another branch, an item of an unagreed mission (atelier-uct9, including `start --new`) and a building item with no checklist no longer get a recommendation with nothing unmet. The record-dependent conditions are shared between `unmet` and the operation; checkout, draft and concurrency checks stay in the operation.
- [ ] An item labelled `needs-human` is not recommended for implementation while the human decision is open, and claiming it is still allowed as today. Tests cover atelier-w3cd's and atelier-yy4j's shape.
- [ ] A done item says how it ended where the records and history establish it (its own merge, an explicit close, carried on another branch) and says unknown otherwise. A drop that exists only on a branch appears in one of the two drop lists, not both.
- [ ] The model exports the predicates clients copy today (started, finished, blocker satisfied, current round and pending reviewer, begun, waiting on a person) and one checkout-to-record lookup that honours a branch prefix. Only `done` satisfies a blocker.
- [ ] The comparison script checks next actions with these negative cases, and the differences from the Rust tool are listed in the Report as intended.

## Scope

`@atelier/core` and the CLI renderer. Desk, the T3 extension and Pi adopt these facts in atelier-9gat. No new status, no acceptance state, and no change to how historical records read. From the architectural checkpoint of 2026-12-12.
