---
schema: atelier.review
schema_version: 3
round: 1
commit: 9c2ee3a9db8c5c418657e9899b9c5a470a5cd5d4
reviewers:
- thread:delegated-task:command%3Amcp%3Acfe15616-63dc-436c-9e23-14d2104eb149%3Adelegate-task%3Aeb844d89-ac82-47ec-88cb-a0ad4e202729
model: gpt-6.1-sol
verdict: changes
created_at: 2026-12-12T10:25:29.647679299Z
---

## Summary

Reviewed `master...9c2ee3a9db8c5c418657e9899b9c5a470a5cd5d4`, including the shared forge adapter, delivery and submit, controlled transport, tests, and README differences from Rust. `bun run typecheck` passes. `bun test` reproduces the Report's 322 pass, 1 skip, 0 fail; the skipped comparison needs `ATELIER_BASELINE`. The existing tests cover the requested head identity, ancestor CI, failed predecessor, bounded wait, refusals, catch-up and leased deletion. The README lists the intentional departures, and settlement refs and publish are explicitly assigned to follow-up items.

Five additional tests using the existing fixture and controlled transport expose the problems below. They are in `/tmp/atelier-00p7-review.test.ts`; run them from `ts/` with `bun test /tmp/atelier-00p7-review.test.ts`. All five fail their intended safety assertions. They use disposable local repositories and make no live forge calls. I did not rerun the author's 35 mutation controls or build binaries. I could read PR #395's public checks page at the reviewed head, but could not independently establish the check conclusions: the PR tool could not resolve this thread's repository and the public page did not expose their statuses.

## Finding 1: Catch-up overwrites ignored local files
Recommendation: fix now

`ts/packages/delivery/src/forge.ts:325` updates the base checkout through `receive.denyCurrentBranch=updateInstead`. That receive path overwrites ignored, untracked files when the incoming tree starts tracking their paths. The lease protects the ref, but does not protect this local data. Rust explicitly uses `--no-overwrite-ignore` for its catch-up.

Reproduced with an approved branch adding `private.txt`, while the base checkout has `private.txt` in `.git/info/exclude` and contains `existing local data`. The merge succeeds, says it brought master up to origin/master, and replaces the file with the branch's `new tracked content`. The existing contents are lost. Catch-up must preserve ignored files as well as ordinary untracked and tracked work, leaving the local base behind with an explanation when an incoming path would overwrite them. Keep the lease and checkout-switch protections. The same receive-pack recipe in `ts/packages/delivery/src/merge.ts:260` also needs this protection rather than leaving a second path with the same cause.

## Finding 2: A queued pull request is reported as merged and triggers cleanup
Recommendation: fix now

`ts/packages/delivery/src/forge.ts:271` treats every successful `gh pr merge` as a completed merge. For a base requiring a merge queue, that command can succeed by enqueueing the pull request or enabling auto-merge instead. This is documented in the [GitHub CLI manual](https://cli.github.com/manual/gh_pr_merge). `throughForge` then reports success and closes dropped items' pull requests before their drops reach the base.

Reproduced by returning exit 0 from the merge transport without moving the bare base or changing the pull request from OPEN. Merging `backlog/drop-b` returns success and says the forge merged it, although both bases remain unchanged, and closes t-b's pull request. The branch deletion guards keep the branch, but do not protect that closure. Confirm the pull request actually merged at the judged head before reporting a merge or running post-merge cleanup. A queued or auto-merge-enabled OPEN request must remain pending, with the dropped item's pull request untouched. Cover that successful-command-but-pending response in the controlled transport.

## Finding 3: A newly fetched CI policy is ignored
Recommendation: fix now

`ts/packages/delivery/src/merge.ts:377` resolves the forge and workflow before fetching the base, then carries that `Forged` value through the later fresh sessions. Under the lock, lines 436-438 compare only the remote name and reuse the old value. The CI read at lines 542-544 therefore uses a workflow that the current base no longer requires.

Reproduced by starting with passing `ci.yml` on the approved head and, during the CI read, pushing a base commit changing `ci_workflow` to `strict.yml`. No strict.yml run exists. The locked session sees the new base and runs its merge checks, but both workflow queries still ask for ci.yml and the branch lands. The same stale configuration exists immediately after the first fetch. Resolve decision-making forge configuration from the newly fetched base and revalidate it under the lock; a newly required workflow with no counting run must hold the merge. A policy change may instead cause a clear refusal and a fresh attempt.

## Finding 4: Restart cleanup leaves dropped items' pull requests open
Recommendation: fix now

The already-landed path at `ts/packages/delivery/src/merge.ts:447` runs catch-up and branch deletion but never `closeDropped`. That closure exists only on the first-attempt path at line 322. An interruption after the forge merge and before that closure therefore cannot be recovered by the documented rerun, and the rerun deletes the source branch while leaving the dropped item's pull request open.

Reproduced with `backlog/drop-b`: first stop it with BLOCKED after its pull request opens, let the fake forge merge it, then rerun merge. Master catches up and backlog/drop-b is deleted locally and remotely, but t-b's pull request remains OPEN. Recover which items this branch dropped from the actual landing merge and finish their closure on the already-landed path as well. Do not derive the transition by comparing the head against the current base alone, since that base already contains the drop. Add a restart test for this case alongside the current item-only restart test.

## Finding 5: A missing run timestamp can hide a CI failure
Recommendation: fix now

`ts/packages/core/src/forge.ts:293` silently defaults a missing or non-string `created_at` to an empty string, although `judgeCi` uses that field to choose the deciding run. This contradicts the adapter's strict-reading contract and the Report's claim that missing decision fields become `ForgeError`.

Reproduced with two completed runs on the exact head: successful run 1 with a valid timestamp, and failed run 2 with no `created_at`. `branchRuns` accepts the response, the empty timestamp sorts run 2 before run 1, and `judgeCi` returns passed. Reject missing or invalid run timestamps as an unreadable forge response before ordering runs. Add a transport test proving that a failure whose ordering data cannot be read cannot be hidden behind an earlier success.
