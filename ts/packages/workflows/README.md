# `@atelier/workflows`

Opt-in public TypeScript API for defining typed per-item-type workflows,
inspecting state graphs and item eligibility without executing writes, and
persisting work items as durable, Git-friendly YAML and Markdown.

This package implements the workflow core and persistence layer decided in
`atelier-ghx8` (`atelier-dz9w`). Existing Atelier v3 records
(`.atelier/items/`, `.atelier/missions/`) and ordinary v3 CLI commands are
unaffected: of `atelier.ts` those read only the policy its default export holds.

## Public Contract

Import from `@atelier/workflows` (which also re-exports `Schema` from `effect`):

### 1. Defining workflows (`defineModel`, `extendWorkflow`, `defineRule`)

- `defineModel({ id, description, schema, states, roles? })` constructs a typed
  vocabulary of nominally-owned first-class `State` and optional `Role` values.
  - `schema`: base Effect `Schema` for the workflow's structured `data`.
  - `states`: map of state IDs to `{ description, complete?, schema?, invariants? }`.
    - Optional state `schema` must refine the base schema without adding,
      dropping, or altering base fields (checked at compile time and runtime).
    - Optional `invariants` are synchronous boolean predicates evaluated against
      `{ item, actor, work }` whenever an item occupies that state.
  - `roles` (optional): map of role IDs to `{ description, matches? }`. Without
    `matches`, a role matches `actor === id || actor.startsWith(`${id}:`)`.
- `model.workflow({ initial, transitions, dependencies? })` returns an ordinary
  plain object (`Object.getPrototypeOf(wf) === Object.prototype`).
  - `initial` and every transition `from` / `to` must be first-class `State`
    values owned by the same model. Raw strings, cross-workflow states,
    self-loops (`from === to`), and duplicate `(from, to)` edges are refused.
  - Each transition has `{ from, to, description?, by?, requires? }`. Authority
    (`by`) and preconditions (`requires`) are optional.
- `extendWorkflow(base, edits)` derives a new ordinary `Workflow` without
  mutating `base`, preserving nominal ownership so original base states and
  roles remain valid references (and always enforce the registered extension's
  current state and transition policy).
- `defineRule(factory, paramNames?)` wraps parameterized predicate factories so
  inspection preserves the original inner function text and explicit `boundArgs`.
- `describePredicate(fn)` extracts runtime predicate text via
  `Function.prototype.toString.call` on the original function and honestly marks
  native, bound, or proxied callables as `{ status: "unavailable", reason }`.

### 2. Inspecting without writes (`inspectWorkflow`, `inspectProject`, `store.inspect`)

- `inspectWorkflow(wf)` and `inspectProject({ workflows })` inspect states,
  schema fields (including `identifier`-annotated named schemas and `$ref`
  definitions), refined state schema fields, invariants, roles, transitions,
  and graph properties (reachability, terminal states, complete states, reopen
  cycles) without executing any predicate or write.
- `store.inspect(id, actor?)` and `store.inspectAll(actor?)` evaluate current
  state invariants, optional dependencies, and outgoing transition eligibility
  for a concrete item and actor, capturing live evidence (`actor`,
  `expectedRole`, accessed `itemFields`, `workGets`, `workListMatches`,
  `boundArgs`) without writing to disk.
- On invalid or malformed records, `store.inspect(id)` returns
  `{ valid: false, raw, problems, transitions: [] }` with the original raw YAML,
  parsed fields, prose, and history preserved for diagnosis.

### 3. Persisting work (`openProject`)

`openProject({ root, workflows, actor?, workDir?, env?, now? })` opens a
durable store backed by the current checkout's filesystem:

- **Current actor**: uses explicit `actor` when given, else resolves Atelier's
  thread identity via `@atelier/core`'s `identity(env ?? process.env)`
  (`T3CODE_THREAD_ID`, `CLAUDE_CODE_SESSION_ID`, `CODEX_SESSION_ID` /
  `CODEX_THREAD_ID`, `GROK_SESSION_ID`, or `"human"`). `store.as(actor)` scopes
  a handle to another actor; write methods also accept `{ actor }` per call.
