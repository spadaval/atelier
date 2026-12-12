---
schema: atelier.item
schema_version: 3
id: atelier-femt
title: 'Desk stop reaches the forge: push the drop and close the pull request'
status: open
mission: atelier-lbf7
labels: []
priority: medium
blocked_by:
- atelier-c63p
- atelier-00p7
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-12T08:48:18.662886486Z
---

## Goal

Carry the Desk's stop to the forge: push the drop and close the plan's pull request, through the forge adapter delivery provides (atelier-00p7), so a stop reaches both the record and the forge state.

## Done when

- [ ] The `Forge` interface from atelier-c63p is implemented on the delivery forge adapter. A stop pushes the drop without force and closes the branch's pull request with a comment naming the caller and the reason.
- [ ] Tests against a controlled transport cover a push the remote refuses, a branch with no pull request, a `gh` failure that the response names with the command that finishes the stop, and a plan that merged in the meantime.
- [ ] The page shows a stop as pending until a pull-request list read with the drop fetched confirms it, as the Rust service does (`docs/architecture/desk.md`, The stop). `desk/live/action-is-a-record.ts` passes against this service.

## Scope

Blocked by atelier-2463 in place of atelier-00p7, which is still proposed on atelier-2463's branch. Point the blocker at atelier-00p7 once it is on the base.
