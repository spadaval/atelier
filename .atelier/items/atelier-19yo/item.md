---
schema: atelier.item
schema_version: 3
id: atelier-19yo
title: Add each component and its documents' health to the snapshot
status: open
mission: atelier-94jg
labels: []
priority: medium
blocked_by:
- atelier-vkxn
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-31T07:50:20.173Z
---

## Goal

A snapshot also says how each part of the repository stands: every
component's name, lifecycle and `userFacing`, and its documents' health as
counts, taken from the report `atelier-a7yt` builds (atelier-lskr). A
reader then sees, across repositories, which documents have fallen behind
their code.

It waits for atelier-lskr, which is in another mission. The lead of this
mission adds that blocker when it leads, or leaves this item open for
whoever comes after atelier-lskr lands.

## Ready for review

- [ ] A test declares a component with a document behind its code and finds the component, its flags and the counts in the snapshot.
- [ ] A repository that declares no components gives the snapshot it gave before, with no empty section.
- [ ] The schema in `ts/README.md` is extended, and its version says whether a reader of the first form still reads this one.

## Scope

In: the snapshot's projection and schema. Out: the report itself.
\n