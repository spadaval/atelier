---
schema: atelier.review
schema_version: 3
round: 2
commit: a6a02e252258a6392bfdd848e7c0fe9d91942059
reviewers:
- thread:delegated-task:command%3Amcp%3A739b01df-9d9f-4c48-92df-40ecb285fb51%3Adelegate-task%3Af6b5cad0-4bd1-4c42-bf52-cd074e465990
model: gpt-6.1-sol
verdict: approve
created_at: 2026-12-13T08:40:43.240707236Z
---

## Summary

All four carried findings are fixed. No new fix-now finding arose from the changes since round 1.

Reviewed the diff from 0639191db87fb2a49fe16f55acb12457d0354e9a to a6a02e252258a6392bfdd848e7c0fe9d91942059 in the paths named by `atelier review`, including the source-selection contract, audited dependency hashing, film take identity, independent plan recovery, regression tests and updated comparison. Checked the merged `atelier-8gf9` CLI/loader behavior against its paired-trial tests. The Goal, Done when and Scope are unchanged; this round leaves the earlier size and value assessment in place.

Verified locally:

- `cd ts && bun run typecheck` passes.
- `cd ts && bun test trials/ygil/ygil.test.ts trials/u3i8/u3i8.test.ts packages/workflow/test/workflow.test.ts` passes: 81 tests, 1,138 assertions. This includes all four finding regressions, 20 external fixture typechecks, all six project scenarios, the Attention trial and the merged preview/refusal/execution-reporting regressions in one process.
- `git diff --check 0639191db87fb2a49fe16f55acb12457d0354e9a HEAD` passes.

The trials use disposable Git repositories, the real Desk server and compiled trial CLI. I did not run a live Kiln ADE viewport, private Drydock tools or real GitHub delivery; these remain explicitly simulated. At the reviewed SHA, PR #426 had eight passed checks, three pending and none failed. This verdict does not certify the pending CI jobs.

## Finding 1: Important: A linked decision stays fresh when the ship changes on the accepted base
Recommendation: fix now
Was: 1-9er6.1
Response: fixed in 64db15931b8fb8cd3e583fe7a7d0f90f207a319e
Now: fixed

`ChangeContext.readAcceptedBaseFile` now reads the accepted base independently of the decision branch in discovery and execution. Drydock linked questions and localization use it; candidate ship certification retains `readFile`. The CLI regressions advance master in another checkout while keeping the decision branch separate, require stale discovery and refused verification, then publish a new judgment that a third actor can discover. The runner also keeps both locale branches and demonstrates per-locale and shared-source invalidation. Explicit `--at` reads are pinned and labeled.

## Finding 2: Important: The audited maker-kit path disables subsequent input invalidation
Recommendation: fix now
Was: 1-9er6.2
Response: fixed in 64db15931b8fb8cd3e583fe7a7d0f90f207a319e
Now: fixed

Both the simulated checker and project helper include maker-kit bytes in audited ship revisions. `assessShipFreshness` compares the audited result's stored maker-kit digest against the live input; `simCheckerFreshRule` prevents a strict new decision from accepting a stale check. The regression refuses certification after a tracked kit edit and keeps the prior decision stale after the check reruns. The runner extends the repair through V2 to V3 and verifies a new decision on the new digest. The untracked TSK-79 case remains separately reported as unknown.

## Finding 3: Important: Reusing a film take number overwrites its evidence and selects a different entry
Recommendation: fix now
Was: 1-9er6.3
Response: fixed in 64db15931b8fb8cd3e583fe7a7d0f90f207a319e
Now: fixed

`take-number-unique` refuses non-positive, non-integer and reused explicit numbers before writes. Omitted numbers use the maximum existing take number plus one. The compiled CLI regression submits 3, automatic 4, explicit 1 and automatic 5, refuses duplicate and invalid submissions, and checks that selecting take 3 agrees with its preserved sidecar and selection record. The end-to-end film scenario also checks that the duplicate attempt leaves take 3 intact.

## Finding 4: Important: Plan recovery copies the authorized commit from the earlier inbox
Recommendation: fix now
Was: 1-9er6.4
Response: fixed in 64db15931b8fb8cd3e583fe7a7d0f90f207a319e
Now: fixed

`recoverPlanAuthorizationFromClone` reads the fresh clone's mission record and derives commit, attribution, time and direction through core `checkGoAhead`. It accepts no inbox or Desk client object. The submitted target is used only to assert equality with the recovered commit. The Attention trial proves successful recovery from a fresh clone and rejects its pre-authorization revision; separate regressions reject missing, malformed and stale/non-covering authorization records.
