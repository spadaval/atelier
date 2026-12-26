---
schema: atelier.item
schema_version: 3
id: atelier-jz1b
title: Migrate open items in this repository from Done when to Ready for review
status: open
mission: null
labels: []
priority: medium
blocked_by:
- atelier-en75
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-10T21:31:22.262936486Z
---

## Goal

Mechanically migrate all currently open items (stored status `open`, `ready`, or `draft`, skipping any item that currently has an unmerged branch) in `.atelier/items/*/item.md` from `## Done when` to `## Ready for review`, once `atelier-en75` confirms `atelier 0.12.0` is installed on the host.

## Done when

- [ ] Installed `atelier --version` on the host is `>= 0.12.0` before any record is edited.
- [ ] Every item on `master` with stored status `open`, `ready`, or `draft` and no unmerged item branch has its level-2 heading `## Done when` replaced with `## Ready for review` (heading line only; front matter, stored status, and all other bytes preserved verbatim).
- [ ] Historical `done` and `dropped` items are left untouched.
- [ ] Zero eligible open items on the branch still have `## Done when`, and `atelier check` passes cleanly.

## Scope

Record-only migration under `.atelier/items/` in this repository (landed on a backlog branch via `atelier publish` or an item branch once `atelier-en75` is done). No code changes.

## No longer blocked (2026-12-26)

The home host, whose installed tool reads these records, runs the Bun
0.13.0 since 2026-12-24, and astromech's CI builds 0.13.0. The work host has
not been through the cutover: it keeps its older tool, skill and records
until atelier-7w9s converts it, so it does not hold this back.
