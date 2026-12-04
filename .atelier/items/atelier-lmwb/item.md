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

The Desk and `atelier merge` should decide which branches change a mission's plan with one function, so a change to that rule cannot leave the Desk showing an amendment `merge` does not see, or missing one it does. Today the rule is `plans_changed` in `crates/atelier-cli/src/merge.rs`, private to the CLI, and `plan_changes` in `crates/atelier-desk/src/read.rs` (from atelier-0c7j) composes the same core calls beside it: the fork from the base, whether the mission there is agreed, `plan_diff`, and the case of an old draft written open. Everything after that step is already shared (`PlanChange::read(..).standing(..)`).

## Done when

- [ ] `atelier_core::plan` gives the rule: for a branch's fork and head, the missions whose plan it changes, with what it changes and whether each is an amendment.
- [ ] `atelier merge` and the Desk's Proposed and Mission reads both call it, and neither restates it.
- [ ] The tests of `crates/atelier-desk/tests/plans.rs` and merge's own plan tests pass unchanged.

## Scope

`crates/atelier-core/src/plan.rs`, `crates/atelier-cli/src/merge.rs` and `crates/atelier-desk/src/read.rs`. No change to what either shows or judges.
