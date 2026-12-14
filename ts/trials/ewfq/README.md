# Trial `atelier-ewfq`: Typed, Introspectable State Machines

An isolated, in-memory API trial for Sumeet's architecture checkpoint (`atelier-75lp`). Each project exports an ordinary plain object keyed by work item type, where each value is an ordinary plain-object `Workflow` defined with typed first-class states, actions, roles, and a transition table array. Authors document intent once on workflows, states, actions, roles, and schema fields, and write all `by`, `requires`, and `validate` checks as pure TypeScript boolean predicates—with zero project-authored error strings or duplicate English rules.

Earlier trials (`u3i8`, `19s9`, `ygil`) remain untouched as evidence.

## Runnable Commands (From a Clean Checkout)

From the repository root (with Git and Bun):

1. **Install dependencies and run all 7 scenarios (101 action outcomes) + examples typecheck**:
   ```bash
   (cd ts && bun install --frozen-lockfile) && bun ts/trials/ewfq/run.ts
   ```
   Pass `--json` for machine-readable output.

2. **Run project typecheck, examples typecheck, and all trial tests**:
   ```bash
   (cd ts && bun run typecheck && ./node_modules/.bin/tsc --noEmit -p trials/ewfq/examples/tsconfig.json && bun test trials/ewfq/)
   ```

3. **Run static and runtime orientation for any (or all) of the five projects**:
   ```bash
   bun ts/trials/ewfq/orient.ts all
   bun ts/trials/ewfq/orient.ts journal --demo --changed-journal
   bun ts/trials/ewfq/orient.ts kiln --demo --json
   ```
   - `orient.ts <kiln|journal|construction|localization|film|all>` prints static documentation, complete states, role descriptions, action input fields, same-state actions, reopen loops, and original TypeScript predicate source + locations + referenced helpers **without invoking any predicates or effects**.
   - `--demo` adds concrete actor + item runtime orientation against each live project file (current state, applicable rows, which conditions pass, fail, or still need input, original TypeScript source + helper definitions, and captured evidence) **without running `apply` effects**. For Journal, `--demo` inspects `ms-101` in `review` with **0 referee reports**.
   - `--changed-journal` does **not** rely on editing `examples/journal/atelier.ts`: it independently overlays `replaceRequires: atLeastReports(2)` via `extendWorkflow` against a manuscript with **1 actual referee report** on `r1`, showing both the TypeScript source/factory/helper (`minReports=2`, `currentReports`) and the captured runtime evidence before and during the refused `revise` attempt.
   - `--json` emits a pure JSON-serializable orientation document.

## Reading the Five Examples Together

Every authoring path returns an ordinary plain `Workflow` object (`Object.getPrototypeOf(wf) === Object.prototype`) with explicit self-loops (`from` and `to` always explicit), unique `(state, action)` matching, explicit `complete: true` states independent from outgoing transitions, and readable stable string IDs for stored status and action requests:

- **Core API, extension, introspection & runner** ([workflow.ts](workflow.ts), [compose.ts](compose.ts), [introspect.ts](introspect.ts), [orient.ts](orient.ts), [engineering.ts](engineering.ts)):
  - `defineModel({ id, description, schema, states, roles, actions })` creates nominally owned first-class `State`, `Role`, and `Action` values and returns a model whose `.workflow({ initial, transitions, dependencies? })` infers `Data`, `Status`, and per-row action `Input` across the `transitions` array while rejecting foreign states (even with the same local ID), raw strings, missing explicit `to`, wrong inputs, non-boolean predicates, and ambiguous `(state, action)` rows.
  - `defineRule(factory)` wraps parameterized predicate factories (such as `atLeastReports` and `hasDisciplineReply`) so runtime orientation captures their exact TypeScript definition site, call site, and actual runtime argument values—still returning an ordinary typed boolean predicate.
  - `extendWorkflow(base, { description?, roles?, actions?, update?, add? })` extends an imported workflow without mutating it, matching row updates by typed `(from, on)` and preserving provenance from both the base and extending files.
  - `inspectWorkflow`, `inspectProject`, `inspectItem`, and `explainOutcome` in [introspect.ts](introspect.ts) use the installed TypeScript 7 async compiler API (`typescript/unstable/async`) to extract original TypeScript source text, exact file/line/column spans, parameterized rule arguments bound to parameter names, and referenced helper definitions across imports—with zero `Function.toString`, zero hardcoded line numbers, and zero hand-written source copies.
  - **Shared execution & evidence engine**: `evaluateRowChecks` is shared by `runner.run`, `runner.available`, and `inspectItem`. During evaluation, lightweight read-tracking proxies over deeply frozen snapshots automatically record the `item.data` fields, `actor`, `input` fields, `work.get`/`work.read` lookups (including missing IDs), and matched `work.list` items accessed by each predicate.
