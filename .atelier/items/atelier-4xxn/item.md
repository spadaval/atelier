---
schema: atelier.item
schema_version: 3
id: atelier-4xxn
title: Hold a repository to the documents its components declare, in atelier check
status: open
mission: atelier-a7yt
labels: []
priority: medium
blocked_by:
- atelier-lskr
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-31T07:46:58.204Z
---

## Goal

`atelier check`, and so the pre-commit hook and `merge`, fails when a
document a component declares is missing, lacks a heading its kind
requires, or holds a relative link that does not resolve in the tree; and
when an `atelier://` link in a declared document is malformed or names a
key the repository's `atelier.ts` does not declare. Each refusal gives the
file and the line. A repository that declares no documents is asked for
none.

What this owes the Outcome: the **documents-checked** criterion, and the
kinds' required headings as `decisions.md`, "What a contract asks",
settles them after atelier-lskr's report. Whether a target in another
repository exists stays in the report: a hook must not need the network.

## Ready for review

- [ ] The five refusals of the **documents-checked** criterion each have a test that finds the file and line, and a repository with no declared documents passes.
- [ ] A link inside a code fence or to a generated path the repository lists is not checked, and the Report gives the false alarms found when the check first ran on this repository and what was done about each.
- [ ] `ATELIER_SKIP` passes the rule with a reason, as it does for every other rule of `check`.
- [ ] `docs/product.md` says what each kind requires and why.

## Scope

In: `check`, the hook's path, the kinds and their headings, the product
specification.

Out: any rule about a document nobody declared; drift and age, which stay
a report.