- **Create / read / list / update / transition**:
  - `store.create(type, { id?, data, status?, body?, note?, actor? })`: creates
    an item, auto-allocating a stable ID (`<type>-<4 base-36 chars>`) when `id`
    is omitted, validating ID/schema/state/invariants, and rejecting duplicate
    creation atomically.
  - `store.get(id)` / `store.read(workflowOrSchema, id)`: reads a valid item
    (returns `undefined` if absent; throws `WorkflowRefusalError` if the record
    exists on disk but is invalid).
  - `store.list()` / `store.list(workflowOrSchema)`: lists valid items sorted by
    ID.
  - `store.update(id, patch, { body?, note?, actor? }?)`: performs an in-state
    edit without self-loops or a mutation policy table. Validates the existing
    record first, then validates the merged record against the base schema
    (strict excess-property check), current state refined schema, and current
    state invariants.
  - `store.transition(id, toState, patch?, { body?, note?, actor? }?)`:
    validates the existing record first, verifies `toState` belongs to the
    item's workflow and matches a declared transition edge, enforces `by` and
    `requires` (with live related-item `work` reads), and validates the proposed
    record against the base schema, destination state schema, and destination
    invariants.
  - `store.for(workflow)` / `store.collection(type)` returns a workflow-scoped
    collection where `update` patches and `transition` target states are
    statically constrained to that single workflow.
- **Schema codecs, decoded-value boundary, and round-trip guarantees**:
  - Public callers pass and receive **decoded** values (`schema.Type`), while
    `item.yaml` persists the schema's **encoded** representation via the Effect
    Schema codec (for example `Schema.DateFromString` or
    `Schema.NumberFromString`).
  - Supported decoded shapes are deliberately small and explicit: plain scalars
    (`null`, `boolean`, `number`, `string`), plain valid `Date` instances (with
    a string/number codec), dense plain arrays (`Array.prototype`), and plain
    objects (`Object.prototype` with own enumerable string-keyed data
    properties). Unsupported decoded containers (`Map`, `Set`, `WeakMap`,
    `WeakSet`), class instances (including Effect `Schema.Class`),
    null-prototype objects, symbols/functions/bigints, accessors/non-enumerable
    properties, sparse arrays, and cycles are refused with a diagnostic on both
    stored reads and candidate writes before any clone or transformation can
    strip prototypes or lose data.
  - Before writing any file, every `create`, `update`, and `transition` checks
    the decoded input against this boundary, the base schema, and the target
    state refinement, encodes it with the workflow codec, verifies the encoded
    value uses only plain YAML-persistable scalars/arrays/mappings, round-trips
    it through YAML, re-decodes it with the exact stored-read validator, and
    confirms it survives the frozen public snapshot round-trip losslessly.
    Unsupported schemas or values (such as `Schema.Date` without a codec,
    `Schema.Class`, or lossy codecs) are refused before any file is touched.
- **Related-item validity semantics**:
  - Snapshot loads and candidate writes share the exact same bounded,
    deterministic evaluation: schema validation first, followed by monotone
    shrinking fixed-point pruning of items whose state invariants fail against
    the surviving `WorkView` (at most `N + 1` passes; excluded items are never
    re-added, so cyclic or non-monotonic predicates always terminate).
  - Before publishing a `create`, `update`, or `transition`, the store evaluates
    the proposed target in a snapshot containing all schema-valid items on disk
    (including any previously pruned peers) under the same actor and requires
    the target to survive. For deterministic predicates in a fixed context, a
    successful creation or mutation reopens as the same readable typed target.
    Each call still writes only its single target item, never a multi-item
    transaction.
- **Refusals and sequential persistence**:
  - Every operation reads current state from disk. Single-item mutations stage
    replacement temp files before publishing either target file, update or
    remove `body.md` before renaming `item.yaml`, and best-effort restore
    `body.md` if renaming `item.yaml` throws.
  - Every refused `create`, `update`, `transition`, or typed read of an invalid
    record throws `WorkflowRefusalError` carrying structured `conditions`,
    `failedConditions`, `problems`, `dependencies`, and `raw`/`item` snapshots.
  - Uncaught refusals stop scripts immediately. Earlier successful mutations
    remain on disk and are never rolled back; a failed or throwing mutation
    leaves its target item's `item.yaml`, history, and `body.md` unchanged
    under normal I/O failures.

### 4. Reusable opt-in `program` workflow

For multi-session, cross-repo exploration of uncertain goals without
authorizing work (separate from v3 missions), `@atelier/workflows` exports a
ready-to-use `program` workflow and lightweight linked inquiry workflows built
directly on the existing YAML+Markdown store:

