---
schema: atelier.item
schema_version: 3
id: atelier-ygil
title: Try Drydock and four other professions through working atelier.ts examples
status: in_review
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

- **Domain-agnostic SDK & routing additions (zero industry-specific features in core; `engines/fixed.ts` untouched for clean coordination with `atelier-19s9`, which owns accepted blob IDs)**:
  - `ts/trials/public/workflow.ts` (`@atelier/workflow`): optional `ChangeContext.readFile` (candidate/evaluated revision) and `ChangeContext.readAcceptedBaseFile` (current accepted base text, rechecked on execution and pinned on `--at` historical inspection), `WorkflowDefinition.kinds`, and generic `decision(...)` builder on top of `workflow(...)` (revision-bound decisions, `fresh` | `stale` | `unknown` freshness, `subjectSource`, optional app link, durable decision sidecars).
  - `ts/trials/public/github.ts` (`@atelier/github`): generic `requireCheck(name, { paths })` merge rule, registered in `ts/trials/runtime/loader.ts` and `ts/trials/runner/typecheck.ts`.
  - `ts/trials/public/engineering.ts`: optional `kind` and `kinds` on `EngineeringOptions`.
  - `ts/trials/engines/programmable.ts`, `ts/trials/engines/types.ts`, and `ts/trials/cli/main.ts`: strict multi-workflow kind routing (`WorkflowRoutingError`), structured `errorKind` distinguishing `routing-error` from `missing-capability` and `policy-refusal`, and explicit `readSources` reporting while preserving all `atelier-8gf9` reporting/preview/honest-code-execution behavior merged from `origin/master`.
- **Consuming examples (20 external fixtures, pure ESNext TypeScript against public `@atelier/*` imports only)**:
  - `ts/trials/ygil/examples/atelier-self/{helpers,atelier,atelier-fixed,atelier-replace,atelier-all-siblings}.ts`
  - `ts/trials/ygil/examples/drydock/{drydock,atelier-linked,atelier-ship-stages,atelier-ship-strict,atelier-fixed}.ts`
  - `ts/trials/ygil/examples/journal/{journal,atelier,atelier-strict,atelier-fixed}.ts`
  - `ts/trials/ygil/examples/construction/{site,atelier,atelier-strict,atelier-fixed}.ts`
  - `ts/trials/ygil/examples/localization/{catalog,atelier,atelier-strict,atelier-fixed}.ts`
  - `ts/trials/ygil/examples/film/{screening,atelier,atelier-strict,atelier-fixed}.ts`
- **Simulated Kiln/ADE store & Unified Trial Inbox**:
  - `ts/trials/ygil/kiln-ade.ts`: pure-TS ADE URL codec mirroring Kiln's `packages/ade/src/ade-url.ts`, disposable `sim-checker` digest builder reproducing Kiln's untracked TSK-79 maker-kit gap and audited `tracksMakerKit: true` revision contract, and simulated out-of-Git `DisposableAdeStore` (`ade-store.json`) with sanitized fixtures only.
  - `ts/trials/ygil/inbox.ts`: local HTTP Trial Inbox coordinator combining real Atelier `Desk` (`ts/packages/desk/src/server.ts`) on a disposable v3 copy and real compiled `atelier-trial` CLI on a disposable Drydock copy, cleanly separated from the simulated Kiln ADE store/router (`GET /ade/open`, `POST /api/ade/pin`, `ade-store.json`); includes cross-branch stale-revision race refusals preserving unsaved drafts and moved pins, direct vs relayed channel recording, `atelier-kmb9` local identity probe, and independent Git-only plan authorization recovery via `@atelier/core`'s `checkGoAhead` (`recoverPlanAuthorizationFromClone`).
- **Single-command runner (clean-checkout usable), tests, and illustrated lead comparison**:
  - `ts/trials/ygil/run.ts` (`(cd ts && bun install --frozen-lockfile) && bun ts/trials/ygil/run.ts [--json]`)
  - `ts/trials/ygil/ygil.test.ts` (`cd ts && bun install --frozen-lockfile && bun test trials/ygil/ygil.test.ts`)
  - `ts/trials/ygil/comparison.md`

### Round 2 Fixes (`1-9er6.1`–`1-9er6.4`) & Integration with `origin/master`

