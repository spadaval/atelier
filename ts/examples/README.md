# Supported Editable Workflow Examples (`@atelier/workflows` + `atelier eval`)

Six editable, strictly typechecked projects using the shipped `@atelier/workflows`
public API and the real `atelier eval` CLI in isolated Git repositories (mission
`atelier-ghx8`, item `atelier-zhpk`).

- **No operations layer or trial engines**: every workflow is an ordinary plain
  object built with `defineModel` / `extendWorkflow`, typed `State` and `Role`
  values with descriptions, simple boolean predicates, and plain exported
  TypeScript helper functions over `ProjectStore`.
- **Independent sequential writes**: every `create`, `update`, and `transition`
  persists immediately to `.atelier/work/<id>/item.yaml` (+ optional `body.md`)
  without multi-item transactions or automatic Git commits.
- **Opt-in boundary preserved**: ordinary v3 commands (`status`, `list`, `show`,
  `check`, `start`, ...) read the policy in `atelier.ts`, and neither its
  `workflows` nor `.atelier/work/`.

## Clean-Checkout Command

From the repository root (with Git and Bun):

```sh
(cd ts && bun install --frozen-lockfile && bun examples/run.ts)
```

Useful flags:

```sh
# Machine-readable JSON output with actual exit codes, refusal kinds, and failedConditions
(cd ts && bun examples/run.ts --json)

# Run one section only
(cd ts && bun examples/run.ts --project journal)
(cd ts && bun examples/run.ts --project rule-change)

# Keep the disposable isolated Git repositories on disk to inspect `.atelier/work/`
(cd ts && bun examples/run.ts --keep)

# Drive a compiled standalone `atelier` binary instead of `bun packages/cli/src/main.ts`
(cd ts && bun examples/run.ts --bin dist/atelier)

# Typecheck all packages and all six example projects + run the example test suite
(cd ts && bun run typecheck && bun test examples/examples.test.ts)
```

## The Six Projects

Each project is editable directly in place; re-running `bun examples/run.ts`
copies the current files into fresh isolated Git repositories, commits them on
`master`, trusts each clone, and runs the real CLI.

| Project | Files | What it demonstrates |
| --- | --- | --- |
| **Shared engineering** | [`shared/engineering.ts`](shared/engineering.ts) | Reusable `engineering` workflow (`open -> building -> in_review -> approved -> done`), derived child blockers (`parentId`), independent review, and plain helpers (`claim`, `recordChecks`, `submit`, `approve`, `requestChanges`, `complete`). |
| **1. Atelier** | [`atelier/atelier.ts`](atelier/atelier.ts), [`scripts/complete-batch.ts`](scripts/complete-batch.ts) | Reuses `shared/engineering.ts` via `extendWorkflow`, adds parameterized `requireCheck("ts")` (`defineRule`), blocks a parent cutover on its `parentId` child while ignoring an unrelated open sibling, and runs a multi-step `--file` script showing partial-failure persistence across processes. |
| **2. Kiln / Drydock** | [`kiln/atelier.ts`](kiln/atelier.ts), [`kiln/ship.ts`](kiln/ship.ts) | Reuses `shared/engineering.ts` and local `./ship.ts`; enforces shipwright authority in `acceptShipRevision` and `editMakerKit` before and after acceptance, gates `code` completion on linked `delivery` items, supports partial-progress reopen to `open`, and derives `designQuestion` fitness (`undecided` / `fresh` / `stale` / `unknown`) against accepted `ship` revisions without rewriting question files. |
| **3. Journal publishing** | [`journal/atelier.ts`](journal/atelier.ts) | Referees file advisory reports in-state without transitioning; `atLeastReports(minReports)` guards `review -> revision` and `review -> accepted`; demonstrates both acceptance paths (after consulting referees from `review`, and directly from the `editor` desk). |
| **4. Construction coordination** | [`construction/atelier.ts`](construction/atelier.ts) | Plain reusable constructor `requestForInformation({ specialists, requiredReplies })`; roster-derived specialist replies (`repliesMatchRoster` invariant refuses forged disciplines); manager designation, closure, and `closed -> open` reopen for a revised drawing preserving prior `officialAnswers`. |
| **5. Localization** | [`localization/atelier.ts`](localization/atelier.ts) | Single-state `source` and `translation` workflows with `transitions: []`; locale-scoped reviewer invariant (`reviewer:<locale>`) and `{placeholder}` preservation; pure `translationFreshness` shows a local edit stales only that locale while a shared source edit stales all locales without cascading writes. |
| **6. Film production** | [`film/atelier.ts`](film/atelier.ts) | Append-by-convention takes (`submitTake`), `uniqueTakeNumbers` snapshot invariant refusing duplicate take numbers, supervisor transition authority, and exact selection of an earlier take (take 3 while take 4 exists) matching a recorded pointer via `selectionMatchesExistingTake` (raw `store.update` can still rewrite history). |

