---
schema: atelier.review
schema_version: 3
round: 1
commit: 70297690e13687a7bc9902a1e8fa6871798c26b8
reviewers:
- thread:delegated-task:command%3Amcp%3A70d10a14-8fd4-4364-a398-7a5c6988e4ac%3Adelegate-task%3A97dad741-7a55-4acb-9875-6304d7c3efca
model: gpt-6.1-sol
verdict: changes
created_at: 2026-12-12T16:16:32.436073747Z
---

## Summary

I reviewed master...70297690 against every Done when line and the Report. The listed client fallbacks are removed, their replacement fields are required, and the documented service differences match the code. The extension job builds no Rust, and Pi reads its standing from `status --json`. Two problems remain: the extension job's release test fails, and the new contract test misses an actual response/type disagreement.

Checks run, one suite at a time:

- `bun run typecheck` and `bun test` in `ts/`: 606 passed, 5 skipped, none failed. The skips require the Rust baseline. The contract test also passed separately.
- Desk `pnpm typecheck`, `pnpm test` and `pnpm build`: 84 unit tests passed.
- T3 `pnpm typecheck`, `pnpm build` and `node t3-extension/run-tests.mjs` with Chrome: all seven test programs passed against the Bun service on disposable fixture repositories.
- Pi `node --test test.mjs`: all 17 passed, including the built Bun CLI's orientation.
- `scripts/ci-jobs.test.sh` passed. `scripts/t3-extension-release.test.sh` exited 1, as detailed below.
- `node live/action-is-a-record.ts .. --by fixture` in `desk/` passed: one commit from each action, equal messages, paths and mission records, the pull request closed with the caller and reason, and the reloaded page showed Stopped with no Stop button or browser errors. Its `--differ` control found the changed reason and exited 1.

The live checks reused the existing Bun executables; I rebuilt both client bundles. I did not run Cargo builds or tests, the guard-mutation suite, or the full Desk Playwright suite. I could not independently inspect remote CI.

## Finding 1: CI's extension job fails before it reaches the Bun service tests
Recommendation: fix now

`scripts/ci-jobs.sh:53` correctly stops selecting the extension job for Rust Desk changes, but `scripts/t3-extension-release.test.sh:100-104` still creates a failed tested commit by changing `crates/atelier-desk/src/api.rs`. The release checker reads the new routing rule, skips that commit and selects the preceding successful extension commit. The test therefore prints `FAIL desk-change-failed: accepted with tested commit ...` and exits 1. I ran the complete script; its other cases passed.

The extension job runs this script at `.github/workflows/ci.yml:208`, before building the Bun service or running the extension suite, so the third Done when line cannot pass CI as submitted. Move the failed-service fixture to a Bun Desk input such as `ts/packages/desk/src/server.ts`, and add an explicit case showing that a Rust Desk change retains the preceding tested commit. Preserve the release guard's coverage with the new dependency rule.

## Finding 2: The new contract test passes despite an undeclared refusal field
Recommendation: fix now

`ts/packages/desk/test/contract.test.ts:140-142` tests only a stop refused before core runs, because its fixture has no forge remote or writes. Core refusals take another response shape: `ts/packages/desk/src/act.ts:29,52-54` adds `conditions`, while `desk/src/api/ActionResponse.ts:8-17` does not declare it. The separate `ActionAnswer` type lets that discrepancy pass the service's typecheck.

I reproduced an actual HTTP 200 refusal by requesting a go-ahead for a proposed plan reviewed by core's human identity, using a disposable repository and controlled forge. Its JSON contains `conditions: [{ kind: "refused", reason: "self review", resolver: "human", decision: true, message: ... }]`. Assigning that JSON literal to the exported `ActionResponse`, using the new contract test's compiler setup, fails with TS2353 because `conditions` is unknown. The existing scenario in `ts/packages/desk/test/act.test.ts:385-397` also requires this field, so removing it would lose supported behavior.

Declare the supported refusal conditions in the shared API contract, use that contract for the service response, and make the contract test check a real core refusal. The same literal check should fail with the current declaration and pass with the corrected one. This is required by the first Done when line's response/type agreement check. The Report's claim that the test covers every client route also needs correction or coverage: `/api/checks`, `/api/thread` and `/api/sessions` are absent, and no successful action response is checked.
