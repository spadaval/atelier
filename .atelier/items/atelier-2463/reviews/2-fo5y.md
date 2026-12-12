---
schema: atelier.review
schema_version: 3
round: 2
commit: 09b437771177180bd6c6c6c3dcb34331968598d6
reviewers:
- thread:delegated-task:command%3Amcp%3Ac0e96c9b-2b4a-4657-b2f3-312a0577ea2b%3Adelegate-task%3A6dd1b04a-fa7b-455f-85e8-a6bbc433b0b0
model: gpt-6.1-sol
verdict: changes
created_at: 2026-12-12T08:11:30.174870788Z
---

## Summary

I checked the five carried findings against 7ffae919cea08979dbfc79463756acc19c1a5ea5 and the changes through the submitted head 09b437771177180bd6c6c6c3dcb34331968598d6. I read the delivery source and tests, the changed Report and README, and the intervening merge. That merge makes no further change to the delivery package. I left the earlier round's scope judgment and untouched claims as they stood.

From ts/, `bun run typecheck` passed. The full `bun test` run reported 263 pass, 1 skip and 0 fail across 16 files; the skipped Rust reader comparison requires ATELIER_BASELINE, which was not set. The delivery and CLI suites also passed separately with 32 pass and 0 fail. Their new regressions cover the checked-base compare-and-swap, the earlier checkout-switch window, ordinary-branch cleanup, non-UTF-8 conflicts and empty or garbled locks. The [TypeScript CI job for the submitted head](https://github.com/spadaval/atelier/actions/runs/48950890057/job/150557627467) succeeded. The T3 PR tool could not resolve this thread's remote, so I read that public job page instead; I did not inspect authenticated logs, rerun the Rust suite or repeat the Report's 40-guard mutation experiment.

I also ran three passing reproductions of unsafe behavior, kept outside the checkout in /tmp/atelier-2463-round2-review.test.ts and /tmp/atelier-2463-round2-lock.test.ts. One actually kills a child merge with SIGKILL immediately after its successful base ref update. One schedules an ordinary checkout switch immediately after hasOut reads HEAD. The lock reproduction supplies an earlier stale-lock read and schedules a third process during clear's rename/restore interval; both competing holders use the production withLock. These scheduling hooks change no production file, and all repositories are disposable.

Four carried findings are fixed. Finding 2 still applies to the checkout's index and files, although the incorrect branch-ref movement is fixed; I lower its priority to P2. Findings 6 and 7 are additional problems in the revised checkout and lock code. They need changes and another review because passing one added example alone would not establish that the replacement recovery and serialization mechanisms are sound.

## Finding 1: [P1] Compare the base update with the commit that was checked
Recommendation: fix now
Was: 1-p99z.1
Response: fixed in 7ffae919cea08979dbfc79463756acc19c1a5ea5
Now: fixed

merge.ts:232 now supplies the judged base tip as update-ref's expected old value, including when the base has a checkout. The regression moves master after the final reread, verifies refusal and preservation of the concurrent commit, then lands a retry on top of it. The targeted suite passes.

## Finding 2: [P2] Keep the final checkout update bound to the base branch
Recommendation: fix now
Was: 1-p99z.2
Response: fixed in 7ffae919cea08979dbfc79463756acc19c1a5ea5
Now: kept

The ref update no longer moves the wrong branch, and the new beforeMove regression proves the earlier switch window is handled. However, merge.ts:235-236 still checks the checkout's HEAD and changes its index and files in separate Git operations. A normal git switch between them lets read-tree write the merge into a different branch's checkout. The Report acknowledges this window, but acknowledging it does not keep unrelated work untouched.

I reproduced a backlog merge with notes at the old base, switching to notes immediately after hasOut returned its master result. Merge succeeded, deleted the delivery branch and reported no checkout problem. notes kept its old ref, but its formerly clean index now had the merged item staged as an addition. Its next commit can therefore include records that were meant only for master. The existing regression switches before hasOut and does not cover this interval.

Bind the identity check and file/index update against ordinary checkout switches, or leave a switched checkout untouched. Add a regression at this later boundary that leaves notes' ref, index and files unchanged. The alternative of advancing only the judged base is acceptable; the remaining unrelated-checkout mutation is why this finding stays open.

## Finding 3: [P2] Validate the branch kind before already-merged cleanup
Recommendation: fix now
Was: 1-p99z.3
Response: fixed in 7ffae919cea08979dbfc79463756acc19c1a5ea5
Now: fixed

merge.ts:284-290 now refuses an unknown delivery kind before the ancestor/cleanup path. The new explicit release-snapshot and current scratch checkout regressions preserve their refs and checkout attachment. Both pass.

## Finding 4: [P2] Preserve non-UTF-8 conflict names in refusals
Recommendation: fix now
Was: 1-p99z.4
Response: fixed in 7ffae919cea08979dbfc79463756acc19c1a5ea5
Now: fixed

mergeTree now decodes only the tree ID as text and sends the remaining NUL-separated path bytes through pathNames at merge.ts:247-250. The added conflicting bad-\xff regression passes and requires the escaped byte name in the refusal.

## Finding 5: [P2] Recover a lock acquisition interrupted before the PID write
Recommendation: fix now
Was: 1-p99z.5
Response: fixed in 7ffae919cea08979dbfc79463756acc19c1a5ea5
Now: fixed

lock.ts:21-35 writes the PID before exposing the lock through an exclusive hard link. Empty and garbled files left by the previous writer are now reclaimed, and their new retry regressions pass. This fixes the interrupted-acquisition state in the original finding. Finding 7 separately covers the replacement-lock race introduced by clear.

## Finding 6: [P2] Recover the base checkout after interruption before deleting the landed branch
Recommendation: fix now

In merge.ts:232-236, update-ref advances the checked-out base before read-tree brings its index and files forward. If the process ends between those operations, the checkout still has the old index and files while HEAD resolves to the new merge. On retry, the already-merged path at merge.ts:287-290 only calls cleanup, deletes the delivery branch and reports success. It never repairs the base checkout or reports that it needs repair.

I killed a child backlog merge with SIGKILL immediately after update-ref succeeded. master contained the new item's record, but its checkout did not. Retrying merge recovered the dead lock and returned success with commit null, deleted backlog/new-record and left `D  .atelier/items/<id>/item.md` staged on master. A later commit can thus remove the item that was just landed. The existing interruption test merges by hand first, which updates both the ref and checkout, so it misses this new interruption point.

Make the ref/checkout operation recoverable across process death, and finish or clearly refuse that recovery before claiming the already-merged operation is complete. Preserve any work added after the interruption. Add an actual interrupted-update regression that retries and verifies the merged files and clean base checkout, plus preservation of subsequent user edits.

## Finding 7: [P2] Keep a replacement live lock continuously exclusive during stale cleanup
Recommendation: fix now

In lock.ts:51-64, clear renames whatever lock currently occupies the path before checking whether its contents match the stale value read earlier. If A reads a stale lock, B reclaims it and starts a merge, then A resumes, A moves B's live lock out of the path. During that rename/restore interval, C can acquire the now-missing path and enter withLock while B is still inside it. Restoring the hard link afterward cannot undo the overlapping critical sections; if C still owns the path, restoration also fails and the catch discards B's moved lock.

I reproduced this with a real holder B blocked inside production withLock. I supplied A's earlier stale read, then ran a third production withLock process immediately after clear's real rename. C exited successfully after entering its body while B was still alive and holding its body open. The existing live-lock test has one stable owner and never exercises a stale observer acting after another process has acquired.

Reclaim stale locks without making an already-replaced live owner's lock temporarily available. Cover this three-contender interleaving and assert that C cannot enter before B releases. The merge lock promises to serialize whole landing operations, including their worktrees and cleanup; the final base compare-and-swap alone does not provide that serialization.
