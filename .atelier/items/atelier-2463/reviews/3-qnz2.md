---
schema: atelier.review
schema_version: 3
round: 3
commit: 389eb0df8cbea6b267ba16817294ea607c1d7abb
reviewers:
- thread:delegated-task:command%3Amcp%3A7c089d4d-a94b-42c2-9af9-9469bf1b9495%3Adelegate-task%3Aebd8a661-6717-4a6f-8aec-cf63706754ca
model: gpt-6.1-sol
verdict: changes
created_at: 2026-12-12T08:39:45.355341845Z
---


## Summary

Reviewed the changes from 09b437771177180bd6c6c6c3dcb34331968598d6 through 389eb0df8cbea6b267ba16817294ea607c1d7abb, the three carried findings, and the changed Report and delivery documentation. I left the earlier whole-change judgments and untouched requirements alone.

On Linux, `bun run typecheck`, all 26 delivery tests and all 9 CLI tests pass. I also ran two disposable-repository probes that kill a real merge process with SIGKILL at the ref-update and index-installation boundaries. Those expose the remaining problems below. The checkout-switch and live-lock regressions pass, and the obsolete stale-lock removal code is gone.

I did not rerun the reported 43 negative controls or test macOS. I could not verify PR #382's CI: the T3 pull-request tool refused the lookup with "This thread's project has no recognised remote. Pass host or url", while its accepted arguments provide neither host nor URL.

## Finding 1: [P2] Keep the final checkout update bound to the base branch
Recommendation: fix now
Was: 2-fo5y.2
Response: fixed in a590713bca4143a6d1a4a1ed4171965cd6517d09
Now: fixed

`follow` now holds the checkout's actual `index.lock` from the HEAD check through installation of the new index. The added regression proves that an ordinary `git switch notes` at the former race boundary fails on that lock, and that a checkout switched before locking keeps its ref, index and files. Both cases pass.

## Finding 2: [P2] Recover the base checkout after interruption before deleting the landed branch
Recommendation: fix now
Was: 2-fo5y.6
Response: fixed in a590713bca4143a6d1a4a1ed4171965cd6517d09
Now: kept

The journal repairs the original reproduction while the base still equals `j.to`, but `ts/packages/delivery/src/merge.ts:303-306` assumes any subsequent base movement means there is nothing left to repair. Advancing the ref does not establish that its checkout ever took the merged files. Dropping the journal here lets the already-merged path delete the delivery branch and report success with the original stale index still in place.

I reproduced this with a backlog branch adding `.atelier/items/t-new/item.md` and an existing `notes.md` on master. A child merge received SIGKILL in `afterBaseMoved`, before the checkout update. I then edited notes and ran `git commit --only -m "Edit notes" -- notes.md`. This ordinary path-limited commit advances master and preserves the newly merged record in its tree, but leaves that record missing from the checkout and staged as a deletion. Retrying the merge returned Success with cleanup `Deleted backlog/new-record.`, removed the journal, and left `D  .atelier/items/t-new/item.md` staged. A subsequent commit can still remove the record just landed.

Retain the journal and clearly refuse an unresolved checkout when the base has advanced, or safely finish recovery against its current state. Do not treat ref movement alone as proof of recovery. Add a regression with an unrelated path-limited commit after the interruption, preserving that commit and requiring repair or refusal before cleanup succeeds.

## Finding 3: [P2] Keep a replacement live lock continuously exclusive during stale cleanup
Recommendation: fix now
Was: 2-fo5y.7
Response: fixed in a590713bca4143a6d1a4a1ed4171965cd6517d09
Now: fixed

The replacement keeps a stable lock file and uses the kernel's exclusive `flock`; it never renames or removes another owner's lock. The tests pass with empty, garbled and dead-PID text under a live holder, after a holder is killed, and with three competing locked bodies that never overlap. The lock path also matches the Rust tool's `atelier-merge.lock`.

## Finding 4: [P2] Preserve staged work when replaying a journal whose checkout already finished
Recommendation: fix now

In `ts/packages/delivery/src/merge.ts:275-279`, recovery copies the current index and unconditionally replays the old `from` to `to` transition. The journal can survive after `renameSync(next, index)` has already installed the completed checkout. In that state, work staged after the interruption can legitimately look like `from`; replay treats it as an unapplied merge and overwrites it.

I killed a real child merge with SIGKILL immediately after the actual index replacement, before journal removal. The checkout was clean, the merged record existed, and the journal remained. After removing the stale `index.lock` as the Report instructs, I ran `git rm .atelier/items/t-new/item.md` to stage a deliberate deletion. Retrying the merge returned Success, restored the file, cleared the staged deletion and removed the journal. No warning or refusal preserved the user's change.

Recovery needs to distinguish an already installed checkout from an unapplied move, or refuse ambiguous work without changing the index or files. Add a regression that kills after index installation, stages a reversal of a merged path, and proves retry preserves that work or refuses without changing it. The existing interruption test kills before the checkout update and therefore cannot catch this replay window.