- **1. Kiln / Drydock** ([examples/kiln/atelier.ts](examples/kiln/atelier.ts), [examples/kiln/ship.ts](examples/kiln/ship.ts)): [atelier.ts](examples/kiln/atelier.ts) defines `delivery` and extends imported `engineering` with `allLinkedDeliveriesLanded` on `(approved, complete)` and three explicit `recordProgress` rows returning `building`/`in_review`/`approved` to `open`. [ship.ts](examples/kiln/ship.ts) groups `ship` (where `accepted` is `complete: true` while still allowing `acceptRevision` and `editMakerKit`) and `designQuestion` (where `decided` is `complete: true` while still allowing `decide`) with derived `assessQuestionFitness`.
- **2. Journal publishing** ([examples/journal/atelier.ts](examples/journal/atelier.ts)): one self-contained file holding `manuscript`, parameterized `atLeastReports(1)` on `review -> revision`, explicit self-loop `review --(report)--> review`, and two separate `accept` rows (`editor -> accepted` and `review -> accepted`) sharing the single `accept` action and `DecisionInput`.
- **3. Construction coordination** ([examples/construction/atelier.ts](examples/construction/atelier.ts)): one self-contained file holding `RfiData`, the `requestForInformation({ specialists, requiredReplies })` constructor, rostered `specialist` role with custom boolean `matches` predicate, parameterized `hasDisciplineReply(discipline)`, explicit self-loops for `reply` and `designate`, and `closed` marked `complete: true` despite outgoing `reopen`.
- **4. Localization** ([examples/localization/atelier.ts](examples/localization/atelier.ts)): one self-contained file grouping `source` and `translation` (both ongoing `active` workflows with `complete: false` and explicit self-loops), locale-scoped `reviewer` role (`actor === \`reviewer:${item.data.locale}\``), and derived `translationFreshness` with zero cascading writes.
- **5. Film production** ([examples/film/atelier.ts](examples/film/atelier.ts)): one self-contained file holding `shot` with explicit `review --(submitTake)--> review` self-loop, duplicate take rejection, positive integer schema decoding, and exact supervisor take selection.

## How to Change a Rule and See Behavior + Introspection Change Together

