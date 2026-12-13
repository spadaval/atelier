---
schema: atelier.item
schema_version: 3
id: atelier-ewfq
title: Run five case studies with one workflow per item type and one write per transition
status: approved
mission: atelier-ghx8
labels: []
priority: medium
blocked_by: []
implementers:
- thread:delegated-task:command%3Amcp%3A7a74e372-f428-43c7-982d-127504147c0b%3Adelegate-task%3A04ad436f-5bdb-4636-8fa6-78b85508802d
ready: null
trivial: null
caused_by: null
created_at: 2026-12-13T19:26:01.182974931Z
---

## Goal

Let Sumeet judge the actual TypeScript behind five working projects. Each
project exports a plain object keyed by work item type. Each value is one
workflow with a schema, initial status, named statuses and transitions.
One transition can read other work and change only its own item. Coordinate
work by sequencing actions and deriving facts from what has already happened.

## Done when

- [x] Provide five editable, typechecked `atelier.ts` examples and their helpers. Use ordinary objects and functions. Show an imported engineering workflow alongside Kiln's own workflow. Use object or array spread for a real policy edit. Keep storage, Git, casting untyped fields, hand-rendered records and manual input decoding out of the workflows.
- [x] Give one command for all five cases. Exercise real definitions, show actual actors, transitions, outcomes and refusal reasons, and document how to change a rule. Test sequencing, failed prerequisites and unchanged other items, including a write attempt through a read reference. Recheck requirements on execution. Keep the API small and the examples easy to read together.
- [x] Kiln links a design question to the accepted ship revision. A new revision ages a prior judgment without rewriting it. Show unknown fitness for missing maker-kit evidence. Independently complete compiler and runtime work against one delivery with different outcomes. Leave unrelated work untouched.
- [x] Journal allows the editor to accept or consult again on the same revision. Referees cannot accept. Keep the evidence. Construction lets specialists reply without moving the RFI, a manager designate then close it, and a revised drawing reopen it with historical answers intact. Add a structural response requirement using composition outside the base workflow.
- [x] Localization derives per-locale approval freshness from shared source and local text. Show both kinds of edits without cascading writes. Film lets a supervisor select take 3 while 4 exists. Refuse duplicate takes and retain the exact selection and rationale.
- [x] Include a simple parent waiting on unfinished children and demonstrate closing them in order. Show which work blocks progress when mandatory dependencies form a cycle. Distinguish an ordinary reopen loop. Explain limits of the trial.

## Scope

A new isolated API trial under `ts/trials` for the human design checkpoint.
Keep earlier trials as evidence. Use the same cases as atelier-ygil, with
lightweight disposable inputs. An in-memory runner is fine for this API
question. No production runtime, host changes, migration or live integrations.
Prefer typed pure queries and transformations with inferred or explicit inputs.
Avoid preset switches, kind routing options, builders, custom merge semantics,
conditional guard factories and special fields for particular industries in core.
Write the examples first. Keep helpers visible and simple. A domain fact
such as a take or reply need not become a separate work item. Use separate
items where their actions have independent lifecycles. No multi-item patch
or automatic cascading updates. Report any awkward parts of the API.

## Report

Built an isolated API trial under `ts/trials/ewfq/` where each project exports a plain object keyed by work item type, each value is one workflow (`schema`, `statuses`, `initial`, `transitions`, optional `dependencies`), and each transition can read other items through deeply frozen read references while writing only its own item. All earlier trials (`u3i8`, `19s9`, `ygil`, `public`, `engines`, `runner`, `runtime`, `cli`) remain untouched as evidence.

### One-Command Entry Point

```bash
(cd ts && bun install --frozen-lockfile) && bun ts/trials/ewfq/run.ts
```

Pass `--json` for structured output. Automated tests:

```bash
cd ts && bun test trials/ewfq/ewfq.test.ts
```

### Artifacts

- **Core API & in-memory runner**: `ts/trials/ewfq/workflow.ts` — small author surface (`Workflow`, `Project`, `WorkItem`, `WorkView`, `ReadContext`, `ApplyContext`, `NonBlankString`, `role`), `createProject` runner (schema-driven input/output decoding via `effect` `Schema`, live requirement recheck on execution, deeply frozen cloned read views blocking any write-through-read-ref), `findDependencyCycles` (Tarjan SCC + transitive cycle blockers), and `analyzeStatusLoops` (ordinary reopen/revision status loops).
- **Reusable engineering workflow**: `ts/trials/ewfq/engineering.ts` — ordinary `CodeData` schema, `engineering` workflow object, and pure helpers (`unfinishedDependencies` combining `blockedBy` and unfinished children, `independentReviewer`, `allChecksPassed`).
- **Five editable, typechecked projects** (`ts/trials/ewfq/examples/tsconfig.json`):
  1. **Kiln / Drydock** (`ts/trials/ewfq/examples/kiln/{atelier.ts,drydock.ts}`): imports `engineering` alongside Kiln's `delivery`, `ship`, and `designQuestion` workflows; uses object/array spread to add `linkedDeliveryLanded` to `code.transitions.complete.requires` and add `recordProgress`; derives `fresh` / `stale` / `unknown` (missing maker-kit evidence, TSK-79) without rewriting `lance-cooling`; independently completes `tsk-70` (`done`) and records partial runtime progress on `tsk-72` (`open`) against one landed delivery while leaving `tsk-77` untouched.
  2. **Journal** (`ts/trials/ewfq/examples/journal/{atelier.ts,journal.ts}`): branches from the exact same `r2` state at `editor` for both direct `accept` and `consult -> review -> report -> accept`; refuses referee `accept`; preserves reports, response letters, and decision letters.
  3. **Construction** (`ts/trials/ewfq/examples/construction/{atelier.ts,site.ts}`): specialists `reply` without leaving `open`; manager `designate`s then `close`s; `reopen` for `rev-B` preserves `rev-A`'s official answer without treating it as current; `atelier.ts` composes `hasStructuralReply` outside the base `rfi` workflow via plain object/array spread.
  4. **Localization** (`ts/trials/ewfq/examples/localization/{atelier.ts,catalog.ts}`): separate `source` and `translation` workflows; `translationFreshness` derives per-locale freshness from shared source and local text with zero cascading writes on both local edits and shared source edits.
  5. **Film** (`ts/trials/ewfq/examples/film/{atelier.ts,screening.ts}`): takes live as domain facts inside `ShotData`; refuses duplicate and non-positive take numbers; supervisor selects earlier take 3 while take 4 exists and retains exact selection metadata and rationale.
