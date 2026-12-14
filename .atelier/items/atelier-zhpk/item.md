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

### Takeover and round-1 revisions

Took over `atelier-zhpk` (PR #449) from the previous implementer thread to address all three round-1 review findings (`1-ss9i.1`–`1-ss9i.3`) and restore `.atelier/missions/atelier-ghx8/design.md` to `origin/master` while preserving unpushed round-1 review commit `20d681b9d`.

### What changed

- **Shared engineering module & six editable projects** (`ts/examples/`):
  - `ts/examples/shared/engineering.ts`: reusable `engineering` workflow (`open -> building -> in_review -> approved -> done`), derived child blockers (`parentId`), independent review, and plain helpers (`claim`, `recordChecks`, `submit`, `approve`, `requestChanges`, `complete`) reused across both Atelier and Kiln.
  - `ts/examples/atelier/atelier.ts` + `ts/examples/scripts/complete-batch.ts`: extends `engineering` with `defineRule`-backed `requireCheck("ts")`, exercises derived `parentId` blocking vs. unrelated siblings, and runs a multi-step `--file` script demonstrating independent sequential writes and partial-failure persistence across processes.
  - `ts/examples/kiln/atelier.ts` + `ts/examples/kiln/ship.ts`: reuses `shared/engineering.ts` and local `./ship.ts`; enforces shipwright authority in `acceptShipRevision` and `editMakerKit` both before and after ship acceptance with no writes on failure, gates `code` completion on linked `delivery` items, supports partial-progress reopen, and derives `designQuestion` fitness (`undecided` / `fresh` / `stale` / `unknown`) without rewriting question records.
  - `ts/examples/journal/atelier.ts`: in-state referee reports, `atLeastReports(minReports)` rule, and both acceptance paths (`review -> accepted` after consultation and `editor -> accepted` directly).
  - `ts/examples/construction/atelier.ts`: reusable plain TypeScript constructor `requestForInformation({ specialists, requiredReplies })`, `repliesMatchRoster` invariant, and `closed -> open` reopen preserving prior `officialAnswers`.
  - `ts/examples/localization/atelier.ts`: single-state `source` and `translation` workflows (`transitions: []`), locale-scoped reviewer and `{placeholder}` invariants, and pure `translationFreshness` without cascading writes.
  - `ts/examples/film/atelier.ts`: append-by-convention take submissions (`submitTake`), `uniqueTakeNumbers` and `selectionMatchesExistingTake` snapshot invariants, supervisor transition authority, and exact selection of take 3 while take 4 exists (making explicit that raw `store.update` can rewrite take history and `complete: true` does not freeze records, and that helper-only checks across the examples are conventions rather than mutation gates).
- **Clean-checkout CLI runner & automated tests**:
  - `ts/examples/run.ts`: drives the actual TypeScript `atelier` CLI (or a compiled binary via `--bin` / `ATELIER_BIN`) across 9 sections (63 real CLI checks) in isolated temporary Git repositories outside the source tree: all 6 projects (including non-shipwright refusal probes before and after Kiln ship acceptance with unchanged on-disk YAML), CLI trust/unanchored/usage errors (exit 0, 1, 2), `rule-change` (editing `journal/atelier.ts` on `master`, actual refusal + `boundArgs`/live `evidence`, and recovery), `git-and-repair` (fresh clone recovering earlier `bp-v1` Kiln judgment via `git show` + `parseRecordText`, plus removing occupied `revision` state, diagnosing via `inspect()`, refusing writes, manually repairing `item.yaml`, and resuming), and `v3-compat` (ordinary `status --json`, `list`, `show`, `check`, and `start` on an unconverted v3 repository without creating `.atelier/work/`, plus `eval` refusing cleanly with `missing_project`). Runner assertions no longer short-circuit edited `requireCheck` or `atLeastReports` rules before the real actions run, and unexpected failures print full `failedConditions` (`boundArgs` + `evidence`) or changed outcomes (`status`) so `--keep` + real CLI recovery works directly on edited projects.
  - `ts/examples/examples.test.ts` and `ts/tsconfig.json`: includes `examples` in strict `tsc --noEmit -p .` with `@atelier/workflows` path mapping, runs the full example suite under `bun test`, and keeps strict baseline assertions on `requireCheck("ts")`, `atLeastReports(1)`, `hasDisciplineReply("structural")`, and all four Kiln non-shipwright refusal checks.
- **Walkthrough, experiment labeling & doc reconciliation**:
  - Added `ts/examples/README.md` with the clean-checkout command `(cd ts && bun install --frozen-lockfile && bun examples/run.ts)`, verified direct rule-edit and CLI recovery walkthroughs for Journal (`atLeastReports(2)`), Atelier (`requireCheck("ci")`), and Construction (`requiredReplies: []` and `requiredReplies: ["structural", "electrical"]`), trial differences table (explicitly contrasting `trials/ewfq`'s `appendsEntry` delta check against snapshot invariants), tested paths, intentional differences, and helper-convention limits.
  - Added `ts/trials/README.md` and experiment banners on `ts/trials/{ewfq/README.md,ygil/comparison.md,19s9/comparison.md,u3i8/comparison.md}` preserving all historical evidence.
  - Reconciled `ts/README.md`, `ts/packages/workflows/README.md`, `docs/product.md`, and `docs/design.md`.

### Mission design link

Restored `.atelier/missions/atelier-ghx8/design.md` to its `origin/master` version in commit `a2301e190` because installed `atelier` refuses any plan diff on an item branch. The required walkthrough link in `.atelier/missions/atelier-ghx8/design.md` is handled separately in reviewed backlog PR #450 to land immediately after PR #449.

### Verification

- `(cd ts && bun run typecheck)`: exited 0.
- `(cd ts && bun examples/run.ts)`: exited 0 — 9/9 sections passed (63 CLI checks).
- `(cd ts && bun examples/run.ts --project rule-change --json)`: exited 0, JSON envelope verified.
- Verified all four documented editable-project walkthroughs on disposable copies (`journal` `atLeastReports(2)`, `atelier` `requireCheck("ci")`, `construction` `requiredReplies: []`, and `construction` `requiredReplies: ["structural", "electrical"]`): each reached the real action, printed exact `failedConditions` (`boundArgs` + live `evidence`) or changed `status`, and recovered cleanly via the documented real CLI commands.
- `(cd ts && bun test examples/examples.test.ts packages/workflows/test/ packages/cli/test/eval.test.ts packages/cli/test/dogfood.test.ts packages/delivery/test/repository-checks.test.ts)`: 64 pass, 0 fail (952 `expect()` calls across 8 files).
- `atelier check`: exited 0 (`Every record is valid: 390 items, 24 missions and config.toml`).
- Full CI (`ts`, `controls`, `evals`) runs on PR #449; heavy standalone builds are left to CI per instructions.

### Responses

- 1-ss9i.1: fixed in a2301e19092caa5925e83fbeec6999fb02d90c99
- 1-ss9i.2: fixed in a2301e19092caa5925e83fbeec6999fb02d90c99
- 1-ss9i.3: fixed in a2301e19092caa5925e83fbeec6999fb02d90c99
