# Trial `atelier-ewfq`: One Workflow Per Item Type, One Write Per Transition

An isolated, in-memory API trial for Sumeet's architecture checkpoint (`atelier-75lp`). Each project exports a plain object keyed by work item type, where each value is one ordinary `Workflow` with a schema, named statuses, initial status, and transitions. Each transition may read other items (through deeply frozen read references) and may write only its own item.

Earlier trials (`u3i8`, `19s9`, `ygil`) remain untouched as evidence.

## Run All Seven Scenarios and Checks

From the repository root (with Git and Bun):

```bash
(cd ts && bun install --frozen-lockfile) && bun ts/trials/ewfq/run.ts
```

Pass `--json` for machine-readable output. Run the typechecks and automated tests:

```bash
(cd ts && bun run typecheck)
(cd ts && ./node_modules/.bin/tsc --noEmit -p trials/ewfq/examples/tsconfig.json)
(cd ts && bun test trials/ewfq/)
```

## Reading the Five Examples Together

Every authoring path returns the same ordinary plain-object `Workflow` values — teams choose whichever style makes their policy easiest to read:

- **Core API, runner & helpers** ([workflow.ts](workflow.ts), [compose.ts](compose.ts), [engineering.ts](engineering.ts)): ordinary schemas (`effect` `Schema`), plain objects, and pure functions. `extendWorkflow`, `appendRequires`, and `appendValidate` extend an imported workflow without nested object spreads, mutation, or implicit recursive merging.
- **1. Kiln / Drydock** ([examples/kiln/atelier.ts](examples/kiln/atelier.ts), [drydock.ts](examples/kiln/drydock.ts)): extends `engineering` with `extendWorkflow(engineering, { update: { complete: appendRequires(linkedDeliveryLanded) }, add: { recordProgress: ... } })` alongside Kiln's own `delivery`, `ship`, and `designQuestion` workflows without mutating `engineering`; ages prior judgments and surfaces `unknown` fitness for missing maker-kit evidence purely by reading `ship`; completes compiler (`tsk-70`) and records partial runtime progress (`tsk-72`) independently against one landed delivery while leaving unrelated work (`tsk-77`) untouched.
- **2. Journal publishing** ([examples/journal/atelier.ts](examples/journal/atelier.ts), [journal.ts](examples/journal/journal.ts)): plain workflow literal with both editor paths (`accept` from `editor` or `consult` back to `review`) directly visible and a single parameterized rule `atLeastReports(1)` on `revise`; favorable referees cannot accept; reports, response letters, and decision letters are preserved.
- **3. Construction coordination** ([examples/construction/atelier.ts](examples/construction/atelier.ts), [site.ts](examples/construction/site.ts)): builds one RFI workflow directly with `requestForInformation({ specialists, requiredReplies: ["structural"] })` (no prebuilt RFI to patch); derives reply discipline from `specialists` and rejects attempts to claim another discipline; supports zero, one, or several required disciplines on the current drawing while keeping replies in `open`, preserving `rev-A`'s official answer across `reopen` for `rev-B`.
- **4. Localization** ([examples/localization/atelier.ts](examples/localization/atelier.ts), [catalog.ts](examples/localization/catalog.ts)): simple composition of reusable `source` and `translation` workflows (`{ source, translation }`), preserving typed locale authority (`isLocaleReviewer`) and derived freshness (`translationFreshness`) with zero cascading writes on either edit kind.
- **5. Film production** ([examples/film/atelier.ts](examples/film/atelier.ts), [screening.ts](examples/film/screening.ts)): imports the reusable `shot` workflow where takes live as domain facts inside one `shot` item; duplicate and non-positive take numbers are refused; supervisor selects earlier take 3 while take 4 exists and retains exact selection metadata and rationale; extra selection checks such as `takePassedQc` attach via `extendWorkflow` without reconstructing the workflow.

## How to Change a Rule and See the Effect

Because `run.ts` imports and executes the real `examples/*/atelier.ts` modules (and runs `tsc --noEmit` on them first), any policy edit takes effect immediately:

1. **Journal — require 2 referee reports before requesting revisions**:
   Open [examples/journal/atelier.ts](examples/journal/atelier.ts) and change `revise.requires` in one place:
   ```ts
   requires: [atLeastReports(2)],
   ```
   Re-run `bun ts/trials/ewfq/run.ts`. The editor's `revise` step after 1 report is now refused with:
   `Revision "r1" has 1 referee report(s); policy requires at least 2.`
   The Journal scenario stops right after that failed setup step and reports the actual state (`status=review, revision=r1, reports=1, responseLetters=0, decisions=none`).
2. **Film — require studio QC to pass before selecting a take**:
   Open [examples/film/atelier.ts](examples/film/atelier.ts) and extend `shot` with `takePassedQc` (retaining `takeExists`, `uniqueTakeNumber`, and exact take selection):
   ```ts
   import { appendValidate, extendWorkflow } from "../../compose.ts"
   import type { Project } from "../../workflow.ts"
   import { shot, takePassedQc } from "./screening.ts"

   export default {
     shot: extendWorkflow(shot, {
       update: {
         select: appendValidate(takePassedQc),
       },
     }),
   } satisfies Project
   ```
   Re-run `bun ts/trials/ewfq/run.ts`. Selecting take 3 (`qcStatus: "pending"`) is now refused with:
   `Take 3 has qcStatus "pending"; policy requires "passed".`
