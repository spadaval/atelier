---
schema: atelier.item
schema_version: 3
id: atelier-yzrp
title: Let five projects expose typed operations independently of their state machines
status: approved
mission: atelier-ghx8
labels: []
priority: medium
blocked_by: []
implementers:
- thread:delegated-task:command%3Amcp%3A8d7cb3a7-1cda-4761-a95a-4b9dc5f03681%3Adelegate-task%3A8cf8a012-a9db-4055-a83e-d93599c8ad10
- thread:delegated-task:command%3Amcp%3A2b848e97-f797-474c-9285-cf0d102d99ef%3Adelegate-task%3A4bd146ba-9ead-4497-b74b-eab7dd6c19b5
- mcp:launch:074ab8f919541de3f29861f33c9afdde9e740ba2c7fd6e3defdd9ea7a74fff25
ready: null
trivial: null
caused_by: null
created_at: 2026-12-14T06:49:39.138781623Z
---

## Goal

An author should be able to read a state machine on its own and provide
different ways of doing the work through its public API. Sumeet wants to
try this split in the five editable projects. A referee can add a report
without a transition. An editor can accept a manuscript from two states
through one operation. Agents need to discover both the permitted state
changes and the operations they can use here.

## Done when

- [x] Rewrite Kiln including shared engineering, Journal, Construction, Localization and Film under ts/trials/ewfq. Keep each workflow readable end to end. Export a project with separate workflows and operations. Keep operations out of states and transition rows. Remove the Action registry and the need for self-loops to edit data. Show an ordinary typed state table with descriptions, authority, entry checks and continuing invariants where useful. Preserve legitimate reopen paths.
- [x] Make the core usable with no operations installed. Demonstrate a direct update and a transition with a data patch, with schema, authority, edge, and invariant checks on the appropriate writes. Recheck before committing. A rejected write leaves the item unchanged. Make sure direct callers cannot bypass the important domain rules. Keep the one-target and immutable cross-item read boundary.
- [x] Let operations use that same public API. State references constrain discovery, invocation and the TypeScript context. Show inferred typed inputs, a single state with state-specific data refinement and a multi-state operation. Test wrong states, foreign workflows and invalid input at compile time and runtime. Prefer simple typed functions and ordinary composition. Show the same workflow usable with different operation sets. Keep author code concise. Avoid duplicating policy between layers.
- [x] Show the graph independently of available operations. Keep the orientation demo, typed descriptions, actor and item evidence and failed checks, including the changed Journal threshold. Never run operations during inspection. Replace the compiler source reconstruction with readable runtime predicate text via Function.prototype.toString.call on the original function and explicit bound arguments. Mark unavailable text honestly. Drop the previous trial's exact TypeScript spans and automatic helper tracing. Keep example typechecking.
- [x] Verify the seven scenarios against 5e408c10d (101 operation attempts, including 31 refusals). Preserve authority, freshness, history, missing dependency checks, cycle diagnostics, refusal evidence, ordered partial batches and independent completion. Keep the runner comparable, explain any necessary representation changes and cover the new API directly. Update runnable walkthroughs, test live policy edits, run both typechecks, targeted tests, orientation and a clean checkout. Explain limitations and compare total author and runtime code.

## Scope

Keep this trial in ts/trials/ewfq. Start with the five consuming examples.
Aim for the shape operation({ state: review, by: referee, input: Report,
run }) and item.update(patch) or item.transition(accepted, patch). Exact
syntax is open. Keep state and role references typed. Use the existing
in-memory fixtures. No external integration, host upgrade, live migration,
production change or closure of atelier-75lp. Stop at atelier submit and
return the reviewer task to the lead. Do not delegate or merge.

## Report

Rewrote `ts/trials/ewfq/` so each project exports two independent plain-object collections (`{ workflows, operations }`), removing the `Action` registry and all self-loop transitions while keeping every workflow usable on its own with zero operations installed.

### Summary of Changes

