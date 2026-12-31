---
schema: atelier.item
schema_version: 3
id: atelier-6o6q
title: Say in the review brief that a component is gone when the base deleted it after the branch forked
status: open
mission: null
labels: []
priority: low
blocked_by: []
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-31T10:51:18.402Z
---

## Goal

The implementer of atelier-sff0 read, and did not reproduce, that the review
brief can call a component added when the base deleted it. The case: the
base declares a component, a branch forks, and the base then deletes the
component while the branch still declares and changes it. `reviewStandards`
in `ts/packages/cli/src/components.ts` shows components the branch's file
declares and the base's does not as ones the branch adds, so the reviewer
would be told the branch adds a component the base has just removed.

First reproduce it with a test. If it does not happen, close this with what
the test showed.

## Ready for review

- [ ] A test builds that history and shows what the brief says today.
- [ ] If the brief calls the component added, it instead says the base deleted it after the branch forked, and `docs/product.md`, "What a reviewer is told", says so.

## Scope

In: `reviewStandards` and its tests. Out: which checks a merge runs, which
`select` decides and atelier-sff0's reviewers found correct.