## Edit a Rule and See the Real Refusal + Recovery

1. **Automated demonstration (built into `run.ts`)**:
   - The `rule-change` section edits `journal/atelier.ts` on `master` in an
     isolated repo, changing `review -> revision` from `atLeastReports(1)` to
     `atLeastReports(2)`.
   - `atelier eval ms-rule 'inspect()' --actor editor:lin --json` reports
     `status: "blocked"` with `boundArgs: { minReports: 2 }`, runtime predicate
     text, and live `evidence.itemFields.reports` (length 1).
   - `atelier eval ms-rule 'requestRevision(store, itemId, "Expand methods")' --actor editor:lin`
     exits `1` with the real `WorkflowRefusalError` in both `--json` and text
     output.
   - A second referee (`referee:kim`) files report #2, and `editor:lin` retries
     `requestRevision` -> exits `0` and transitions to `revision`.
2. **Try editing any project directly (with `--keep` + real CLI recovery)**:
   From the repository root, save the CLI path for the recovery commands.
   Replace `<kept-dir>` with the path printed by `--keep`. If you use a compiled
   executable, replace the whole `bun "$ATELIER_CLI"` invocation with its
   absolute path.
   ```sh
   ATELIER_CLI="$PWD/ts/packages/cli/src/main.ts"
   ```
   - **Journal** ([`journal/atelier.ts`](journal/atelier.ts)): change
     `atLeastReports(1)` on `review -> revision` to `atLeastReports(2)` and run
     `(cd ts && bun examples/run.ts --project journal --keep)`:
     - Step 1 logs the updated `boundArgs={"minReports":2}` on the 0-report
       refusal, Step 2 saves referee report #1, and `Path A` reaches
       `requestRevision` and exits `1` printing `failedConditions` with
       `boundArgs: {"minReports":2}` and live `evidence.itemFields.reports`
       (length 1).
     - Recover in `<kept-dir>/journal` (printed by `--keep`) by filing a second
       referee report and retrying `requestRevision` -> exits `0` (`revision`):
       ```sh
       (cd <kept-dir>/journal && bun "$ATELIER_CLI" eval ms-101 'fileReport(store.as("referee:kim"), itemId, "revise", "Second report on r1"); requestRevision(store.as("editor:lin"), itemId, "Clarify threat model")' --json)
       ```
   - **Atelier** ([`atelier/atelier.ts`](atelier/atelier.ts)): change both
     `requireCheck("ts")` calls (on `done` and `approved -> done`) to
     `requireCheck("ci")` and run
     `(cd ts && bun examples/run.ts --project atelier --keep)`:
     - `inspect()` logs `requireCheck.boundArgs={"checkName":"ci"}`, the
       initial completion probe with only `lint` refuses on `{"checkName":"ci"}`,
       and the completion step reaches `complete("child-1")` with `lint` + `ts`
       and exits `1` printing `failedConditions` with
       `boundArgs: {"checkName":"ci"}` and live `evidence.itemFields.checks`.
     - Recover in `<kept-dir>/atelier` by recording a passing `ci` check and
       completing `child-1` and `cutover-1` -> exits `0` (both `done`):
       ```sh
       (cd <kept-dir>/atelier && bun "$ATELIER_CLI" eval 'recordChecks(store.as("agent:dev"), "child-1", [{ name: "lint", passed: true }, { name: "ts", passed: true }, { name: "ci", passed: true }]); complete(store.as("agent:dev"), "child-1", "merged"); recordChecks(store.as("agent:lead"), "cutover-1", [{ name: "ts", passed: true }, { name: "ci", passed: true }]); complete(store.as("agent:lead"), "cutover-1", "cutover complete")' --json)
       ```
   - **Construction** ([`construction/atelier.ts`](construction/atelier.ts)):
     - *Relax the required discipline*: change `requiredReplies: ["structural"]`
       to `requiredReplies: []` and run
       `(cd ts && bun examples/run.ts --project construction --keep)`. Step 3
       reaches `closeRfi` on `rev-B` without a structural reply and now exits
       `0` (`succeeded with status="closed"`) instead of refusing. Confirm both
       answers are recorded in `<kept-dir>/construction`:
       ```sh
       (cd <kept-dir>/construction && bun "$ATELIER_CLI" eval rfi-01 '({ status: item.status, drawings: item.data.officialAnswers.map(a => a.drawingRevision) })' --json)
       ```
     - *Require a second unfiled discipline*: add
       `"specialist:electrical": "electrical"` to `specialists` and set
       `requiredReplies: ["structural", "electrical"]`, then run
       `(cd ts && bun examples/run.ts --project construction --keep)`. Step 2
       reaches `closeRfi` on `rev-A` and exits `1` printing `failedConditions`
       with `boundArgs: {"discipline":"electrical"}` and live
       `evidence.itemFields.replies` (`mep` and `structural` only). Recover in
       `<kept-dir>/construction` by filing the electrical reply and closing ->
       exits `0` (`closed`):
       ```sh
       (cd <kept-dir>/construction && bun "$ATELIER_CLI" eval rfi-01 'reply(store.as("specialist:electrical"), itemId, "Conduit clears beam B4"); closeRfi(store.as("manager:pat"), itemId)' --json)
       ```
   - Undo just the example edits in your editor when you finish. From the
     repository root, run `(cd ts && bun test examples/examples.test.ts)`
     to verify the original rules (`ts`, `minReports: 1`, `structural`).