Because `run.ts` and `orient.ts` import and execute the real `examples/*/atelier.ts` modules (and `introspect.ts` reads the live `.ts` files through TypeScript's AST and Checker), any policy edit immediately updates both execution and the surfaced predicate source.

Note how the commands divide output after a policy edit:
- `bun ts/trials/ewfq/run.ts` asserts the **baseline** scenario expectations for the unmodified examples, so after changing a project's policy it is **expected to exit non-zero (`exit 1`)** with `[UNEXPECTED: expected ...]` on the steps affected by your edit. Its plain text output prints only compact failure summaries (failed condition kind/index, role, and parameterized rule args).
- `bun ts/trials/ewfq/run.ts --json` runs the same scenarios and includes the full captured `evidence` objects (`itemFields`, `inputFields`, `ruleArgs`) on each failed condition.
- `bun ts/trials/ewfq/orient.ts <project>` (and `--demo`) surfaces the resolved TypeScript predicate source, `file:line:column` locations, rule factory code + arguments, and helper definitions from the live `.ts` files.

1. **Journal — require 2 referee reports before requesting revisions**:
   Open [examples/journal/atelier.ts](examples/journal/atelier.ts) and change `revise`'s `requires` in one place:
   ```ts
   requires: atLeastReports(2),
   ```
   - `bun ts/trials/ewfq/run.ts` exits non-zero as expected: the editor's `revise` step after 1 report on `r1` is refused with `failed: requires[0] args=[2] [UNEXPECTED: expected OK]` and the Journal scenario stops right after that failed setup step (`status=review, revision=r1, reports=1, responseLetters=0, decisions=none`).
   - `bun ts/trials/ewfq/run.ts --json` supplies the captured evidence on that refused step (`itemFields: { reports: [1 report], revision: "r1" }`, `ruleArgs: [2]`).
   - `bun ts/trials/ewfq/orient.ts journal` reflects the edited file's `atLeastReports(2)`, rule factory `atLeastReports(minReports=2)`, and helper `currentReports`. Adding `--demo` inspects a fresh manuscript in `review` with **0 reports** (`reports: []`, `ruleArgs: [2]`).
   - Separately (without editing [examples/journal/atelier.ts](examples/journal/atelier.ts)), `bun ts/trials/ewfq/orient.ts journal --changed-journal` independently overlays `replaceRequires: atLeastReports(2)` via `extendWorkflow` onto a manuscript with **1 actual report** on `r1`, showing both the TypeScript source/factory/helper and the captured evidence (`revision: "r1"`, 1 report, `ruleArgs: [2]`) in one command.
2. **Film — require studio QC to pass before selecting a take**:
   Open [examples/film/atelier.ts](examples/film/atelier.ts) and add a second boolean check to `select.validate`:
   ```ts
   validate: [
     ({ item, input }) => findTake(item.data, input.takeNumber) !== undefined,
     ({ item, input }) => findTake(item.data, input.takeNumber)?.qcStatus === "passed",
   ],
   ```
   - `bun ts/trials/ewfq/run.ts` exits non-zero as expected: selecting take 3 (`qcStatus: "pending"`) passes `input_check[0]` and fails only `input_check[1]` (`failed: input_check[1] [UNEXPECTED: expected OK]`).
   - `bun ts/trials/ewfq/run.ts --json` supplies the captured evidence (`inputFields: { takeNumber: 3 }` and `itemFields.takes`) on that refused step.
   - `bun ts/trials/ewfq/orient.ts film` shows the exact TypeScript line, file/line/column span, and `findTake` helper for `input_check[1]`.
3. **Construction — allow MEP-only designation (zero required disciplines) or require a second discipline**:
   - **Zero required disciplines**: Open [examples/construction/atelier.ts](examples/construction/atelier.ts) and omit `requiredReplies` (or set `requiredReplies: []`) in `export default`:
     ```ts
     export default {
       rfi: requestForInformation({ specialists }),
     } satisfies Project
     ```
     `bun ts/trials/ewfq/run.ts` exits non-zero as expected against the baseline: designating `reply-1` on `rev-A` and `reply-3` on `rev-B` before a structural reply now succeeds (`rev-A=allowed, rev-B=allowed`, which also causes the baseline `close` check on `rev-A` to succeed earlier). `bun ts/trials/ewfq/orient.ts construction --demo` shows `open --(designate)--> open => NEEDS_INPUT` with no `requires` predicates.
   - **Two required disciplines (`structural` and `fire`)**: Add `"specialist:fire": "fire"` to `specialists` and set `requiredReplies: ["structural", "fire"]` in `export default`. `bun ts/trials/ewfq/run.ts` exits non-zero as expected because the baseline scenario records no fire reply: designating `reply-2` on `rev-A` (and `reply-4` on `rev-B`) fails with `failed: requires[1] args=["fire"]` (blocking downstream `close`/`reopen`). `bun ts/trials/ewfq/run.ts --json` supplies the captured `evidence` (`itemFields: { drawingRevision: "rev-A", replies: [...] }`, `ruleArgs: ["fire"]`), and `bun ts/trials/ewfq/orient.ts construction --demo` shows both `hasDisciplineReply(discipline="structural")` (`requires[0]`) and `hasDisciplineReply(discipline="fire")` (`requires[1]`) with their TypeScript factory code, helpers, and runtime failure evidence on the MEP-only demo RFI.

## Ordered Batches and Partial Success

`app.runBatch(requests, actor)` runs an ordered list of `{ itemId, action, input? }` requests for one actor by calling `app.run(...)` on each item in sequence. Workflows remain unaware of batching and still write only one target item per transition. Each request rechecks authority, state prerequisites, input schema, and input predicates live; a refusal is returned in place and the batch continues with no rollback or automatic retry.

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
  { itemId: "c1", action: "complete", input: { outcome: "c1-done" } },
  { itemId: "c2", action: "complete", input: { outcome: "c2-done" } },
  { itemId: "c3", action: "complete", input: { outcome: "c3-done" } },
  { itemId: "epic-1", action: "complete", input: { outcome: "epic-done" } },
], "agent:dev").map((o) => ({ id: o.itemId, ok: o.ok, status: o.toStatus, failed: o.failedConditions.map((c) => c.kind), unfinished: o.dependencies?.unfinished })))

