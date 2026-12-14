---
schema: atelier.item
schema_version: 3
id: atelier-dz9w
title: Let projects define and persist typed workflows through a public API
status: changes_requested
mission: atelier-ghx8
labels: []
priority: medium
blocked_by:
- atelier-75lp
implementers:
- thread:delegated-task:command%3Amcp%3Ac57a56d3-668d-4856-9365-2b4bcd5b9b28%3Adelegate-task%3Adfcce9b3-2c8d-4890-89e5-37310833acad
- thread:delegated-task:command%3Amcp%3Ac57a56d3-668d-4856-9365-2b4bcd5b9b28%3Adelegate-task%3Aa91a7ae0-c75e-417d-9327-3500b846ddfb
- thread:delegated-task:command%3Amcp%3Afe78c497-c309-4a7a-95a9-c5584af22f1f%3Adelegate-task%3A3ed732b5-d357-4aea-a3f3-0b4de6a448ee
ready: null
trivial: null
caused_by: null
created_at: 2026-12-13T07:03:28.439278031Z
---

## Goal

Let a project describe valid work and move it forward through a small
public TypeScript API. A script and the CLI must use the same core.
Follow the delivery contract in .atelier/missions/atelier-ghx8/architecture.md
and the decision in decisions.md. The earlier trials are design evidence.

## Done when

- [x] Put the supported API in ts/packages. An external consumer can define a typed workflow per item type with ordinary objects, first-class states, descriptions, schema, optional state refinements and predicates, transitions and optional authority. Demonstrate inference and negative type tests, including invalid states and cross-workflow targets. Inspect the graph and item-specific eligibility, checks and evidence without executing writes. Use readable runtime function text and bound arguments where available.
- [x] Provide public create, read, list, update and transition paths over durable Git-friendly YAML in a separate opt-in layout. Support stable item IDs, current actor, related-item reads and a transition with an optional patch. Keep prose and history accessible. Exercise from an external caller and a second process or checkout. Validate IDs and paths. Reject duplicate creation. Reuse the existing TypeScript workspace and conventions where useful.
- [x] Check the item schema and current state for validity before changing existing work. Validate the proposed record and destination invariants and enforce transition eligibility and authority. Show a review required before completion, in-state edits without self-loops, a reopen, and a failed mutation leaving its target unchanged. Permit ordinary valid data edits without a mutation policy table. Verify sequential calls see prior successful writes and cannot roll them back. A refused mutation must be visible to callers and stop an uncaught script.
- [x] Test an accepted definition change removing an occupied state or invalidating a field. Preserve the original data for inspection, explain the invalid state, refuse writes and recover after manual correction. Use Git to recover the earlier judgment and its subject. Show independent branches can claim work while a second claim on the same branch fails against current state.
- [x] Document the public contract, storage and limits. Run the workspace typecheck, focused tests and atelier check. Verify unconverted v3 records are untouched.

## Scope

Own the core, public types, persistence and tests. Keep it independent
of eval loading and CLI flags, which belong to atelier-8kyf. No operations,
action registry, before/after hooks, field-level permissions, generic
write guards, multi-write transactions, new concurrency protocol or AST
source recovery. No dependency on ts/trials. Leave existing v3 commands,
Agent Factory and AGENTS.md intact. Use disposable repositories.
No host changes, migration or heavy local builds. Stop at atelier submit
and return the reviewer task to the lead. Do not delegate or merge.

## Report

Added `@atelier/workflows` under `ts/packages/workflows/` as a self-contained, opt-in public TypeScript API for defining typed per-item-type workflows, inspecting graphs and item eligibility without writes, and persisting durable Git-friendly YAML + Markdown records.

### Summary of changes

- **Package and lockfile**: added `ts/packages/workflows/package.json` (`@atelier/workflows`, reusing workspace `@atelier/core` helpers `identity`, `normalizeMarkdown`, and `randomSuffix`, plus already-locked `effect@4.2.1` and `yaml@2.9.1`) and updated `ts/bun.lock`. Existing `ts/packages/workflow`, v3 commands, `skills/agent-factory`, `AGENTS.md`, and `ts/trials` were left untouched.
- **Typed workflow model (`src/model.ts`, `src/predicates.ts`, `src/errors.ts`)**:
  - `defineModel({ id, description, schema, states, roles? })` and `.workflow({ initial, transitions, dependencies? })` produce ordinary plain `Workflow` objects with nominally-owned first-class `State` and optional `Role` values, optional state schema refinements (checked at compile time and runtime not to add, drop, or alter base fields), optional continuing state invariants, unique directed transitions without self-loops, and optional authority (`by` Role or predicate).
  - `extendWorkflow` derives new workflows without mutating the base while preserving nominal ownership.
  - `defineRule` and `describePredicate` capture runtime function text (`Function.prototype.toString.call`) and explicit `boundArgs`, marking native, bound, or proxied callables honestly as `unavailable`.
  - No operations layer, action registry, hooks, field-level permissions, or mutation policy table.
