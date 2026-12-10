---
schema: atelier.review
schema_version: 3
round: 2
commit: f8198ec05b1c498aa5c1c7b2b73fb41aa0d08d4c
reviewers:
- thread:delegated-task:command%3Amcp%3A627b9dbf-459b-4967-83b3-c309bb97396f%3Adelegate-task%3A5ce7413e-2f25-46c6-8795-bbcda1e62fe1
model: gpt-6.1-sol
verdict: changes
created_at: 2026-12-10T22:42:52.109394512Z
---

## Summary

I checked the carried finding and the changes from ad62bee7992f3f6a82123d1df5594c2b7b4468b1 through f8198ec05b1c498aa5c1c7b2b73fb41aa0d08d4c. I traced the shared start/merge lock, the check of the local base after waiting, and the final owner-branch fetch and lifecycle check. The earlier round's size assessment and untouched requirements stand.

`cargo fmt -- --check` passed. The carriers, scenarios, branches, cleanup and merge integration suites passed all 163 tests, with one additional test skipped by default. Both new race regressions passed. I also used two independent clones of a temporary bare remote and the repository's fake forge to exercise a real claim pushed while the closing merge was held after its read. A successful fetch refuses that merge; a failed fetch still lets it land, as Finding 2 describes. I did not change production code or merge a live pull request. I did not rerun clippy or the full suite; the pull request's CI was still pending when inspected.

## Finding 1: Critical: A start during merge checks bypasses the stale-close guard
Recommendation: fix now
Was: 1-drqc.1
Response: fixed in 0fc6ef040b901b0463788870f2831ed4ffbf2491
Now: fixed

The original same-clone race is fixed. `begin()` creates the already-started claim commit before acquiring the shared merge lock, checks the local base under that lock, and creates the branch before releasing it. A start blocked by the closing merge now refuses after the item becomes done. The final `started_since_read()` check also catches an owner branch created without that lock while checks ran. Both new regression tests pass. The separate failure to handle an unreadable remote claim is recorded below.

## Finding 2: Critical: A failed owner-branch fetch lets a close land over an active claim
Recommendation: fix now

Done when line 2 requires merge to refuse a foreign close if the item has started on an unmerged owner branch. `crates/atelier-cli/src/merge.rs:1080` discards every error from `git::fetch_branch()`, treating an unreadable claim like an absent branch. If the claim was pushed after this clone's last fetch, `started()` sees no local or remote-tracking owner branch and permits the close. The forge's HTTPS merge can still succeed when the Git fetch fails.

I reproduced this with the repository's fake forge, two clones of a real bare remote, and no `ATELIER_SKIP`:

1. Put open `demo-ab12` on the remote's main. In clone A, close it on `backlog/close` and commit the record.
2. Run merge in A with `ATELIER_TEST_HOLD_AFTER_READ` and wait for the hold.
3. In clone B, run `atelier start demo-ab12`. It exits 0 and pushes its building owner branch.
4. In A, set `git config remote.origin.uploadpack false`, the same failure injection the existing cleanup tests use. This prevents fetching the new claim's commit while `ls-remote` can still see that the branch exists.
5. Release the merge. It exits 0 and the fake forge lands the close. The remote's main now holds `status: done`, while its unmerged `demo-ab12` branch still holds `status: building`.

The ignored error is from the final guard, before landing. The later catch-up warning occurs after the invalid close has already merged. With fetching enabled, the same two-clone scenario correctly refuses the close and leaves main open.

Distinguish a verified absent owner branch from a failed attempt to read an existing or unknown claim. Refuse before landing when its current state cannot be established. `git::fetch_branch()` already accepts a failed fetch when the cached tip is verified to match the remote, so its remaining errors must not be discarded wholesale. Add a two-clone regression that pushes the claim after the held read, fails its fetch, and asserts that main stays open; keep successful-fetch and absent-branch cases passing.
