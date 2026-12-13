---
schema: atelier.item
schema_version: 3
id: atelier-ygil
title: Try Drydock and four other professions through working atelier.ts examples
status: changes_requested
mission: atelier-ghx8
labels: []
priority: medium
blocked_by:
- atelier-u3i8
implementers:
- thread:delegated-task:command%3Amcp%3Aa9791ff6-f066-4de4-9b0f-6f8d44f4e86c%3Adelegate-task%3A34f75a3a-7973-42e9-8332-acc9d8aec0e6
- thread:delegated-task:command%3Amcp%3A67e0e7c4-5631-496d-b37a-5cbe498b6d28%3Adelegate-task%3A5ea35138-a688-43b6-818b-c15993845573
ready: null
trivial: null
caused_by: null
created_at: 2026-12-13T07:03:28.139258740Z
---

## Goal

Find where a team needs its own process by putting real choices in front of a project author. Make the six examples in design.md runnable together.

## Done when

- [x] One documented command typechecks the examples and exercises each scenario. Show inputs, project helpers, results, a changed rule and at least one refused or stale action per project.
- [x] Compare fixed and programmable implementations. For Drydock try a linked asset and a project-defined ship. Reproduce the grouped delivery without closing unrelated tasks. Distinguish a routing error from a missing capability.
- [x] Run the attention trial in architecture.md. Demonstrate what an agent recovers without ADE and where authority, evidence or update conflicts remain uncertain.
- [x] Give the lead an illustrated comparison using real outputs. Mark every simulated integration and every case that needed duplicate policy.

## Scope

Own example code, a trial inbox and a disposable Kiln integration. Keep media and live state in the owning application. Published industry practice motivates test cases only. Avoid industry-specific features in core.

## Report

Made all six `design.md` projects runnable together across both the programmable (`@atelier/workflow`) and fixed (`@atelier/fixed`) designs, built the disposable Kiln/ADE integration and unified Trial Inbox (`architecture.md`), and published an illustrated comparison for the lead using real command outputs.

### Published Artifacts

- **Domain-agnostic SDK & routing additions (zero industry-specific features in core; `engines/fixed.ts` untouched for clean coordination with `atelier-19s9`)**:
  - `ts/trials/public/workflow.ts` (`@atelier/workflow`): optional `ChangeContext.readFile`, `WorkflowDefinition.kinds`, and generic `decision(...)` builder on top of `workflow(...)` (revision-bound decisions, `fresh` | `stale` | `unknown` freshness, optional app link, durable decision sidecars).
  - `ts/trials/public/github.ts` (`@atelier/github`): generic `requireCheck(name, { paths })` merge rule, registered in `ts/trials/runtime/loader.ts` and `ts/trials/runner/typecheck.ts`.
  - `ts/trials/public/engineering.ts`: optional `kind` and `kinds` on `EngineeringOptions`.
  - `ts/trials/engines/programmable.ts`, `ts/trials/engines/types.ts`, and `ts/trials/cli/main.ts`: strict multi-workflow kind routing (`WorkflowRoutingError`) and structured `errorKind` distinguishing `routing-error` from `missing-capability` and `policy-refusal`.
- **Consuming examples (20 external fixtures, pure ESNext TypeScript against public `@atelier/*` imports only)**:
  - `ts/trials/ygil/examples/atelier-self/{helpers,atelier,atelier-fixed,atelier-replace,atelier-all-siblings}.ts`
  - `ts/trials/ygil/examples/drydock/{drydock,atelier-linked,atelier-ship-stages,atelier-ship-strict,atelier-fixed}.ts`
  - `ts/trials/ygil/examples/journal/{journal,atelier,atelier-strict,atelier-fixed}.ts`
  - `ts/trials/ygil/examples/construction/{site,atelier,atelier-strict,atelier-fixed}.ts`
  - `ts/trials/ygil/examples/localization/{catalog,atelier,atelier-strict,atelier-fixed}.ts`
  - `ts/trials/ygil/examples/film/{screening,atelier,atelier-strict,atelier-fixed}.ts`
- **Disposable Kiln/ADE integration & Unified Trial Inbox**:
  - `ts/trials/ygil/kiln-ade.ts`: pure-TS ADE URL codec mirroring Kiln's `packages/ade/src/ade-url.ts`, disposable `sim-checker` digest builder reproducing Kiln's TSK-79 maker-kit gap, and out-of-Git `DisposableAdeStore` (`ade-store.json`) with sanitized fixtures only.
  - `ts/trials/ygil/inbox.ts`: local HTTP Trial Inbox combining real Atelier `Desk` (`ts/packages/desk/src/server.ts`) on a disposable v3 copy, real compiled `atelier-trial` CLI on a disposable Drydock copy, disposable Kiln ADE store, stale-revision race refusals preserving unsaved drafts and moved pins, direct vs relayed channel recording, `atelier-kmb9` local identity probe, and fresh-clone Git-only agent recovery without ADE.
- **Single-command runner, tests, and illustrated lead comparison**:
  - `ts/trials/ygil/run.ts` (`bun ts/trials/ygil/run.ts [--json]`)
  - `ts/trials/ygil/ygil.test.ts`
  - `ts/trials/ygil/comparison.md`

### Verification

- `bun ts/trials/ygil/run.ts`: exited 0; compiled standalone `atelier-trial` outside the source tree; passed 20/20 external `tsc --noEmit` fixture checks against public imports only; passed all 6 projects (showing inputs, helpers, changed rules, refused/stale actions, programmable vs fixed, Drydock linked asset vs project-defined ship, reviewed grouped delivery with `tsk-77`/`tsk-79` untouched, and `routing-error` vs `missing-capability`) and the Attention trial (real Desk + compiled CLI + disposable Kiln ADE + Git-only recovery).
- `cd ts && bun run typecheck`: exited 0.
- `cd ts && bun test trials/ygil/ygil.test.ts trials/u3i8/u3i8.test.ts`: 16 pass, 0 fail (330 assertions), including 3 negative external typechecks, ADE URL round-trip tests, and full scenario/attention invariants.
- `atelier check` and `cd ts && bun test packages/workflow/test/workflow.test.ts packages/cli/test/dogfood.test.ts`: 60 pass, 0 fail (394 assertions); live v3 records and production CLI are untouched and valid.

### Simulated Integrations & Duplicate Policy

Cataloged explicitly in `ts/trials/ygil/comparison.md`:
- **Simulated**: local bare remotes + `FakeGitHub` for GitHub PRs/branch protection; YAML fixture check statuses (`checks.ts`, `suite`); `DisposableAdeStore` (`ade-store.json`) + `GET /ade/open` standing in for Kiln ADE's 3D viewport/SQLite store; sanitized Lance/maker-kit/sim-checker fixtures; external `studio://` film media URIs; unauthenticated local actor/loopback headers (`atelier-kmb9`).
- **Duplicate policy**: Atelier itself needed zero duplicate policy in either design; all five other domains (Drydock `design-question`/`ship`, Journal `editor`/`consult`/`report`, Construction `reply`/`reopen`, Localization per-locale `fingerprint(source, text)`, Film earlier-take `select`) hit `missing-capability` on `@atelier/fixed` and forced duplicate state machines or external engines outside fixed.
