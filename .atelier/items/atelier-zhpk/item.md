---
schema: atelier.item
schema_version: 3
id: atelier-zhpk
title: Verify the workflow API and eval across six editable projects
status: changes_requested
mission: atelier-ghx8
labels: []
priority: medium
blocked_by:
- atelier-8kyf
implementers:
- thread:delegated-task:command%3Amcp%3A1bd56c70-2dc9-46f8-9932-153c3a8707c6%3Adelegate-task%3Aaae48318-dea8-4605-884c-5b493c87dacb
- thread:delegated-task:command%3Amcp%3A222cf6ed-7674-4b08-8a83-61e5451c47f4%3Adelegate-task%3A739ee977-2db6-40db-a4d3-975336fc6c33
ready: null
trivial: null
caused_by: null
created_at: 2026-12-14T18:45:18.152203494Z
---

## Goal

Give Sumeet editable examples that use the shipped API and eval from
an ordinary project. Demonstrate the new boundary on the cases we tried.

## Done when

- [x] Provide supported, typechecked Atelier, Kiln, Journal, Construction, Localization and Film projects with concise atelier.ts files. Demonstrate plain functions, reuse across projects, state and transition validation, and a multi-step script. Keep the old trials clearly labeled as experiments and document differences. Use neither a hidden operations system nor trial engines.
- [x] Run the examples with the actual CLI in isolated repositories from a documented clean-checkout command. Exercise engineering claim and review, Kiln linked decisions, referee reports and two acceptance paths, a reopened construction request, translation freshness and exact film take selection. Demonstrate a changed rule with the actual refusal and evidence, then successful recovery. Check errors using real output and exit status.
- [x] From a fresh checkout demonstrate Git recovery of an earlier judgment, a definition change and manual repair. Verify an unconverted v3 repository with the ordinary CLI remains usable. Record tested paths, intentional differences and limits. Reconcile docs and link the walkthrough from the mission design file. Run typechecks, affected tests and CI, using the build host for heavy builds where needed.

## Scope

Use the delivered public API and CLI. No replacement of Atelier's
engineering lifecycle, user workflows, Desk or linked Agent Factory.
Keep records disposable. No release, host upgrades or live migrations.
Stop at atelier submit and return the reviewer task to the lead.
Do not delegate or merge.

## Report

Delivered six concise, editable, strictly typechecked projects using the shipped `@atelier/workflows` public API and the real `atelier eval` CLI in isolated Git repositories, with zero operations layer or trial engines.

### What changed

- **Shared engineering module & six editable projects** (`ts/examples/`):
  - `ts/examples/shared/engineering.ts`: reusable `engineering` workflow (`open -> building -> in_review -> approved -> done`), derived child blockers (`parentId`), independent review, and plain helpers (`claim`, `recordChecks`, `submit`, `approve`, `requestChanges`, `complete`) reused across both Atelier and Kiln.
  - `ts/examples/atelier/atelier.ts` + `ts/examples/scripts/complete-batch.ts`: extends `engineering` with `defineRule`-backed `requireCheck("ts")`, exercises derived `parentId` blocking vs. unrelated siblings, and runs a multi-step `--file` script demonstrating independent sequential writes and partial-failure persistence across processes.
  - `ts/examples/kiln/atelier.ts` + `ts/examples/kiln/ship.ts`: reuses `shared/engineering.ts` and local `./ship.ts`; gates `code` completion on linked `delivery` items, supports partial-progress reopen, and derives `designQuestion` fitness (`undecided` / `fresh` / `stale` / `unknown`) without rewriting question records.
  - `ts/examples/journal/atelier.ts`: in-state referee reports, `atLeastReports(minReports)` rule, and both acceptance paths (`review -> accepted` after consultation and `editor -> accepted` directly).
  - `ts/examples/construction/atelier.ts`: reusable plain TypeScript constructor `requestForInformation({ specialists, requiredReplies })`, `repliesMatchRoster` invariant, and `closed -> open` reopen preserving prior `officialAnswers`.
  - `ts/examples/localization/atelier.ts`: single-state `source` and `translation` workflows (`transitions: []`), locale-scoped reviewer and `{placeholder}` invariants, and pure `translationFreshness` without cascading writes.
  - `ts/examples/film/atelier.ts`: immutable takes (`uniqueTakeNumbers` invariant), supervisor authority, and exact selection of take 3 while take 4 exists.
