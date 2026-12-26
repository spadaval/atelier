---
schema: atelier.review
schema_version: 3
round: 1
commit: f9ffcdd736a5dea3813e12811d6a5db938b95fbd
reviewers:
- thread:delegated-task:command%3Amcp%3A6f990792-cfa9-4e5e-a611-c7c7e916397d%3Adelegate-task%3Aa9336a30-a753-436a-85f7-26d26803cf1d
model: null
verdict: approve
created_at: 2026-12-26T07:30:26.395Z
---

## Summary

### Sizing

- **Complexity:** low. Pure file moves (`160` files in `e3ac1f34c`) followed by mechanical path updates, one `@atelier/api/*` TypeScript path alias in `desk/tsconfig.json`, and one self-contained dependency-guard test (`ts/packages/server/test/no-desk-dependency.test.ts`).
- **Value:** high. Mission `atelier-5t88` requires the server to build, typecheck, and test with no file under `desk/`, and this establishes that boundary cleanly before the rename (`atelier-uhu3`) and follow-up card items.
- **Risk of merging it:** low. Runtime behaviour is unchanged, the moved response types are bit-identical to `master:desk/src/api`, all affected builds and tests pass, and any missed path fails loudly at typecheck or test time and is cheap to revert.

The value clearly justifies the complexity and risk. Scope is respected: no executable, unit, or runtime directory is renamed, and no file is deleted from `desk/` beyond the two moved directories. No blocking or deferred findings.

### What was checked

- Inspected `git diff -M master...f9ffcdd736a5dea3813e12811d6a5db938b95fbd` and confirmed commit `e3ac1f34c` is 160 pure renames with zero edits.
- Verified `ts/packages/server/src/api/` has the exact Git tree hash (`4dd9110f4c4cbaf1ea02b2bac5375a007c155785`) of `master:desk/src/api/`, and that `ts/packages/server/src/api.ts` re-exports all 116 type files from `./api/`.
- Verified every diff hunk under `desk/src/` and `desk/e2e/` (outside the moved `src/api/`) is an `import type` rewrite to `@atelier/api/*`, with no runtime imports of that alias.
- Reviewed `ts/packages/server/test/no-desk-dependency.test.ts` for coverage of relative/absolute imports, type-only imports, re-exports, dynamic `import()`, `require()`, triple-slash references, and `package.json`/`tsconfig*.json` paths.
- Checked `ts/service/` file modes (`install.sh`, `notify-mail`, `notify-mail.test.sh`, `t3` executable) and traced every path resolution in `ts/service/install.sh` (`here`, `top`, build directories, and copied files).
- Grepped the repository and open items listed in `decisions.md` for leftover references to `ts/packages/desk`, `@atelier/desk`, `desk/src/api`, and `desk/service`; all kept open items and required docs (`AGENTS.md`, `ts/README.md`, `desk/README.md`, `docs/architecture/desk.md`, `.atelier/config.toml`) are updated, and remaining mentions are intentional historical or test-fixture references as noted in the Report.
- Ran locally in a detached worktree (sequentially):
  - `bash -n` on `ts/service/install.sh`, `ts/service/t3`, `ts/service/notify-mail`, plus `scripts/ci-jobs.test.sh` (all cases pass), `ts/service/notify-mail.test.sh` (`notify-mail: ok`), and `atelier check` (all records and 3 component descriptors valid).
  - In `ts/`: `bun install --frozen-lockfile`, `bun run typecheck`, `bun test packages/server` (147 pass, 0 fail), `bun test packages/cli/test/dogfood.test.ts` (6 pass), `bun test packages/cli/test/open.test.ts` (3 pass), `bun test packages/delivery/test/repository-checks.test.ts` (6 pass), `bun run build`, `./dist/atelier-desk --version` (`atelier-desk 0.13.0`), `bun examples/library/desk.ts`, `bun examples/private-notes/desk.ts`, and `--texts` control checks in `packages/delivery` (98 guards) and `packages/cli` (16 guards).
  - In `desk/`: `pnpm install --frozen-lockfile`, `pnpm typecheck`, `pnpm test` (74 pass, 0 fail), and `pnpm build`.
  - Reproduced the no-`desk/` check from a fresh `git archive` of `f9ffcdd736a5dea3813e12811d6a5db938b95fbd` with `desk/` deleted: in `ts/`, `bun install --frozen-lockfile`, `bun run typecheck`, `bun test packages/server` (147 pass, 0 fail), `bun run build`, and `./dist/atelier-desk --version` (`atelier-desk 0.13.0`) all exited 0.
- Checked PR #482 CI: `CI/changes`, `CI/desk` (including Playwright), and all four `Release/build` jobs passed; `CI/ts`, `CI/controls`, and `CI/evals` were still running at review time and are enforced by `atelier merge`.

### What was not checked

- `ts/service/install.sh` was not executed against any home directory or live service, per Scope and host rules.
- Playwright was not run locally (covered by passing `CI/desk` on PR #482).
