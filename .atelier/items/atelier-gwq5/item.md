---
schema: atelier.item
schema_version: 3
id: atelier-gwq5
title: Add one-shot atelier publish for backlog record changes and safe ownership-based cleanup (atelier prune and post-merge sweep)
status: in_review
mission: atelier-wrwr
labels: []
priority: high
blocked_by:
- atelier-7xbs
- atelier-s2ho
implementers:
- thread:delegated-task:command%3Amcp%3A5d096ad4-7f38-4d7e-ab43-e35a8e69fffc%3Adelegate-task%3A3cec47ee-9c4c-4e90-b32a-907e41d00ea6
ready: null
trivial: null
caused_by: null
created_at: 2026-12-04T04:04:35.989253173Z
---

## Goal

Eliminate the 7-command `backlog/` ceremony with an explicit `atelier publish` command and add safe, ownership-aware cleanup (both automatic post-merge cleanup for proven Atelier-owned artifacts and an explicit `atelier prune` command that clears stale local done-branch and detached merged worktrees + landed Atelier branches without ever risking T3 worktrees, caches, dirty checkouts, or active 0-commit `backlog/` branches). See `.atelier/missions/atelier-wrwr/architecture.md` and `decisions.md`.

## Done when

- [x] `atelier publish` works one-shot from any checkout (including the base checkout) for single-command record changes (`lead`, `set`, `drop`, `close <item> <result>`): fetches base, creates a unique `backlog/` branch in a private temp worktree under `.git/` with durable ownership metadata and a per-operation lock, applies the planning mutation + whitespace trim, commits only its written paths, lands via the normal merge/forge path, fast-forwards a clean base checkout, and removes the temp worktree and branch on success.
- [x] Bare `atelier publish` on an existing `backlog/` branch normalizes changed `.atelier/` Markdown files, commits explicit/staged record changes (never scooping up unrelated dirty files), and lands + cleans up in one step, serving batches, `new`, `new --from` (whose `Done when` and `Scope` are authored first), and `close <mission>` (whose `## Result` is written first). Base-checkout refusals for single-command record operations print the exact `atelier publish ...` command.
- [x] On exit status 3 (forge pending/blocked) or failure, `atelier publish` keeps the pushed branch, pull request, and ownership metadata, releases its lock, and prints the exact resume command so retrying lands the existing branch without duplicating items or opening a second pull request.
- [x] Merge-check checkout cleanup (both stale-checkout sweep and normal exit after a successful merge) removes only its own checkout registration rather than running clone-wide `git worktree prune`, preserving unrelated unavailable worktree registrations.
- [x] Post-merge/post-publish automatic cleanup deletes only positively landed Atelier-convention local branches not checked out anywhere (never active 0-commit `backlog/` branches, `t3/*`, or `base_branch`) and proven Atelier temp publish worktrees (unlocked, landed, strictly clean), and prints `git worktree remove <path>` for the caller's detached checkout.
- [x] `atelier prune` lists candidates by default (dry-run) and removes them with `--apply`: (a) clean worktrees outside `~/.t3/worktrees/` and `~/.cache/` (not main/current, unlocked) checked out on a `done`/`dropped` Atelier item/mission branch or positively merged `backlog/*` branch; (b) clean detached worktrees outside `~/.t3/worktrees/` and `~/.cache/` (not main/current, unlocked, `HEAD` merged into base, zero unattached commits); and (c) positively landed Atelier local branches not checked out anywhere. Worktree cleanup allows only recognized disposable build/dependency directories (such as `target/` or `node_modules/`) among git-ignored files and retains any worktree holding modified tracked files, untracked non-ignored files, or unrecognized ignored local files (such as `.env` or `.atelier/hook-config.local.json`). `atelier prune` reports why every kept entry was skipped (naming any unrecognized ignored file), and `status`'s pile-up count tracks only `prune`-eligible resources.
- [x] CLI integration tests cover: one-shot `atelier publish` from `master`, bare `atelier publish` on a backlog branch, exit-3 interruption + resume during a concurrent merge without duplicate items/PRs, ordinary merge preserving an unrelated unavailable worktree registration, and a clone-shaped `atelier prune` fixture proving removal of done-branch and clean detached merged worktrees containing only disposable build output (`target/`) plus landed Atelier branches while preserving a detached merged worktree containing an ignored local config file (`.env`, with the skip reason shown in dry-run) as well as active 0-commit `backlog/` branches, `t3/*`, simulated `~/.t3/worktrees/` and `~/.cache/`, dirty checkouts, unmerged spikes, and clearing `status`'s pile-up count.

## Scope

`publish`, `prune`, merge cleanup, status pile-up reporting, base-checkout refusal wording, and CLI integration tests in `crates/atelier-cli/` and `crates/atelier-core/`.

## Report

`atelier publish` lands a record change through the existing merge checks and forge PR. A one-shot publish records its command and starting commit, then runs the ordinary record writer in its private worktree. An unchanged command or a clean refusal releases the branch and worktree immediately. Its operation lock spans the forge request. After a pending merge or interruption, `--resume` continues on the recorded branch. It accepts a conflict resolution that merges the base into the prepared head. An open PR whose mergeability is still `UNKNOWN` returns exit 3. If protection requires an updated base, resuming incorporates it in the private checkout.

Bare publish accepts authored records on a backlog branch, checks newly filed items for a written Done when and Scope, and trims changed Markdown. A partially staged record or an unrelated dirty file stops the batch before it commits.

`atelier prune` and the status pile-up count use the same landing and checkout checks. The automatic sweep uses stricter rules for private publish worktrees. Merge checks now remove their own Git worktree registrations individually.

Formatting and all-target Clippy passed. The locked CLI and core test run passed all 459 selected tests. The separately run 200-branch timing test passed, and `target/debug/atelier check` validated 304 items, 20 missions, and the configuration. Fixtures exercised publishing from the base, resuming a single PR after a concurrent merge, replaying a write after a failed commit hook, preserving untouched legacy whitespace, reporting the record command’s result from a detached caller, and keeping unavailable registrations, local config files, active branches, and protected worktrees. Prune removal was exercised in temporary Git repositories.

### Responses

- 1-bae4.1: fixed in bff7c36b4
- 1-bae4.2: fixed in bff7c36b4
- 1-bae4.3: fixed in bff7c36b4
- 1-bae4.4: fixed in bff7c36b4
