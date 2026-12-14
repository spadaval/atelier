---
schema: atelier.item
schema_version: 3
id: atelier-wy9y
title: Make each of the five projects readable one workflow at a time
status: in_review
mission: atelier-ghx8
labels: []
priority: medium
blocked_by: []
implementers:
- thread:delegated-task:command%3Amcp%3A133ec20e-9cf5-429e-93b5-fb20e5b96506%3Adelegate-task%3A60a7b1d0-df21-4fe3-929d-8acf0ebaec50
ready: null
trivial: null
caused_by: null
created_at: 2026-12-14T00:11:50.567966503Z
---

## Goal

Sumeet wants to open one file and comfortably understand a whole workflow.
Treat this as a design heuristic. Reduce how much code a project author
has to read and maintain, including the helpers behind the imports.
Each workflow should make its data, eligible actors, transitions, conditions
and effects easy to find together. Keep ordinary JavaScript values and use
functions where they help.

## Done when

- [x] Rework all five projects in ts/trials/ewfq/examples in place. A reader of the single-workflow construction, film or journal atelier.ts should see the actual workflow there. For localization and Kiln, group by coherent workflow and keep directly related logic together. Use imports for genuine reuse or another complete workflow. Explain any split that improves readability.
- [x] Simplify the implementation. Remove redundant schema and type declarations, scattered one-use callbacks, ceremonial wrappers and duplicate representations. Use typed inline functions or small local queries where they make decisions easier to follow. Preserve useful constructors and composition. No minifying, giant expressions, arbitrary line limits, moving complexity into the runner or hiding domain policy in shared code. Compare all project sources and any new shared authoring code before and after.
- [x] The RFI still offers a roster and zero or more required disciplines, typed and validated. A reply derives its discipline from the actor. Preserve spoof refusal and drawing history. Make it easy to see why a manager may designate or close. Keep the journal report-count edit, Film selection checks, translation and ship freshness, and Kiln delivery checks clear at their points of use.
- [x] Keep one target per transition and all existing behavior, including the seven scenarios, cross-item reads, partial batches, input checks and negative type tests. Verify edits really change outcomes, including the stricter journal stopping on r1. Adapt test imports and fixtures to the simpler authoring API without weakening assertions. Avoid tests that prescribe a file count or list obsolete helper paths.
- [x] Update the README to link directly to complete workflows, show small reproducible edits and give a pasteable command. Run from a clean checkout, typecheck the project and all examples and run all trial tests. Report any tradeoffs.

## Scope

Keep changes inside ts/trials/ewfq and this item. Start with the examples.
An ergonomic typing helper is worthwhile only if it simplifies real workflows.
Preserve the execution model, earlier trials and existing command. This is
an isolated API trial at atelier-75lp. No production delivery, host changes
or live migrations. Stop at submit and return the review task to the lead.
Do not delegate or merge.

## Report

### Summary of Changes

- **Zero-runtime typing helper (`ts/trials/ewfq/workflow.ts`)**: added `defineWorkflow` (+45 lines, 1-line runtime identity returning the plain `Workflow` object). It infers `Data` from `schema`, `Status` from `statuses`, and each transition's `Input` from `input` (normalizing omitted inputs to `undefined` via `NoInfer<Input>`), removing the need for `as const`, duplicate `type Foo = typeof Foo.Type` exports, and top-level single-use callbacks. `compose.ts` and `engineering.ts` were left untouched.
- **Single-workflow projects made self-contained in `atelier.ts`**:
  - `examples/film/atelier.ts` (removed `screening.ts`): defines `ShotData` (sharing `TakeFields` between stored takes and `submitTake.input`), `findTake`, and `shot` with inline duplicate, existence, and selection logic.
  - `examples/journal/atelier.ts` (removed `journal.ts`): defines `ManuscriptData`, `reportsOnCurrentRevision`, `atLeastReports`, `withDecision`, and `manuscript` with `requires: [atLeastReports(1)]` on `revise` and both `review` / `editor` acceptance conditions inline on `accept`.
  - `examples/construction/atelier.ts` (removed `site.ts`): defines `RfiData` (collapsing four parallel nullable designation fields into one nullable `designation` object shared with `officialAnswers`), `requestForInformation({ specialists, requiredReplies })` with roster validation/snapshotting, actor-derived reply discipline, spoof refusal, inline designate/close/reopen rules, and this project's `rfi` export.