- **Read-only inspection (`src/inspect.ts`)**:
  - `inspectWorkflow` and `inspectProject` expose schema fields, refined state schemas, invariants, roles, transitions, reachability, terminal states, and reopen cycles without running predicates or writing.
  - `store.inspect` / `store.inspectAll` evaluate item eligibility and live tracked evidence (`actor`, `expectedRole`, `itemFields`, `workGets`, `workListMatches`, `boundArgs`, `dependencies`) without writing, and return preserved raw data and diagnostic `problems` for invalid or malformed items.
- **Durable opt-in storage and project store (`src/storage.ts`, `src/store.ts`)**:
  - Persists items under `.atelier/work/<id>/item.yaml` (`schema: atelier.work`, `schema_version: 1`, strict `uniqueKeys: true` YAML with `data` and append-only `history`) plus optional `body.md` Markdown prose and untouched companion files.
  - Validates item IDs, paths, and symlink escapes; allocates stable `<type>-<4 base-36 chars>` IDs when omitted; rejects duplicate creation atomically; defaults current actor to `@atelier/core`'s `identity(env)`.
  - Validates the existing record's YAML, workflow, current state, schema, refined state schema, and invariants before any write. Permits ordinary valid in-state `update` edits without self-loops or a mutation policy table. Enforces transition edges, authority, `requires`, proposed schemas, and destination invariants on `transition`.
  - Writes atomically per call with no rollback across sequential calls; throws structured `WorkflowRefusalError` on refusal so uncaught scripts stop immediately while leaving the target file unchanged.
- **Documentation**: added `ts/packages/workflows/README.md` covering the public contract, `.atelier/work` storage schema, ID/path validation, definition-change manual recovery, Git recovery, and explicit limits, and linked it from `ts/README.md`.

### Round-1 review fixes (takeover)

Took over `atelier-dz9w` from the prior implementation thread to address all seven round-1 review findings (`1-e4v5`, preserving review commit `9057ad2bc`), after the lead independently reproduced finding 2.

- **1-e4v5.1 (codec & YAML round-trip boundary)**: Public `create`, `update`, and `transition` now validate decoded inputs via `Schema.toType`, encode through the workflow codec (`Schema.encodeUnknownResult`), reject values YAML cannot persist losslessly (raw `Date`, `undefined` keys/array holes, `BigInt`, `Map`/`Set`/non-plain objects, symbols, functions, cycles), round-trip through strict YAML serialization/parsing, and confirm re-decoding matches before modifying any file. Removed lossy `normalizeForYaml` coercions in `src/storage.ts`.
- **1-e4v5.2 (single-item prose + YAML write boundary)**: `writeRecordOnDisk` stages all temp files before publishing either target file, publishes `body.md` (rename or unlink) before renaming `item.yaml`, and best-effort restores `body.md` (or removes newly created `body.md`) if renaming `item.yaml` throws — keeping prior `item.yaml`, history, and `body.md` intact on normal I/O errors without rolling back earlier calls. Documented realistic limits of per-file renames in `ts/packages/workflows/README.md`.
- **1-e4v5.3 (ancestor symlink checks on open, read, and write)**: Added `assertWorkDirSafe` to walk and `lstat`/`realpath`-check every existing ancestor from `root` down to a relative (or in-root) `workDir`, even when `workDir` does not exist yet, and enforced it on store open, reads, writes, and path resolution.
- **1-e4v5.4 (own-key workflow and state lookups)**: Added `getOwn` (`Object.hasOwn`) and `setOwn` (`Object.defineProperty`) across workflow, state, role, and evidence lookups so inherited `Object.prototype` keys (`constructor`, `toString`, etc.) never masquerade as defined states or workflows.
- **1-e4v5.5 (extended state policy with original base references)**: `create` and `transition` now accept original base `State` references by `OWNER_TOKEN` + own declared state ID and always validate/execute against the registered extension's current state policy, while still rejecting foreign states with different ownership tokens.
- **1-e4v5.6 (consistent bounded related-item validity)**: Replaced single-pass invariant filtering in `loadSnapshot` with monotone shrinking fixed-point pruning (at most `N + 1` deterministic passes, never re-adding excluded items so cycles and non-monotonic predicates always terminate), ensuring `view()`, `inspect()`, `list()`, and mutation checks share identical related-item validity.
- **1-e4v5.7 (named Effect schema inspection)**: `extractSchemaFields` and `extractSchemaDescription` now resolve `#/$defs/` and `#/definitions/` `$ref` entries (with own-key lookup and cycle guards) for named base, refined state, and nested field schemas.

### Round-2 review fixes (takeover)

