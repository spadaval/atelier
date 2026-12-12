---
schema: atelier.review
schema_version: 3
round: 2
commit: 08cd0ba8a691d2363273e946f246d00a04699a38
reviewers:
- thread:delegated-task:command%3Amcp%3A32015d20-9fa6-4034-a974-3ae24d1aa333%3Adelegate-task%3A12064498-5811-4fe4-8110-223b00eb1f38
model: gpt-6.1-sol
verdict: conditional
created_at: 2026-12-12T12:32:29.452739231Z
---

## Summary

I reviewed the commits since round 1, from `b6625dbc2501c00e36358e65b88c3f20f9605e81` through `08cd0ba8a691d2363273e946f246d00a04699a38`, concentrating on the carried findings, the new checkout and file guards, the changed commit order, their four regressions, and the README. The merge from master does not change publish or its tests. The Goal, Done when and Scope are unchanged.

`bun run typecheck` passed. The focused publish suite passed all 20 tests and 114 assertions, including the four new regressions. The full `bun test` run passed with 493 pass, 3 skip, 0 fail and 3087 assertions across 29 files, including the compiled CLI workflow against the controlled forge. The three baseline-dependent parity tests were skipped. These results support marking all three carried findings fixed.

I also ran independent probes in disposable repositories outside this checkout. They found the new batch regression below. Loading round 1's `publish.ts` against the same dependencies made the same batch land successfully; the current implementation commits it locally and fails before merging it.

I could not verify CI for `08cd0ba`: T3's PR tool could not resolve this thread's project remote, and the [public checks page](https://github.com/spadaval/atelier/pull/404/checks) showed the earlier `b6625db` and no checks. I did not rerun the Report's mutation checks. No test used a live forge.

## Finding 1: Resume merges the base into a different checked-out branch
Recommendation: fix now
Was: 1-ssdo.1
Response: fixed in 3150222bee47dd4cd5ffa2e785144c067302025a
Now: fixed

`land` now refuses a checkout on another branch before taking in the base or calling merge. Both new tests pass: with the base advanced, neither local branch moves; with the base unchanged, the forge's base and open pull request remain unchanged. The verified detached cleanup path remains separate.

## Finding 2: Trimming a Markdown symlink changes a file outside the checkout
Recommendation: fix now
Was: 1-ssdo.2
Response: fixed in 3150222bee47dd4cd5ffa2e785144c067302025a
Now: fixed

`irregular` uses `lstatSync` to check the dirty and previously committed record paths before either trim commit. The symlink regression passes and checks the outside file byte for byte, the branch tip, and the index. `commitTrimmed` also skips nonregular Markdown paths.

## Finding 3: Bare publish concludes and lands an unfinished Git merge
Recommendation: fix now
Was: 1-ssdo.3
Response: fixed in 3150222bee47dd4cd5ffa2e785144c067302025a
Now: fixed

`unwritable` runs before bare publish trims or commits, and before the private path takes in the base. It checks the checkout's branch and operation markers, including the sequencer. The pending-merge regression passes: HEAD and MERGE_HEAD remain, the staged record change stays staged, and the base is unchanged.

## Finding 4: A record added and then deleted makes publish fail after committing the batch
Recommendation: fix now

`ts/packages/delivery/src/publish.ts:520` now computes `committed` before the first `commitTrimmed` call at line 525 and reuses it for the second call at line 526. A record introduced earlier on this branch and deleted in the current batch is still in that cached list. After the first commit, the path is absent from both HEAD and the index, so the second call's `git add -A -- <path>` fails with `fatal: pathspec '<path>' did not match any files`.

I reproduced this on `backlog/batch`: commit a complete new `.atelier/items/t-new/item.md`, delete it, change existing item `t-a` from medium to high priority, and publish. The branch gains `Publish records on backlog/batch` and becomes clean, but publish returns `GitError` for `t-new/item.md` and leaves the base unchanged. The identical probe with round 1's implementation lands the priority change in one call. A second call on the current implementation succeeds, so this is a new failure of the promised single-command batch path rather than lost data.

Accepted outcome, checkable in the diff: retain the pre-write `irregular` validation of the dirty and previously committed paths, then recompute the `fork..HEAD` Markdown trim paths after the first `commitTrimmed` call and pass that fresh list to the second call. Add a regression that commits a new item, deletes it while changing an existing item's priority, calls publish once, and asserts success and the updated priority on the base. This preserves the symlink guard while removing the stale path from the trim commit.
