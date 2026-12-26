---
schema: atelier.item
schema_version: 3
id: atelier-lmwb
title: Give the Desk merge's own rule for which branches change a plan
status: open
mission: null
labels: []
priority: medium
blocked_by: []
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-04T07:02:08.453448213Z
---

## Goal

The Desk and `atelier merge` should decide which branches change a mission's plan with one function, so a change to that rule cannot leave the Desk showing an amendment `merge` does not see, or missing one it does. In the Bun tool, merge reads it from core: `branchChanges` in `ts/packages/core/src/changes.ts` and `planGate` in `ts/packages/core/src/amendment.ts`, called by `ts/packages/delivery/src/merge.ts`. The Desk restates it: `planChanges` in `ts/packages/server/src/read.ts` diffs the fork and head itself and judges membership with its own `ofMission` ("as Rust's `of_mission` judges it"). Plan standing is already shared (`planStanding` in `ts/packages/core/src/standing.ts`). The Rust version of both lived in `crates/` until 694df136d.

## Done when

- [ ] `@atelier/core` gives the rule: for a branch's fork and head, the missions whose plan it changes, with what it changes and whether each is an amendment.
- [ ] `atelier merge` and the Desk's Proposed and Mission reads both call it, and neither restates it.
- [ ] The Desk's plan tests in `ts/packages/server/test/` and merge's own plan tests in `ts/packages/delivery/test/merge.test.ts` pass unchanged.

## Scope

`ts/packages/core/src/changes.ts` and `amendment.ts`, `ts/packages/delivery/src/merge.ts` and `ts/packages/server/src/read.ts`. No change to what either shows or judges.