Took over `atelier-dz9w` from the prior implementation thread as delegated by the mission lead to address the three open round-2 findings (`2-n3mt.1`, `2-n3mt.6`, and `2-n3mt.8`, preserving local review commit `6e3326a29`) and record the lead's round-trip and snapshot-validity delivery contract in `.atelier/missions/atelier-ghx8/architecture.md`.

- **Architecture decision (`.atelier/missions/atelier-ghx8/architecture.md`)**: Documented once in the delivery section that for deterministic predicates in a fixed context, successful creation or mutation must reopen as the same readable typed target, persisting only data that survives the codec, YAML, and public snapshot round trip while refusing unsupported decoded containers or class instances with a useful diagnostic, and validating the proposed snapshot with the same bounded rules as a fresh read while remaining a single-item write.
- **2-n3mt.1 & 2-n3mt.8 (explicit decoded-value & public snapshot round-trip boundary)**: Added `validateDecodedValue` in `src/model.ts` enforcing a small explicit decoded-shape boundary (plain scalars, plain valid `Date` instances via string/number codecs like `DateFromString`, dense plain arrays, and plain `Object.prototype` objects with own enumerable string-keyed data properties). Refused unsupported decoded containers (`Map`, `Set`, `WeakMap`, `WeakSet`), class instances (including Effect `Schema.Class`), null-prototype objects, symbols/functions/bigints, accessors/non-enumerables, sparse arrays, invalid `Date`, and cycles with actionable diagnostics on **both** stored reads (`validateDataForState`, before `toWorkItem`/`freezeClone`) and candidate writes (`prepareDataForState` and patch checks before object spread in `src/store.ts`). Hardened `deepEqual` so distinct non-plain objects never compare equal, tightened `validateYamlValue` in `src/storage.ts`, and verified the frozen public snapshot round-trip in `prepareDataForState` while preserving ordinary plain values, `DateFromString`, and `NumberFromString`.
- **2-n3mt.6 (shared bounded load & candidate snapshot validity)**: Extracted shared `evaluateSnapshotInvariants` and `loadSchemaLayer` / `evaluateCandidateInSnapshot` in `src/store.ts`. Before publishing `create`, `update`, or `transition`, the proposed target is inserted/replaced into the full set of schema-valid items on disk (including previously pruned peers) in identical ID order and evaluated under the same bounded monotone fixed-point pruning and actor as a fresh read, refusing the write without modifying files or history if the target fails to survive.
- **Documentation (`ts/packages/workflows/README.md`)**: Updated the public contract and Limits sections to specify the explicit decoded-value/YAML codec boundary and single-target snapshot validation limits.

### Verification

- `cd ts && bun run typecheck`: passed (0 errors, including 12 compile-time `@ts-expect-error` checks in `packages/workflows/test/types.test.ts`).
- `cd ts && bun test packages/workflows/`: 34 pass, 0 fail (470 assertions), including 6 new round-2 regression tests in `packages/workflows/test/review-regressions.test.ts` covering lossy/lossless `Map`/`Set` codecs, Effect `Schema.Class` and custom prototypes on candidate writes and stored reads, positive ordinary plain/`DateFromString`/`NumberFromString` cases, mutually dependent pairs across `create`/`update`/`transition`, and recovery of previously pruned peers.
- `cd ts && bun test packages/workflows/ packages/cli/test/dogfood.test.ts packages/workflow/`: 104 pass, 0 fail (1088 assertions).
- Disposable external caller verification outside the repository exercising lossy `Map` codec refusal, `Schema.Class` refusal, mutually dependent pair update refusal, and `DateFromString`/`NumberFromString` fresh-read round-trip: exited 0 (`EXTERNAL_CHECK_OK`).
- `atelier check`: passed (`Every record is valid: 390 items, 24 missions and config.toml.`).
- `git diff --check`: clean.

### Responses

- 1-e4v5.1: fixed in aef4f1efcb1dea5e8a9a170a3e8909c23b00cfd2
- 1-e4v5.2: fixed in aef4f1efcb1dea5e8a9a170a3e8909c23b00cfd2
- 1-e4v5.3: fixed in aef4f1efcb1dea5e8a9a170a3e8909c23b00cfd2
- 1-e4v5.4: fixed in aef4f1efcb1dea5e8a9a170a3e8909c23b00cfd2
- 1-e4v5.5: fixed in aef4f1efcb1dea5e8a9a170a3e8909c23b00cfd2
- 1-e4v5.6: fixed in aef4f1efcb1dea5e8a9a170a3e8909c23b00cfd2
- 1-e4v5.7: fixed in aef4f1efcb1dea5e8a9a170a3e8909c23b00cfd2
- 2-n3mt.1: fixed in f6dd8c48ccb9a26db7c749aaf4aa6e2bafcc1583
- 2-n3mt.6: fixed in f6dd8c48ccb9a26db7c749aaf4aa6e2bafcc1583
- 2-n3mt.8: fixed in f6dd8c48ccb9a26db7c749aaf4aa6e2bafcc1583
