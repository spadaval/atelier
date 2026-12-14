# Trial `atelier-ewfq` / `atelier-yzrp`: Separate State Machines and Typed Operations

> **Historical experiment (superseded).** Preserved as evidence for `atelier-75lp` ([decisions.md](../../../.atelier/missions/atelier-ghx8/decisions.md)). For the supported, editable `@atelier/workflows` + `atelier eval` examples (with no operations layer or trial engine), see [`ts/examples/README.md`](../../examples/README.md).

An isolated, in-memory API trial for Sumeet's architecture checkpoint (`atelier-75lp`). Each project exports two independent plain-object collections:

- **`workflows`**: ordinary typed state machines defining valid data, state-refined schemas, continuing invariants, roles, permitted in-state `updates`, and permitted `transitions` — usable on their own with **zero operations installed**, zero `Action` registry, and zero self-loop transitions.
- **`operations`**: independent state-scoped typed functions (`operation({ state | states, by, input, validate, run })`) that act exclusively through the same public `item.update(patch)` and `item.transition(target, patch)` API.

Earlier trials (`u3i8`, `19s9`, `ygil`) remain untouched as evidence.

## Runnable Commands (From a Clean Checkout)

From the repository root (with Git and Bun):

1. **Install dependencies and run all 7 scenarios (101 operation attempts, 31 refusals) + examples typecheck**:
   ```bash
   (cd ts && bun install --frozen-lockfile) && bun ts/trials/ewfq/run.ts
   ```
   Pass `--json` for machine-readable output.

2. **Run both typechecks and all trial tests**:
   ```bash
   (cd ts && bun run typecheck && ./node_modules/.bin/tsc --noEmit -p trials/ewfq/examples/tsconfig.json && bun test trials/ewfq/)
   ```

3. **Run static and runtime orientation for any (or all) of the five projects**:
   ```bash
   bun ts/trials/ewfq/orient.ts all
   bun ts/trials/ewfq/orient.ts journal --demo --changed-journal
   bun ts/trials/ewfq/orient.ts kiln --demo --json
   ```
   - `orient.ts <kiln|journal|construction|localization|film|all>` shows each workflow's state graph, refined schemas, continuing invariants, roles, in-state updates, transitions, and reopen loops **independently of available operations**, followed by the separate operations section — using `Function.prototype.toString.call` on the original predicate functions plus explicit `defineRule` bound arguments, **without invoking any predicates or operations**.
   - `--demo` adds concrete actor + item runtime orientation (current state, permitted/blocked state transitions, permitted/blocked in-state updates, and applicable operations with captured evidence) **without ever running any operation**.
   - `--changed-journal` overlays `replaceRequires: atLeastReports(2)` onto Journal's `review -> revision` transition via `extendWorkflow` while reusing `journalProject.operations` unchanged, inspecting a manuscript with 1 report on `r1` before and during the refused `revise` attempt.
   - `--json` emits a pure JSON-serializable orientation document.

## Core API With Zero Operations Installed

A project with only `workflows` (no `operations`) is directly usable through `app.update(id, actor, patch)` and `app.transition(id, state, actor, patch?)`, enforcing schema, state-refined schema, authority, edge existence, `requires`, `write_check`, and continuing `invariants` live on every write. A rejected write leaves the item unchanged.

```bash
bun -e '
import { createProject } from "./ts/trials/ewfq/workflow.ts"
import { engineering } from "./ts/trials/ewfq/engineering.ts"

const app = createProject({ workflows: { code: engineering } })
app.create("code", "item-1", {
  title: "Direct API demo", parentId: null, blockedBy: [],
  implementer: null, reviewer: null, reviewNote: null, checks: [], outcome: null,
})

console.log("Start:", app.transition("item-1", engineering.states.building, "agent:dev", { implementer: "agent:dev" }).ok)
console.log("Update checks:", app.update("item-1", "agent:dev", { checks: [{ name: "unit", passed: true }] }).ok)
console.log("Bypass reviewer tamper:", app.update("item-1", "agent:dev", { reviewer: "agent:dev" }).failedConditions.map((c) => c.kind))
'
```

## Reading the Five Examples Together

Every workflow is an ordinary plain object (`Object.getPrototypeOf(wf) === Object.prototype`) with zero self-loop transitions, explicit `complete: true` states, and typed state/role references:

