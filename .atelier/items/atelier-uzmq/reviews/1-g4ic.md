---
schema: atelier.review
schema_version: 3
round: 1
commit: e3c2526d06af027a41c6c393647613477876993a
reviewers:
- thread:delegated-task:command%3Amcp%3A50826bb5-6060-4ad0-a0f1-e3537f9e8171%3Adelegate-task%3A8afc6d03-6961-4ec1-82db-a1a0279a9ac8
model: gpt-6.1-sol
verdict: changes
created_at: 2026-12-12T09:54:47.277466670Z
---

## Summary

I reviewed `master...e3c2526d06af027a41c6c393647613477876993a` against the Goal, each Done when line and the Report. I traced the optional response fields from core through the TypeScript service into both clients, checked the client-copy table and fallback inventory, and read the added tests and CI routing changes.

Verification passed: `bun run typecheck` and `bun test` in `ts/` (298 passed, one baseline comparison skipped); `pnpm test` and `pnpm typecheck` in `desk/` (79 passed); `pnpm typecheck`, `node test-mission.mjs` and `node test-home.mjs` in `t3-extension/`; `bash scripts/ci-jobs.test.sh`; and `git diff --check master...HEAD`. The Chrome suites exercised the served and Rust-shaped scenarios. I also created disposable Git repositories and requested their actual Desk responses to check outstanding requirements beyond the new fixtures.

I did not run the Rust suite, the full extension suite or the mutation controls, and could not verify PR CI: the PR tool returned that this thread's project has no recognised remote. The Rust baseline comparison was skipped because no baseline was configured. The Report's main corrections and fallback paths are present, but the plan display does not yet show every outstanding served requirement.

## Finding 1: Show the planner requirements that still prevent a plan from merging

Recommendation: fix now

`desk/src/lib/plan.ts:63` and `t3-extension/src/mission/model.ts:245` only consult the served `requirements` for a human resolver. The rest of each waiting summary is still derived from review counts and unanswered findings (`desk/src/lib/plan.ts:74` and `t3-extension/src/mission/model.ts:241`). A planner requirement outside those categories disappears from both displays. Neither `PlanChanges` nor the Proposed page renders the remaining requirement messages elsewhere.

I reproduced this through the actual TypeScript Desk service with a proposed plan containing two independent round-1 approvals, a valid go-ahead covering its current sections, and an additional `- Broken authorization` line under `## Authorization`. Its response has `ready: false`, `go_ahead.state: "covered"`, and one outstanding requirement whose resolver is `planner` and whose message explains the malformed line and required format. `standingWords` returns only `not ready to merge`, `goAheadWords` says the go-ahead covers the plan, and T3's `planNotes` returns only `Its plan on t-p is not ready to merge.` The person sees no reason for the refusal or what needs fixing, despite that answer being present in the served model. This misses the Done when requirement to show the standing and what is owed.

Use the served requirements to account for every outstanding obligation, including messages not represented by the review, finding-answer or go-ahead summaries. Keep the current derivation when the field is absent. Add a regression covering the fully reviewed, covered-go-ahead case with an outstanding planner requirement in both client displays.
