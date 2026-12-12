---
schema: atelier.item
schema_version: 3
id: atelier-4gdy
title: Say in docs/product.md that the tool refuses an empty or whitespace-duplicate root check and counts hidden submodule changes
status: open
mission: null
labels: []
priority: medium
blocked_by: []
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-09T04:00:43.158645743Z
---

## Goal

`docs/product.md` says what 0.11.0 does to a repository that has not opted in to components, in the two places it is silent today. `CHANGELOG.md`'s `[0.11.0]` entry has both, checked against the binary; the product document should not leave a reader to find them in the changelog. The implementer of `atelier-w9aa` found the gap, and it was outside that item's Scope.

After the cutover the document describes the Bun tool, so each rule is stated as it behaves. From its code it keeps both: `parsePolicy` in `ts/packages/delivery/src/checks.ts` refuses an empty `run` and two checks of one identity, and `changedPaths` in `ts/packages/core/src/git.ts` passes `--ignore-submodules=none`. Where it refuses the first (at `merge` only, or also in `status`, `list` and `check` with the exit codes below) is not checked yet; the doc says what the build does.

1. **Root checks are validated when the config is read.** A root `[[merge_check]]` whose `run` is empty or only whitespace, or two unnamed root checks whose `run` differ only in whitespace, make the config invalid. `status` and `list` exit 2 and `check` exits 1, with "merge_check 1: `run` is empty" or "merge_check 2: `<run>` names another check too, so ATELIER_SKIP could not tell them apart". The Desk reports the repository's error through its API. 0.10.0 accepted both. Two unnamed checks with a byte-identical `run` stay allowed.
2. **Diffs count hidden submodule pointers.** The diffs that decide which merge checks run, whether a branch holds only records, whether an ancestor's CI run can be reused, and what changed since approval count a changed submodule pointer whatever `.gitmodules` or local Git config says to ignore (`docs/design.md` says so near its Components section; `docs/product.md` does not).

## Done when

- [ ] `docs/product.md` states both rules where a reader would look: the first with the configuration reference for `[[merge_check]]`, the second with what counts as a record-only branch and with "Which checks a merge runs". Each sentence is confirmed against the Bun `atelier` built from `ts/` in the same tree, in a scratch repository.
- [ ] No other sentence in `docs/product.md` or `README.md` says a root check's `run` is unvalidated or that Git's submodule ignore settings are honoured.

## Scope

In: `docs/product.md`, and `README.md` if a sentence there needs it.
Out: behaviour changes.