- **Core API, extension & runtime introspection** ([workflow.ts](workflow.ts), [compose.ts](compose.ts), [introspect.ts](introspect.ts), [orient.ts](orient.ts), [engineering.ts](engineering.ts)):
  - `defineModel({ id, description, schema, states, roles })` builds nominally owned `State` (with optional type-safe refined `schema` and continuing `invariants`) and `Role` values, and `.workflow({ initial, updates?, transitions, dependencies? })` enforces unique `(from, to)` edges and rejects self-loops and foreign references. State schemas must refine the base schema without dropping or altering base data at creation or write.
  - `operation({ description, state | states, by?, input?, requires?, validate?, run })` constrains discovery, invocation, and TypeScript context via typed state references: single-state operations receive state-specific refined `item.data` (e.g. non-null `implementer` in `building`, non-null `reviewer` in `approved`, non-empty `responseLetters` in `editor`, non-empty `officialAnswers` in `closed`), and multi-state operations receive a discriminated union over their accepted states. Operations run synchronously: `app.run` revokes the target `ItemHandle` on every exit (normal return, no-write, or thrown error), rejects Promise/thenable returns, and derives the `OperationOutcome` solely from writes observed through that invocation's handle (never from an arbitrary returned value).
  - `onlyChanges(...fields)` and `appendsEntry(field, checkAdded?)` are small `defineRule`-backed write-check helpers so direct callers cannot bypass field boundaries or rewrite append-only histories.
  - `defineRule(factory, paramNames?)` preserves the original inner predicate function and captures explicit `boundArgs`; `describePredicate` calls `Function.prototype.toString.call` on the original function and honestly marks native, bound, or proxied callables as `{ status: "unavailable", reason }`.
  - `extendWorkflow(base, { description?, roles?, states?, update?, addUpdates?, add? })` extends a workflow without mutating `base` and preserves `ownerToken` so existing operations continue working automatically.
- **1. Kiln / Drydock** ([examples/kiln/atelier.ts](examples/kiln/atelier.ts), [examples/kiln/ship.ts](examples/kiln/ship.ts)): `delivery` enforces `suitePassed` as a continuing invariant on `landed` and constrains `open -> landed` to `suitePassed` and `landedRevision` so `workIds` stay intact; `code` extends `engineering` on `(approved -> done)` and adds reopen transitions to `open` constrained to `outcome`, reusing `...engineeringOperations` plus multi-state `recordProgress` (`[building, in_review, approved]`); `ship` (`acceptRevision` over `[draft, accepted]` + `editMakerKit` on `accepted`) and `designQuestion` (`decide` over `[open, decided]`) drop all self-loops while preserving derived `assessQuestionFitness`.
- **2. Journal publishing** ([examples/journal/atelier.ts](examples/journal/atelier.ts)): referees file `report` in `review` via `item.update` (no transition); `review -> revision` and `review -> accepted` share `atLeastReports(1)`; one multi-state `accept` operation accepts from `[editor, review]`; `editor` refines `responseLetters` to a non-empty array; reopen loop `review -> revision -> editor -> review` is preserved.
- **3. Construction coordination** ([examples/construction/atelier.ts](examples/construction/atelier.ts)): `requestForInformation({ specialists, requiredReplies })` returns `{ workflows: { rfi }, operations: { reply, designate, close, reopen } }`; `open` declares two in-state update rules (`specialist` roster-derived replies and `manager` designation gated on `required.map(hasDisciplineReply)`); `open -> closed -> open` preserves the reopen path and historical `officialAnswers`.
- **4. Localization** ([examples/localization/atelier.ts](examples/localization/atelier.ts)): `source` and `translation` are ongoing single-state (`active`) workflows with `transitions: []` and in-state `updates`, locale-scoped `reviewer` authority, derived `translationFreshness`, and flat operations `{ editSource, editTranslation, approve }`.
- **5. Film production** ([examples/film/atelier.ts](examples/film/atelier.ts)): `review` allows artist in-state take appends with continuing `uniqueTakeNumbers` invariant; `selected` refines non-null `selection` with `selectionMatchesExistingTake` invariant; `submitTake` calls `item.update` and `select` calls `item.transition(selected, ...)`.

