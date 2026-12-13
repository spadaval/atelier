---
schema: atelier.item
schema_version: 3
id: atelier-ze6x
title: Run an ordered batch of individual transitions and keep successful work when one is refused
status: in_review
mission: atelier-ghx8
labels: []
priority: medium
blocked_by: []
implementers:
- thread:delegated-task:command%3Amcp%3Ad998a2b0-4d04-49ca-9c29-6dc72cd69537%3Adelegate-task%3A9fc16f59-af7b-4ce0-873b-c8b6cc306554
ready: null
trivial: null
caused_by: null
created_at: 2026-12-13T20:02:57.932160759Z
---

## Goal

A person can close several related issues together even when one is blocked.
Show how an ordered list of individual actions works in the five-project
trial. Keep each success, explain each refusal and let the person finish the
remaining work later. Leave workflow definitions unaware of batching.

## Done when

- [x] Demonstrate one call with a list of single-item requests and one actor. Reuse the existing execution path in order, including input, authority and live prerequisites. Return each actual outcome and continue after a refusal. No rollback, automatic retries or special multi-item transition.
- [x] Show a bug and its related issue finishing together, and children followed by their epic in the same batch. Include a blocked child between two successful siblings. Keep both successes, name the blocked child on the refused parent, then finish only the outstanding work. Verify unrelated records and original successful records stay unchanged.
- [x] Fix the lead's reproduction on 68bade141. An approved engineering item with passing checks and blockedBy pointing to a missing ID completes today. A missing explicit dependency must hold up both start and completion in discovery and execution, naming that ID. Exercise resolving the dependency. Keep dependency queries and cycle reporting consistent.
- [x] Include the actual outcomes in the trial command and a short runnable example in its README. Verify all five projects, typechecks and focused tests. Keep plain TypeScript composition and one target per transition.

## Scope

Only the in-memory ts/trials/ewfq trial and item record. No new production
commands, Git publishing abstraction, or transaction support. Preserve
atelier-75lp for Sumeet's decision. Submit the implementation and return
the review task to the lead for independent review. Do not delegate or merge.

## Report

### What changed

- **`ts/trials/ewfq/workflow.ts`**:
  - Added `TransitionRequest` and `ProjectRunner.runBatch(requests, actor)`, which delegates each request in order directly to `run(req.itemId, req.transition, actor, req.input)` and returns every actual `TransitionOutcome` without rollback, automatic retries, or batch-aware workflow hooks.
  - Updated `findDependencyCycles()` and `DependencyCycleReport` so `edges` retains all dependency IDs reported by `wf.dependencies` (including missing IDs), `missingDependencies` maps items with unresolved IDs to those missing IDs, and Tarjan SCC / cycle-reachability traversal skips missing nodes so missing dependencies never produce false cycles.
- **`ts/trials/ewfq/engineering.ts`**:
  - Fixed `unfinishedDependencies`, `noUnfinishedBlockers`, and `noUnfinishedDependencies` so an explicit `blockedBy` ID that does not exist in the store holds up both `start` and `complete` in discovery (`available`) and execution (`run` / `runBatch`), explicitly naming the missing ID(s) without duplicates.
- **`ts/trials/ewfq/run.ts`**:
  - Added Case 6B exercising the lead's `68bade141` reproduction (missing explicit dependency blocking both `start` and `complete` in discovery, execution, `unfinishedDependencies`, and `findDependencyCycles`, then creating and completing the missing item to unblock both).
  - Added Case 7 (`Ordered Batch & Partial Success`) exercising: (7A) a bug and its related issue finishing together via live prerequisite recheck, (7B) children with a blocked middle sibling followed by their epic in one batch (keeping both sibling successes, naming only the blocked child on the refused epic), (7C) a follow-up batch finishing only the outstanding work while verifying original successful records and an unrelated record stay unchanged, and (7D) authority and schema-input refusals continuing within a batch.
- **`ts/trials/ewfq/ewfq.test.ts`**:
  - Added focused tests for ordered batches (bug + related issue, partial success + follow-up isolation, input/authority/unknown-item/unknown-transition refusals, no rollback, no automatic retry on reversed order, empty batch) and missing explicit dependencies (discovery, execution, query/cycle consistency, coexisting cycle + missing dependency, and resolution).
- **`ts/trials/ewfq/README.md`**:
  - Added an `Ordered Batches and Partial Success` section with a short runnable `bun -e` example and updated the dependency cycle section to document missing explicit dependencies.

### Verification

- `cd ts && bun run typecheck` — passed (exit 0).
- `cd ts && ./node_modules/.bin/tsc --noEmit -p trials/ewfq/examples/tsconfig.json` — passed (exit 0).
- `cd ts && bun test trials/ewfq/ewfq.test.ts` — 19 pass, 0 fail (287 expect() calls).
- `bun ts/trials/ewfq/run.ts` (and `--json`) — `Overall: PASS (7/7 cases passed)`, covering all five projects plus coordination/missing-dependency and ordered-batch cases.
- Ran the README `bun -e` snippet from the repository root — printed Batch 1 (`c1` done, `c2` refused naming `blocker-1`, `c3` done, `epic-1` refused naming `c2`) and Follow-up (`blocker-1`, `c2`, `epic-1` all done).
- `atelier check` — all records valid.
