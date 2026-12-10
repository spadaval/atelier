---
schema: atelier.item
schema_version: 3
id: atelier-fuzq
title: Label an item as it is filed, so a question or a bug filed on an item's branch is labelled
status: open
mission: null
labels: []
priority: medium
blocked_by: []
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-11-22T18:46:12.216917161Z
---

## Goal

An agent can file and label an item on any merging branch using `atelier new`
followed by `atelier set --labels ...` (delivered by `atelier-ga71` under
`atelier-kdnh`), and such a proposed item is visible across clones via
`atelier list --needs-human --proposed` and plain `atelier list`. Two things
remain if still wanted: optional `atelier new --labels` convenience sugar so
filing and labelling take one command, and deciding whether plain
`atelier list --needs-human` (without `--proposed`) should show proposed items
on unmerged branches. Originally filed by `atelier-u6oy`'s implementer.

## Done when

- [ ] An item filed on an item's branch can carry its labels in the commit
  that files it, for example by `new --labels a,b`, and `list
  --needs-human` in another clone shows one labelled so while it is
  proposed. A test holds it.
- [ ] `atelier new --help` and `docs/product.md` say how.

## Scope

`new`. Not `set` on an item's branch.
