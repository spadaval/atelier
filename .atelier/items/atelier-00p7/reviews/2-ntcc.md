---
schema: atelier.review
schema_version: 3
round: 2
commit: efdbbdd16b7d4efa0d49f72f8f57f4b6a4ef7e28
reviewers:
- thread:delegated-task:command%3Amcp%3A89faae74-89ad-4d2a-90c8-5db10ae07a2d%3Adelegate-task%3Ac03b3875-9dbf-4de6-b568-4c0fe7a83999
model: gpt-6.1-sol
verdict: changes
created_at: 2026-12-12T11:01:49.066079789Z
---

## Summary

Checked the five carried findings and the changes from `9c2ee3a9db8c5c418657e9899b9c5a470a5cd5d4` to `efdbbdd16b7d4efa0d49f72f8f57f4b6a4ef7e28` in the paths named by the brief, including fix commit `14066108b9ad7de23ded8723fafb03e529c9f2c7`, its controlled transport and tests, integration with both merge paths, and the changed README and Report claims. The checklist did not change. Findings 2 through 5 are fixed. Finding 1 remains open for non-UTF-8 paths, and the new checkout guard also blocks clean tracked replacements.

From `ts/`, `bun run typecheck` passes and `bun test` gives 357 pass, 1 skip, 0 fail. The skipped comparison needs `ATELIER_BASELINE`. All five original reproductions in `/tmp/atelier-00p7-review.test.ts` now pass. Additional tests in `/tmp/atelier-00p7-round2-review.test.ts`, run with `bun test /tmp/atelier-00p7-round2-review.test.ts`, expose the two problems below: the ignored raw-byte path is overwritten, forge catch-up leaves a clean tracked replacement behind, and both directions of that replacement refuse without a forge. A control confirms the existing leased receive-pack operation handles a clean tracked file-to-directory change successfully. Every test uses disposable local repositories and the controlled transport; none calls a live forge.

I did not rerun the 47 mutation controls or build binaries. I could not establish PR #395's check conclusions: `pull_request_read` refuses with "This thread's project has no recognised remote. Pass host or url." even with the repository supplied. The verdict rests on the code and local checks above.

## Finding 1: Catch-up overwrites ignored local files
Recommendation: fix now
Was: 1-2jte.1
Response: fixed in 14066108b9ad7de23ded8723fafb03e529c9f2c7
Now: kept

The original ASCII-path reproduction passes, but the protection is incomplete. `ts/packages/delivery/src/checkout.ts:26` throws away `pathNames`'s `utf8` flag and uses its `path` as a filesystem name at line 34. For a non-UTF-8 name, `path` is an escaped display string, not the original bytes. The `lstatSync` therefore looks for a different file, catches its absence, and lets receive-pack overwrite the real ignored file.

Reproduced with an approved branch tracking a filename made from `private-`, byte `0xff`, and `.txt`, while the base checkout ignores `private-*` and holds `existing local data` at that same byte path. Merge succeeds, says it brought master up to origin/master, and replaces the contents with `new tracked content`. Preserve the raw path bytes when inspecting the checkout, so an unreadable display name cannot bypass protection. Keep the lease and checkout-switch protections, and cover this in both callers of the shared guard. The repository already supports non-UTF-8 code paths in `packages/delivery/test/merge.test.ts`.

## Finding 2: A queued pull request is reported as merged and triggers cleanup
Recommendation: fix now
Was: 1-2jte.2
Response: fixed in 14066108b9ad7de23ded8723fafb03e529c9f2c7
Now: fixed

`forgeMerge` now rereads the pull request after a successful merge command and accepts only MERGED at the judged head. The original queued-merge reproduction returns `NotYet`, leaves the base unchanged and leaves the dropped item's pull request OPEN. The new repository test also verifies a later rerun finishes after the queue lands it.

## Finding 3: A newly fetched CI policy is ignored
Recommendation: fix now
Was: 1-2jte.3
Response: fixed in 14066108b9ad7de23ded8723fafb03e529c9f2c7
Now: fixed

The configuration is resolved again after fetching the base and compared under the lock. The original reproduction now refuses with the changed workflow named. The new test separately covers an unfetched policy, waiting for its newly required workflow and then landing once it passes.

## Finding 4: Restart cleanup leaves dropped items' pull requests open
Recommendation: fix now
Was: 1-2jte.4
Response: fixed in 14066108b9ad7de23ded8723fafb03e529c9f2c7
Now: fixed

Both first-attempt and already-landed forge paths call `afterLanding`, which derives dropped items from the landing merge and its first parent. The original interruption reproduction now closes the dropped item's pull request before deleting the source branch. The queued-merge restart test also passes.

## Finding 5: A missing run timestamp can hide a CI failure
Recommendation: fix now
Was: 1-2jte.5
Response: fixed in 14066108b9ad7de23ded8723fafb03e529c9f2c7
Now: fixed

The GitHub adapter now requires a readable timestamp before returning a run, and `judgeCi` orders times numerically with an ID tie-break. The original missing-time reproduction is unreadable. The new test covers missing and malformed times, timezone offsets that sort differently as text, ties and the direct `judgeCi` boundary.

## Finding 6: The checkout guard blocks clean tracked file and directory replacements
Recommendation: fix now

`ts/packages/delivery/src/checkout.ts:38` treats every existing incoming leaf, and every non-directory prefix, as untracked or ignored. It never checks what `from` already tracks. A branch that replaces clean tracked `cache` with tracked `cache/part.txt` therefore finds the old tracked file and declares it an obstruction. Replacing a directory containing only tracked files with a tracked file hits the same condition.

Both local-merge reproductions refuse with "holds cache, untracked or ignored" despite `git status --porcelain` being empty. The forge reproduction lands remotely but leaves the clean local base behind for the same reason. A control runs the existing leased receive-pack operation directly on the clean file-to-directory replacement and succeeds. This is a regression introduced by the new guard, not a Git limitation.

Distinguish clean tracked paths that the incoming tree intentionally replaces from local untracked or ignored data. Allow both directions of the clean tracked replacement through both merge paths, while continuing to preserve untracked or ignored contents inside a directory being replaced. Moving the tracked path aside, as the current diagnostic requests, dirties the checkout rather than resolving the cause.
