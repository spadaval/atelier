---
schema: atelier.item
schema_version: 3
id: atelier-65c9
title: Set up clones, manage worktrees and prune landed branches with the new CLI
status: building
mission: atelier-lbf7
labels: []
priority: medium
blocked_by:
- atelier-2463
implementers:
- thread:delegated-task:command%3Amcp%3A631779df-f873-40c3-bce2-bea7b8419eb5%3Adelegate-task%3A3cd87af4-4371-4b1c-8e76-dda87574ff32
ready: null
trivial: null
caused_by: null
created_at: 2026-12-12T07:09:19.299200851Z
---

## Goal

Let an agent set up a clone and keep its checkouts tidy with the new CLI: hooks installed, a worktree per branch, and landed branches and checkouts removed without losing anyone's work.

## Done when

- [ ] Port `setup`: install the hooks so they run the installed tracker's checks until the cutover, and record what `setup` records today, in a disposable clone with a local bare remote.
- [ ] Port `prune` and the after-merge local cleanup: preview, then `--apply` removes clean checkouts of landed Atelier branches, clean detached checkouts at merged commits and the branches they free. It keeps the main and current checkouts, locks, dirty and unmerged work, and ignored local files such as `.env`. Each kept case has a test.
- [ ] Give the worktree commands a test for interrupted operations: a checkout left by a killed command is recognised and removed only when nothing in it is unsaved.

## Scope

`ts/packages/delivery` or a new module beside it, the CLI's `setup` and `prune`, and their tests. The forge's cleanup is atelier-00p7's.
