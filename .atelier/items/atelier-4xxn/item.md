---
schema: atelier.item
schema_version: 3
id: atelier-4xxn
title: Hold a repository to the documents its components declare, in atelier check
status: building
mission: atelier-a7yt
labels: []
priority: medium
blocked_by:
- atelier-lskr
implementers:
- thread:delegated-task:command%3Amcp%3Aa101bc86-29ad-4516-94db-a33164aa5b53%3Adelegate-task%3A07bdcc40-54a2-4553-a5b1-8131c3d310f4
ready: null
trivial: null
caused_by: null
created_at: 2026-12-31T07:46:58.204Z
---

## Goal

`atelier check`, the pre-commit hook and `merge` each refuse when a
document a component declares is missing, lacks a heading its kind
requires, or holds a relative link that does not resolve in the tree; and
when an `atelier://` link in a declared document is malformed or names a
key the repository's `atelier.ts` does not declare. Each refusal gives the
file and the line. A repository that declares no documents is asked for
none.

What this owes the Outcome: the **documents-checked** criterion, with the
kinds' required headings as `decisions.md`, 5, gives them, unless the owner
has answered that fork otherwise by then. Whether a target in another
repository exists stays in the report: a hook must not need the network.

This check is small on purpose. One of 758 past findings here was
something it would have caught, so it must cost an ordinary change
nothing: it reads declared documents only, and a repository that declares
none never meets it.

## Ready for review

- [ ] The five refusals of the **documents-checked** criterion each have a test that finds the file and line, and a repository with no declared documents passes.
- [ ] A link inside a code fence or a code span is not checked, `#heading` fragments use the heading rules of `ts/packages/core/src/project-links.ts`, and the Report gives the false alarms found when the check first ran on this repository and what was done about each.
- [ ] A declaration may give its own required headings in place of its kind's, and a test shows it.
- [ ] The `links()` shell loop in the readiness procedure is deleted if `atelier check` now covers what it checked, changed under the authoring rules of `docs/product/agent-factory.md`; if it does not, the Report says what it still catches.
- [ ] The three surfaces behave as `decisions.md`, 11, says: `atelier check` reports every failure and reads no skip; the pre-commit hook and `merge` refuse under one named rule that `ATELIER_SKIP` passes with a reason; a declaration that does not parse is still "invalid input". Tests cover each.
- [ ] The **no-records-needed** test passes: `atelier check`, `atelier affected` and `atelier docs` each succeed in a repository whose only Atelier file is `atelier.ts`.
- [ ] `docs/product.md` says what each kind requires and why.

## Scope

In: `check`, the hook's path, the kinds and their headings, the product
specification.

Out: any rule about a document nobody declared; drift and age, which stay
a report.
