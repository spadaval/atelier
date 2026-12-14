---
schema: atelier.item
schema_version: 3
id: atelier-8kyf
title: Run TypeScript against project workflows and helpers with atelier eval
status: changes_requested
mission: atelier-ghx8
labels: []
priority: medium
blocked_by:
- atelier-dz9w
implementers:
- thread:delegated-task:command%3Amcp%3A08fa7152-add3-4691-acec-c9532a2430a6%3Adelegate-task%3A6b82e765-9e90-49eb-aee7-2b08f369d474
- thread:delegated-task:command%3Amcp%3A5ec5341a-645c-4144-8a74-ae6e27d498db%3Adelegate-task%3A9f5a85b9-3ce9-4fc7-9671-da6ad6f90f8b
- thread:delegated-task:command%3Amcp%3A23b0b39e-f8cb-43d3-b900-3c9ce3a0093f%3Adelegate-task%3Afd2425b2-61a8-48e0-9fe5-bfec7582cfb4
ready: null
trivial: null
caused_by: null
created_at: 2026-12-14T18:45:18.085408794Z
---

## Goal

An agent can use the supported CLI to write a few lines of TypeScript
against the public core or reuse a project helper. Read the mission's
delivery contract and decisions. Use the same API as an external caller.

## Done when

- [x] Support atelier eval with inline expressions, statement sequences and --file script.ts, with or without an item ID. Provide typed item and collection access, workflow inspection, actor and ordinary named project exports. Show a helper that calls an imported project function, an item-specific write and a script operating on multiple items. Document result display, bindings, collisions and exit statuses. Provide usable diagnostics for unknown IDs, syntax and runtime errors and refusals.
- [x] Run the built executable in a disposable project outside the source tree. Resolve the public API and transitive local project imports there without requiring this workspace on disk. Use the existing trust boundary. Verify with a marker that no untrusted project module ran. Demonstrate the accepted base wins over branch and dirty helper edits. Document the difference between the accepted project and caller-specified code, which runs with the user's process privileges. Do not enable automatic execution in existing commands.
- [x] Verify successful writes survive a later uncaught refusal or exception and remain visible from a new process. Show an ordinary caught refusal and a read-only script. Invalid items stay inspectable and require manual repair. Do not stage, commit or publish user changes automatically.
- [x] Update command help, relevant product and TypeScript guidance and tests. Distinguish the opt-in command from installed v3 behavior. Run typechecks, affected tests and atelier check. Exercise standalone execution through existing CI or a build host for heavy builds.

## Scope

Implement the CLI, trusted project loader, evaluation environment and
necessary core integration. Keep normal v3 behavior. Synchronous work
is sufficient. No new operations layer, client rollout, releases, live
migration or host changes. Leave Agent Factory and AGENTS.md intact.
Stop at atelier submit and return the reviewer task to the lead.
Do not delegate or merge.

## Report

Implemented the opt-in `atelier eval` CLI command and trusted accepted-base project loader in `@atelier/cli` using the public `@atelier/workflows` API (`openProject`, `inspectProject`, `inspectWorkflow`, `validateProjectDefinition`, `WorkflowRefusalError`) and the existing clone trust boundary (`resolveBase`, `unanchored`, `trusted`, `atelier trust`, `ATELIER_TRUST_EXTENSIONS=1`). Existing v3 commands, `skills/agent-factory`, and `AGENTS.md` were left intact.

### Summary of changes

- **Trusted accepted-base project loader (`ts/packages/cli/src/eval-loader.ts`)**:
  - Uses `@atelier/core`'s `resolveBase` and `@atelier/workflow`'s `unanchored` and `trusted` checks so unanchored or untrusted clones fail closed before materializing or importing any project code.
  - Materializes `atelier.ts` and all transitive relative local imports (`.ts`, `.mts`, `.tsx`, `.js`, `.mjs`, `.json`, extensionless, `.js` -> `.ts`, `/index.*`) strictly from the accepted base commit (`git ls-tree` + `git cat-file blob`) into a private `0o700` temp directory (`0o600` files), ignoring branch commits and dirty working-tree edits and refusing Git symlinks (`120000`), path escapes, absolute paths, and unsupported external packages.
  - Registers virtual `Bun.plugin` modules for `@atelier/workflows` and `effect` (`Effect`, `Schema`) so standalone executables resolve the public API outside this source tree with zero ambient `node_modules`.
  - Accepts `export const workflows = { ... }` or `export default { workflows: { ... } }` (validated with `validateProjectDefinition`), refusing conflicting maps or bare single-workflow defaults with clear diagnostics.
