---
schema: atelier.item
schema_version: 3
id: atelier-cpfn
title: atelier merge fails with a bare 'invalid utf-8 sequence' when the branch holds a file name that is not UTF-8
status: dropped
mission: null
labels: []
priority: medium
blocked_by: []
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-09T00:59:34.581765922Z
---

## Goal

`atelier merge` of an approved item whose branch adds a file named `api/bad-\xff-name` (a byte that is not UTF-8) exits 2 with `atelier: invalid utf-8 sequence of 1 bytes from index 83`, naming no path. Found by `atelier-nxxq`'s tests in a scratch repository with `components = true`. Several of the CLI's Git listings decode strictly (`git::changed_from_base`, `git::changed` and `git::uncommitted` in `atelier-core/src/git.rs`, all through `listing`), while selection's `git::diff_paths` decodes lossily. The `atelier-g0o7` rule in `.atelier/missions/atelier-8sic/architecture.md` is that a listing keeps an unrelated non-UTF-8 name from breaking a command, or fails closed with a message that names the path. Which listing fails here is not yet pinned down.

## Done when

- [ ] `atelier merge` of an item whose branch holds a file name that is not UTF-8 either merges, or refuses with a message that names the path, as `.atelier/missions/atelier-8sic/architecture.md` requires; a test in `crates/atelier-cli/tests/` covers it.
- [ ] Each Git listing in `atelier-core/src/git.rs` that `merge`, `status` or `review` read paths from says in its doc comment which of the two it does, decode lossily or refuse naming the path.

## Scope

In: `crates/atelier-core/src/git.rs`, the callers in `crates/atelier-cli/src/merge.rs` and `crates/atelier-core/src/repo.rs`, and their tests.
Out: changing glob matching to bytes (declined by the lead for `atelier-wtdg`).

## Report

Dropped: Done in the Bun tool: Git.changedPaths in ts/packages/core/src/git.ts escapes a name that is not UTF-8 instead of failing, and ts/packages/delivery/test/merge.test.ts and ts/packages/core/test/reader.test.ts cover the merge and the read.
