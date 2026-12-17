---
schema: atelier.item
schema_version: 3
id: atelier-tsga
title: Export reusable opt-in program workflow from @atelier/workflows
status: approved
mission: null
labels: []
priority: medium
blocked_by: []
implementers:
- thread:delegated-task:command%3Amcp%3Ace484afe-886f-41e8-8843-5c8fb594b231%3Adelegate-task%3A0602a34f-e12c-4b45-a265-c89dc1898b5c
- dd41cf15-b0b5-4c6b-ac41-7fd34b82b182
ready: null
trivial: null
caused_by: null
created_at: 2026-12-17T01:15:58.247Z
---

## Goal

Provide a reusable, generic, opt-in `program` workflow (plus lightweight linked question, experiment, and decision workflows and plain helpers) exported from `@atelier/workflows` so consumers can track multi-session, cross-repo exploratory programs in `atelier.ts` via `atelier eval` without authorizing work or changing v3 mission behavior.

## Ready for review

- [x] `@atelier/workflows` exports the `program` workflow (type id `program`, states `active` initial, `paused` resumable, `concluded` terminal requiring `outcome`) with typed `title`, `direction`, `currentFocus`, lifecycle `rationale`, `outcome`, optional cross-repo `missions` (`repo` and `id`), and Markdown charter/evolving-understanding body support over the existing YAML+Markdown store.
- [x] `@atelier/workflows` exports lightweight linked `programQuestion`, `programExperiment`, and `programDecision` workflows (with evidence/outcomes and program-link invariants), a `programWorkflows` bundle, and plain TypeScript helpers without introducing any new engine.
- [x] A concise consumer example (`ts/examples/program/atelier.ts`) and documentation demonstrate creating, pausing, resuming, and concluding a program via `atelier eval`.
- [x] Focused unit, type, persistence, invalid-transition, and real `atelier eval` CLI tests pass alongside `bun run typecheck`, with v3 mission behavior and host installs unchanged.

## Scope

In scope: `ts/packages/workflows/` (`src/program.ts`, `src/index.ts`, `README.md`, `test/program.test.ts`), `ts/examples/program/` (concise consumer example and README), and `ts/packages/cli/test/eval-program.test.ts`.
Out of scope: any change to Atelier v3 mission/item behavior, host binary installs, new workflow engines, or private project context. Leave untracked `target/` untouched.

## Report

Implemented and tested a reusable, generic, opt-in `program` workflow and lightweight linked inquiry workflows exported from `@atelier/workflows` for consumers in `atelier.ts` via `atelier eval`, with no new engine and no changes to v3 mission behavior or host installs.

### What changed

- **Reusable `program` and linked workflows (`ts/packages/workflows/src/program.ts`, re-exported via `ts/packages/workflows/src/index.ts`)**:
  - `program` (type id `"program"`): `active` (initial), `paused` (resumes to `active`, or concludes to `concluded`), and `concluded` (terminal, `complete: true`, refined state schema requiring non-blank `outcome`).
  - Typed `ProgramData` (`title`, `direction`, `currentFocus`, lifecycle `rationale`, `outcome`, optional cross-repo `missions` with `{ repo, id, note? }`) plus `formatProgramBody` for Markdown charter and evolving understanding in `body.md`.
  - Linked workflows (`programQuestion` id `"question"`, `programExperiment` id `"experiment"`, `programDecision` id `"decision"`) and frozen `programWorkflows` bundle with same-program link invariants, evidence/outcome requirements, superseding support, and plain helpers (`newProgram*`, `updateProgramFocus`, `addProgramMission`, `pauseProgram`, `resumeProgram`, `concludeProgram`, `answerProgramQuestion`, `retireProgramQuestion`, `reopenProgramQuestion`, `startProgramExperiment`, `completeProgramExperiment`, `abandonProgramExperiment`, `recordProgramDecision`, `supersedeProgramDecision`, `programSnapshot`).
- **Consumer example & documentation (`ts/examples/program/atelier.ts`, `ts/examples/program/README.md`, `ts/packages/workflows/README.md`)**:
  - Concise opt-in `atelier.ts` and `atelier eval` walkthrough covering creation, linked inquiry items, pause, multi-session resume via `programSnapshot`, and conclusion.
- **Focused tests (`ts/packages/workflows/test/program.test.ts`, `ts/packages/cli/test/eval-program.test.ts`)**:
  - Static graph/schema inspection, YAML+Markdown persistence across fresh store opens, standalone `{ program }` opt-in, `extendWorkflow(program, ...)` compatibility, linked question/experiment/decision integrity and terminal states, invalid transition/outcome/link refusals, and end-to-end real `atelier eval` CLI runs confirming v3 `status` and `check` stay unaffected.

### Verification

- `(cd ts && bun run typecheck)`: exited 0 (`tsc --noEmit -p .`).
- `(cd ts && bun test packages/workflows/test/ packages/cli/test/eval-program.test.ts packages/cli/test/eval.test.ts packages/cli/test/dogfood.test.ts)`: 65 pass, 0 fail (1008 `expect()` calls across 8 files).
- `atelier check`: exited 0 (`Every record reads. Every component descriptor in the checkout validates (4 components).`).

### Responses

- 1-3seb.1: fixed in bd50587c769968a0434b54e6f8cad2152d73275e