- **Evaluation environment & CLI integration (`ts/packages/cli/src/eval.ts`, `ts/packages/cli/src/main.ts`, `ts/packages/cli/src/workflow.ts`, `ts/packages/cli/package.json`, `ts/bun.lock`)**:
  - Supports `atelier eval '<code>'`, `atelier eval <ID> '<code>'`, `atelier eval --file <PATH>`, and `atelier eval <ID> --file <PATH>` with `--actor`/`--thread`, `--repo`, `--json`, and `atelier eval --help` / `atelier help eval`.
  - Evaluates inline expressions (including bare object literals), TypeScript statement sequences (ECMAScript completion value via same-realm `vm.Script` with `deadCodeElimination: false` or explicit top-level `return`), and `--file` plain scripts or ES modules with runtime `import`/`export`.
  - Provides built-in bindings (`store`, `workflows`, `collections`, `actor`, `inspect`, `project`, `api`, `item`, `itemId`, `workflow`, `collection`) plus ordinary named exports of `atelier.ts`; built-ins always win on collision while colliding exports remain reachable on `project.<name>` and are listed in `--json`.
  - Wraps `openProject(...)` with a thin write observer to report `completedWrites` truthfully on success and on later uncaught refusals or runtime exceptions without rolling back persisted writes or touching Git staging/commits/publishing.
  - Preserves invalid-item inspection (`atelier eval <ID> 'inspect()'`, `store.problems()`) while refusing writes until manual repair of `.atelier/work/<ID>/item.yaml`.
  - Keeps ordinary v3 commands completely isolated from `atelier.ts` and `.atelier/work/`, and rejects `--file` / `--actor` on non-`eval` commands with exit `2`.
- **Tests (`ts/packages/cli/test/eval.test.ts`, `ts/packages/cli/test/eval-standalone.test.ts`)**:
  - Unit tests covering help, inline expressions, statement sequences, `--file` plain/module scripts, helpers calling transitive local imports, item writes, multi-item scripts, collisions, result display, trust markers, accepted-base precedence over branch/dirty edits, loader security checks, partial-failure persistence, caught refusals, read-only scripts, invalid-item manual repair, v3 isolation, and diagnostics/exit statuses.
  - Standalone test compiling `atelier` with `bun scripts/build.ts atelier` into a temporary directory outside the source tree and exercising it in an out-of-tree disposable repository with no Bun on `PATH` and no `node_modules` across separate OS processes.
- **Documentation (`ts/README.md`, `ts/packages/workflows/README.md`, `docs/product.md`)**:
  - Documented `atelier eval` usage, opt-in boundary vs. installed v3 behavior, accepted project vs. caller-specified code (both running with user process privileges), bindings, collisions, code modes, result display, durability, Git non-mutation, and exit statuses (`0`, `1`, `2`).

### Round 1 revision & takeover

