---
schema: atelier.item
schema_version: 3
id: atelier-qqgo
title: Let check, docs and affected read a branch's first atelier.ts before the base has one
status: open
mission: null
labels: []
priority: medium
blocked_by: []
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-31T22:03:55.432Z
---

## Goal

A repository that is adopting Atelier cannot look at its first `atelier.ts`
before it merges. On a branch whose base has no `atelier.ts`, `atelier
check`, `atelier docs` and `atelier affected` each refuse with "<commit> has
no atelier.ts: this is not an Atelier repository there". Only `atelier check
--at HEAD` reads the branch's file, and the refusal does not name it.
`docs/product.md` says `docs` reads the checkout so that a branch can look
at a declaration before it merges, which does not hold for the first one.

It was found on 31 December 2026 when a repository with no Atelier records
adopted `atelier.ts` for its components and documents (mission atelier-a7yt,
atelier-21lk): its author could run the document check only with `--at
HEAD`, and could see `atelier docs` only on a scratch copy with the branch
merged. The refusal comes from `ts/packages/core/src/trust.ts`.

Either those three commands read the checkout's file where the base has
none, as the pre-commit hook already lets through the commit that first
adds `atelier.ts`, or the refusal names `atelier check --at HEAD` and says
that `docs` and `affected` work once the file is on the base. Running a
file the base has not accepted is a question of trust: read
`.atelier/missions/atelier-a7yt/decisions.md`, 1 and 2, before choosing.

## Ready for review

- [ ] A test builds a repository whose base has no `atelier.ts` and a branch that adds one, and shows what `check`, `docs` and `affected` do there: each reads the branch's file, or each refusal names what does.
- [ ] An untrusted clone still runs no file of the repository.
- [ ] `docs/product.md` says which.

## Scope

In: the three commands on a branch older than the base's first `atelier.ts`.

Out: any change to what a trusted clone runs once the base has the file.