- **Core API & composition** (`ts/trials/ewfq/workflow.ts`, `ts/trials/ewfq/compose.ts`):
  - `defineModel({ id, description, schema, states, roles })` creates nominally owned `State` values (with optional state-refined `schema` and continuing `invariants`) and `Role` values; `.workflow({ initial, updates?, transitions, dependencies? })` enforces unique `(from, to)` edges, forbids self-loop transitions, and guards in-state edits via typed `updates` rows.
  - Direct operationless writes (`app.update(id, actor, patch)` and `app.transition(id, toState, actor, patch?)`) enforce base schema, state-refined schema, authority, edge existence, `requires`, `write_check`, and continuing `invariants` live on every write, leaving the item unchanged on any refusal and preserving the one-target / deeply frozen cross-item read boundary.
  - Added two small `defineRule`-backed write-check helpers (`onlyChanges`, `appendsEntry`) so workflows block direct-caller bypasses (field tampering, spoofing, history rewriting) concisely without duplicating policy into operations.
  - `operation({ description, state | states, by?, input?, requires?, validate?, run })` constrains discovery, invocation, and TypeScript context through typed state references: single-state operations get state-specific refined `item.data`, multi-state operations get a discriminated union over accepted states, and `run` acts exclusively through `item.update(patch)` / `item.transition(target, patch)` (enforcing at most one write and rolling back if `run` throws).
  - `extendWorkflow` matches transition updates by typed `(from, to)`, supports `states` invariant edits and `addUpdates`/`add`, never mutates `base`, and preserves `ownerToken` so base operations continue working automatically on extended workflows.
- **Synchronous runtime introspection & orientation** (`ts/trials/ewfq/introspect.ts`, `ts/trials/ewfq/orient.ts`):
  - Dropped the TypeScript 7 async compiler AST reconstruction (`introspect.ts` shrunk from 1,882 to 459 lines, synchronous).
  - `inspectWorkflow` inspects state graphs independently of operations; `inspectProject` keeps `workflows` and `operations` separate; `inspectItem` surfaces permitted/blocked state transitions, in-state updates, and applicable operations with live evidence without ever running `operation.run`.
  - `describePredicate` uses `Function.prototype.toString.call` on the original function (unwrapping `defineRule` wrappers and ignoring spoofed `.toString`), reports explicit `boundArgs`, and honestly marks native, bound, or proxied callables as `{ status: "unavailable", reason }`.
