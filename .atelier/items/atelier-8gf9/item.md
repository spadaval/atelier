---
schema: atelier.item
schema_version: 3
id: atelier-8gf9
title: Make the workflow trial prove refusals and report when project code ran
status: in_review
mission: atelier-ghx8
labels: []
priority: medium
blocked_by: []
implementers:
- thread:delegated-task:command%3Amcp%3Aa9791ff6-f066-4de4-9b0f-6f8d44f4e86c%3Adelegate-task%3A2a07faa5-731e-492c-9bde-928a29cfd205
ready: null
trivial: null
caused_by: atelier-u3i8
created_at: 2026-12-13T07:57:31.174472462Z
---

## Goal

Make the evidence for atelier-75lp reliable. On 01a941d48 the first
trial still passed when ten expected refusals returned unrelated Git
errors. In both designs a preview that removed atelier.ts claimed to be
authoritative, and a module that threw during import appeared never to
have run.

## Done when

- [x] In both designs each expected refusal in the review trial checks the failed operation and the specific rule or policy reason. An unexpected success, unrelated failure or missing reason fails the scenario and the command. Test those failures and show the actual result in the trace.
- [x] Preview a deletion of atelier.ts with --preview, --preview-ref and --preview-worktree. Each shows the bundled default as a preview. Ordinary discovery still shows the accepted latest rules as authoritative.
- [x] A historical module that runs and throws leaves the record readable and reports the failed evaluation honestly. Distinguish an attempted import from a skipped one. Prove --no-code and untrusted inspection run no project code.
- [x] Run the paired trial and its regression tests. Give the command that works from a clean checkout, including installation of the locked TypeScript dependency.

## Scope

Cover the three findings from the independent post-merge review of
atelier-u3i8. Keep changes under ts/trials and use disposable repositories.
Check the trial CLI's related read paths for the same mistakes. The
delivery rules and stale approval checks belong to atelier-19s9.

## Report

Addressed all three findings from the independent post-merge review of `atelier-u3i8` across both the `programmable` and `fixed` designs and audited all trial CLI read/write paths (`status`, `show`, `actions`, `act`) under `ts/trials/`.

### Changes

1. **Strict expected-refusal verification and truthful failure traces** (`ts/trials/u3i8/run.ts`, `ts/trials/runner/contract.ts`, `ts/trials/runner/cli-harness.ts`, `ts/trials/cli/main.ts`):
   - Added `verifyExpectedRefusal` and wired every expected refusal across both designs (`default`, `latest`, `custom-add` self-review and missing transcript, `custom-replace`, `branch-helper-edit` authoritative review and `--preview` write refusal, and `untrusted-and-historical` untrusted `actions`) through it.
   - Each refusal now verifies non-zero exit status, structured `refused: true` (`ok !== true`), exact failed operation (`command`, `item`, `action`, `actor`, and `policy.status` where applicable), non-empty `reasons`, and the specific rule/policy reason (`independent-review:`, `omissions-required:`, `require-cli-transcript:`, `solo-local-review:`, `--preview is read-only`, `has not trusted`).
   - Added `outcome?: "ok" | "refused" | "failed"` to `StepTrace` so failed checks render `[failed]` with actual exit code, stdout/stderr, and reasons instead of hardcoded `"refused as expected"`.
   - Normalized structured refusal payloads (`ok: false`, `refused: true`, `command`, `item`, `action`/`actor`, `reasons`) across `cli/main.ts`.
   - Added fault-injection regression tests across both designs covering unexpected success, unrelated Git errors on stderr, wrong refusal reason/operation, and missing reasons — both at the scenario level and via real subprocess runs of `bun ts/trials/u3i8/run.ts --cli-bin <wrapper>` proving non-zero exit status and actual results in the trace.

