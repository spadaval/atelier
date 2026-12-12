---
schema: atelier.review
schema_version: 3
round: 1
commit: b6625dbc2501c00e36358e65b88c3f20f9605e81
reviewers:
- thread:delegated-task:command%3Amcp%3A8a4cc3df-2f37-4999-9823-362dad28c187%3Adelegate-task%3A159c16fa-2bc4-45df-b600-6e1036ee4537
model: gpt-6.1-sol
verdict: changes
created_at: 2026-12-12T12:21:27.314435620Z
---


## Summary

I reviewed `git diff master...b6625dbc2501c00e36358e65b88c3f20f9605e81`, the publish implementation, CLI wiring, controlled forge, publish tests, assembled-workflow test, and README. I traced publish through core's record writer and delivery's merge and compared its checkout handling with Rust's publish.

`bun run typecheck` passed. `bun test` passed with 456 pass, 3 skip, 0 fail and 2970 assertions across 27 files, including the compiled CLI workflow against the controlled forge. These reproduce the Report's suite totals and support the documented creation-to-closure behavior. The three baseline-dependent parity tests were skipped. I did not independently reproduce the Report's 17 mutation checks because their script is not part of the change. The PR checks page showed no checks for submitted commit `b6625db`, so I could not confirm a CI result there.

I also ran independent probes in disposable repositories, outside this checkout. They reproduced three publish defects below. The intentional journal and replay differences do not account for acting on another checked-out branch, writing through a symlink, or finishing an existing Git operation. The requested workflow and documentation are present, but these write-path defects need fixing before merge.

## Finding 1: Resume merges the base into a different checked-out branch
Recommendation: fix now

`ts/packages/delivery/src/publish.ts:325` reads the private checkout's current branch but only distinguishes attached from detached. At line 345 it runs `git merge <baseTip>` in that checkout without establishing that its current branch is the branch being resumed. The branch equality check at line 195 happens during final cleanup, after the write.

I interrupted a private `publish set` after its record commit, switched its checkout to a new branch `personal-work`, advanced the base in the main checkout, and resumed the original publish branch. Publish returned success, but `personal-work` had moved to a new two-parent merge commit incorporating the base. Its cleanup then said the checkout had `personal-work` out and kept it. Thus a resume of one branch silently writes to another before noticing the mismatch. Rust refuses this as "publish checkout moved".

Before any base merge or other write in `land`, require the owned checkout to have the requested branch out. Preserve the separate, verified landed-detached cleanup case. Add a regression that switches the private checkout to another branch while the base advances and asserts refusal with both branches and the checkout unchanged.

## Finding 2: Trimming a Markdown symlink changes a file outside the checkout
Recommendation: fix now

`ts/packages/delivery/src/publish.ts:424` uses `existsSync`, `readFileSync` and `writeFileSync` to trim each Markdown path. These follow symbolic links. There is no check that the path is a regular file before writing; Rust's `commit_records` explicitly uses `symlink_metadata` and refuses other file types.

I replaced an existing item's `item.md` on a backlog branch with a symlink to a valid Markdown record outside the checkout, with final blank lines. Bare publish trimmed the outside file, committed the symlink, and then refused because the committed symlink text was not a readable record. Despite that refusal, the outside file had already changed. This can damage a file that publish does not own and cannot restore through Git.

Reject symbolic links and other nonregular Markdown files before trimming or staging them. Add a regression with a symlink to an outside file containing trailing whitespace and assert refusal, byte-for-byte preservation of the target, and no commit or index change.

## Finding 3: Bare publish concludes and lands an unfinished Git merge
Recommendation: fix now

`ts/packages/delivery/src/publish.ts:467` starts processing the batch without checking for an unfinished Git operation. `commitTrimmed` then invokes ordinary `git commit` at line 432, before `merge` can run its existing `refuseUnfinished` checks. This commit can finish an operation belonging to the author, removing the evidence that would have caused the later refusal.

I made separate record-only commits on `backlog/batch` and another branch, ran `git merge --no-commit --no-ff <other-branch>` in the backlog checkout, and confirmed `MERGE_HEAD` existed. Bare publish returned success: it completed that merge and landed the other branch's record change on the base. The author never explicitly concluded the pending merge. The existing protection in delivery's merge is too late because publish has already committed it.

Check the checkout's unfinished-operation state before any trimming, staging or commit, using core's shared unfinished-operation guard. Apply the same protection before the private resume path performs its base merge. Add coverage for an unfinished record-only merge with a resolved index; publish must refuse and preserve HEAD, index, files and operation markers so the author can finish or abort it explicitly.
