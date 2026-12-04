---
schema: atelier.item
schema_version: 3
id: atelier-gwq5
title: Add one-shot atelier publish for backlog record changes and safe ownership-based cleanup (atelier prune and post-merge sweep)
status: open
mission: atelier-wrwr
labels: []
priority: high
blocked_by:
- atelier-7xbs
- atelier-s2ho
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-04T04:04:35.989253173Z
---

## Goal

Eliminate the 7-command `backlog/` ceremony and safely clean up piled-up merged Atelier branches and detached worktrees without ever violating protected `master` or risking active T3 worktrees, external caches, dirty checkouts, or active 0-commit `backlog/` branches. See `.atelier/missions/atelier-wrwr/architecture.md` and `decisions.md`.

## Done when

- [ ] `atelier publish` is added as the explicit 4th Git-acting command:
  - One-shot from any checkout (including `master`): `atelier publish lead <mission>`, `atelier publish set <id> ...`, `atelier publish drop <id|finding> --reason ...`, `atelier publish close <item> "<result>"`, and `atelier publish new "<title>" --from <finding>` allocate a unique `backlog/` branch from fetched base in a private `.git/atelier-publish-*` worktree with durable ownership metadata and a per-operation lock, run the planning mutation + validation + whitespace trim, commit exactly its reported paths, reuse `merge::merge()` (PR, local `records_at`, forge merge, clean base fast-forward), and remove the temp worktree + branch on success.
  - Bare `atelier publish` on an existing `backlog/` branch normalizes changed `.atelier/**/*.md` files, commits explicit/staged record changes (never scooping up unrelated dirty files), and merges + cleans up in one command (covering batches, hand-written `new`, and `close <mission>` with written `## Result`).
  - On exit 3 (`Outcome::NotYet`) or failure, preserves the pushed branch, PR, and ownership metadata and prints the exact resume command without duplicating items or opening a second PR.
  - Base-checkout refusals for single-command planning operations suggest the exact `atelier publish ...` line instead of `start --backlog`.
- [ ] `MergedCheckout::sweep()` uses targeted removal of stale `atelier-merge-*` directories under the merge lock instead of clone-wide `git worktree prune`.
- [ ] Post-merge/post-publish automatic cleanup deletes only local branches matching `config.named(branch)` (never `base_branch`, `t3/*`, or non-Atelier branches) that are not checked out anywhere AND have positive landing evidence (never a newly created 0-commit `backlog/` branch sitting at `base_tip`), removes only strictly clean unlocked Atelier-owned `.git/atelier-publish-*` worktrees with confirmed landing and released locks, and prints `git worktree remove <path>` for the caller's detached checkout.
- [ ] `atelier prune` (dry-run inventory by default; `--apply` to delete) safely removes only strictly clean (no staged, unstaged, untracked, or ignored files), unlocked, detached Atelier-owned or sibling `<repo>-<atelier-branch>` worktrees (excluding main/invoking checkouts, `~/.t3/worktrees/`, `~/.cache/`, external paths, symlink escapes, and unattached commits) and positively landed Atelier branches, explaining why each kept entry was kept; `status`'s `Piled up` line counts only `prune`-eligible items.
- [ ] CLI integration tests cover one-shot publish from `master`, bare `atelier publish` on a backlog branch, exit-3 interruption + resume during a concurrent merge without duplicate items/PRs, active 0-commit `backlog/` branch preservation, external/dirty/ignored-file/unattached worktree preservation, and `atelier prune` dry-run + `--apply`.

## Scope

`crates/atelier-cli/src/{main,publish,prune,merge,cleanup,commands,plan,git,output}.rs`, `crates/atelier-core/src/{say,plan}.rs`, and `crates/atelier-cli/tests/`.