- **Workflows & bundle**:
  - `program` (type id `"program"`): `active` (initial) <-> `paused`, and
    `active | paused` -> `concluded` (terminal, `complete: true`, requires
    non-blank `outcome`).
    - Typed `ProgramData`: `title`, `direction`, `currentFocus`, lifecycle
      `rationale` (pause/resume/conclusion), `outcome`, and optional cross-repo
      `missions` (`{ repo, id, note? }`).
    - Program charter and evolving understanding live in `body.md` (with
      optional `formatProgramBody({ charter?, understanding?, notes? })`).
  - `programQuestion` (`"question"`): `open` <-> `answered`, `open` -> `retired`
    (linked by `programId`, with `evidence` and `outcome`).
  - `programExperiment` (`"experiment"`): `planned` -> `running` -> `completed`
    (requires `outcome` and non-empty `evidence`), `planned | running` ->
    `abandoned` (linked by `programId` and optional same-program `questionId`).
  - `programDecision` (`"decision"`): `proposed` -> `decided` (requires
    `outcome` and backing `evidence` or `experimentIds`) -> `superseded`
    (optional same-program `supersededBy`).
  - `programWorkflows`: frozen `{ program, question, experiment, decision }`
    bundle ready to spread into a project's `atelier.ts` (`export const
    workflows = { ...programWorkflows }`), or opt in to `{ program }` alone.
- **Plain helpers**: `newProgram`, `formatProgramBody`, `updateProgramFocus`,
  `addProgramMission`, `pauseProgram`, `resumeProgram`, `concludeProgram`,
  `newProgramQuestion`, `answerProgramQuestion`, `retireProgramQuestion`,
  `reopenProgramQuestion`, `newProgramExperiment`, `startProgramExperiment`,
  `completeProgramExperiment`, `abandonProgramExperiment`, `newProgramDecision`,
  `recordProgramDecision`, `supersedeProgramDecision`, and `programSnapshot`.

Use `programSnapshot(store, id)` to resume. It throws `WorkflowRefusalError`
for a damaged parent or an invalid inquiry identifiable by its registered
schema and stored `programId`. Other programs remain readable. Use
`store.problems()` to find records too damaged to identify their owner.
Passing a `WorkView` instead limits the result to the valid items in that
view. The store's optional `view({ refuseInvalid })` predicate checks invalid
records in the same snapshot before returning its valid items.

For a committed snapshot, `readRecordView(programWorkflows, texts, actor)`
takes a map of directory IDs to `item.yaml` strings. It returns a validated
`work` view and an `incomplete` flag when a record fails to read or a link
fails an invariant. It skips other workflow types, rejects YAML aliases
and supplies empty bodies. Only pass trusted workflow definitions whose
invariants use structured fields alone.

See [`../../examples/program/README.md`](../../examples/program/README.md) and
[`../../examples/program/atelier.ts`](../../examples/program/atelier.ts) for a
concise consumer setup and `atelier eval` create/resume walkthrough.

## Opt-In Storage Layout

By default, records live under `.atelier/work/` inside the project root
(`DEFAULT_WORK_DIR = ".atelier/work"`), separate from Atelier v3's
`.atelier/items/` and `.atelier/missions/`:

```text
.atelier/work/
  <id>/
    item.yaml      # Structured envelope, typed `data`, and append-only `history`
    body.md        # Optional Markdown prose (created when non-empty; untouched unless updated)
    ...            # Optional companion files (reviews, designs) left untouched by the store
```

### `item.yaml` envelope (`schema: atelier.work`, `schema_version: 1`)

```yaml
schema: atelier.work
schema_version: 1
id: code-a1b2
type: code
status: building
created_at: 2026-12-14T18:00:00.000Z
updated_at: 2026-12-14T18:02:00.000Z
created_by: dev:alice
updated_by: dev:alice
data:
  title: Add workflow core
  implementer: dev:alice
history:
  - at: 2026-12-14T18:00:00.000Z
    by: dev:alice
    action: create
    to: open
  - at: 2026-12-14T18:02:00.000Z
    by: dev:alice
    action: transition
    from: open
    to: building
    changedFields:
      - implementer