## How to Change a Rule and See Behavior + Introspection Change Together

Because `run.ts` and `orient.ts` import the live `examples/*/atelier.ts` modules, editing a policy in one place immediately updates direct writes, operations, and runtime orientation:

- `bun ts/trials/ewfq/run.ts` asserts the baseline expectations for unmodified examples, so after a policy edit it exits non-zero (`exit 1`) on affected steps.
- `bun ts/trials/ewfq/run.ts --json` includes full captured `evidence` (`itemFields`, `inputFields`, `boundArgs`).
- `bun ts/trials/ewfq/orient.ts <project> --demo` prints the updated predicate text, bound arguments, and live evidence.

1. **Journal — require 2 referee reports before requesting revisions**:
   In [examples/journal/atelier.ts](examples/journal/atelier.ts), change `review -> revision`'s `requires` to `atLeastReports(2)`:
   - `bun ts/trials/ewfq/run.ts` fails on `Editor requests revision on r1` (`failed: requires[0] args={"minReports":2}`) and stops cleanly on `r1` (`status=review, revision=r1, reports=1`).
   - `bun ts/trials/ewfq/orient.ts journal --demo` shows `atLeastReports` with `boundArgs: {"minReports":2}` on `review -> revision` alongside `boundArgs: {"minReports":1}` on `review -> accepted`.
   - Without editing the file, `bun ts/trials/ewfq/orient.ts journal --changed-journal` demonstrates the same change via `extendWorkflow` on a manuscript with 1 report on `r1`.
2. **Film — require studio QC to pass before selecting a take**:
   In [examples/film/atelier.ts](examples/film/atelier.ts), append a third invariant on `selected`:
   ```ts
   invariants: [
     uniqueTakeNumbers,
     selectionMatchesExistingTake,
     ({ item }) =>
       item.data.selection !== null &&
       findTake(item.data, item.data.selection.takeNumber)?.qcStatus === "passed",
   ],
   ```
   - `bun ts/trials/ewfq/run.ts` refuses selecting pending take 3 (`failed: invariant[2]`), and direct `app.transition(shotId, selected, ...)` is blocked identically.
   - `bun ts/trials/ewfq/orient.ts film` shows the new `invariant[2]` directly on `selected`.
3. **Construction — zero required disciplines or two required disciplines (`structural`, `fire`)**:
   - Omit `requiredReplies` in `export default` of [examples/construction/atelier.ts](examples/construction/atelier.ts): MEP-only designation on `rev-A` and `rev-B` now succeeds, and `orient.ts construction --demo` shows `update in open => READY` for `manager:pat`.
   - Add `"specialist:fire": "fire"` to `specialists` and set `requiredReplies: ["structural", "fire"]`: designating without a fire reply fails with `requires[1]` (`{"discipline":"fire"}`), and `orient.ts construction --demo` shows both `hasDisciplineReply` checks with `boundArgs` on the MEP-only RFI.

## Ordered Batches and Partial Success

`app.runBatch(requests, actor)` runs an ordered list of operation or direct-write requests sequentially, rechecking live state on each item, continuing after refusals with no rollback or retry:

```bash
bun -e '
import { createProject } from "./ts/trials/ewfq/workflow.ts"
import { engineering, engineeringOperations } from "./ts/trials/ewfq/engineering.ts"

const app = createProject({ workflows: { code: engineering }, operations: engineeringOperations })
const ready = {
  parentId: null, blockedBy: [], implementer: "agent:dev",
  reviewer: "reviewer:ada", reviewNote: "OK",
  checks: [{ name: "ci", passed: true }], outcome: null,
}
app.create("code", "epic-1", { ...ready, title: "Checkout epic" }, "approved")
app.create("code", "blocker-1", { ...ready, title: "Rotate secret" }, "approved")
app.create("code", "c1", { ...ready, title: "Cart totals", parentId: "epic-1" }, "approved")
app.create("code", "c2", { ...ready, title: "Webhook retry", parentId: "epic-1", blockedBy: ["blocker-1"] }, "approved")
app.create("code", "c3", { ...ready, title: "Receipt email", parentId: "epic-1" }, "approved")

console.log("Batch 1:", app.runBatch([
  { itemId: "c1", operation: "complete", input: { outcome: "c1-done" } },
  { itemId: "c2", operation: "complete", input: { outcome: "c2-done" } },
  { itemId: "c3", operation: "complete", input: { outcome: "c3-done" } },
  { itemId: "epic-1", operation: "complete", input: { outcome: "epic-done" } },
], "agent:dev").map((o) => ({ id: o.itemId, ok: o.ok, status: o.toStatus, failed: o.failedConditions.map((c) => c.kind), unfinished: o.dependencies?.unfinished })))
'
```

