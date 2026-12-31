---
schema: atelier.item
schema_version: 3
id: atelier-ekqo
title: Tell the implementer and the reviewer when a change touches a userFacing component
status: open
mission: atelier-a7yt
labels: []
priority: medium
blocked_by:
- atelier-mob2
- atelier-lskr
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-31T07:46:59.723Z
---

## Goal

A change that touches a `userFacing` component says so where the two
people who can act on it read: the implementer's `status`, and the
reviewer's brief beside the component's standards. The line names the
component and what the repository says to run before such work lands, a
string the component declares. `atelier docs` lists merged items that
touched a `userFacing` component and whose Report says nothing of a
usability run, as a queue for the gardener to sample. A Report may say
`usability: not applicable`, since builds, tests and refactors touch such a
directory without changing a screen.

It adds no gate, because a flag cannot run a usability check and cannot
tell a real run from a claimed one (`decisions.md`, 7). The queue is the evidence for deciding later whether a line is
enough.

## Ready for review

- [ ] Tests show the line in `status` and in the brief for a change that touches a `userFacing` component, and its absence otherwise.
- [ ] `atelier docs` lists the items in the queue, by ID, and tests show that an item whose Report describes a run, and one that says `usability: not applicable`, are not listed.
- [ ] `merge` and `gate` decide exactly as before: a test merges such an item with no usability section.

## Scope

In: `status`, the review brief, the report.

Out: starting any agent, and reading or judging a usability report.
