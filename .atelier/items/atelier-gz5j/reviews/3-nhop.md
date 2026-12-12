---
schema: atelier.review
schema_version: 3
round: 3
commit: 4f9d4fe13135dff82f773384bbb5195c15b454ae
reviewers:
- thread:delegated-task:command%3Amcp%3Abcdb258d-1820-401d-b624-7218ab90b2b3%3Adelegate-task%3A9d2327e9-3b65-4ea8-be1b-977b49f89a4c
model: gpt-6.1-sol
verdict: approve
created_at: 2026-12-12T06:00:15.523986494Z
---

## Summary

Checked the carried finding and the commits from 78d97f84555d1cfa7dcbb0f1d89dbcb08bf9125b to 4f9d4fe13135dff82f773384bbb5195c15b454ae. Read the changed lifecycle code, regression tests and Report additions, plus the counted-record reader and the corresponding Rust agreement and submission rules. This round leaves the earlier assessment of the rest of the change in place.

In ts/, bun run typecheck passed. With ATELIER_BASELINE=/home/supadava/projects/atelier/target/debug/atelier (Rust 0.11.0), bun test passed all 82 tests with 509 assertions, including both legacy draft/open regressions and Rust compatibility checks. Four additional disposable-repository probes passed with 48 assertions. They checked membership moves both ways, responses to plan findings, authorization with two independent verdicts and the human's go-ahead, starting work after the plan merges, and final base-copy precedence for done and dropped missions. The plan-transition and terminal-copy probes also ran Rust checks on their branches. The last probe reproduced the unchanged start --new bypass recorded as Finding 2.

The carried finding is fixed. No new problem in the changed code blocks approval. I did not rebuild the CLI or repeat the original guard-mutation exercise. PR #371's CI could not be inspected: the PR tool reported that this thread's project has no recognised remote, including with explicit repository and repository-URL arguments. No implementation files were changed during this review. Follow-up atelier-uct9 was filed and committed for Finding 2; T3 could not link it because this scratch project has no issue tracker.

## Finding 1: Critical: Legacy draft missions still bypass the proposed-plan branch policy
Recommendation: fix now
Was: 2-jltw.3
Response: fixed in c16323982ef02aca935ac3e277654d83aac4c530
Now: fixed

The agreement helper at ts/packages/core/src/lifecycle.ts:287 now reads located.base.mission.status, preserving done/dropped base precedence. A draft base remains unagreed when the plan branch is already open. The extended regressions exercise set and drop on the plan branch, refusal on backlog branches, off-plan membership refusals, plan review, recording the go-ahead, authorization and claim.

Independent probes additionally confirmed that both membership directions work on the plan branch, a planner can answer its existing plan finding, and two independent verdicts still require the human's go-ahead. After the open plan merges, ordinary mission edits use a backlog branch and its items can start. Done and dropped base copies continue to refuse edits and plan operations despite an open unmerged branch copy. This resolves the supported legacy state the earlier regression missed.

## Finding 2: start --new still starts work under an unagreed legacy mission
Recommendation: defer

In ts/packages/core/src/lifecycle.ts:771, claimNew checks m.proposed and the counted status rather than the mission's agreement on the base. With t-old draft on master and open on its unmerged plan branch, claim refuses an existing item with mission not open, but claimNew(s, "New implementation", "t-old") succeeds and commits a new building item on its own branch. This lets start --new --mission bypass the same agreement requirement now enforced by ordinary start.

This guard is unchanged since the last review and belongs to the existing start --new operation. The set, drop and close work delivers its goal without fixing it, so it does not block this round under the review brief's rule for unchanged code. Filed follow-up atelier-uct9 to share the agreement rule and cover the refusal before any write.
