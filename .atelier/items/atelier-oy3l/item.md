---
schema: atelier.item
schema_version: 3
id: atelier-oy3l
title: Say how to send commits made after an item went to review, where submit refuses
status: open
mission: null
labels: []
priority: medium
blocked_by: []
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-31T22:42:46.230Z
---

## Goal

Once an item is in review, `atelier submit` refuses its holder with "<id> is
in review", and nothing says how commits made after that reach the remote
and the pull request. It happened three times in mission atelier-a7yt on
31 December 2026: a fix made before round 1 opened (atelier-4xxn,
atelier-21lk) and fixes made after an approval (atelier-lskr). Each
implementer worked out for itself that a plain `git push origin <branch>`
is the way, and one took the item over first because `submit` named the
holder.

`AGENTS.md` says code may change after an approval without a new review, so
the push is right. Make the refusal say so: name the push, and say when a
new round is needed instead (a change to the Goal, the Ready for review list
or the Scope). Or let `submit` push where the item is already in review and
no round has to open. Decide from what `submit` does today.

## Ready for review

- [ ] A test submits an item, adds a commit, and shows what `submit` then does: it pushes, or its refusal names the push and when a new round is needed.
- [ ] The implementer's procedure and `docs/product.md` say the same.

## Scope

In: `submit`'s answer for an item already in review, and the guidance that names it.

Out: what needs a new review.
