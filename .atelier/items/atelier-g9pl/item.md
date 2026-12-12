---
schema: atelier.item
schema_version: 3
id: atelier-g9pl
title: Refuse a record operation while the checkout is in the middle of a merge, rebase or cherry-pick
status: open
mission: atelier-lbf7
labels: []
priority: medium
blocked_by: []
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-12T07:38:36.880115890Z
---

## Goal

A record operation never moves a branch underneath an unfinished Git operation in its checkout.

## Done when

- [ ] Every operation that commits refuses, before writing, when the checkout that has the branch out is in the middle of a merge, rebase, cherry-pick, revert or bisect, and names the state and how to finish or abort it.
- [ ] A test reproduces the case found in atelier-vl73, where `close` committed onto a branch under an unfinished merge, and a control fails when the guard is removed. An operation on a branch no checkout has out still works.

## Scope

`@atelier/core`'s write path. Found while atelier-vl73's implementer resolved a merge conflict; nothing was lost that time.