## Comparison With `5e408c10d`

### Representation Changes

- **Project shape**: `{ workflows, operations }` replaces the flat `{ [type]: workflow }` map; `operations` is optional so workflows run standalone with zero operations.
- **No `Action` registry or self-loops**: transition rows key uniquely on `(from, to)` with `from !== to`; in-state edits live in `updates` rules and execute via `item.update(patch)`.
- **Flat operation names in multi-workflow projects**: Localization exports `{ editSource, editTranslation, approve }` instead of two separate workflow-scoped `edit` actions; every operation carries its workflow's nominal ownership token and rejects foreign items.
- **Runtime predicate text**: replaces `5e408c10d`'s TypeScript 7 async compiler AST provenance (`introspect.ts` dropped from 1,882 to 459 lines, synchronous, ~1ms) with `Function.prototype.toString.call` on original functions plus explicit `defineRule` `boundArgs`.
- **Scenario parity**: all 7 scenarios and all 101 operation attempts (70 ok, 31 refusals) match `5e408c10d` 1-to-1.

### Line Count Comparison

| Category | `5e408c10d` | `atelier-yzrp` | Delta |
| --- | ---: | ---: | ---: |
| Core runtime (`workflow.ts`, `compose.ts`, `introspect.ts`) | 4,346 | 3,753 | -593 (-13.6%) |
| Orientation CLI (`orient.ts`) | 352 | 400 | +48 |
| Author code (`engineering.ts` + 5 examples) | 1,426 | 1,731 | +305 (+21.4%) |
| Runner (`run.ts`) | 1,939 | 1,930 | -9 |
| Tests (`domains.test.ts`, `ewfq.test.ts`) | 3,208 | 2,517 | -691 |
| **Total `ts/trials/ewfq/*.ts`** | **11,271** | **10,331** | **-940 (-8.3%)** |

Author code increased by ~44 lines per file on average because each workflow now independently guards direct `update`/`transition` callers against domain bypasses (refined state schemas, continuing invariants, and field/append checks via `onlyChanges`/`appendsEntry`) while also defining operations separately from the state table.

## Limits and Tradeoffs Observed

- **In-memory only**: no Git commits, branches, merges, worktrees, or on-disk YAML/Markdown records.
- **No live integrations**: no real GitHub/CI checks, Kiln ADE viewport/SQLite store, or studio media servers.
- **Unauthenticated actor strings**: local strings (`"editor:lin"`, `"design-owner:sumeet"`) cannot prove human identity (`atelier-kmb9`).
- **Single-process synchronous execution**: operations, writes, and handle lifetimes are strictly synchronous (`ItemHandle` is revoked on every exit and Promise/thenable returns are refused); async workflows and concurrent stale-write races across worktrees/clients are outside this trial (`atelier-ygil`).
- **Runtime predicate text bounds**: dropping TypeScript compiler AST reconstruction removes exact file/line/column spans and automatic cross-file helper tracing; `Function.prototype.toString.call` shows the compiled JS function body (not TS type annotations) and marks native, bound, or proxied callables as `unavailable`.
- **Discovery never runs `operation.run`**: preconditions enforced solely on a workflow's `transitions` or `updates` (rather than duplicated on `operation.requires`) surface under `transitions`/`updates` in `available()` / `orient.ts --demo` and on the refused `OperationOutcome` when executed.
- **Direct-write guard surface**: protecting workflows against arbitrary direct `app.update`/`app.transition` callers requires declaring explicit `onlyChanges`/`appendsEntry` write checks and continuing invariants on the workflow (~305 extra author lines across all 5 projects + engineering compared to action-gated `apply` functions).
- **No production runtime or migration**: no CLI, Desk UI integration, v3 record compatibility, or closure of `atelier-75lp`.
