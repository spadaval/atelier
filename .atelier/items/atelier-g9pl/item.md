---
schema: atelier.item
schema_version: 3
id: atelier-g9pl
title: Refuse a record operation while the checkout is in the middle of a merge, rebase or cherry-pick
status: changes_requested
mission: atelier-lbf7
labels: []
priority: medium
blocked_by: []
implementers:
- thread:delegated-task:command%3Amcp%3A846e0a8b-e103-488b-9b60-9ccf4ece2a9d%3Adelegate-task%3Aa4117264-dea0-49de-9c47-12168f1196fa
ready: null
trivial: null
caused_by: null
created_at: 2026-12-12T07:38:36.880115890Z
---

## Goal

A record operation never moves a branch underneath an unfinished Git operation in its checkout.

## Done when

- [x] Every operation that commits refuses, before writing, when the checkout that has the branch out is in the middle of a merge, rebase, cherry-pick, revert or bisect, and names the state and how to finish or abort it.
- [x] A test reproduces the case found in atelier-vl73, where `close` committed onto a branch under an unfinished merge, and a control fails when the guard is removed. An operation on a branch no checkout has out still works.

## Scope

`@atelier/core`'s write path. Found while atelier-vl73's implementer resolved a merge conflict; nothing was lost that time.

## Report

A record operation now refuses, before it builds anything, when a checkout has its branch in the middle of a merge, rebase, `git am`, cherry-pick, revert or bisect. Before this, `close` could commit onto a branch whose checkout was resolving a merge conflict, as happened in atelier-vl73.

The guard is `refuseUnfinished` in `ts/packages/core/src/commit.ts`, called from `commitChange`, which every operation that commits goes through. It fails with `WriteRefused` reason `unfinished`. The message names the checkout, the branch, the operation and the commands that finish or abort it. For a merge it reads: `<checkout> has backlog/x in the middle of a merge, so nothing was written; finish it with git commit or abort it with git merge --abort, then repeat the command`, with each command in backticks. A bisect is told to end with `git bisect reset`.

A rebase and a bisect detach HEAD, so `git worktree list` does not show the branch for them. The guard reads the branch from Git's own state instead: `rebase-merge/head-name` or `rebase-apply/head-name` for a rebase, `BISECT_START` for a bisect. A cherry-pick or revert of several commits, or one made with `--no-commit`, can leave no `CHERRY_PICK_HEAD` or `REVERT_HEAD`, so the guard also reads `sequencer/todo` (added in round 2 for finding 1-zr0w.1). Operations can nest, as a cherry-pick on the detached HEAD of a bisect, so the guard lists every unfinished operation in a checkout and refuses if any of them holds the branch, naming the innermost that does (round 3, finding 2-5jl4.2). Only checkouts that have the branch out or are detached are inspected, one `git rev-parse --absolute-git-dir` each.

Evidence:

- `ts/packages/core/test/unfinished.test.ts` reproduces the atelier-vl73 case: an item filed on `backlog/a-proposal`, a checkout of that branch stopped in a conflicted `git merge master`, and `close` on the item. `close` is refused, the branch tip is unchanged, and after `git merge --abort` the same `close` commits. The same test runs for a rebase, cherry-pick, revert and `git am`, for a conflicted `cherry-pick --no-commit` of two commits, and for a revert sequence whose first step was committed by hand. Each also checks that the checkout's status is unchanged. Separate tests cover a detached bisect, and a conflicted `cherry-pick --no-commit` sequence on that bisect's detached HEAD, which the round 2 code let through.
- Control: with the `refuseUnfinished` call commented out, all eight refusal tests fail and only the other-branch test passes. With only the `sequencer/todo` check disabled, exactly the two sequence tests fail.
- An operation on a branch no checkout has out still works: with a checkout mid-merge on `backlog/a-proposal`, `close` on `backlog/other` commits.
- `bun run typecheck` passes, and `bun test` in `ts/packages/core` passes (162 pass, 1 skip, 0 fail).
- `ts/README.md` lists the new reason, and the `claimed` reason it was missing.

Limitations:

- The check runs before the branch moves, so it does not close a race with a merge started in the moment between the check and `update-ref`.

### Responses

- 1-zr0w.1: fixed in 40b4ed3221ecbc6b5283df9c5134776c022d1776
- 2-5jl4.2: fixed in b218deee676b11c49369f4b9670a8f1c20ff9d52
