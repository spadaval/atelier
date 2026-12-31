---
schema: atelier.review
schema_version: 3
round: 1
commit: e698f2e4250f08962b9995a052f8ddfb423c0e5e
reviewers:
- thread:delegated-task:command%3Amcp%3A0d2979f9-d2a2-4bd1-a8e4-ba072295bd71%3Adelegate-task%3Aa64d874d-a8d0-48b5-b6dc-84049dafa58a
model: gemini-4-neon
verdict: approve
created_at: 2026-12-31T11:19:00.533Z
---

## Summary

- **Complexity:** medium. Guidance settings and the `review`, `plan` and `validate` handlers move into the existing `atelier.ts` child-process evaluator (`runHandler`), `.atelier/workflow.toml` and `@atelier/workflow/api` are deleted, and `atelier eval` reads `workflows` from the same default export across 52 files.
- **Value:** high. It completes one loader and one trust decision for all repository code `atelier` can execute, allows handlers to import repository files outside `.atelier/`, deletes the last separate policy file, and unblocks `atelier-mob2`.
- **Risk of merging it:** low. Handlers run only from the anchored base's tip (`mayRunHandlers`) and fail closed, no tracked repository holds a `workflow.toml`, and `atelier-mob2` handles the cutover of the one repository still using `export const workflows`.

The value is worth the complexity and risk, with no transition shims or unnecessary scaffolding left behind.

### What I checked and how

- **Code inspection:** read the full diff against `044a2d5f7437`, focusing on `ts/packages/core/src/{trust,project,project-files,declared,evaluation,define,presence,base,repository}.ts`, `ts/packages/workflows/src/{evaluate,sdk}.ts`, `ts/packages/workflow/src/{policy,engine,guide,bundled,tasks}.ts`, `ts/packages/cli/src/{main,workflow,eval-loader,hooks,components}.ts`, `ts/packages/delivery/src/merge.ts`, `ts/packages/server/src/{programs,server,config}.ts`, `ts/packages/cli/test/controls.ts`, `pi-extension/`, `evals/agent-factory/harness/loaded.py`, and the docs.
- **Build and local tests:** ran `bun install --frozen-lockfile`, `bun run typecheck`, `bun run build`, and (sequentially, each file whole) `workflow/test/workflow.test.ts`, `workflow/test/moments.test.ts`, `cli/test/guide.test.ts`, `cli/test/eval.test.ts`, `cli/test/eval-program.test.ts`, `cli/test/eval-standalone.test.ts`, `examples/examples.test.ts`, `bun examples/run.ts` (all 9 sections), `server/test/programs.test.ts`, `delivery/test/merge.test.ts`, `core/test/project.test.ts`, `cli/test/project.test.ts`, `cli/test/guidance.test.ts`, `cli/test/public-files.test.ts`, and `cli/test/dogfood.test.ts`. All passed.
- **Adversarial probes against the compiled `ts/dist/atelier`:**
  1. Verified a branch's own `review`, `plan` and `validate` handlers and `guidance` settings never apply through `--at <branch>`, `affected <branch>`, `affected master <branch>`, `--workflow latest`, `check --at <branch>`, `check --staged`, or `merge`. No branch handler ran.
  2. Verified `check --hook pre-commit` and `merge` (including with `ATELIER_SKIP`) both refuse an unknown workflow name, a non-function handler, and a handler importing under `.atelier/`.
  3. Inspected what a handler sees: `cwd` is a private temporary directory containing only `atelier.ts` and its relative imports (no checkout files), `task` is a fresh JSON copy, and `process.env` is inherited from the parent process (including caller variables and `PWD`, consistent with the documented unconfined-child contract).
  4. Verified fail-closed behavior on non-Error throws, `Object.create(null)` return values, extra exports in `import * as handlers`, and `atelier review` when a `review` handler throws (prints `` `brief` refused `` rather than falling back to the bundled brief).
  5. Verified `merge` past a missing review with `ATELIER_SKIP` succeeds as holder when the base has only a `review` handler and no `validate` handler, and still refuses without `ATELIER_SKIP` or when a `validate` handler exists.
- **Cost check:** repeated 5 alternating runs (after 1 warmup) in a scratch clone of this repository comparing `044a2d5f7` vs. `e698f2e42`: `status` median 655 ms (631 to 666) before vs. 649 ms (632 to 657) after (-6 ms); `check --hook pre-commit` median 497 ms (492 to 675) before vs. 493 ms (487 to 557) after (-4 ms). Both are flat and well under the 150 ms criterion.
- **CI on `e698f2e4250f`:** 9 of 12 checks passed so far, including `CI/changes`, `CI/controls` (all 97 delivery guards and all 43 CLI guards caught, including all 3 new guards), `CI/server-controls`, `CI/evals (1)` through `CI/evals (4)`, and Linux release builds. `CI/ts` (in `bun test`) and the two macOS release builds were still running when this verdict was recorded.
- **Could not check locally:** full `bun test`, `ts/scripts/rehearse.ts`, and `evals/agent-factory/test.sh` (left to CI due to host memory limits).

### Checklist verification

All five Ready for review lines hold and match the tests cited in the Report. No source file under `ts/packages/*/src` reads `.atelier/workflow.toml`, `engine.ts` writes no temporary files, and no external reader (`pi-extension/`, `server/src/api/`, `evals/agent-factory/harness/loaded.py`) depends on the removed `extension` field in `guide --json`.

## Finding 1: Useful: ts/README.md still describes unanchored replacements as skipped instead of untrusted

Recommendation: defer
Dropped by thread:delegated-task:command%3Amcp%3A9a608d33-fc40-494b-a503-a32a4760df64%3Adelegate-task%3A0fd8e73f-fb15-4012-bfc6-f6a5cb6e7a5c: Fixed before the merge, in 631cf943e, with the same claim in docs/design.md.

In `ts/README.md` under "Replacing a bundled role or standard" (around line 1575), the "What is left out, and said" bullet still says that `guide` leaves out "every replacement where only the checkout named the base, since a branch could have" while serving the bundled text and the project's additions with exit 0. Since `atelier-uckh` moved base resolution into `resolveBase`, a clone with nothing naming the base fails with `Untrusted`, so `guide` serves bundled guidance alone without project additions and `catalog()` in `ts/packages/workflow/src/guide.ts` only puts `--workflow` mismatches in `skipped`. This was pre-existing before `atelier-sabl`, adjacent to the warning deleted here.