## Differences From the Historical Trials (`ts/trials/`)

The files under [`../trials/`](../trials/README.md) are **historical
architecture experiments** preserved as evidence for `atelier-75lp`
([decisions.md](../../.atelier/missions/atelier-ghx8/decisions.md)). They are
not the supported runtime.

| Aspect | Historical trials (`ts/trials/`) | Supported examples (`ts/examples/`) |
| --- | --- | --- |
| Core package | Trial-only prototypes (`trials/engines/`, `trials/ewfq/workflow.ts`) | Shipped `@atelier/workflows` (`ts/packages/workflows`) |
| CLI | Custom trial CLI (`trials/cli/main.ts`) or in-memory `run.ts` | Real `atelier eval` in `@atelier/cli` (`ts/packages/cli`) |
| Operations layer | `operation(...)` registry and `app.run` / `app.runBatch` (`trials/ewfq`) | **Removed** per `atelier-75lp`; plain exported TypeScript functions + `--file` scripts |
| In-state mutation policy table | `updates` + `onlyChanges` / `appendsEntry` write-check tables (`trials/ewfq`) checking before/after deltas (including append-only takes) | **Removed** per `atelier-75lp`; schema + refined state schema + continuing snapshot `invariants` + transition `by`/`requires`. Append-only take history, helper-only role checks, and `complete: true` record freezing are not enforced against raw `store.update`. |
| Persistence | In-memory (`ewfq`) or trial YAML (`u3i8`/`19s9`/`ygil`) | Real `.atelier/work/<id>/item.yaml` + optional `body.md` on disk |
| Trust & accepted base | Trial loader (`trials/runtime/loader.ts`) | Real `resolveBase` + `atelier trust` + accepted-base materialization in `atelier eval` |

## Tested Paths, Intentional Differences, and Limits

### Tested paths (`bun examples/run.ts` — 9 sections, 63 real CLI checks)

- **CLI trust & exit boundaries**: no base named (`exit 1`, `unanchored`),
  untrusted clone (`exit 1`, `untrusted`), conflicting `--actor`/`--thread`
  usage error (`exit 2`), `atelier trust` (`exit 0`), read-only `inspect()`
  leaving `.atelier/work/` absent.
- **Six domain workflows**: Atelier claim / duplicate-claim refusal /
  self-review refusal / `requestChanges` / `requireCheck("ts")` / derived
  `parentId` blocker vs unrelated sibling; Kiln draft-ship refusal /
  non-shipwright refusal on `acceptShipRevision` and `editMakerKit` before and
  after acceptance with unchanged records / `fresh` -> `stale` -> `unknown` ->
  `fresh` fitness / delivery gating / partial-progress reopen; Journal 0-report
  refusal / in-state referee report / referee accept refusal / two acceptance
  paths (`review -> accepted` and `editor -> accepted`); Construction rostered
  replies / forged-discipline refusal / close / reopen preserving
  `officialAnswers` / missing structural reply refusal; Localization
  wrong-locale reviewer refusal / missing `{name}` placeholder refusal / local
  vs shared-source staleness without cascading writes; Film duplicate take
  number refusal / wrong-role refusal / nonexistent take refusal / exact take 3
  selection while take 4 exists.
