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

### Verification

- `cd ts && bun install --frozen-lockfile && bun run typecheck`: passed (including 12 compile-time `@ts-expect-error` negative checks in `packages/workflows/test/types.test.ts` covering raw strings, cross-workflow states/roles, invalid state refinements, invalid patches, and unknown workflows).
- `cd ts && bun test packages/workflows/ packages/workflow/`: 76 pass, 0 fail (681 assertions), including:
  - `packages/workflows/test/types.test.ts`: inference, negative type tests, and runtime ownership checks.
  - `packages/workflows/test/workflow.test.ts`: static/live inspection, `defineRule` bound arguments, unavailable native/bound/proxied predicates, review required before completion, ordinary in-state edits without self-loops, reopen, refusal leaving files unchanged, sequential non-rollback, ID/path/symlink/duplicate validation, default env actor, and `extendWorkflow`.
  - `packages/workflows/test/git-and-external.test.ts`: external caller script outside the repo stopping non-zero on uncaught refusal with a second process reading persisted YAML/prose/history; definition changes removing an occupied state or invalidating a field/invariant with preserved raw data, refusal of writes, and recovery after manual edit; malformed YAML/duplicate keys/ID mismatch; Git recovery of an earlier judgment and its cited subject commit from a fresh clone; independent Git branches claiming work while a second claim on the same branch fails against current state; coexistence leaving unconverted v3 records untouched and valid under `@atelier/core` `openRepository`.
- `atelier check`: passed (`Every record is valid: 390 items, 24 missions and config.toml.`).
- `git diff --check`: clean.
