---
schema: atelier.item
schema_version: 3
id: atelier-3tqy
title: Let a reviewer record a verdict on a change pushed after an item was approved
status: open
mission: null
labels: []
priority: medium
blocked_by: []
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-26T11:33:10.549Z
---

## Goal

An approved item's branch can take new commits, and `atelier merge` then
merges them under the earlier approval. Nobody can review them through
Atelier: `atelier review` and `atelier verdict` refuse while the item is
`approved`, and only the holder can move it back with `atelier submit`.

Seen on 2026-12-26 with atelier-tho0. It was approved in round 1, CI then
failed, and the fix changed how the core package feeds input to Git, code
outside the item's Scope that every command runs. `atelier gate` still said
the item may merge. The lead started a second reviewer, whose
`atelier review atelier-tho0` was refused; it reviewed the diff anyway and
found two real faults, which reached the implementer by message and the
Report, not by a review file.

A merge of the base into an approved branch should stay free: two items of
atelier-5t88 needed one and neither needed a new review. The gap is a change
to the item's own files after approval.

Decide what should happen and build it. Options to weigh, not a
requirement: let a non-author open a further round on an approved item;
have the gate say which commits came after the approving round, and what
they touch outside `.atelier/`, so the lead decides; or make such a commit
return the item to review.

## Ready for review

- [ ] A reviewer who did not write the change can record a verdict and
  findings on commits pushed after an approval, without the holder acting
  first.
- [ ] `atelier gate` or `atelier merge` says when the branch has commits
  after its approving round that change files outside the records, and a
  merge of the base alone still passes without a new review.
- [ ] Tests cover both.

## Scope

The lifecycle and gate in `ts/packages/core` and the workflow's guidance.
