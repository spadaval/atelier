---
schema: atelier.review
schema_version: 3
round: 2
commit: 271e0b07ecac4d352b83482d0859b13873f6917b
reviewers:
- thread:delegated-task:command%3Amcp%3Adabe45b6-90c7-49e0-9e25-eb6894b8f48a%3Adelegate-task%3A24c5b3c1-a4ed-4070-a9de-015a01fe8412
model: gpt-6.1-sol
verdict: changes
created_at: 2026-12-12T05:12:21.104482564Z
---


## Summary

Reviewed the commits from e2699a3a6b173e3c36cdb1060c91fdf511364fd5 through 271e0b07ecac4d352b83482d0859b13873f6917b against the five carried findings. Findings 1, 3 and 5 are fixed. Findings 2 and 4 remain open: their checked-in regressions pass, but replacement-reviewer recovery and closing a branch with a different proposed-item copy still fail.

In `ts/`, `bun run typecheck` passes. `ATELIER_BASELINE=<Rust 0.12.0 binary> bun test` passes all 59 tests, including the baseline comparison and the lifecycle tests' Rust checks. In `pi-extension/`, `node --test` passes all 13 tests. Separate disposable-repository probes reproduce both remaining failures; a positive control also confirms mission closure accepts an item filed and finished on the closing branch. The probes use the exported operations with a fresh session per call and ordinary Git to create detached reviewer checkouts or fork a backlog branch. Their steps and observed results are below.

I did not repeat the earlier round's whole-change review or historical replay. I could not independently read PR CI: T3's `pull_request_read` refused with "This thread's project has no recognised remote. Pass host or url", including when supplied the repository URL.

## Finding 1: Preserve staged record content when synchronizing a worktree
Recommendation: fix now
Was: 1-t5fn.1
Response: fixed in 4b72eae0b0c58cc1d92b690a7fb3b450b3b7da51
Now: fixed

`commit.ts` now checks the index as well as the working file before advancing the branch. The new staged-only regression passes and retains the staged Scope when the competing claim is refused with `write:dirty`.

## Finding 2: Give a stale item review a supported recovery path
Recommendation: fix now
Was: 1-t5fn.2
Response: fixed in 4b72eae0b0c58cc1d92b690a7fb3b450b3b7da51
Now: kept

Recovery works for the existing holder in the same checkout, but remains broken for a replacement reviewer in a fresh detached checkout. In `ts/packages/core/src/lifecycle.ts:799`, `disk` is deliberately undefined on takeover. The call to `refresh` at line 808 therefore supplies no expected text; its guard at lines 304-307 leaves any existing review file untouched. A detached checkout of the branch already contains that file with the previous holder and reviewed commit. The branch record advances, but the replacement's file does not.

Reproduced with fresh sessions: claim and submit an item as A; open its review as R1; commit a code change; create a detached checkout at the current item branch; call `openReview` there as R2. It reports success and commits R2 and the new reviewed commit to the branch, while the checkout's review file remains byte-for-byte unchanged and still names R1. Fill only that file's Summary, as the brief instructs, and call `verdict(..., "approve")` as R2: it refuses with both `not holder` and `invalid review`. Calling `review` again returns without a write because R2 now holds the branch record and its reviewed code is current. The supported recovery sequence still cannot finish without replacing or manually editing the front matter.

Synchronize a replacement reviewer's clean local review file to the durable takeover record while preserving an actual local writeup, or provide an explicit supported reconciliation path. Add a regression that starts the replacement checkout after the old review exists, edits only its body, and reaches a successful verdict without the test rewriting its front matter from `git show`. The existing takeover test's `draftReview` helper performs that rewrite and hides this failure.

## Finding 3: Check submission ownership against the committed implementer history
Recommendation: fix now
Was: 1-t5fn.3
Response: fixed in 4b72eae0b0c58cc1d92b690a7fb3b450b3b7da51
Now: fixed

Submission now checks the committed holder and status before accepting a draft, and rejects changes to controlled fields including implementer history. The regression passes for both the unrelated caller and the original holder's modified draft, leaves the branch unchanged on refusal, and verifies that the original implementer remains barred from review after a valid submission.

## Finding 4: Count unfinished items that the closing branch itself introduces
Recommendation: fix now
Was: 1-t5fn.4
Response: fixed in 4b72eae0b0c58cc1d92b690a7fb3b450b3b7da51
Now: kept

The simple same-branch case is fixed, but `ts/packages/core/src/lifecycle.ts:1125-1127` still checks only `s.work.items`, the globally selected copy of each item, rather than the records the target branch would deliver. `repository.ts` selects the first other branch by name for a proposed item. A finished copy on a different unmerged branch can therefore hide the open copy on the closing branch.

Reproduced entirely through supported operations and a normal branch fork:

1. On the base, have an open mission M with its Result written and planner P.
2. As P, call `file` with mission M and branch `backlog/a-proposal`, creating open item I.
3. Run `git branch backlog/z-close backlog/a-proposal`, so both branches contain I as open.
4. As P, call `close(I, "No work required.", "backlog/a-proposal")`. Leave that branch unmerged. Its copy of I is now done; `backlog/z-close` still carries I as open.
5. As P, call `close(M, undefined, "backlog/z-close")`. It incorrectly succeeds because the global reader selects I's done copy from `backlog/a-proposal`.
6. Merge only `backlog/z-close`. The base now contains `status: done` for M and `status: open` for I in M.

Closure must account for the item copies actually introduced or changed by its target branch, together with the current state of existing mission items. A finished record on an unrelated unmerged branch cannot stand in for the target's open record. Add the competing-copy regression and refuse closure with I's identity while leaving the target branch unchanged.

## Finding 5: Include held plan reviews in status and next-action output
Recommendation: fix now
Was: 1-t5fn.5
Response: fixed in 4b72eae0b0c58cc1d92b690a7fb3b450b3b7da51
Now: fixed

The shared orientation now includes held plan reviews and proposed missions the caller planned. Status renders the review path and verdict command and no longer says that the plan reviewer holds nothing. Fresh-read lifecycle assertions and the CLI integration assertions, including Pi's role parser, pass.