2. **Previewing deletion of `atelier.ts`** (`ts/trials/runtime/loader.ts`, `ts/trials/cli/main.ts`, `ts/trials/u3i8/run.ts`):
   - Preserved `preview: boolean` on `PolicyLoadResult` when `status === "default"` (absent `atelier.ts`) instead of hardcoding `preview: false`, and labeled preview sources explicitly (`preview worktree: bundled ... default` / `preview branch commit ...: bundled ... default`).
   - Added the `preview-delete-policy` scenario in `run.ts` and regression tests for both designs verifying `--preview`, `--preview-ref`, and `--preview-worktree` all report `status: "default"`, `preview: true`, `authoritative: false`, `[PREVIEW — NOT AUTHORITATIVE]`, and bundled default rules (without `omissions-required` / `design-first-review`), while ordinary `actions` still enforces the accepted `latest` rules as authoritative.
   - Refused `--preview`, `--preview-ref`, and `--preview-worktree` on `show` and `status` so those read paths cannot silently ignore preview flags and return authoritative output.

3. **Honest project-code execution reporting across read paths** (`ts/trials/runtime/loader.ts`, `ts/trials/cli/main.ts`, `ts/trials/u3i8/run.ts`):
   - Added `projectCodeAttempted: boolean`, `projectCodeExecuted: boolean | "unknown"`, and `projectCodeState: "not-present" | "skipped" | "not-attempted" | "attempted-failed" | "executed"` to `PolicyLoadResult` and emitted them consistently across `status`, `show`, `actions`, and `act` (both JSON and text via shared `formatPolicyJson` / `formatProjectCodeLine`).
   - Tracked `importAttempted` and `importCompleted` in `loadPolicy`: pre-import materialization failures report `projectCodeState: "not-attempted"` / `projectCodeExecuted: false`; modules that throw during `import()` report `projectCodeAttempted: true`, `projectCodeState: "attempted-failed"`, and `projectCodeExecuted: "unknown"` (never `false`); modules that complete `import()` and fail validation or `engine.blockers()` during `show` report `projectCodeAttempted: true`, `projectCodeState: "attempted-failed"`, and `projectCodeExecuted: true` while leaving item and review records readable.
   - Added tests across both designs proving `show`, `status`, `actions`, and `act` run zero project code under `--no-code` and untrusted inspection (`projectCodeState: "skipped"`, side-effect markers absent), and that a throwing historical module writes its marker, leaves records readable, and is reported honestly as `attempted-failed`.

4. **Clean-checkout command & locked TypeScript dependency** (`ts/trials/runner/typecheck.ts`, `ts/trials/u3i8/comparison.md`, `ts/trials/u3i8/run.ts`):
   - `typecheckExternalFixture` now checks for `ts/node_modules/.bin/tsc` and reports the exact install command if missing.
   - Clean-checkout commands from repository root (installs locked `typescript@7.0.2` from `ts/bun.lock`):
     - Paired trial: `(cd ts && bun install --frozen-lockfile) && bun ts/trials/u3i8/run.ts`
     - Regression tests: `cd ts && bun install --frozen-lockfile && bun test trials/u3i8/u3i8.test.ts`

### Verification

- `cd ts && bun install --frozen-lockfile && bun run typecheck`: exited 0 (`typescript@7.0.2`, `tsc --noEmit -p .`).
- `bun ts/trials/u3i8/run.ts`: exited 0; 6/6 external fixture typechecks passed and 14/14 variants passed across both `programmable` and `fixed` designs (`default`, `latest`, `custom-add`, `custom-replace`, `branch-helper-edit`, `preview-delete-policy`, `untrusted-and-historical`).
- `cd ts && bun test trials/u3i8/u3i8.test.ts`: 19 pass, 0 fail (698 expect() calls), including subprocess failure-mode checks for `bun ts/trials/u3i8/run.ts`, preview deletion under `--preview`/`--preview-ref`/`--preview-worktree`, and throwing historical module / `--no-code` / untrusted read-path checks.
- `cd ts && bun test packages/cli/test/dogfood.test.ts`: 6 pass, 0 fail (122 expect() calls).
- `atelier check`: exited 0.