- **Runner, tests, and guide**: `ts/trials/ewfq/run.ts`, `ts/trials/ewfq/ewfq.test.ts`, and `ts/trials/ewfq/README.md` (documents how to edit rules in Journal, Film, and Construction and observe changed outcomes).

### Verification

- `cd ts && bun run typecheck`: exited 0.
- `cd ts && ./node_modules/.bin/tsc --noEmit -p trials/ewfq/examples/tsconfig.json`: exited 0 (plus negative typecheck in `ewfq.test.ts` confirmed `tsc` catches invalid status literals).
- `bun ts/trials/ewfq/run.ts`: exited 0 (`6/6` cases passed; every transition verified `otherItemsUnchanged: true`, including blocked write attempt through `work.read`, live requirement recheck after `child-late`, parent/child closing order, mandatory dependency cycle `cyc-a <-> cyc-b <-> cyc-c` blocking `downstream-d`, and ordinary reopen loops in Construction and Journal).
- `cd ts && bun test trials/ewfq/ewfq.test.ts`: 14 pass, 0 fail (188 assertions — covering `work.list`, `work.get`, and `Reflect.set` read-reference isolation, live source placeholder edit recheck, Kiln `DeliveryData.workIds` linking without fields on shared `CodeData`, spread policy edits, and negative typecheck).
- `cd ts && bun test packages/cli/test/dogfood.test.ts packages/workflow/test/workflow.test.ts`: 60 pass, 0 fail.
- `atelier check`: exited 0 (all records valid).

### Limits of the Trial

- In-memory runner only: no Git commits, branches, merges, worktrees, or on-disk YAML/Markdown serialization; offline readability without running TypeScript is not tested here.
- No live external integrations (no GitHub/CI checks, Kiln ADE 3D viewport/SQLite store, or studio media servers).
- Unauthenticated local actor strings (`"editor:lin"`, `"design-owner:sumeet"`): cannot establish real human identity or prevent a local agent from passing another actor string (`atelier-kmb9`).
- Single-process sequential execution: concurrent stale-write races and unsaved draft preservation across clients are outside this trial (tested separately in `atelier-ygil`).
- No production CLI/Desk integration, v3 record migration, or production maintenance cost measurement.

### Awkward Parts of the API Observed

1. **Nested object spread verbosity**: composing one rule onto an imported workflow takes three levels of spread (`{ ...rfi, transitions: { ...rfi.transitions, designate: { ...rfi.transitions.designate, requires: [...rfi.transitions.designate.requires, hasStructuralReply] } } }`). It stays completely explicit with zero hidden merge semantics, though it becomes verbose when editing several transitions at once.
2. **Splitting `requires` (state-only) vs `validate` (decoded-input)**: keeping discovery-time prerequisites (`requires`) separate from input-dependent checks (`validate`) avoids `if (!input)` guards and preserves strict input typing, at the cost of authors deciding which array a rule belongs in.
3. **`Schema` vs `Workflow` targets in `work.read` / `work.list`**: passing a `Schema` (`work.read(SourceData, id)`) avoids circular references and survives workflow spreads, but widens `.status` to `string` instead of the target workflow's literal union (passing a `Workflow` narrows `.status`).
4. **Per-workflow `satisfies Workflow<Data, Status>`**: because `Project` maps arbitrary keys to heterogeneous workflows (`Record<string, Workflow<any, any>>`), `satisfies Project` alone does not constrain `initial`/`from`/`to` against each workflow's `statuses` union; adding `satisfies Workflow<Data, Status>` on each workflow literal enforces it at compile time (and removes the need for `as const` on status literals), while standalone helper functions still take an explicit `ApplyContext<Data, Status, Input>` annotation.
5. **Derived views live outside the workflow object**: freshness functions (`assessQuestionFitness`, `translationFreshness`) are plain functions `(item, work) => ...` rather than declared slots on `Workflow`, keeping core tiny but leaving UI/Desk discovery of derived views as an open question for production design.

### Responses

- 1-3zt4.1: fixed in 5ada09810527ea553052d43dbaa9937dd2899b8d
