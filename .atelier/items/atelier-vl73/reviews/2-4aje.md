---
schema: atelier.review
schema_version: 3
round: 2
commit: 9d983982cfe999efbd0f32a90a61eafa7aba677c
reviewers:
- thread:delegated-task:command%3Amcp%3Aded0bf07-ee15-47ba-b2e5-4ec5ba2c42c7%3Adelegate-task%3A930f9829-9d1e-474b-9adb-65089692d963
model: gpt-6.1-sol
verdict: approve
created_at: 2026-12-12T07:36:00.644420499Z
---

## Summary

Reviewed both carried findings and the changes from 0b0d7fcb3dd63341b43670b3f36f387f11da0595 through 9d983982cfe999efbd0f32a90a61eafa7aba677c. Checked the branch-name normalization against Atelier's actual merge-message writer, its use in endings and patterns, the YAML status reader, the new regressions and the updated Report and README. Both findings are fixed. No new problems found in this round's changes. The Goal, Done when and Scope did not change.

Ran `bun test packages/core/test/next.test.ts packages/core/test/patterns.test.ts` in `ts/`: 28 pass, 0 fail, 161 assertions. These include the real prefixed Atelier merge message, attribution of another item carried by that merge, the corresponding patterns attribution, and preservation of the original ending's kind, branch and commit after adding and removing a YAML status comment. `bun run typecheck` and `git diff --check` also pass.

Did not repeat the whole-change review, full suite, builds, repository comparisons or guard-removal controls already covered by round 1. Could not inspect PR CI: T3's PR reader refuses because this review thread's project has no recognised remote, including when given the repository explicitly.

## Finding 1: Atelier's item merge trailer loses the configured branch prefix
Recommendation: fix now
Was: 1-msxj.1
Response: fixed in 903547d17317e2cbf62263b997353dec414d9e01
Now: fixed

`mergeBranchOf` now interprets a bare record ID through the configured branch prefix while preserving branch names. The regression uses the message Atelier writes and proves that the own ending is `merged` from `x/t-a`, while the other item's ending is `carried` by `x/t-a`. The related patterns regression passes too.

## Finding 2: A valid YAML status comment changes which branch supposedly ended an item
Recommendation: fix now
Was: 1-msxj.2
Response: fixed in 903547d17317e2cbf62263b997353dec414d9e01
Now: fixed

`storedStatus` now parses the front matter as YAML without validating the rest against today's record schema. The history regression passes at every step: the original merge, the comment-only edit on the base, and removal of the comment through another branch's merge all report the same original ending.