Took over `atelier-8kyf` (PR #448) from the prior implementer thread via `atelier start atelier-8kyf` (`d2d7fd489`), preserving the local round-1 review commit `6686ddbae` (`1-bzoo`). In `0b32dff4f`, addressed both mandatory findings, all four localized deferred findings, the CI `effect` shadowing root cause, and the live `item` eval experience:

- **1-bzoo.1 (fix now — scoped bindings, no `globalThis` clobbering)**: Replaced `globalThis` mutation in `--file` ES modules with scoped virtual modules under a private `atelier-eval` namespace (`ctx/<seq>` + `entry/<seq>`, injecting lexical `import { ... }` bindings excluding the module's own top-level declarations via `ts/packages/cli/src/eval-js.ts`). Separated the `vm.Script` completion-value bootstrap into an outer block that reads host `globalThis[Symbol.for(...)]` before destructuring injected names in an inner block, eliminating TDZ ReferenceErrors for `Symbol`/`globalThis` exports.
- **1-bzoo.2 (fix now — runtime `SyntaxError` vs compilation error)**: Transpile `--file` ES modules before execution so compilation errors fail up front as `syntax_error`, restricted `isCompileSyntaxError` to `EvalSyntaxError` and `BuildMessage` (never `SyntaxError`), moved `export default` invocation outside the compile-error catch block, and appended `completedWrites` to syntax-error text output as well. Runtime `JSON.parse("{")` after a write now reports `runtime_error` (`SyntaxError`) with `completedWrites` in both text and JSON.
- **1-bzoo.3 (deferred — fixed now)**: Wrapped result formatting and JSON conversion inside the eval diagnostic boundary (`formatRuntimeError` with truthful `completedWrites`) and stopped running `toJsonValue` in text mode.
- **1-bzoo.4 (deferred — fixed now)**: Added dedicated `tsx` and `jsx` `Bun.Transpiler` instances in `eval-loader.ts` and `eval.ts` (plus `.jsx`/`/index.tsx`/`/index.jsx` resolution) and verified JSX-bearing `.tsx` helpers in both unit tests and the standalone compiled binary.
- **1-bzoo.5 (deferred — fixed now)**: Built `toJsonValue` plain-object dictionaries with `Object.create(null)` and `Object.defineProperty` so own `__proto__` result properties survive JSON serialization (and used `Object.defineProperty` when assembling `bindings`).
- **1-bzoo.6 (deferred — fixed now)**: Documented in `EVAL_DETAIL_HELP` and `ts/README.md` that accepted-base relative local imports must be statically discoverable (computed runtime `import(variable)` is not materialized and never falls back to the working tree), alongside the exact supported TS/TSX/JS/JSX/JSON extensions.
- **CI root-cause fix (`effect` shadowing in `ts` job)**: Replaced process-wide `build.module("@atelier/workflows", ...)` and truncated 2-export `build.module("effect", ...)` with a single private `atelier-eval` namespace plugin backed by the genuine full `effect` (`import * as effectSdk from "effect"`) and `@atelier/workflows` namespaces, rewriting SDK specifiers only inside materialized accepted-base files and `--file` modules/helpers. Real `import("effect")` after `ensureEvalSdkPlugin()` and `atelier eval` stays untouched (`SchemaTransformation` and all 155 exports intact).
- **Live `item` binding for `<ID>`**: For valid items, `item` is now a frozen live `WorkItem` handle backed by the observed public `store`: non-enumerable `item.update(patch, options?)` and `item.transition(toState, patch?, options?)` delegate directly to `store.update`/`store.transition` (no operations layer or transactional rollback), enumerable snapshot getters stay current immediately after `item`, `store`, `collections`, `collection`, or `store.as(...)` writes in the same script, and `item` displays/serializes as a clean `WorkItem` snapshot (with custom `Bun.inspect` support). Invalid items keep `item` as `undefined` and `inspect()` usable.

### Round 2 revision & takeover

Took over `atelier-8kyf` (PR #448) from the prior implementer thread via `atelier start atelier-8kyf` (`84c7d0aa2`) at the mission lead's direction to address round-2 review `2-9spg`, preserving the unpushed local Sol round-2 review commit `ddb4a9ac7`. In `b0a2cf452`, fixed both `2-9spg.3` (open fix-now) and `2-9spg.4` (deferred) at the root by replacing virtualized caller modules and source specifier rewriting with native file-path loading:

- **2-9spg.3 (fix now — real caller file paths & native module resolution)**:
  - Replaced virtual `atelier-eval:entry/<seq>` and `atelier-eval:file/<seq>/<n>` modules, `resolveLocalDiskFile`, and `fileNeedsSdkRewrite` in `ts/packages/cli/src/eval.ts` with native `import(pathToFileURL(absPath).href)` backed by a scoped per-file `Bun.plugin` `onLoad` override (`registerEvalFileOverride` in `ts/packages/cli/src/eval-loader.ts`, registered on both `absPath` and its `realpathSync` target and cleared from `require.cache` before and after each run).
  - Replaced `atelier-eval:sdk/*` specifier rewriting with native `build.module("@atelier/workflows", ...)` and `build.module("effect", ...)` registrations exporting the genuine full `@atelier/workflows` (61 exports) and `effect` (all 155 exports including `SchemaTransformation`) namespaces once the clone's trust boundary passes.
  - Caller `--file` ES modules and SDK-using sibling helpers now execute at their real filesystem paths without editing caller files or assuming a writable project directory, preserving `import.meta.url`, `import.meta.dir`, `import.meta.path`, sibling asset resolution (`new URL("./data.json", import.meta.url)`), computed relative `import(path)`, and local `node_modules` package resolution while keeping injected eval bindings lexically scoped via `atelier-eval:ctx/<seq>`, host globals clean, compile/runtime errors distinct, `completedWrites` truthful, and accepted-base trust/materialization rules unchanged.
- **2-9spg.4 (deferred — fixed now, TSX/JSX literal text preservation)**:
  - Removed `rewriteModuleSpecifiers` (and `decodeJsString`) from `ts/packages/cli/src/eval-js.ts` and wrote materialized accepted-base files verbatim in `eval-loader.ts`. Because `@atelier/workflows` and `effect` resolve natively via `Bun.plugin`, accepted-base `.tsx`/`.jsx` helpers and caller `--file` `.tsx` scripts with SDK imports retain literal JSX text such as `<tag>from "effect"</tag>` and `<tag>from "@atelier/workflows"</tag>` untouched.
- **Regression tests & docs (`ts/packages/cli/test/eval.test.ts`, `ts/packages/cli/test/eval-standalone.test.ts`, `ts/README.md`)**:
  - Added regression coverage for all reviewer and lead reproductions (real `import.meta.url`/`dir`/`path`, sibling assets via `readFileSync` and `Bun.file`, computed relative dynamic imports, local `node_modules` packages, SDK-using sibling helpers resolving assets, same-process re-evaluation with fresh bindings, special-character paths, read-only `0o555` caller directories, clean host globals, and TSX/JSX literal SDK text in accepted-base helpers and caller files), plus matching assertions in `eval-standalone.test.ts` and updated `ts/README.md`.

### Verification

- `python3 /tmp/atelier-eval-lead-1rQtNZwO/paths.py bun "$PWD/ts/packages/cli/src/main.ts"` (at repo root): passed (`path`, `asset`, `dynamic`, `pkg`, `fromhelper` all exit 0 with expected results; trust gate and accepted-base precedence verified).
- `cd ts && bun run typecheck`: passed (0 errors).
- `cd ts && bun test packages/cli/test/eval.test.ts packages/cli/test/cli.test.ts packages/cli/test/forms.test.ts packages/cli/test/dogfood.test.ts packages/workflow/ packages/workflows/`: 143 pass, 0 fail (1505 assertions), including `eval.test.ts` and `packages/workflows/test/review-regressions.test.ts` in the same process. Heavy standalone binary build test (`eval-standalone.test.ts`, updated with matching assertions and typechecked) left to CI.
- `cd ts/packages/cli && bun test/controls.ts --texts`: passed (`Every one of the 16 guards' texts is in its file once.`).
- `atelier check`: passed (`Every record is valid: 390 items, 24 missions and config.toml.`).
- `git diff --check`: clean.

### Responses

- 1-bzoo.1: fixed in 0b32dff4f0c436aa2afa2281aa4473476a524814
- 1-bzoo.2: fixed in 0b32dff4f0c436aa2afa2281aa4473476a524814
- 2-9spg.3: fixed in b0a2cf45260852ac536de4d85ea103bb5699885d
