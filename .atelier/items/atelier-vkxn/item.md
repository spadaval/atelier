---
schema: atelier.item
schema_version: 3
id: atelier-vkxn
title: Print one repository's state as a compact snapshot with atelier snapshot
status: building
mission: atelier-94jg
labels: []
priority: high
blocked_by: []
implementers:
- thread:delegated-task:command%3Amcp%3Ab99b72df-d954-44ed-b081-84ce72e604b1%3Adelegate-task%3A368abb3f-448b-4f5c-8c6d-c54628b00013
ready: null
trivial: null
caused_by: null
created_at: 2026-12-31T07:50:15.563Z
---

## Goal

`atelier snapshot` prints one repository's state as a small JSON document
that answers, without the repository: what is going on, what waits on a
person, and what is next. It reads as `status` reads, with the branches,
so a plan in review and an item in review are in it. `decisions.md`, 3, is
the list of what it holds and what it never holds.

It is the walking skeleton of the mission and is useful alone: anyone with
a checkout can run it.

## Ready for review

- [ ] The **shape** test passes, and `ts/README.md` gives the schema with an example taken from this repository.
- [ ] The **nothing-private** test passes: no path on a host, no tailnet name and no thread address survives from a title or a lead, a title that names a route such as `/api/history` is kept whole, and this repository's snapshot is under 20 KB.
- [ ] `atelier snapshot --at <revision>` gives the base-only view for a caller with no branches, and the snapshot says which view it is.
- [ ] The command changes no record and needs no network.

## Scope

In: the command, its projection in `@atelier/core`, its tests, the schema
in `ts/README.md`.

Out: sending (atelier-u50w), components, and the records under
`.atelier/work/`.
