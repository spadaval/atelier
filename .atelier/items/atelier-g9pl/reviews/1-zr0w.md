---
schema: atelier.review
schema_version: 3
round: 1
commit: 664d7258ecbc089439136ebb105a8c58cd41db41
reviewers:
- thread:delegated-task:command%3Amcp%3Aeba02414-fc31-4d13-aec0-8a28695dfdfa%3Adelegate-task%3A5658591c-69f6-4784-8c43-717fe7d1844d
model: gpt-6.1-sol
verdict: changes
created_at: 2026-12-12T07:41:58.003999400Z
---

## Summary

Reviewed `master...664d7258ecbc089439136ebb105a8c58cd41db41`, the shared `commitChange` write path, every lifecycle call to it, the new tests and the Report against both Done when lines. The guard runs before building a commit, and the added tests cover the original conflicted-merge case, rebase, cherry-pick, revert, `git am`, detached bisect and a write to another branch that no checkout has out.

Ran `bun run typecheck` in `ts` successfully. Ran the new test file (7 passed), then all core tests (159 passed, 1 skipped, 0 failed). Independently exercised real Git sequencer states in disposable repositories through both `commitChange` and the public `file`/`close` operations. Those checks reproduce the failure below. No application code or tests were changed during review.

The Report's test counts and ordinary operation coverage hold. Its assertion that sequencer-only cherry-picks and reverts are outside the item does not: the first Done when line includes those operations without that exception. I did not repeat the guard-removal control because this review permits changes only to the review record. I could not verify PR CI: `pull_request_read` returned "This thread's project has no recognised remote. Pass host or url."

## Finding 1: Close still commits during unfinished cherry-pick and revert sequences
Recommendation: fix now

`ts/packages/core/src/commit.ts:224-230` checks `CHERRY_PICK_HEAD` and `REVERT_HEAD`, but falls through when Git keeps the operation in `sequencer/` alone. These are live unfinished Git operations, including a cherry-pick with an unresolved conflict, so this violates the Goal and the first Done when line.

Reproduced through the public API with an item filed on `backlog/check` and a worktree of that branch:

1. Make two source commits, with the first conflicting in an unrelated `conflict.txt`. Run `git cherry-pick --no-commit <first> <second>` in the worktree. It exits 1, `git status --short` shows `UU conflict.txt`, `sequencer/todo` contains both pending `pick` commands, and neither `CHERRY_PICK_HEAD` nor `REVERT_HEAD` exists. Calling `close` from the base checkout succeeds and moves `backlog/check` while that conflict is unresolved.
2. Start `git revert --no-edit <first> <second>` with a conflict in the first revert. Resolve it, stage it and run `git commit --no-edit`, leaving the remaining sequence pending. Both head markers are absent, `sequencer/todo` still contains `revert` commands, and the worktree is clean. Calling `close` from the base checkout again succeeds and moves the branch.

A regular multi-commit cherry-pick whose conflict is resolved with a manual `git commit` also bypasses the guard in a direct `commitChange` reproduction. The Report acknowledges part of this gap, but its proposed exception does not meet the agreed requirement.

Detect pending cherry-pick and revert sequencers as well as the individual head markers, and report the corresponding continue/abort commands. Add regressions for the conflicted `--no-commit` cherry-pick and the manually committed pending sequence: `close` must return `WriteRefused` with reason `unfinished`, preserve the branch tip and worktree/index, and succeed after the sequence is finished or aborted. Preserve the existing control that another branch without a checkout can still be written.
