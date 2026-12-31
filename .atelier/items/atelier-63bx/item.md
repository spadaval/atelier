---
schema: atelier.item
schema_version: 3
id: atelier-63bx
title: Have the forge refuse a merge whose base moved after merge's last read
status: open
mission: null
labels: []
priority: low
blocked_by: []
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-31T11:53:58.152Z
---

## Goal

`atelier merge` fetches, runs the gate, the validator and the merge checks
against the base it read, reads the base once more and refuses if it moved,
and then hands the pull request to the forge. `ts/packages/core/src/forge.ts`
pins the branch's head with `--match-head-commit` and names no expected
base. So a base that moves after that last read, about lines 351 to 352 of
`ts/packages/delivery/src/merge.ts`, is merged against without its own
validator or checks having judged the change.

A reader of atelier-sabl showed it with the tests' local forge: a base B0
with a passing validator, a successor B1 whose validator refused the item,
and the forge's base advanced to B1 after the last read. The merge
succeeded with B1 as first parent and only B0's validator had run. It was
not tried against GitHub, where branch protection may already refuse a head
that is behind its base. The code is older than mission atelier-a7yt.

First find out what GitHub does with this repository's settings. If it
already refuses, record that and close this.

## Ready for review

- [ ] The item says, with the command that showed it, whether GitHub merges a pull request whose base moved after `merge`'s last read, under this repository's branch protection.
- [ ] If it does, `merge` refuses or retries when the base the forge merged into is not the one it judged, and a test with the local forge shows it.

## Scope

In: the handoff to the forge in `merge.ts` and `forge.ts`. Out: the reads
before it, which the same reader found correct.