- **Shared engineering and all five projects** (`ts/trials/ewfq/engineering.ts`, `examples/{kiln,journal,construction,localization,film}/atelier.ts`, `examples/kiln/ship.ts`):
  - **Engineering & Kiln**: refined state schemas (`BuildingCodeData`, `ApprovedCodeData`, `DoneCodeData`, `LandedDeliveryData`, `DecidedQuestionData`); `delivery` constrains `open -> landed` to `suitePassed` and `landedRevision` so `workIds` stay intact; `code` extends `engineering` on `(approved -> done)` and shares `reopenRequires`/`reopenChecks` (`onlyChanges("outcome")` + `recordedPartialOutcome`) across all three reopen edges (`building|in_review|approved -> open`), reusing `...engineeringOperations` plus multi-state `recordProgress`; `ship` (`acceptRevision` over `[draft, accepted]`, `editMakerKit` on `accepted`) and `designQuestion` (`decide` over `[open, decided]`) have zero self-loops while preserving derived `assessQuestionFitness`.
  - **Journal**: referee `report` updates in `review` without transitioning; one multi-state `accept` operates across `[editor, review]`; `editor` refines non-empty `responseLetters`; `review -> revision -> editor -> review` reopen loop preserved.
  - **Construction**: `requestForInformation({ specialists, requiredReplies })` returns `{ workflows: { rfi }, operations: { reply, designate, close, reopen } }`; `open` declares `specialist` and `manager` update rules (`hasDisciplineReply` enforced once on `open`'s manager update rule); `open -> closed -> open` reopen path preserved.
  - **Localization**: single-state ongoing `source` and `translation` workflows (`transitions: []`) with in-state `updates`, locale-scoped `reviewer`, derived `translationFreshness`, and flat operations `{ editSource, editTranslation, approve }`.
  - **Film**: `review` enforces `uniqueTakeNumbers` and `selection === null`; `selected` refines non-null `selection` and enforces `selectionMatchesExistingTake`; `submitTake` updates in-state and `select` transitions to `selected`.
- **Runner, tests & documentation** (`ts/trials/ewfq/run.ts`, `domains.test.ts`, `ewfq.test.ts`, `README.md`):
  - Verified all 7 scenarios against `5e408c10d` (101 operation attempts, 31 refusals), direct operationless core writes and bypass guards, swappable operation sets, compile-time and runtime error cases, inspection safety, live policy edits, and clean checkout execution.

### Round 2 rollback fix

I took over as lead to finish the local fix specified in the conditional
approval. The regression reproduced an exception when reading a returned
object's `then` property. The runner now revokes the handle before checking
the result and routes both steps through the same rollback handler.
The test confirms that the stored item and returned snapshot are unchanged
and that the log contains one failed operation.

Both typechecks and 45 trial and component tests passed. All 101 scenario
outcomes matched the baseline after accounting for the two renamed
Localization operations. The orientation output matched round 2 for all
five projects and the changed Journal rule.

### Round 1 Takeover & Review Fixes (`677a65742`)

- **Takeover**: Took over `atelier-yzrp` on PR #445 from the prior implementer thread via `atelier start atelier-yzrp` (`a8f24e341`) to address round-1 review `1-e3ux`, preserving local round-1 review commit `8833d8382` in branch history.
- **Finding `1-e3ux.1` (state schema refinement)**: Constrained `StateDef.schema` to `DataSchema<BaseData>` and checked `ValidStateSpecs` in `defineModel` so invalid refinements (dropped required fields, widened fields, extra fields) fail at compile time; validated `S.isSchema` on base and state schemas in `defineModel` and `validateWorkflowDefinition`; unified `create`, `update`, and `transition` through `validateDataForState`, which verifies `stateDecoded` matches `baseDecoded` by deep equality and revalidates against the base schema so no state schema (even supplied via `as any` at runtime) can drop or alter base data.
- **Finding `1-e3ux.2` + delivery landing sibling fix**: Constrained all three Kiln `code` reopen edges (`building -> open`, `in_review -> open`, `approved -> open`) with shared `reopenRequires` and `reopenChecks` (`onlyChanges<CodeData>("outcome")` + `recordedPartialOutcome`) so direct callers cannot alter `parentId`, `blockedBy`, `implementer`, `reviewer`, `reviewNote`, `checks`, or `title`. Closed the equivalent loophole on `delivery`'s `open -> landed` edge with `onlyChanges<Delivery>("suitePassed", "landedRevision")` so direct callers cannot rewrite `workIds` or `title` during land.
- **Findings `1-e3ux.3` & `1-e3ux.4` (synchronous handle revocation & outcome derivation)**: Scoped `ItemHandle.update` and `ItemHandle.transition` strictly to the active synchronous `op.run` invocation, revoking the handle in `finally` on every exit (normal return, no-write, thrown error, or Promise/thenable return) and rejecting Promise/thenable returns with rollback. Removed fallback acceptance of `op.run`'s return value so `OperationOutcome` is derived solely from writes observed through that invocation's target handle (returning `no_write` with a consistent target snapshot whenever no handle write occurred). Documented the synchronous execution contract in `workflow.ts`, `run.ts`, and `README.md`.
- **Example cleanup & regressions**: Removed the artificial unused `_latestResponse`/`void` in Journal `consult` (and equivalent unused refinement placeholders in `engineering.ts` and Construction `reopen`), replacing them with positive and negative `tsc` compile-time checks in `ewfq.test.ts`, and added focused runtime regressions in `ewfq.test.ts` and `domains.test.ts` for all four findings and delivery landing.

### Representation Changes vs `5e408c10d`

- Project exports use `{ workflows, operations }` instead of `{ [type]: workflow }`; `operations` is optional.
- Transition rows are uniquely keyed by `(from, to)` with `from !== to`; same-state edits move to `updates` rules and `item.update(patch)`.
- Multi-workflow flat `operations` maps use unambiguous names (`editSource`, `editTranslation`, `approve` in Localization).
- Runtime predicate text replaces TypeScript AST source spans and automatic helper tracing (`describePredicate` + `defineRule` `boundArgs`).

### Author & Runtime Code Comparison (`5e408c10d` vs `atelier-yzrp`)

| Category | `5e408c10d` | `atelier-yzrp` | Delta |
| --- | ---: | ---: | ---: |
| Core runtime (`workflow.ts`, `compose.ts`, `introspect.ts`) | 4,346 | 3,753 | -593 (-13.6%) |
| Orientation CLI (`orient.ts`) | 352 | 400 | +48 |
| Author code (`engineering.ts` + 5 examples) | 1,426 | 1,731 | +305 (+21.4%) |
| Runner (`run.ts`) | 1,939 | 1,930 | -9 |
| Tests (`domains.test.ts`, `ewfq.test.ts`) | 3,208 | 2,517 | -691 |
| **Total `ts/trials/ewfq/*.ts`** | **11,271** | **10,331** | **-940 (-8.3%)** |

Author code increased by ~44 lines per file on average because each workflow now independently guards direct `update`/`transition` callers (refined state schemas, continuing invariants, and `onlyChanges`/`appendsEntry` write checks) while keeping operations separate from the state table.

### Verification

- `(cd ts && bun run typecheck)` — PASS
- `(cd ts && ./node_modules/.bin/tsc --noEmit -p trials/ewfq/examples/tsconfig.json)` — PASS
- `(cd ts && bun test trials/ewfq/)` — 39 pass, 0 fail (773 assertions across `domains.test.ts` and `ewfq.test.ts`, including 12 negative `tsc` compile-time checks, state-refinement positive/negative type tests, runtime state-schema/handle-revocation/outcome-derivation regressions, Kiln reopen & delivery-landing regressions, and live file edit test)
- `bun ts/trials/ewfq/run.ts` — PASS (7/7 scenarios, 101 operation attempts, 31 refusals)
- `bun ts/trials/ewfq/orient.ts all`, `journal --demo --changed-journal`, `kiln --demo --json` — PASS
- `atelier check` — PASS

### Limitations

- In-memory runner only; no Git persistence, live external integrations, authenticated human identity, or concurrent multi-client race handling.
- Operations and `ItemHandle` lifetimes are strictly synchronous (handles are revoked on every exit and Promise/thenable returns are refused).
- Runtime predicate text via `Function.prototype.toString.call` emits compiled JS bodies without TypeScript file/line/column spans or automatic helper tracing, and marks native/bound/proxied callables as `unavailable`.
- Discovery never runs `operation.run`, so preconditions declared only on workflow `transitions`/`updates` appear under `transitions`/`updates` during orientation and on the refused `OperationOutcome` when executed.
- Protecting direct `update`/`transition` callers against domain bypasses adds explicit `onlyChanges`/`appendsEntry` write checks and continuing invariants to workflow definitions.

### Responses

- 1-e3ux.1: fixed in 677a65742824372f54b1687caf9cd950e00c1765
- 1-e3ux.2: fixed in 677a65742824372f54b1687caf9cd950e00c1765
- 1-e3ux.3: fixed in 677a65742824372f54b1687caf9cd950e00c1765
- 1-e3ux.4: fixed in 677a65742824372f54b1687caf9cd950e00c1765
- 2-cpym.5: fixed in a1208502b85426553aba5651250109279481d5fb
