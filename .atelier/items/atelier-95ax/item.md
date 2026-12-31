---
schema: atelier.item
schema_version: 3
id: atelier-95ax
title: Add each component and its documents' health to the snapshot
status: open
mission: null
labels: []
priority: medium
blocked_by:
- atelier-vkxn
- atelier-lskr
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-31T08:06:13.557Z
---

## Goal

A snapshot (`atelier snapshot`, mission `atelier-94jg`) also says how each
part of the repository stands: every component's name, lifecycle and
`userFacing`, and its documents' health as counts, taken from the report
mission `atelier-a7yt` builds in atelier-lskr. A reader on another machine
then sees, across repositories, which documents have fallen behind their
code.

It sits in neither mission, because it needs one item from each and would
hold either mission open until the other finished. Both plans' reviews
asked for that.

## Ready for review

- [ ] A test declares a component with a document behind its code and finds the component, its flags and the counts in the snapshot.
- [ ] A repository that declares no components gives the snapshot it gave before, with no empty section.
- [ ] The schema in `ts/README.md` is extended, and its version says whether a reader of the first form still reads this one.

## Scope

In: the snapshot's projection and schema. Out: the report itself, and
anything in a reader of snapshots.
