---
schema: atelier.item
schema_version: 3
id: atelier-lskr
title: Report each declared document's drift, dead paths and dead cross-repository links with atelier docs
status: building
mission: atelier-a7yt
labels: []
priority: medium
blocked_by:
- atelier-mob2
implementers:
- thread:delegated-task:command%3Amcp%3A7bcf67fd-b536-4f07-a7f2-59ec93b744c8%3Adelegate-task%3Aa636af30-d81b-4a8b-bc63-b905c02a95ca
ready: null
trivial: null
caused_by: null
created_at: 2026-12-31T07:46:56.730Z
---

## Goal

`atelier docs` prints a report that stops nothing: for each document a
component declares, the commits that touched the component's paths since
the document last changed, or since the `verified_at` date in its front
matter when that is later; repository paths written in a declared document
that do not exist; and `atelier://` links whose target is gone, read from
checkouts the reader has granted. The gardener's procedure names the
command.

It comes before the check (atelier-4xxn) on purpose. What a contract should
ask is a matter of taste, and a report over real repositories is something
the owner can look at. The lead sends him this item's first report for this
repository and one other, and carries on.

What this owes the Outcome: the **report** criterion. It is aimed at the
document defects this repository's history does show, which are about
meaning: about 20 findings on retired behaviour still described or a
procedure that no longer works (`decisions.md`, 5 and 6). A count of
commits behind cannot say a document is wrong; it says where to read
first. `verified_at` is optional, so an ordinary change never has to touch
a document's front matter.

## Ready for review

- [ ] The tests of the **report** criterion pass: a component that changes after its document is listed with the count and the newest three commits, and a later `verified_at` clears it.
- [ ] With `--links --sources <file>`, a link to another repository is resolved through `resolveProjectLink` from a checkout the reader has granted, and a key the reader has not bound is listed as not checked, never as broken. Nothing is fetched.
- [ ] A path in a code fence, a package-relative shorthand and a path under a heading the document marks as history are not listed as dead, or the Report says how many such false alarms the first run on this repository gave and what was done.
- [ ] The command exits zero whatever it finds, and no hook, `check` or `merge` calls it.
- [ ] `atelier guide procedure/garden` names the command, changed under the authoring rules of `docs/product/agent-factory.md`.
- [ ] The Report holds the first real report for this repository.

## Scope

In: the command, its tests, the garden procedure's one mention,
`docs/product.md`.

Out: failing anything (atelier-4xxn); the `userFacing` count (atelier-ekqo).