- **Multi-step `--file` script**: `examples/scripts/complete-batch.ts` persists
  `c1` before stopping on blocked `c2` (`exit 1`, `completedWrites: ["c1"]`),
  verified from a fresh OS process before unblocking `b-1` and finishing the
  remaining items (`exit 0`).
- **Changed rule, Git recovery, definition change, and manual repair**:
  accepted `atelier.ts` rule edit -> `inspect()` + actual refusal with
  `boundArgs` & evidence (`exit 1`) -> recovery (`exit 0`); fresh `git clone`
  recovering an earlier committed Kiln judgment via `git show` +
  `parseRecordText`; accepted removal of occupied `revision` state ->
  `inspect()` returns `valid: false` (`unknown_state`) preserving raw data and
  prose -> writes refused (`exit 1`) -> manual edit of `item.yaml` -> resumes
  normally (`exit 0`).
- **Unconverted v3 compatibility**: ordinary `atelier status --json`, `list`,
  `show`, `check`, and `start` work on a v3 repository with no `atelier.ts` and
  do not create `.atelier/work/`; `atelier eval` refuses cleanly (`exit 1`,
  `missing_project`) without touching v3 records.

### Intentional differences and limits

- **No operations layer or history-sensitive mutation policy table**:
  `store.update` validates base schema, refined state schema, and continuing
  snapshot `invariants`; it does not enforce an operations registry, field-level
  ACLs, before/after delta checks, or `complete: true` record freezing.
  - **Film take history**: `uniqueTakeNumbers` checks take-number uniqueness on
    the current snapshot and `selectionMatchesExistingTake` checks that the
    selected pointer matches a recorded take; `submitTake` appends by
    convention, while direct `store.update` calls can rewrite or replace `takes`
    history (including after `selected`, since `complete: true` does not freeze
    a record). This is an intentional difference from the historical
    `appendsEntry` trial in `ts/trials/ewfq/`.
  - **Other helper-only policies are conventions too**: in-state role, state,
    and update checks written inside exported helpers — Kiln's post-acceptance
    `acceptShipRevision` and `editMakerKit`, Journal's `fileReport`,
    Construction's `reply` actor check and `designate`, Localization's
    `editSource` and `editTranslation`, Film's `submitTake`, and
    `shared/engineering.ts`'s `recordChecks` — protect callers that go through
    those helpers, whereas raw `store.update` calls are constrained only by
    schema, refined state schema, and continuing state `invariants` (such as
    `repliesMatchRoster`, `uniqueTakeNumbers`, `selectionMatchesExistingTake`,
    `approvalsMatchLocaleReviewer`, `approvalsPreservePlaceholders`,
    `judgmentsByDesignOwner`, `reviewerDistinctFromImplementer`,
    `allChecksPassed`, and `requireCheck`).
- **No automatic Git publication or cross-branch locks**: `atelier eval` writes
  only to `.atelier/work/` in the current checkout; staging, committing,
  pushing, and resolving branch races remain explicit Git actions.
- **Single-process synchronous predicates and runtime function text**: predicates
  are synchronous and inspected via `Function.prototype.toString.call` plus
  `defineRule` `boundArgs` (no TypeScript AST source reconstruction).
- **Unauthenticated local actor strings**: `--actor` / `--thread` identify local
  roles or threads by string and do not cryptographically authenticate humans.
- **Shared module import layout in isolated repos**: Atelier and Kiln share
  [`shared/engineering.ts`](shared/engineering.ts) via `../shared/engineering.ts`.
  In their isolated repositories, `run.ts` keeps `shared/engineering.ts` and
  `<project>/*` verbatim and places a 1-line root `atelier.ts` re-export
  (`export * from "./<project>/atelier.ts"`), so `atelier eval`'s accepted-base
  loader resolves relative imports strictly inside the repository root without
  duplicating or rewriting any source file.
- **Separate from production adoption**: this suite does not migrate this
  repository's v3 records, upgrade host binaries, or replace Atelier's
  engineering lifecycle (`atelier-n248`), Desk (`atelier-5l1y`), or Agent
  Factory skill (`atelier-zmho`).
