---
schema: atelier.item
schema_version: 3
id: atelier-2463
title: Land reviewed work safely with Git, scoped checks and forge integration
status: building
mission: atelier-lbf7
labels: []
priority: medium
blocked_by:
- atelier-svrd
- atelier-6tem
implementers:
- thread:delegated-task:command%3Amcp%3Adfd0b7ae-c174-43ae-9944-4cf45f5aac28%3Adelegate-task%3A0d1dd125-3c72-4197-9d7c-acf9f25a1398
ready: null
trivial: null
caused_by: null
created_at: 2026-12-12T03:52:38.129976678Z
---

## Goal

Let an agent land a reviewed result safely on a base with no forge, judged from one typed description of what its branch changes, with the base's own checks and policy. Landing through the configured forge is atelier-00p7.

## Done when

- [ ] Describe the records a branch changes as one typed value (raw status, effective base status and owner for each) and use it for every kind of delivery, backlog and plan branches included. A branch cannot finish another started item or close a newly claimed one, while it may still file, close or drop other records, and the check runs again on fresh refs after the merge checks. A mission branch is refused until the shared plan standing passes, the human's go-ahead included, and a branch that amends an agreed plan until `planGate` passes.
- [ ] Land an item's, a mission's or a backlog branch on a base with no forge: the merged tree from `git merge-tree`, the base's root merge checks on it, the base's validators on an item's approval, the base moved by compare-and-swap, and the merged branch cleaned up. Exercise it with disposable repositories and local bare remotes, including interrupted operations and a head or base that moves while the checks run, and keep existing work safe. `submit` pushes the item's branch to the forge's remote, never forcing.
- [ ] Run the affected checks on the intended tree using trusted policy. Demonstrate failures for changed requirements, unresolved conditions, conflicts, policy substitution and failed checks. Verify a successful retry after the cause is fixed. Each refusal has a test that fails when its guard is removed.
- [ ] Cover atelier-cpfn: a file name that is not UTF-8 merges with an item, or is named when it refuses.
- [ ] File the rest of the original item in atelier-lbf7: the forge adapter, stale CI (atelier-hlvq), settlement refs and `publish` (atelier-00p7); setup, worktrees and prune (atelier-65c9); the Bun merge checks, CI routing, the `ts/` descriptor and component-scoped checks (atelier-szn3).

## Scope

Use existing credentials only through established project tools. No live changes to external projects for tests. Delivery through a forge, setup and prune, and the check switch are the items filed above.