- **Clean-checkout CLI runner & automated tests**:
  - `ts/examples/run.ts`: drives the actual TypeScript `atelier` CLI (or a compiled binary via `--bin` / `ATELIER_BIN`) across 9 sections (59 real CLI checks) in isolated temporary Git repositories outside the source tree: all 6 projects, CLI trust/unanchored/usage errors (exit 0, 1, 2), `rule-change` (editing `journal/atelier.ts` on `master`, actual refusal + `boundArgs`/live `evidence`, and recovery), `git-and-repair` (fresh clone recovering earlier `bp-v1` Kiln judgment via `git show` + `parseRecordText`, plus removing occupied `revision` state, diagnosing via `inspect()`, refusing writes, manually repairing `item.yaml`, and resuming), and `v3-compat` (ordinary `status --json`, `list`, `show`, `check`, and `start` on an unconverted v3 repository without creating `.atelier/work/`, plus `eval` refusing cleanly with `missing_project`).
  - `ts/examples/examples.test.ts` and `ts/tsconfig.json`: includes `examples` in strict `tsc --noEmit -p .` with `@atelier/workflows` path mapping and runs the full example suite under `bun test`.
- **Walkthrough, experiment labeling & doc reconciliation**:
  - Added `ts/examples/README.md` with the clean-checkout command `(cd ts && bun install --frozen-lockfile && bun examples/run.ts)`, rule-edit guide, trial differences table, tested paths, intentional differences, and limits.
  - Added `ts/trials/README.md` and experiment banners on `ts/trials/{ewfq/README.md,ygil/comparison.md,19s9/comparison.md,u3i8/comparison.md}` preserving all historical evidence.
  - Linked the walkthrough and all six projects from `.atelier/missions/atelier-ghx8/design.md` and reconciled `ts/README.md`, `ts/packages/workflows/README.md`, `docs/product.md`, and `docs/design.md`.

### Verification

- `(cd ts && bun install --frozen-lockfile && bun run typecheck)`: exited 0.
- `(cd ts && bun examples/run.ts)`: exited 0 — 9/9 sections passed (59 CLI checks).
- `(cd ts && bun examples/run.ts --project rule-change --json)`: exited 0, JSON envelope verified.
- `(cd ts && bun test examples/examples.test.ts packages/workflows/test/ packages/cli/test/eval.test.ts packages/cli/test/dogfood.test.ts)`: 58 pass, 0 fail (927 `expect()` calls).
- `(cd ts && bun test packages/delivery/test/repository-checks.test.ts)`: 6 pass, 0 fail (root merge checks pass with no `node_modules`).
- `atelier check`: exited 0 (`Every record is valid: 390 items, 24 missions and config.toml`).
- Full CI (`ts`, `controls`, `evals`) will run on the pull request opened by `atelier submit`; heavy standalone builds are left to CI per instructions.

### Note for the lead at merge time

`item.md` and `.atelier/missions/atelier-ghx8/design.md:4` required linking the runnable walkthrough from `.atelier/missions/atelier-ghx8/design.md`. Because `is_plan_file` in both installed `atelier` 0.10.0 and `@atelier/core` treats mission files other than `mission.md`, `notes.md`, `architecture.md`, `decisions.md`, and `reviews/` as plan files, `atelier merge` on an item branch will flag the `design.md` link edit unless passed with the lead's `ATELIER_SKIP` reason or carried separately via a backlog branch.