```

### ID and path rules

- Item IDs must match `/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}$/` and cannot use
  dots, path separators, whitespace, control characters, or Windows reserved
  device names (`CON`, `PRN`, `AUX`, `NUL`, `COM1`-`9`, `LPT1`-`9`).
- Relative `workDir` values (and absolute `workDir` values inside `root`) must
  remain inside `root`. Every existing ancestor directory from `root` down to
  `workDir` is checked both when opening the store and on read/write
  operations, rejecting intermediate or broken symlinks even before `workDir`
  exists. Item directories, record files, and companion paths
  (`store.resolveFile(id, relPath)`) also reject traversal (`..`, absolute
  paths, backslashes) and symbolic links.
- `item.yaml` is parsed with `uniqueKeys: true` (duplicate YAML keys are
  rejected) and its `id` must match the enclosing directory name.

## Definition Changes, Manual Repair, and Git Recovery

- If a workflow definition removes an occupied state or tightens a schema or
  state invariant, existing records on disk are never auto-mutated:
  - `store.inspect(id)` and `store.problems()` preserve the raw YAML, data,
    prose, and history and explain the invalid state, schema issues, or failed
    invariant.
  - All writes (`update`, `transition`) and typed reads on that item are
    refused until the user manually corrects `.atelier/work/<id>/item.yaml`.
  - Once repaired on disk, normal inspection, reads, and writes resume.
- Git publication remains explicit: the store reads and writes files in the
  current checkout and does not stage, commit, push, or merge.
- Independent Git branches can claim the same open item independently; a second
  claim on the same branch fails against the current state on disk.
- Earlier judgments and their cited subjects stay recoverable from Git history
  with `git show <rev>:.atelier/work/<id>/item.yaml` (parseable with
  `parseRecordText`) and `body.md`.

## Limits

- **No operations layer**: no `operation(...)`, action registry, before/after
  hooks, field-level permissions, or generic mutation policy table.
- **No multi-write transactions or concurrency protocol**: each mutation writes
  only its target item immediately; there is no rollback across sequential calls
  and no cross-branch lock or revision protocol.
- **Per-file rename boundary (no crash journal)**: `item.yaml` and `body.md`
  are updated as two separate files via per-file renames rather than a WAL,
  journal, or directory-swap protocol. Staging temp files first, publishing
  `body.md` before `item.yaml`, and best-effort restoring `body.md` on an
  `item.yaml` rename error keep the item consistent across normal I/O errors,
  but an abrupt `SIGKILL`, power loss between the two renames, or a secondary
  I/O failure during rollback can still leave `body.md` out of sync with
  `item.yaml`.
- **Explicit decoded-value & YAML codec boundary**: workflow schemas must
  decode to plain scalars (`null`, `boolean`, `number`, `string`), plain valid
  `Date` instances, dense plain arrays, and plain objects (`Object.prototype`,
  own enumerable data properties), and encode to plain YAML scalars, dense
  arrays, and plain mappings that round-trip losslessly (`Schema.DateFromString`
  rather than raw `Schema.Date`, `Schema.Struct` rather than `Schema.Class`,
  plain objects/arrays rather than `Map`/`Set`, `Schema.NullOr` or omitted
  optional keys rather than required `undefined` values). Unsupported decoded
  containers, class instances, custom prototypes, or lossy codecs are refused
  on both stored reads and candidate writes before any file is written.
- **Single-target snapshot validation (not a global invariant lock)**: each
  mutation validates that its own proposed target survives the same bounded
  snapshot evaluation as a fresh read under the same actor, but it does not
  block writes that only affect unrelated peers or roll back across multiple
  calls. Non-deterministic predicates (for example depending on wall-clock time
  or random values) or changing actors/external files can still change validity
  on later reads.
- **Synchronous predicates only**: `by`, `requires`, `invariants`, and
  `dependencies` must be synchronous; Promise/thenable returns are reported as
  predicate errors.
- **Runtime function text only**: predicate inspection uses
  `Function.prototype.toString.call` plus `defineRule` bound arguments (no
  TypeScript AST source reconstruction); native, `.bind()`, and proxied
  functions report `unavailable`.
- **Unauthenticated local actor strings**: actor values identify local threads
  or roles by string and do not cryptographically authenticate humans.
- **Package independence from CLI**: `@atelier/workflows` stays independent of
  CLI flags and module loading; the opt-in `atelier eval` CLI command and
  trusted accepted-base project loader live in `@atelier/cli` (see
  `ts/README.md`, "Project workflows and `atelier eval`").

## Runnable Consumer Examples

Six editable projects exercising `@atelier/workflows` and `atelier eval` in
isolated Git repositories live in [`../../examples/README.md`](../../examples/README.md):

```sh
(cd ts && bun install --frozen-lockfile && bun examples/run.ts)
```
