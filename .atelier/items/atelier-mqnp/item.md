---
schema: atelier.item
schema_version: 3
id: atelier-mqnp
title: Make the five examples express project policy without nested workflow overrides
status: approved
mission: atelier-ghx8
labels: []
priority: medium
blocked_by: []
implementers:
- thread:delegated-task:command%3Amcp%3Afaa3da4c-7ad5-4234-9013-5e964355bf80%3Adelegate-task%3A3757d67f-047e-4143-a807-6c819324f7ce
- mcp:launch:074ab8f919541de3f29861f33c9afdde9e740ba2c7fd6e3defdd9ea7a74fff25
- thread:delegated-task:command%3Amcp%3Afb20622c-d08c-450f-a960-48fd4f43a95d%3Adelegate-task%3Acaf0f8d6-7e3e-43c7-8605-efb98308ed7c
ready: null
trivial: null
caused_by: null
created_at: 2026-12-13T21:35:42.832945880Z
---

## Goal

Let someone reading each of the five atelier.ts files see what that team
chose. Sumeet wants plain JS workflows as the result. Authors can construct,
combine or import them in whichever way makes the policy easiest to read.
The construction example currently rebuilds two transitions through nested
spreads just to require one discipline. Remove that burden and the underlying
boilerplate throughout the examples.

## Done when

- [x] Construction exports a project using requestForInformation({ specialists, requiredReplies: ["structural"] }). The domain constructor builds one workflow directly, with no prebuilt RFI to patch. Derive reply discipline from the actor mapping and reject attempts to claim another discipline. Demonstrate zero, one and several required disciplines with the current drawing. Preserve official answers, authority and reopening.
- [x] Journal authors can set the report count for requesting revisions in one place. Use a single parameterized rule and keep both editor paths. Film authors can add a selection check such as takePassedQc without reconstructing the workflow. Retain the exact take, take existence and duplicate protections. Localization shows simple composition of reusable source and translation workflows, preserving typed locale authority and derived freshness.
- [x] Kiln extends the imported engineering workflow without nested copies at the call site. Show a small typed helper for combining transitions or extending a workflow. Keep how existing requirements survive explicit, preserve all ordinary engineering checks and other workflows, add progress, and avoid mutating any imported definition. Avoid implicit recursive merging and framework-wide policy switches.
- [x] All five entry points and their helpers are concise, typed and easy to follow. Keep plain functions and literals where appropriate. Remove obsolete factories, copy-pasted policy, empty arrays and comments that narrate the syntax. Do not merely hide boilerplate behind another import. All authoring paths return the same ordinary Workflow values. Show policy variants in focused tests, including unchanged defaults, invalid configuration and type errors.
- [x] Update the walkthrough with the actual entry points and reproducible edits. Run the clean-checkout command, example and root typechecks, all trial tests and all seven scenarios. Ensure runner output describes the actual policy in use. Retain regression coverage for one-target writes, ordering, partial batches, actor checks and revision evidence.

## Scope

Rework the existing ts/trials/ewfq examples, helpers, tests and walkthrough
in place. Keep the runtime and project model stable. A small pure authoring
helper may sit alongside them. Keep the earlier paired trials untouched.
No production code, host changes or migrations. Delivery still awaits
atelier-75lp. Submit and return the review task to the lead. Do not delegate
or merge.

## Report

Reworked the five `ts/trials/ewfq` examples, helpers, runner, tests, and walkthrough so each `atelier.ts` expresses its team's policy directly without nested workflow spreads while returning the same ordinary plain-object `Workflow` values (`workflow.ts` and earlier paired trials untouched).

### Summary of changes

