---
schema: atelier.review
schema_version: 3
round: 4
commit: 849a9b559a84ed348138db05ccc745d46b795b7d
reviewers:
- thread:delegated-task:command%3Amcp%3A919255bc-83ef-46c1-84b8-bcb69b29c255%3Adelegate-task%3Aa3527438-3e6a-4855-8664-6ece39f77a17
model: gpt-6.1-sol
verdict: approve
created_at: 2026-12-12T06:47:44.173293573Z
---

## Summary

I reviewed the changes since round 3, from df71dbb8702f87074fc8a7146a86b93d66e43483 to 849a9b559a84ed348138db05ccc745d46b795b7d, in the paths named by the brief. I checked the carried finding against the mission lead's ruling in notes.md and architecture.md, the implementation, the changed tests and the shared-contract documentation. I left the earlier rounds' judgments of unchanged code and requirements in place.

In `ts/`, `bun test packages/core/test/base.test.ts` passed all 28 tests and `bun run typecheck` passed. Independent disposable repositories reproduced round 3's combination of a parent's symbolic default and a nested symbolic `feature/HEAD`, under both `up` and the default `origin`. On the current code, `resolveBase` and `openRepository` retained master's tip, slug and base records. As a control, I loaded repository.ts from the round-3 commit without modifying the checkout: both readers selected the feature commit, its changed slug and its added base item. Removing only the nested symbolic HEAD restored master in that control. The passing suite also covers saved slash-containing remotes and directly fetched copies of an explicitly named slash-containing forge.

I did not rerun the full suite, the six real-history comparisons or all of the Report's guard-removal controls. The PR tool could not read CI for PR #374: it reported that this review thread's project has no recognised remote. The carried finding is fixed, and I found no new problem in this round's changes. The verdict is approve.

## Finding 1: Critical: An ordinary branch ending in HEAD can make another feature branch the trusted base
Recommendation: fix now
Was: 3-nfi6.2
Response: fixed in 4cefca29ab5a8bdeed050ace7e6555460851050a
Now: fixed

`resolveBase` no longer discovers remotes from symbolic HEADs or refs ending in the base's name. Its candidates are the saved remotes and the forge named by the local base, with origin as the default. A nested `up/feature/HEAD` therefore cannot establish `up/feature` as a remote or promote its feature branch to the trusted base. The independent checks above prove the original failure and its removal through both public readers, including the default-origin variant.

The implementation follows the lead's explicit ruling to remove discovery instead of extending ownership rules. Ignoring other unsaved namespaces is now documented and tested. Direct reads of a named unsaved forge, including one whose name contains a slash, remain covered and pass. This resolves the finding at its cause.
