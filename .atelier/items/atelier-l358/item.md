---
schema: atelier.item
schema_version: 3
id: atelier-l358
title: "Decide whether to delete the five read routes no client calls: /api/motion, /api/proposed, /api/disputed, /api/threads and /api/checks"
status: open
mission: null
labels: []
priority: low
blocked_by:
- atelier-lb8m
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-26T14:22:49.557Z
---

## Goal

Decide whether `GET /api/motion`, `/api/proposed`, `/api/disputed`,
`/api/threads` and `/api/checks` should stay in `atelier-server`. The web
app in `desk/` calls all five today, and nothing else does: the T3
frontend's source sends none of them. atelier-w6hj deletes the web app and
leaves these routes alone, because the direction for it listed what to
delete and these were not on the list.

This item is blocked by atelier-lb8m, the last item of atelier-w6hj. Until
that is done the web app may still be in use, and deleting any of the five
would break it. Nothing here starts before then.

They are not free to keep: each has a reader in
`ts/packages/server/src/read.ts`, types, tests and a section of the
reference, and atelier-lmwb is about the read behind one of them. They are
not free to delete either: a view the T3 frontend may want next (what is in
motion, what is disputed) would read exactly these.

## Ready for review

- [ ] Sumeet or the lead of the T3 frontend's work has said which of the
  five a planned view needs.
- [ ] The rest are deleted with their readers, types, tests and reference
  sections, or this item is closed saying all five stay and why.

## Scope

`ts/packages/server` and its reference document. Not in: any route the T3
frontend calls.
