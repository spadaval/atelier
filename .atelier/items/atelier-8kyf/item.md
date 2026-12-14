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

### Verification

- `cd ts && bun install --frozen-lockfile`: passed (no changes).
- `cd ts && bun run typecheck`: passed (0 errors).
- `cd ts && bun test packages/cli/test/eval.test.ts packages/cli/test/eval-standalone.test.ts packages/cli/test/cli.test.ts packages/cli/test/forms.test.ts packages/cli/test/dogfood.test.ts packages/workflow/ packages/workflows/`: 135 pass, 0 fail (1414 assertions), including standalone compiled binary execution outside the source tree.
- `cd ts/packages/cli && bun test/controls.ts --texts`: passed (`Every one of the 16 guards' texts is in its file once.`).
- `atelier check`: passed (`Every record is valid: 390 items, 24 missions and config.toml.`).
- `git diff --check`: clean.