- **1-9er6.1 (cross-branch linked-asset freshness)**: Added `ChangeContext.readAcceptedBaseFile` in `workflow.ts` and wired it in `cli/main.ts` (`actions` and `act`, with `--at` pinning historical inspection and explicit `readSources` / `subjectSource` reporting). Drydock `design-question` (`ship(..., { source: "accepted-base" })`) and Localization (`translation(..., { source: "accepted-base" })`) read linked assets from the accepted base while candidate ship certification (`candidateShip`) reads `readFile`. Removed branch-deletion workarounds in Localization and added cross-branch Drydock/Localization scenarios and regressions proving discovery and execution both report stale decisions without merging or deleting decision branches.
- **1-9er6.2 (audited maker-kit invalidation)**: When `tracksMakerKit === true`, `buildSimCheckerResult` and `ship(...)` include `makerKitDigest` in the ship revision digest, and `assessShipFreshness` validates the check's stored `makerKitDigest` against live bytes (`stale` by `kiln:sim-checker`). Added `simCheckerFreshRule` to `atelier-ship-strict.ts` and extended the strict scenario beyond the first audit repair (maker kit V2 -> V3 edit refuses old check and decision; rerun changes audited digest so old decision stays stale until re-decided; untracked TSK-79 remains `unknown`).
- **1-9er6.3 (unique positive film take numbers)**: Added `take-number-unique` guard in `examples/film/screening.ts` requiring positive, unused integer take numbers and allocating omitted numbers from `max(existing) + 1` to avoid collisions after out-of-order explicit submissions. Added duplicate/non-positive/mixed-numbering regressions asserting selected metadata matches preserved `takes/take-NNN.yaml` sidecars.
- **1-9er6.4 (independent Git-only plan recovery)**: Added exported `recoverPlanAuthorizationFromClone` in `inbox.ts` using `@atelier/core`'s `checkGoAhead` directly against the fresh clone's `mission.md` and Git history (zero inbox/Desk client state), comparing `authorizedCommit` against the submitted target only as an assertion, plus negative recovery checks for missing, malformed, and stale/non-covering authorizations.
- **Merged `origin/master` (`8a4f898ed`, `atelier-8gf9` + `02be02d2a`)**: Preserved all `atelier-8gf9` refusal verification, preview-deletion, and honest project-code execution reporting in `cli/main.ts`, `loader.ts`, and `typecheck.ts`, and moved round-1 regression tests in `ygil.test.ts` onto compiled CLI subprocesses so `Bun.plugin` never shadows workspace `@atelier/workflow` during combined `bun test` runs.

### Verification

- `(cd ts && bun install --frozen-lockfile) && bun ts/trials/ygil/run.ts`: exited 0; 20/20 external `tsc --noEmit` fixture checks passed; all 6 projects and Attention trial passed.
- `bun ts/trials/u3i8/run.ts`: exited 0 (all `atelier-8gf9` paired-trial checks preserved).
- `cd ts && bun run typecheck`: exited 0.
- `cd ts && bun test trials/ygil/ygil.test.ts trials/u3i8/u3i8.test.ts packages/workflow/test/workflow.test.ts packages/cli/test/dogfood.test.ts`: 87 pass, 0 fail (1260 assertions) in a single combined run.
- `atelier check`: exited 0 (all 380 items, 24 missions, and `config.toml` valid).

### Simulated Integrations & Duplicate Policy

Cataloged explicitly in `ts/trials/ygil/comparison.md`:
- **Real clients on disposable copies**: real Atelier `Desk` (`ts/packages/desk/src/server.ts`), real standalone compiled `atelier-trial` CLI binary, and local HTTP Trial Inbox coordinator (`/api/inbox`, `/api/draft`, `/api/respond`).
- **Simulated ADE (not real Kiln ADE app/viewport/SQLite)**: `GET /ade/open`, `POST /api/ade/pin`, and `DisposableAdeStore` (`ade-store.json` outside Git) mirroring only Kiln's `ade-url.ts` schema.
- **Other simulated integrations**: local bare remotes + `FakeGitHub`; YAML fixture check statuses (`checks.ts`, `suite`); sanitized Lance/maker-kit/sim-checker fixtures; external `studio://` film media URIs; unauthenticated local actor/loopback headers (`atelier-kmb9`).
- **Duplicate policy**: Atelier itself needed zero duplicate policy in either design; all five other domains (Drydock `design-question`/`ship`, Journal `editor`/`consult`/`report`, Construction `reply`/`reopen`, Localization per-locale `fingerprint(source, text)`, Film earlier-take `select`) hit `missing-capability` on `@atelier/fixed` and forced duplicate state machines or external engines outside fixed.

### Responses

- 1-9er6.1: fixed in 64db15931b8fb8cd3e583fe7a7d0f90f207a319e
- 1-9er6.2: fixed in 64db15931b8fb8cd3e583fe7a7d0f90f207a319e
- 1-9er6.3: fixed in 64db15931b8fb8cd3e583fe7a7d0f90f207a319e
- 1-9er6.4: fixed in 64db15931b8fb8cd3e583fe7a7d0f90f207a319e
