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
  `check`, `start`, ...) ignore `atelier.ts` and `.atelier/work/`.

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
| **2. Kiln / Drydock** | [`kiln/atelier.ts`](kiln/atelier.ts), [`kiln/ship.ts`](kiln/ship.ts) | Reuses `shared/engineering.ts` and local `./ship.ts`; gates `code` completion on linked `delivery` items, supports partial-progress reopen to `open`, and derives `designQuestion` fitness (`undecided` / `fresh` / `stale` / `unknown`) against accepted `ship` revisions without rewriting question files. |
| **3. Journal publishing** | [`journal/atelier.ts`](journal/atelier.ts) | Referees file advisory reports in-state without transitioning; `atLeastReports(minReports)` guards `review -> revision` and `review -> accepted`; demonstrates both acceptance paths (after consulting referees from `review`, and directly from the `editor` desk). |
| **4. Construction coordination** | [`construction/atelier.ts`](construction/atelier.ts) | Plain reusable constructor `requestForInformation({ specialists, requiredReplies })`; roster-derived specialist replies (`repliesMatchRoster` invariant refuses forged disciplines); manager designation, closure, and `closed -> open` reopen for a revised drawing preserving prior `officialAnswers`. |
| **5. Localization** | [`localization/atelier.ts`](localization/atelier.ts) | Single-state `source` and `translation` workflows with `transitions: []`; locale-scoped reviewer invariant (`reviewer:<locale>`) and `{placeholder}` preservation; pure `translationFreshness` shows a local edit stales only that locale while a shared source edit stales all locales without cascading writes. |
| **6. Film production** | [`film/atelier.ts`](film/atelier.ts) | Immutable take pointers (`uniqueTakeNumbers` invariant refuses duplicate take numbers), supervisor authority, and exact selection of an earlier take (take 3 while take 4 exists) recovered in a fresh process with rationale intact. |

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
2. **Try editing any project directly**:
   - In [`journal/atelier.ts`](journal/atelier.ts), change `atLeastReports(1)`
     on `review -> revision` to `atLeastReports(2)` and run
     `(cd ts && bun examples/run.ts --project journal)`: `Path A` fails with
     exit `1` showing the real refusal and `boundArgs: { minReports: 2 }`.
   - In [`construction/atelier.ts`](construction/atelier.ts), change
     `requiredReplies: ["structural"]` to `requiredReplies: []` or add a second
     required discipline and run `(cd ts && bun examples/run.ts --project construction)`.
   - In [`atelier/atelier.ts`](atelier/atelier.ts), change `requireCheck("ts")`
     to `requireCheck("ci")` and run `(cd ts && bun examples/run.ts --project atelier)`.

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
| In-state mutation policy table | `updates` + `onlyChanges` / `appendsEntry` write-check tables (`trials/ewfq`) | **Removed** per `atelier-75lp`; schema + refined state schema + continuing `invariants` + transition `by`/`requires` |
| Persistence | In-memory (`ewfq`) or trial YAML (`u3i8`/`19s9`/`ygil`) | Real `.atelier/work/<id>/item.yaml` + optional `body.md` on disk |
| Trust & accepted base | Trial loader (`trials/runtime/loader.ts`) | Real `resolveBase` + `atelier trust` + accepted-base materialization in `atelier eval` |

## Tested Paths, Intentional Differences, and Limits

### Tested paths (`bun examples/run.ts` — 9 sections, 59 real CLI checks)

- **CLI trust & exit boundaries**: unanchored base (`exit 1`, `unanchored`),
  untrusted clone (`exit 1`, `untrusted`), conflicting `--actor`/`--thread`
  usage error (`exit 2`), `atelier trust` (`exit 0`), read-only `inspect()`
  leaving `.atelier/work/` absent.
- **Six domain workflows**: Atelier claim / duplicate-claim refusal /
  self-review refusal / `requestChanges` / `requireCheck("ts")` / derived
  `parentId` blocker vs unrelated sibling; Kiln draft-ship refusal / `fresh` ->
  `stale` -> `unknown` -> `fresh` fitness / delivery gating / partial-progress
  reopen; Journal 0-report refusal / in-state referee report / referee accept
  refusal / two acceptance paths (`review -> accepted` and `editor -> accepted`);
  Construction rostered replies / forged-discipline refusal / close / reopen
  preserving `officialAnswers` / missing structural reply refusal; Localization
  wrong-locale reviewer refusal / missing `{name}` placeholder refusal / local
  vs shared-source staleness without cascading writes; Film duplicate take
  refusal / wrong-role refusal / nonexistent take refusal / exact take 3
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

- **No operations layer or mutation policy table**: `store.update` validates
  base schema, refined state schema, and continuing state `invariants`; it does
  not enforce an operations registry or field-level ACLs. Helpers in each
  `atelier.ts` are plain TypeScript conventions; domain-critical invariants
  (such as `repliesMatchRoster`, `uniqueTakeNumbers`, `approvalsMatchLocaleReviewer`,
  `approvalsPreservePlaceholders`, `judgmentsByDesignOwner`, and `requireCheck`)
  live on the workflow's states and transitions so raw `store.update` /
  `store.transition` calls cannot violate them.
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
