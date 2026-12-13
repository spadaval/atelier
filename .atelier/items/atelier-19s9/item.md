---
schema: atelier.item
schema_version: 3
id: atelier-19s9
title: Compare engineering handoffs on the rewrite and a grouped delivery
status: changes_requested
mission: atelier-ghx8
labels: []
priority: medium
blocked_by:
- atelier-u3i8
implementers:
- thread:delegated-task:command%3Amcp%3Aa9791ff6-f066-4de4-9b0f-6f8d44f4e86c%3Adelegate-task%3A03117bfd-0606-4fc9-8957-f62bf80a428d
- thread:delegated-task:command%3Amcp%3A67e0e7c4-5631-496d-b37a-5cbe498b6d28%3Adelegate-task%3A21c4ae8b-c089-4e44-8f4e-50c0586540b4
ready: null
trivial: null
caused_by: null
created_at: 2026-12-13T07:03:27.991386849Z
---

## Goal

Find out which engineering policy belongs in the project by replaying real coordination problems on both designs.

## Done when

- [x] Land a bug record with its fix. Show a failing regression test before the fix and the same test passing afterward. From a fresh clone after a squash, trace the bug to the change, reviewed revision and acceptance rationale using Git alone.
- [x] The rewrite replay in architecture.md shows the lead the right blockers and reasons after every split. Compare the same events with explicit blockers, derived links and batching.
- [x] The delivery trial covers competing claims, refusal after an edit, a requested revision and one delivery with distinct results. A fresh clone recovers the review after a squash.
- [x] Report observed costs, required manual steps and any failure with a repeatable command. Distinguish simulated branch protection from actual forge coverage.

## Scope

Own the Git fixtures and engineering replay. Use the shared runner. No live pushes to trial repositories or new synchronization service.

## Report

Built the paired engineering-handoff, rewrite-replay, and grouped-delivery trial for `atelier-19s9` on top of the shared `ts/trials/` runner, comparing the programmable-workflow design (`@atelier/workflow` + `@atelier/engineering`) and the fixed-lifecycle design (`@atelier/fixed`) across real multi-checkout Git repositories and the compiled standalone `atelier-trial` binary. Also addressed deferred finding `atelier-u3i8/1-goo8.4` (`approved-review-fresh`) on both engines.

### What Landed

- **Deferred finding `atelier-u3i8/1-goo8.4` fixed on both engines**:
  - Extended `ChangeContext` in `ts/trials/public/workflow.ts`, `postReviewDiff` in `ts/trials/runtime/git.ts`, and `buildChangeContext` in `ts/trials/cli/main.ts` to compute `reviewedCommit`, `reviewedCommitIsAncestor`, `pathsSinceReview`, and `codePathsSinceReview`.
  - Updated `approved-review-fresh` in both `ts/trials/public/engineering.ts` and `ts/trials/engines/fixed.ts` to reject merges whenever `latestReview.commit !== item.reviewedCommit`, `reviewedCommit` is not an ancestor of branch head, or any non-`.atelier/` code path changed after `reviewedCommit`, while allowing `.atelier/`-only commits and unlocking `submit` from stale `approved` so implementers can re-submit for re-review.
- **Shared trial runtime & fixture additions** (leaving `ts/trials/engines/programmable.ts` untouched at 159 lines):
  - `ts/trials/public/workflow.ts` & `ts/trials/runtime/records.ts`: widened `requiredFor` to `string | readonly string[]`, added pure `blobHash(path)` to `ChangeContext`, and added `relatedItems` to `ActionPatch`.
  - `ts/trials/runtime/git.ts` & `ts/trials/cli/main.ts`: added diverged local/remote branch detection with explicit winner + recovery refusal on `act`, `--squash` support on `act <id> merge`, and `relatedItems` patch application.
  - `ts/trials/runner/git-fixture.ts`: added `enableProtectedBaseHook()` (simulated local `hooks/pre-receive` rejecting direct unmerged pushes to `master` and force-pushes to claimed branches), `deleteRemoteBranch()`, and `clone(name, { noLocal: true })` so fresh post-squash clones only transfer reachable Git objects.
- **Consuming examples & paired trial drivers**:
  - `ts/trials/19s9/examples/rules/blockers.ts`, `{programmable,fixed}-{derived,naive-siblings}.ts`, and `programmable-grouped-delivery.ts` (all 5 pass external strict `tsc --noEmit` against public imports only).
  - `ts/trials/19s9/bug-fix.ts`: bug record + failing (`exit=1`) then passing (`exit=0`) `bun test test/window.test.ts` + squash merge + branch deletion + Git-only fresh `--no-local` clone recovery (honestly recording that the un-squashed `reviewedCommit` object is unreachable once the branch is deleted without a forge PR ref).
  - `ts/trials/19s9/rewrite-replay.ts`: replays `atelier-lbf7` events (`e7cb6b359` `gz5j` split, `7189a9321` `svrd` round-cap ruling creating `lg09`, `98f355815`/`ca009d5db`/`aa93f1f6e` `k2if` prerequisite splits + post-cutover follow-up `zmho`) across `explicit-unbatched`, `explicit-batched`, `derived-links`, and `naive-siblings` on both engines.
  - `ts/trials/19s9/delivery.ts`: competing claims from disconnected clones (winner + explicit recovery rule), stale-approval refusal + rewritten-history refusal + requested revision + squash recovery of all 3 rounds, and grouped delivery with distinct results (`item-compiler` done, `item-runtime` partial) + post-delivery asset drift detection (`programmable` expresses `deliver` and `reverify` in `atelier.ts`; `fixed` refuses both as unknown actions and requires extra manual steps).
  - `ts/trials/19s9/run.ts`, `ts/trials/19s9/19s9.test.ts`, and `ts/trials/19s9/comparison.md` (full metrics, manual steps, repeatable failure commands, and simulated branch protection vs actual forge coverage table).

### Verification

- `cd ts && bun install --frozen-lockfile && bun run typecheck`: exited 0.
- `bun ts/trials/19s9/run.ts`: exited 0; 5/5 external `tsc --noEmit` fixtures passed and 16/16 paired design/scenario variants passed.
- `cd ts && bun test trials/19s9/19s9.test.ts trials/u3i8/u3i8.test.ts packages/cli/test/dogfood.test.ts`: 28 pass, 0 fail (512 assertions).
- `atelier check`: verified clean before submit; production CLI (`ts/packages/*`) and live v3 records outside `atelier-19s9` are untouched.
