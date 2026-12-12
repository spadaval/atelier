---
schema: atelier.item
schema_version: 3
id: atelier-00p7
title: 'Merge through the forge: pull requests, CI on the head, the forge''s merge and publish'
status: building
mission: atelier-lbf7
labels: []
priority: medium
blocked_by:
- atelier-2463
implementers:
- thread:delegated-task:command%3Amcp%3A631779df-f873-40c3-bce2-bea7b8419eb5%3Adelegate-task%3Aa5beb727-24cd-40d0-9ca2-949e983676e3
ready: null
trivial: null
caused_by: null
created_at: 2026-12-12T07:09:19.126819912Z
---

## Goal

Let `atelier-next merge` land work in a repository whose base merges through its forge, and let `publish` land backlog records in one command, so this repository can deliver with the new CLI. atelier-2463 lands branches only on a base with no forge, and refuses a forge's base.

## Done when

- [ ] Exercise the forge adapter with a controlled transport, never a live forge: head identity, finding or opening the pull request, CI outcomes and the bounded wait, and the forge's merge with its refusals (behind, blocked, conflicting, merged late). Catch the local base up after the merge, close the pull requests of items the branch dropped, and delete the merged branch on the remote under a lease.
- [ ] Judge CI only on a run of the branch's head, or of an earlier commit the head differs from only in item and mission records, and wait when the forge has none yet (atelier-hlvq). A test covers a head pushed after a failed run of the commit before it.
- [ ] Before the gate, fetch the owner branches of items the branch closes and the settlement claim refs (`refs/atelier/settlements/<item>/<finding>`, from atelier-xzg8), and push those refs with the branch in submit, so two clones cannot settle one finding twice. Or show in the Report that a second settlement already conflicts at merge, and test that.
- [ ] Port `publish` (lead, set, drop, close and bare publish, with `--resume`) on the same merge path, in a private worktree it records and locks.
- [ ] Test the assembled workflow from creation to closure against a controlled forge, and document each intentional difference from the Rust `atelier merge`.

## Scope

`ts/packages/delivery` and the CLI's `merge`, `submit` and `publish`, and their tests. No live calls to GitHub from tests. Setup, worktrees and prune are atelier-65c9's; the check switch and components are atelier-szn3's.