3. **Construction — allow MEP-only designation (zero required disciplines)**:
   Open [examples/construction/atelier.ts](examples/construction/atelier.ts) and omit `requiredReplies` (or set `requiredReplies: []`):
   ```ts
   export default {
     rfi: requestForInformation({ specialists }),
   } satisfies Project
   ```
   Re-run `bun ts/trials/ewfq/run.ts`. Designating `reply-1` on `rev-A` and `reply-3` on `rev-B` before a structural reply now succeeds (and the summary reports `rev-A=allowed, rev-B=allowed`). Adding `"specialist:fire": "fire"` to `specialists` and setting `requiredReplies: ["structural", "fire"]` enforces multiple disciplines on the current drawing.

## Ordered Batches and Partial Success

`app.runBatch(requests, actor)` runs an ordered list of single-item transition requests for one actor by calling `app.run(...)` on each item in sequence. Workflows stay completely unaware of batching and still write only one target item per transition. Each request rechecks input schema, authority, and live prerequisites against the current store; a refusal is returned in place and the batch continues with no rollback or automatic retry.

Run a self-contained example from the repository root (after `(cd ts && bun install --frozen-lockfile)`):

```bash
bun -e '
import { createProject } from "./ts/trials/ewfq/workflow.ts"
import { engineering } from "./ts/trials/ewfq/engineering.ts"

const app = createProject({ code: engineering })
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
  { itemId: "c1", transition: "complete", input: { outcome: "c1-done" } },
  { itemId: "c2", transition: "complete", input: { outcome: "c2-done" } },
  { itemId: "c3", transition: "complete", input: { outcome: "c3-done" } },
  { itemId: "epic-1", transition: "complete", input: { outcome: "epic-done" } },
], "agent:dev").map((o) => ({ id: o.itemId, ok: o.ok, status: o.toStatus, reasons: o.reasons })))

console.log("Follow-up:", app.runBatch([
  { itemId: "blocker-1", transition: "complete", input: { outcome: "rotated" } },
  { itemId: "c2", transition: "complete", input: { outcome: "c2-done" } },
  { itemId: "epic-1", transition: "complete", input: { outcome: "epic-done" } },
], "agent:dev").map((o) => ({ id: o.itemId, ok: o.ok, status: o.toStatus })))
'
```

## Dependency Cycles vs Ordinary Reopen Loops

- **Mandatory dependency cycle (deadlock)**: `findDependencyCycles()` walks unfinished and missing item dependencies (`blockedBy` + unfinished children). When items form a cycle (`cyc-a <-> cyc-b <-> cyc-c`), none can start or finish, and downstream work (`downstream-d`) is reported as transitively blocked by that cycle. Explicit `blockedBy` IDs that do not exist in the store hold up both `start` and `complete` in discovery and execution (naming the missing ID) and appear in `edges` and `missingDependencies` without creating false cycles.
- **Ordinary reopen / revision loop**: `analyzeStatusLoops()` inspects a workflow's `from -> to` status graph (`open -> closed -> open` in Construction, `review -> revision -> editor -> review` in Journal). These are valid status loops with zero dependency deadlocks; eligible actors always have an unblocked next transition.

## Limits of This Trial

- **In-memory only**: no Git commits, branches, merges, worktrees, or on-disk YAML/Markdown records; offline readability without running TypeScript is not tested here.
- **No live integrations**: no real GitHub/CI checks, no Kiln ADE viewport/SQLite store, and no studio media servers.
- **Unauthenticated actor strings**: local strings (`"editor:lin"`, `"design-owner:sumeet"`) cannot prove human identity or stop an agent from claiming another role (`atelier-kmb9`).
- **Single-process sequential execution**: multi-client stale-write races and unsaved draft preservation are outside this trial (tested separately in `atelier-ygil`).
- **No production runtime or migration**: no CLI, Desk integration, v3 record compatibility, or production maintenance cost measurement.

## Awkward Parts of the API Observed While Writing the Five Examples

1. **Raw nested spreads vs explicit helpers**: editing an imported workflow with raw nested object spreads is verbose when touching multiple transitions. Separating the plain-object representation (`Workflow`) from authoring style solves this cleanly: domain constructors (`requestForInformation`) bind multi-transition policies directly, while `extendWorkflow` + `appendRequires` / `appendValidate` keep existing-rule survival explicit without implicit recursive merging.
2. **Splitting `requires` (state-only) vs `validate` (decoded-input)**: separating discovery-time prerequisites (`requires`, checked on both `available` and `run`) from input-dependent checks (`validate`, checked on `run` after schema decode) keeps `input` strictly typed without `if (!input)` noise, at the cost of authors knowing which of the two arrays a rule belongs in.
3. **Passing `Schema` vs `Workflow` to `work.read(...)` / `work.list(...)`**: reading another item via `work.read(SourceData, id)` avoids circular references and survives workflow copies, but widens the returned item's `.status` to `string` instead of the target workflow's literal status union (whereas `work.read(ship, id)` narrows `.status` to `"draft" | "accepted"`).
4. **Per-workflow `satisfies Workflow<Data, Status>` for compile-time status checking**: because `Project` maps arbitrary item-type keys to heterogeneous workflows (`Record<string, Workflow<any, any>>`), `satisfies Project` alone does not constrain `initial` / `from` / `to` against each workflow's own `statuses` union. Adding `satisfies Workflow<Data, Status>` on each workflow literal (or using `extendWorkflow` / a typed constructor) catches status errors at compile time, while `createProject` also validates all status names at startup.
5. **Derived facts live outside the workflow object**: freshness queries (`assessQuestionFitness`, `translationFreshness`) are plain functions taking `(item, work)` rather than fields declared on the workflow. That keeps the core API tiny, though a generic UI/Desk client would eventually need a standard way to discover and display derived views alongside transitions.