- **Multi-workflow projects grouped by coherent workflow**:
  - `examples/localization/atelier.ts` (removed `catalog.ts`): kept both `source` (22 lines) and `translation` + `translationFreshness` in one file because every translation check and freshness derivation reads `SourceData` directly; splitting `source` out would add indirection without clarifying either workflow.
  - `examples/kiln/atelier.ts` + `examples/kiln/ship.ts` (removed `drydock.ts`): split into two coherent workflow files. `atelier.ts` imports shared `engineering` and defines `delivery` alongside `code` (`extendWorkflow` with inline `linkedDeliveries` checks right at `complete` and `recordProgress`). `ship.ts` groups `ship`, `shipRevision`, `designQuestion`, and `assessQuestionFitness` so revision aging and `unknown` maker-kit fitness read together without mixing in delivery orchestration.
- **Runner, tests, and README**:
  - Updated imports and the simplified `designation: null` RFI fixture in `ts/trials/ewfq/run.ts`, `ts/trials/ewfq/domains.test.ts`, and `ts/trials/ewfq/ewfq.test.ts` without weakening assertions.
  - Replaced hardcoded helper file lists in tests with directory walks over `ts/trials/ewfq/examples` and added `defineWorkflow` negative typechecks (bad `initial`, bad `from`, bad inline `input` property, and no-input transition given a typed `apply`).
  - Updated `ts/trials/ewfq/README.md` to link directly to the complete workflow files, show the three simplified edits, and provide pasteable commands.

### Before vs. After Source Comparison

| File / Project | Before (lines / files) | After (lines / files) | Delta |
| --- | --- | --- | --- |
| `examples/construction/` | 310 (`atelier.ts` 16 + `site.ts` 294) | 214 (`atelier.ts` 214) | -96 (-31%) |
| `examples/film/` | 168 (`atelier.ts` 7 + `screening.ts` 161) | 100 (`atelier.ts` 100) | -68 (-40%) |
| `examples/journal/` | 232 (`atelier.ts` 74 + `journal.ts` 158) | 165 (`atelier.ts` 165) | -67 (-29%) |
| `examples/kiln/` | 416 (`atelier.ts` 35 + `drydock.ts` 381) | 316 (`atelier.ts` 88 + `ship.ts` 228) | -100 (-24%) |
| `examples/localization/` | 256 (`atelier.ts` 8 + `catalog.ts` 248) | 201 (`atelier.ts` 201) | -55 (-21%) |
| **All five projects** | **1,382 lines (10 files)** | **996 lines (6 files)** | **-386 lines (-28%)** |
| Shared authoring (`workflow.ts`) | 721 | 766 (`+defineWorkflow`) | +45 |
| Shared authoring (`compose.ts`, `engineering.ts`) | 379 (174 + 205) | 379 (unchanged) | 0 |
| **Net (examples + shared authoring)** | **2,482 lines** | **2,141 lines** | **-341 lines** |

### Verification

- Verified from a clean clone of commit `259388adf` in a temporary directory:
  - `(cd ts && bun install --frozen-lockfile)` succeeded.
  - `bun ts/trials/ewfq/run.ts --json` passed (7/7 scenarios, examples `tsc --noEmit` PASS).
  - `(cd ts && bun run typecheck)` passed.
  - `(cd ts && ./node_modules/.bin/tsc --noEmit -p trials/ewfq/examples/tsconfig.json)` passed.
  - `(cd ts && bun test trials/ewfq/)` passed (34/34 tests, 496 assertions, including all negative `tsc` tests).
- Verified all three documented README edits live against `bun ts/trials/ewfq/run.ts --json` (and reverted afterward):
  - Journal `atLeastReports(2)` stops on `r1` (`status=review, revision=r1, reports=1, responseLetters=0, decisions=none`).
  - Film inline QC check on `select.validate` refuses take 3 with `Take 3 has qcStatus "pending"; policy requires "passed".`.
  - Construction omitting `requiredReplies` changes MEP-only designation on both revisions to `rev-A=allowed, rev-B=allowed`.

### Tradeoffs

- `defineWorkflow` adds 45 lines of TypeScript type machinery in `workflow.ts` (zero runtime logic) to enable strictly typed inline callbacks without per-transition input type boilerplate.
- TypeScript still does not push contextual parameter types through `Array.prototype.map`, so dynamic rule lists like Construction's `required.map(...)` require one explicit `: StateRule<typeof RfiData.Type>` return annotation.
- Removing the unused `takePassedQc` export from Film keeps `examples/film/atelier.ts` free of dead code; the QC edit is now a 5-line inline rule directly in `select.validate`, while external callers can still attach an inline QC check via `extendWorkflow` + `appendValidate`.
- Collapsing RFI's four nullable designation fields into one nullable `designation` object improves domain clarity and prevents partial-null states, at the small cost of adapting RFI test/runner fixtures (`designation: null`).
