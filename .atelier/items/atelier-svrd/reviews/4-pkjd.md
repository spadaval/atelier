---
schema: atelier.review
schema_version: 3
round: 4
commit: 5b772a2ee05defb4aa3eb6eee8e83e6233ecfea4
reviewers:
- thread:delegated-task:command%3Amcp%3A919255bc-83ef-46c1-84b8-bcb69b29c255%3Adelegate-task%3A484ae4bc-ebca-46f6-b64c-0179e3c7a0a4
model: gpt-6.1-sol
verdict: approve
created_at: 2026-12-12T06:51:30.749716397Z
---

## Summary

All four carried findings are fixed. I reviewed the workflow changes since b104bee9eba066cf8a445d25f646f12129d7d3d6 at submitted commit 5b772a2ee05defb4aa3eb6eee8e83e6233ecfea4, including their use of core's resolved base, the task's branch and paths, policy reads and trust writes. I read the core base-resolution contract and its relevant tests to check that the integration uses the same base throughout.

In `ts/`, `bun run typecheck` passes. `ATELIER_BASELINE=/home/supadava/projects/atelier/target/debug/atelier bun test` passes all 177 tests, with 0 failures and 1005 assertions, using Rust atelier 0.11.0. This includes the six round-3 workflow regressions, the earlier stale-policy and branch-selection regressions, and the compiled executable's extension-loading test outside the source tree.

I also compared text and JSON guidance in a temporary repository before and after recording its base anchor. That found the nonblocking provenance omission below, filed as atelier-egxc. I did not repeat the earlier source-mutation negative controls or reassess unchanged scope and checklist claims. I could not confirm PR #370's CI: the PR tool refused both repository spellings with "This thread's project has no recognised remote. Pass host or url."

## Finding 1: Critical: Validation can accept the stale local policy after the forge base advances
Recommendation: fix now
Was: 3-wh06.1
Response: fixed in 8ac3e2af4e0b3ea0ea863a9e43f3f42fe4837065
Now: fixed

The workflow's separate base resolver is gone. `runWorkflow` reads policy at `session.view.base.tip`, and the library's `baseProblem` checks that commit against core's `resolveBase`. Core reads the named forge's tracking ref even without a saved remote. The round-3 direct-fetch regression passes from both master and the item's checkout; the earlier retained-policy regression also refuses the stale policy.

## Finding 2: Critical: Validation uses the checkout's branch selection with the effective base's diff
Recommendation: fix now
Was: 3-wh06.3
Response: fixed in 8ac3e2af4e0b3ea0ea863a9e43f3f42fe4837065
Now: fixed

The session now selects branches using the resolved base's full configuration, including its slug. `validateTask` takes that session's review and branch, and `changedPaths` uses its base tip and selected branch tip. The round-3 changed-slug regression passes from both checkouts and enforces the transcript rule on the fetched item's additional path. The older forge-selection and merged-branch refusal regressions also pass.

## Finding 3: Critical: An unreadable fetched commit makes validation accept the old local policy
Recommendation: fix now
Was: 3-wh06.5
Response: fixed in 8ac3e2af4e0b3ea0ea863a9e43f3f42fe4837065
Now: fixed

Core's `Git.ref` distinguishes an absent ref from a ref whose target cannot be read as a commit, and base resolution propagates the error. The round-3 damaged-fetched-tip regression refuses validation from both checkouts. Core's unreadable-ref and unreadable-configuration tests also pass.

## Finding 4: Important: A base lookup error lets the item supply its own guidance
Recommendation: fix now
Was: 3-wh06.6
Response: fixed in 8ac3e2af4e0b3ea0ea863a9e43f3f42fe4837065
Now: fixed

A base-resolution error now refuses the session before `guide` or `brief` can read a fallback policy. The round-3 invalid-base regression passes for both guidance commands. When only the checkout names the base, text guidance remains available with an explicit warning, and validation and extension execution retain their anchor guards.

## Finding 5: JSON guidance omits whether its base is anchored
Recommendation: defer

At `ts/packages/cli/src/workflow.ts:100`, `baseNote` warns text readers when only the checkout named the base. The JSON response objects at lines 109, 113 and 125 contain neither that warning nor an equivalent base/anchor field. With no extension, `extension.state` is `none`, so it supplies no indirect indication either.

I created a temporary repository with an item and a project standard, with no extension or external base anchor. `guide --json`, `guide standard/example --json` and `brief t-a1 --json` each exited 0. Recording only `atelier.base=master` made the base anchored, but all three JSON responses remained byte-for-byte identical. Consumers cannot distinguish guidance whose provenance the text explicitly qualifies.

Deferred to atelier-egxc because this is a presentation gap: the validator's base check and the extension execution guards still refuse an unanchored base. Expose the anchor state and its reason in these JSON responses and cover both states without requiring an extension.
