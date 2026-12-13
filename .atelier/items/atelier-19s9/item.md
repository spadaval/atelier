---
schema: atelier.item
schema_version: 3
id: atelier-19s9
title: Compare engineering handoffs on the rewrite and a grouped delivery
status: approved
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
  - `ts/trials/public/workflow.ts` & `ts/trials/runtime/records.ts`: widened `requiredFor` to `string | readonly string[]`; added reviewed-content snapshot fields (`mergeBaseCommit`, `codeBlobs`, `codePatch`), separated candidate `blobHash(path)` from accepted-base `acceptedBaseBlobHash(path)` (`acceptedBaseRef`, `acceptedBaseCommit`) on `ChangeContext`; added `baseCommit`, `codeBlobs`, and `patchFile` to `ReviewAssessment`; widened `SidecarWrite.content` for `.patch` sidecars; added `relatedItems` to `ActionPatch`.
  - `ts/trials/runtime/git.ts` & `ts/trials/cli/main.ts`: added `reviewedCodeSnapshot`, diverged-branch detection with explicit winner + recovery refusal on `act`, already-merged-branch handling in `resolveItemRef`/`ensureBranchForWrite`, `--squash` support on `act <id> merge`, `relatedItems` patch application, and `acceptedBaseBlobHash` (pinned to `--at` revision for historical reads). Integrated `origin/master` (`atelier-8gf9` / `f00e20360`) preserving all `atelier-8gf9` reporting, preview-deletion, and code-execution tracking behavior.
  - `ts/trials/runner/git-fixture.ts`: added `enableProtectedBaseHook()` (simulated local `hooks/pre-receive` rejecting direct unmerged pushes to `master` and force-pushes to claimed branches), `deleteRemoteBranch()`, and `clone(name, { noLocal: true })` so fresh post-squash clones only transfer reachable Git objects.
- **Consuming examples & paired trial drivers (including round-1 fixes for `1-3wr3`)**:
  - `ts/trials/19s9/examples/rules/blockers.ts`, `{programmable,fixed}-{derived,naive-siblings}.ts`, and `programmable-grouped-delivery.ts` (all 5 pass external strict `tsc --noEmit` against public imports only).
  - `ts/trials/19s9/bug-fix.ts` (`1-3wr3.1`): bug record + failing (`exit=1`) then passing (`exit=0`) `bun test test/window.test.ts` + squash merge + branch deletion + Git-only fresh `--no-local` clone verification proving the persisted review `baseCommit`, `.patch` sidecar, and `codeBlobs` match the landed squash tree byte-for-byte and reconstruct the reviewed blob OIDs via `git apply` (plus negative tests proving missing or tampered reviewed content fails verification).
  - `ts/trials/19s9/rewrite-replay.ts` (`1-3wr3.4`): replays `atelier-lbf7` events (`e7cb6b359`, `7189a9321`, `98f355815`, `ca009d5db`, `aa93f1f6e`) across `explicit-unbatched`, `explicit-batched`, `derived-links`, and `naive-siblings` on both engines, checking refusal reasons and verifying all reported protected-base merges (`19` vs `12`: `10`/`3` coordination + `9` common landings) and replay record writes (`20` vs `16`/`15`/`18`) directly against Git history while labeling modeled human interruptions as scripted estimates.
  - `ts/trials/19s9/delivery.ts` (`1-3wr3.2`, `1-3wr3.3`): competing claims with specific refusal checks; stale-approval refusal + rewritten-history refusal + 3-round revision loop with post-squash reviewed-content verification; grouped delivery contrasting programmable `deliver --squash` against the fair batched fixed fallback (both land D1 in 1 squash commit / 1 merge; fixed requires a manual pre-merge `.atelier/` commit without workflow input validation); end-to-end programmable `reverify` (`git: "merge-branch"`, `acceptedBaseBlobHash`, rechecked on `act`) publishing D2 onto `master`, detecting D3 from both a second checkout and an open decision branch holding D2's older asset copy, keeping `--at` historical reads pinned, and reporting unknown freshness when the accepted asset is missing.
  - `ts/trials/19s9/run.ts`, `ts/trials/19s9/19s9.test.ts`, and `ts/trials/19s9/comparison.md` (proportionate metrics, Git-verified totals vs scripted estimates, fair fixed fallback, and simulated vs untested forge coverage without unverified forge claims).

### Verification

- `cd ts && bun run typecheck`: exited 0.
- `cd ts && bun test trials/u3i8/u3i8.test.ts trials/19s9/19s9.test.ts packages/cli/test/dogfood.test.ts`: 37 pass, 0 fail (1,078 assertions — covers `atelier-8gf9` reporting/preview/refusal suites, all 5 external `tsc --noEmit` fixtures, all 16 `run19s9Trial()` design/scenario variants, negative reviewed-content verification checks, and unknown-freshness checks).
- `atelier check`: verified clean before submit; production CLI (`ts/packages/*`) and live v3 records outside `atelier-19s9` are untouched.

### Round 2

The mission lead applied the reviewer's specified condition directly
because the only remaining change was a guard on the example's
reverification action. A compiled CLI regression showed that a source
edit and a move into `.atelier/` both advanced the base. The guard
alone stopped the edit. Counting both paths of a move also stopped
the second case. Approval freshness uses the same path calculation.

The typecheck and both new tests passed. Discovery and execution name
the affected source and refuse the action. Neither branch moves.

### Responses

- 1-3wr3.1: fixed in ecf9aee36aa2dccf53a41b1c69ee80c2269ebb9c
- 1-3wr3.2: fixed in ecf9aee36aa2dccf53a41b1c69ee80c2269ebb9c
- 1-3wr3.3: fixed in ecf9aee36aa2dccf53a41b1c69ee80c2269ebb9c
- 1-3wr3.4: fixed in ecf9aee36aa2dccf53a41b1c69ee80c2269ebb9c
- 2-7ve7.5: fixed in b17cb994d7fba88b8427dd691c155d5de4d6419f
