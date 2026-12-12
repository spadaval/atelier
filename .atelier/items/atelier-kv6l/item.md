---
schema: atelier.item
schema_version: 3
id: atelier-kv6l
title: Settlement claim refs and owner branches travel through the forge, so two clones cannot settle one finding twice
status: building
mission: atelier-lbf7
labels: []
priority: medium
blocked_by:
- atelier-00p7
implementers:
- thread:delegated-task:command%3Amcp%3Afd209648-f0eb-4e82-bb45-9c6039ffed64%3Adelegate-task%3A46736807-31e5-4a75-bf89-50a388f08605
ready: null
trivial: null
caused_by: null
created_at: 2026-12-12T09:52:23.532964596Z
---

## Goal

Keep a deferred finding from being settled twice when two clones settle it on different branches. atelier-xzg8 claims each settlement with the ref `refs/atelier/settlements/<item>/<finding>`, but that ref lives only in the clone that wrote it. Split from atelier-00p7, whose forge merge this builds on.

## Done when

- [ ] Before the gate, `merge` fetches the owner branches of items the branch closes, and the settlement claim refs, from the forge's remote. A remote it cannot read holds the merge; it never passes it.
- [ ] `submit` pushes the branch's settlement claim refs with the branch, without forcing, so a second clone's claim of the same finding is refused by the remote.
- [ ] Or the Report shows that a second settlement of one finding already conflicts at merge, with a test of two clones that proves it.

## Scope

`ts/packages/delivery` and the CLI's `merge` and `submit`, and their tests, against local bare remotes and the controlled forge from atelier-00p7.
