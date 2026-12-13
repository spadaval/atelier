---
schema: atelier.item
schema_version: 3
id: atelier-u3i8
title: Try a real Atelier review through a project workflow and a fixed lifecycle
status: approved
mission: atelier-ghx8
labels: []
priority: medium
blocked_by: []
implementers:
- thread:delegated-task:command%3Amcp%3A1b97153b-cc88-49d0-91cb-3f766a065c09%3Adelegate-task%3Ad58de7a7-d8f8-4156-9dfb-43f0949cad6a
ready: null
trivial: null
caused_by: null
created_at: 2026-12-13T07:02:45.475972310Z
---

## Goal

Let an author change a review rule and follow a real change between two agents. Build a thin slice of both designs in architecture.md against the same scenario. Write the consuming examples before extracting shared code.

## Done when

- [x] An external fixture typechecks against the public imports. A single command drives the default, latest and custom variants using real Git and the standalone CLI.
- [x] From another checkout, a reviewer discovers the allowed action, records a full assessment of a specific change and sees why an invalid action fails. Show the YAML diff and an independent read of the result.
- [x] Tests distinguish adding a rule from replacing one. A proposed edit to a local import cannot judge itself. Demonstrate normal trusted execution and honest historical inspection with no project code.
- [x] Publish the fixture runner, the preset source and a comparison of exceptions each design needed. Identify what is still simulated.

## Scope

Use disposable repositories. Keep imports, typed records and operations as small as this slice allows. Keep the production CLI and live records usable. Coordinate the runner contract with both following trials.

## Report

Built the thin paired slice comparing the programmable-workflow design (`@atelier/workflow` + `@atelier/engineering`) and the fixed-lifecycle design (`@atelier/fixed`) against the same YAML records, real multi-checkout Git repositories, and compiled standalone CLI binary (`atelier-trial`). Consuming examples were written first under `ts/trials/u3i8/examples/`.

### Published Artifacts

- **Consuming examples**: `ts/trials/u3i8/examples/rules/review-rules.ts` and `ts/trials/u3i8/examples/{programmable,fixed}-{latest,custom-add,custom-replace}.ts`.
- **Public SDK & preset sources** (zero internal runtime, Bun, or Effect dependencies):
  - `ts/trials/public/workflow.ts` (`@atelier/workflow`)
  - `ts/trials/public/engineering.ts` (`@atelier/engineering`, written strictly on `@atelier/workflow`, 404 lines)
  - `ts/trials/public/fixed.ts` (`@atelier/fixed`, 42 lines)
- **Shared runtime & distinct engines**:
  - `ts/trials/runtime/{git,records,loader}.ts` (real Git operations, typed YAML items and sidecar reviews, anchored-base policy loader with `Bun.Transpiler.scan` transitive relative import materialization and `Bun.plugin` `build.module` virtual SDK resolution inside the compiled binary)
  - `ts/trials/engines/programmable.ts` (159 lines, generic workflow engine with zero engineering stages)
  - `ts/trials/engines/fixed.ts` (411 lines, hardcoded engineering stages and operations)
  - `ts/trials/cli/main.ts` (`atelier-trial` standalone CLI)
- **Shared runner contract** (coordinated for `atelier-19s9` and `atelier-ygil`):
  - `ts/trials/runner/{contract,git-fixture,cli-harness,typecheck}.ts`
- **Single-command runner, tests, and design comparison**:
  - `ts/trials/u3i8/run.ts` (`bun ts/trials/u3i8/run.ts [--json]`)
  - `ts/trials/u3i8/u3i8.test.ts`
  - `ts/trials/u3i8/comparison.md` (side-by-side exception/boundary comparison and explicit list of simulated boundaries)

### Verification

- `bun ts/trials/u3i8/run.ts`: exited 0; compiled `atelier-trial` outside the source tree, passed 6/6 external `tsc --noEmit` fixture checks against public imports only, and passed 12/12 design/variant scenarios (`default`, `latest`, `custom-add`, `custom-replace`, `branch-helper-edit`, `untrusted-and-historical` on both `programmable` and `fixed`), printing YAML diffs and independent reads.
- `cd ts && bun run typecheck`: exited 0 (`ts/tsconfig.json` now includes `trials` while excluding `trials/**/examples`).
- `cd ts && bun test trials/u3i8/u3i8.test.ts`: 12 pass, 0 fail (200 assertions), including negative external typechecks, multi-round `changes_requested` -> re-submit -> `approved` loop across separate clones, `add` vs `replace`, branch helper self-judging prevention + read-only `--preview`, trust/revoke/unanchored/obsolete-module offline inspection, and the custom-stage (`security_approved`/`signoff`) contrast.
- `cd ts && bun install --frozen-lockfile && bun test packages/workflow/test/workflow.test.ts packages/cli/test/dogfood.test.ts`: 60 pass, 0 fail (394 assertions).
- `cd ts && bun run build && ./dist/atelier check --repo .. --at HEAD` and `atelier check`: both exited 0; production CLI (`ts/packages/*`) and live v3 records are untouched and valid.

### Still Simulated

Documented in `ts/trials/u3i8/comparison.md`: local bare Git remote instead of GitHub PRs/branch protection/CI; explicit `--actor` flags instead of forge/harness-authenticated identity; local `--no-ff` merge instead of forge merge API; CLI-only surface without Desk UI or Kiln/ADE integration; disposable trial YAML repos separate from live v3 records.

### Responses

- 1-goo8.1: fixed in 4500b15dee88c25024afcb0637f768d28404acba
- 1-goo8.2: fixed in 4500b15dee88c25024afcb0637f768d28404acba
- 1-goo8.3: fixed in 4500b15dee88c25024afcb0637f768d28404acba