- **Pure workflow-extension helper (`ts/trials/ewfq/compose.ts`)**: Added `extendWorkflow`, `appendRequires`, `appendValidate`, and `AddedTransition`. Existing-rule survival is explicit (`appendRequires` / `appendValidate` append while updater callbacks can replace explicitly), base workflows are never mutated, no implicit recursive merging occurs, and compile-time types reject unknown update keys, colliding added keys, invalid statuses, wrong domain rules, and mismatched rule/apply input types on both updated and added transitions (including added transitions that omit an `input` schema while supplying input-expecting callbacks). Runtime checks validate transition objects, unknown update keys, colliding added keys, and unknown `from`/`to` statuses.
- **Construction (`ts/trials/ewfq/examples/construction/{atelier.ts,site.ts}`)**: Removed the prebuilt `rfi` workflow and `hasStructuralReply` wrapper. Added `requestForInformation({ specialists, requiredReplies })`, which builds one `Workflow` directly using a frozen roster snapshot (`Object.freeze(Object.fromEntries(entries))`) and `requires: required.map((discipline) => hasReplyFrom(discipline, specialists))` (no conditional spread; zero requirements naturally give `[]`). Validates non-empty rosters and mapped required disciplines at compile time and runtime, derives reply discipline from `specialists` (making `input.discipline` optional), rejects unmapped actors or attempts to claim another discipline, enforces 0, 1, or multiple required disciplines on the current drawing, and preserves official answers, manager authority, and reopening. `atelier.ts` exports `{ rfi: requestForInformation({ specialists, requiredReplies: ["structural"] }) }`.
- **Journal (`ts/trials/ewfq/examples/journal/{atelier.ts,journal.ts}`)**: Replaced copy-pasted 1- and 2-report functions with one parameterized `atLeastReports(minReports)` rule (validating positive integers) and kept the plain `manuscript` workflow literal in `atelier.ts` with both editor paths (`accept` from `editor` or `consult` back to `review`) and `requires: [atLeastReports(1)]` in one place.
- **Film (`ts/trials/ewfq/examples/film/{atelier.ts,screening.ts}`)**: Exported the reusable `shot` plain `Workflow` from `screening.ts` and imported it in `atelier.ts`. Extra selection checks such as `takePassedQc` attach via `extendWorkflow(shot, { update: { select: appendValidate(takePassedQc) } })` without reconstructing the workflow while preserving exact take metadata, `takeExists`, and `uniqueTakeNumber`.
- **Localization (`ts/trials/ewfq/examples/localization/{atelier.ts,catalog.ts}`)**: Exported reusable `source` and `translation` plain `Workflow` definitions from `catalog.ts` and composed `{ source, translation }` in `atelier.ts`, preserving typed locale authority (`isLocaleReviewer`) and derived freshness (`translationFreshness`).
- **Kiln (`ts/trials/ewfq/examples/kiln/{atelier.ts,drydock.ts}`, `ts/trials/ewfq/engineering.ts`)**: Replaced nested spreads in `kiln/atelier.ts` with `extendWorkflow(engineering, { update: { complete: appendRequires(linkedDeliveryLanded) }, add: { recordProgress: ... } })` alongside `delivery`, `ship`, and `designQuestion`, leaving `engineering` unmutated and removing empty `requires: []` / `validate: []` arrays and syntax-narrating comments.
- **Runner, tests, and walkthrough (`ts/trials/ewfq/run.ts`, `ewfq.test.ts`, `domains.test.ts`, `README.md`)**: Updated `run.ts` so labels and highlights report actual policy outcomes (including Construction's derived disciplines, spoofed-discipline refusal, and 0/1/2 required-discipline checks) and so `runJournalCase` stops immediately after a failed setup step with actual manuscript evidence instead of continuing to accept `r1` under `r2` labels. Expanded tests for unchanged defaults, policy variants, chained `extendWorkflow`, base immutability, Construction roster snapshot isolation, the edited Journal `atLeastReports(2)` walkthrough, invalid configurations, and 10 `tsc` negative typecheck cases (including bad `apply` and `validate` on added transitions with mismatched or omitted input schemas) while retaining all regression coverage for one-target writes, ordering, partial batches, missing dependencies, dependency cycles vs reopen loops, actor checks, and revision evidence. Updated `README.md` with the current entry points and reproducible edits.

### Follow-up on deferred review findings

Both deferred findings from round-1 review `1-tjmu` were fixed on this branch in `27292562a34ba4b29a2b95e221cf360c717ae14a` (`atelier respond` only accepts open `fix-now` findings, so they are recorded here):

- **1-tjmu.2 (Journal two-report walkthrough)**: `runJournalCase` now stops immediately when a setup step fails (such as `revise` under `atLeastReports(2)`), does not run `returnRevision`, `accept`, or `consult` afterward, derives revision claims from the actual manuscript, and is covered by a focused test asserting `status=review, revision=r1, reports=1, responseLetters=0, decisions=none` with no `r2` or `accepted` labels.
- **1-tjmu.3 (Added transition input compatibility)**: `extendWorkflow` now connects each added transition's `validate` and `apply` callbacks to its own `input` schema (or `undefined` when `input` is omitted) via `AddedTransition`, covered by four negative `tsc` typecheck cases (mismatched `apply`, mismatched `validate`, omitted-input `apply`, omitted-input `validate`).

### Verification

- `(cd ts && bun install --frozen-lockfile) && bun ts/trials/ewfq/run.ts` — PASS (`7/7` scenarios, `101` total steps, examples `tsc --noEmit` PASS).
- `bun ts/trials/ewfq/run.ts --json` — PASS (`typecheck: true`, `passed: true`, all 7 cases true).
- `(cd ts && bun run typecheck)` — PASS.
- `(cd ts && ./node_modules/.bin/tsc --noEmit -p trials/ewfq/examples/tsconfig.json)` — PASS.
- `(cd ts && bun test trials/ewfq/)` — PASS (`34 pass, 0 fail`, `501 expect()` calls across `domains.test.ts` and `ewfq.test.ts`).
- Reproduced the documented walkthrough edits in `README.md` (including Journal `atLeastReports(2)` stopping with `status=review, revision=r1, reports=1, responseLetters=0, decisions=none`).

### Lead check

The lead took over to fix the short documentation condition directly.
The three commands ran together from the root. Both typechecks and all
32 tests passed. The lead also checked the local links. Against the original
trial, all 100 existing actions retained their actor, target, outcome, status
change and isolation. The new scenario also rejects a specialist claiming
a different discipline.

### Responses

- 1-tjmu.1: fixed in a220a1ea5602ba33dbb2666cd5fa1eb9d6222f81
