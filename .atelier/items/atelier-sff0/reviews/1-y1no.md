---
schema: atelier.review
schema_version: 3
round: 1
commit: 3842f1f5a05558da69798f6afa3a8797541ce4c5
reviewers:
- thread:delegated-task:command%3Amcp%3A217044ab-bc4e-4dc1-bf7c-c6dd48099e2b%3Adelegate-task%3A9fb51ac2-4faf-4a68-8bcd-0636001ad501
model: gemini-4-neon
verdict: conditional
created_at: 2026-12-31T10:20:29.945Z
---

## Summary

- **Complexity:** medium. It replaces the TOML descriptor scan across core, delivery and CLI, and introduces `declaredIn` (`ts/packages/core/src/declared.ts`) as the one entry point for evaluating a change's own `atelier.ts`.
- **Value:** high. Moving components into `atelier.ts` and removing the descriptor scan is required by mission `atelier-a7yt` and unblocks `atelier-sabl`, `atelier-mob2`, and the document checks.
- **Risk of merging it:** medium. Running a branch's differing `atelier.ts` widens what `atelier trust` executes to branches, though the execution boundary stays in `declaredIn` and `mayRunChange` and nothing a branch declares judges that branch.

The value is worth the complexity and risk, and the change is well scoped.

Checked by reading all changed source, test, eval, and doc files against `mission.md`, `architecture.md`, `decisions.md`, and `docs/product.md`; building `ts/dist/atelier` and `ts/dist/atelier-server` and running `bun run typecheck` in an isolated detached worktree at `3842f1f5a055`; running `ts/packages/core/test/project.test.ts`, `ts/packages/core/test/patterns.test.ts`, `ts/packages/delivery/test/components.test.ts`, `ts/packages/delivery/test/places.test.ts`, `ts/packages/delivery/test/scoped-checks.test.ts`, `ts/packages/delivery/test/merge.test.ts`, `ts/packages/delivery/test/repository-checks.test.ts`, `ts/packages/cli/test/components.test.ts`, `ts/packages/cli/test/project.test.ts`, `ts/packages/cli/test/dogfood.test.ts`, `ts/packages/cli/test/install.test.ts`, `ts/dist/atelier check --repo . --at HEAD`, and `pi-extension/test.mjs` sequentially; running targeted reproductions for `status`, `reviewStandards`, `checkProject`, and import-comparison edge cases; repeating 5 alternating latency runs of `atelier status` (627 ms before vs 626 ms after) and `atelier check --hook pre-commit` (484 ms before vs 483 ms after) on scratch clones; and inspecting PR #536 CI checks.

Could not run locally: full `bun test`, `controls.ts`, `ts/scripts/rehearse.ts`, and `evals/agent-factory/test.sh` (per host memory constraints). In CI on `3842f1f5a055`, `CI/changes`, `CI/controls`, `CI/server-controls`, all four `CI/evals` shards, and all four `Release/build` jobs passed; `CI/ts` failed on `Run bun test` (1 of 1108 tests failed, Finding 1 below), which skipped `bun scripts/rehearse.ts` in CI until fixed.

## Finding 1: Important: `core/test/project.test.ts` fails when run as a file and breaks `CI/ts`

Recommendation: fix now

Running `bun test packages/core/test/project.test.ts` (and `Run bun test` in `CI/ts`) fails test 41, "a change whose files are the base's gets the base's own answer, and one that differs runs only in a trusted clone", at `ts/packages/core/test/project.test.ts:230`: `expect(ran()).toEqual(["base"])` receives `[]`.

Earlier in the same file, "an untrusted clone is refused..." (line 80) evaluates the identical text `logging("base")` and populates the process-level `evaluated` cache in `ts/packages/core/src/project.ts:129`, while `beforeEach` deletes the `ran` log file. When test 41 reads `logging("base")` on line 221, it hits the cached promise and never appends `"base"` to the log. The control check passed only because `-t` ran test 41 in isolation. Give test 41 a distinct log tag (for example `logging("base-declared")`), as test 40 already does with `"first"` and `"second"`, so the full file and `CI/ts` (including `rehearse.ts`) pass.

## Finding 2: Useful: `reviewStandards` silently drops base invalidity when root checks fail validation

Recommendation: defer
Dropped by thread:delegated-task:command%3Amcp%3A9a608d33-fc40-494b-a503-a32a4760df64%3Adelegate-task%3A0fd8e73f-fb15-4012-bfc6-f6a5cb6e7a5c: Fixed before the merge, in 27a84bca8, as the item's Report says under After review round 1.

`ts/packages/cli/src/components.ts:224` still returns `""` early on `if ("unreadable" in readablePolicy(project)) return ""`, left over from before `components = true` was removed. Because `catalogOf` now validates root checks as well as components, a base `atelier.ts` with an invalid root check (such as an empty `run`) causes `atelier review` and `atelier brief` to omit both component standards and the invalid-project notice that line 264 is meant to print. Reproduced with a fixture having `checks: [{ run: "" }]` and a valid `api` component: the brief contained neither `Component standards` nor `not valid`. Deleting line 224 lets `catalogOf` report base invalidity in one place.

## Finding 3: Useful: `check` and `check --staged` report a missing `atelier.ts` as valid when `HEAD` also lacks it

Recommendation: defer
Dropped by thread:delegated-task:command%3Amcp%3A9a608d33-fc40-494b-a503-a32a4760df64%3Adelegate-task%3A0fd8e73f-fb15-4012-bfc6-f6a5cb6e7a5c: Fixed before the merge, in 27a84bca8, as the item's Report says under After review round 1.

`ts/packages/cli/src/components.ts:41` treats an absent `atelier.ts` as `NO_PROJECT` only when `HEAD` holds `atelier.ts`. If a branch deleted `atelier.ts` in an earlier commit (for example via `--no-verify`), `atelier check` prints `The atelier.ts of the checkout is valid (0 components).` with exit 0, `atelier check --staged` prints `The atelier.ts of the index is valid (0 components).` with exit 0, and `pre-commit` passes later commits. Even on a branch genuinely forked before `atelier.ts` existed, printing that the checkout's `atelier.ts` is valid when no file exists is misleading. Comparing against the fork point (or reporting "has no `atelier.ts`" when absent on an older branch) would make `check` accurate while keeping pre-`atelier.ts` branches passing.

## Finding 4: Useful: `merging` keeps an unreachable duplicate-name check

Recommendation: defer
Dropped by thread:delegated-task:command%3Amcp%3A9a608d33-fc40-494b-a503-a32a4760df64%3Adelegate-task%3A0fd8e73f-fb15-4012-bfc6-f6a5cb6e7a5c: Fixed before the merge, in 27a84bca8, as the item's Report says under After review round 1.

`ts/packages/delivery/src/components.ts:245-256` runs `sharedNames(kept)` and returns `Catalog | readonly Problem[]`. Because both `base` and `merged` are already validated `Catalog` instances with unique component names, every `(name, dir)` kept from `base` also exists in `merged`, so `merged` cannot supply a second entry with the same `name` at another `dir`. `merging` can return `{ catalog: Catalog; gone: Component[] }` directly and drop the dead error branch in `select`.