console.log("Follow-up:", app.runBatch([
  { itemId: "blocker-1", action: "complete", input: { outcome: "rotated" } },
  { itemId: "c2", action: "complete", input: { outcome: "c2-done" } },
  { itemId: "epic-1", action: "complete", input: { outcome: "epic-done" } },
], "agent:dev").map((o) => ({ id: o.itemId, ok: o.ok, status: o.toStatus })))
'
```

## State Graphs vs Item Dependency Graphs

- **Mandatory item dependency cycle (deadlock)**: `findDependencyCycles()` walks unfinished and missing item dependencies (`blockedBy` + unfinished children). Cyclic items (`cyc-a <-> cyc-b <-> cyc-c`) and downstream waiters (`downstream-d`) are reported in `cycles` and `blockedByCycle`. Missing `blockedBy` IDs hold up `start` and `complete` in both discovery and execution (captured in `workGets` evidence and `dependencies.missing`) without creating false cycles.
- **Workflow state graph & reopen loops**: `analyzeStatusLoops()` (and `inspectWorkflow().graph`) inspects explicit `from -> to` rows (`open -> closed -> open` in Construction, `review -> revision -> editor -> review` in Journal) separately from item dependencies, distinguishing same-state actions (`from === to`) and reopen loops from item deadlocks.

## Limits and Tradeoffs Observed

- **In-memory only**: no Git commits, branches, merges, worktrees, or on-disk YAML/Markdown records; offline readability without running TypeScript is not tested here.
- **No live integrations**: no real GitHub/CI checks, no Kiln ADE viewport/SQLite store, and no studio media servers.
- **Unauthenticated actor strings**: local strings (`"editor:lin"`, `"design-owner:sumeet"`) cannot prove human identity or stop an agent from claiming another role (`atelier-kmb9`).
- **Single-process sequential execution**: multi-client stale-write races and unsaved draft preservation are outside this trial (tested separately in `atelier-ygil`).
- **Source provenance bounds**: resolving original TypeScript source requires readable `.ts` files on disk and the TypeScript 7 async API (`typescript/unstable/async`, which spawns `tsgo` and is async, ~150-300ms per fresh session). Resolution uses a bounded positive proof rather than heuristic blacklists: a predicate resolves only when it is a literal arrow/function/method expression, a real `function` declaration with a body, a stable `const`/import/re-export/ESM-namespace-import alias traced to one of those, or a `defineRule(...)` factory whose actual factory function and every returned predicate expression are likewise proven. Unknown or mutation-prone forms — including dynamic `Function` or other constructor expressions (`new ...`), arbitrary non-`defineRule` call results, dot or bracket lookups on plain objects (e.g. `helpers.check` or `helpers["check"]`), mutable `let`/`var` bindings, destructured/conditional expressions, function parameters without `defineRule(...)`, non-file buffers, and rows or lists affected by array/table spreads or overriding object spreads — explicitly report `source: { status: "unsupported", reason: "..." }` instead of falling back to `Function.toString()` or attributing unrelated code.
- **Nominal ownership via workflow `id`**: TypeScript compile-time ownership brands use the workflow's literal `id` (e.g. `"delivery"` vs `"code"`), rejecting foreign states even with the same local ID (`"open"`). Two independent workflows that intentionally reuse the exact same workflow `id` string are still distinguished at runtime via unforgeable `Symbol` tokens, though compile-time isolation assumes distinct workflow `id`s (or distinct `defineModel` calls with distinct IDs).
- **Read-tracking evidence granularity**: automatic read tracking captures top-level `item.data` fields, `input` fields, `work.get`/`work.read` targets, and `work.list` items whose `.status` is inspected, plus workflow `dependencies` when declared. Deeper sub-expression values (such as intermediate local calculations inside a predicate) are inferred by the agent from the original TypeScript predicate code + captured fields rather than instrumenting every JS operator.
- **No production runtime or migration**: no CLI, Desk integration, v3 record compatibility, or production maintenance cost measurement. The architecture decision at `atelier-75lp` remains Sumeet's.
