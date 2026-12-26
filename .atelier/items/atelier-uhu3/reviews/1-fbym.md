---
schema: atelier.review
schema_version: 3
round: 1
commit: bd5fc67fbfb8723e7b0435d784eb81a778e4104c
reviewers:
- thread:delegated-task:command%3Amcp%3A6f990792-cfa9-4e5e-a611-c7c7e916397d%3Adelegate-task%3A49df116c-ba1b-4e0c-9dab-23a4e883a7d7
model: gemini-4-neon
verdict: approve
created_at: 2026-12-26T08:24:46.426Z
---

## Summary

- **Complexity:** medium, touching build, release, installer, systemd unit, tests and documentation, including `--no-build`, `--listen`, and unit-swap logic in `ts/service/install.sh`, while leaving routes and configuration keys unchanged.
- **Value:** high, the mission outcome requires the server to stand under `atelier-server` with documented swap and rollback before durable follow-up cards are added.
- **Risk of merging it:** low, HTTP routes, response shapes and configuration keys are unchanged, the installer leaves every `atelier-desk` file intact, and a host can roll back with two `systemctl` commands.

Value outweighs complexity and risk.

### What was checked

- Read the full diff (`master...bd5fc67fb`) against the item's Ready for review checklist and `.atelier/missions/atelier-5t88/architecture.md`.
- Checked every tracked occurrence of `atelier-desk` and `atelier_desk` outside `.atelier/` with `git grep`; each remaining mention is listed in the Report and kept on purpose (rollback, upgrade docs, history, `x-atelier-desk` header, or `desk/`'s own names).
- Checked `docs/architecture/server.md` against `ts/packages/server/src/config.ts`, `ts/service/install.sh`, `ts/service/atelier-server.service`, and cross-links in `docs/architecture/desk.md`, `docs/upgrade.md`, `CHANGELOG.md`, `README.md`, `AGENTS.md`, `ts/README.md`, and `docs/index.md`.
- Verified locally (one command at a time, using a scratch `TMPDIR` and an ephemeral loopback port):
  - `bun run typecheck` (exit 0)
  - `bun run build` -> wrote `ts/dist/atelier` and `ts/dist/atelier-server`
  - `ts/dist/atelier-server --version` -> `atelier-server 0.13.0`
  - `grep -aqF -- "$(git rev-parse HEAD)" ts/dist/atelier-server` -> matched, confirming `--no-build`'s `installed()` check works on a real compiled binary
  - `ts/dist/atelier-server --config` on `127.0.0.1:0` -> printed `atelier-server: built from bd5fc67fbfb8723e7b0435d784eb81a778e4104c, serving on http://127.0.0.1:<port>`
  - `bun test packages/cli/test/service-install.test.ts` (11 pass)
  - `bun test packages/cli/test/install.test.ts` (2 pass)
  - `bun test packages/cli/test/public-files.test.ts` (3 pass)
  - `bun test packages/cli/test/dogfood.test.ts` (6 pass)
  - `bun test packages/server/test` (149 pass across 12 files, including `config.test.ts`, `news.test.ts`, `contract.test.ts`, `stop-forge.test.ts`, and `no-desk-dependency.test.ts`)
  - `scripts/ci-jobs.test.sh` (all pass) and `ts/service/notify-mail.test.sh` (`ok`)
  - `bun scripts/rehearse.ts` (all steps ok; Rust rollback skipped without `--rust`)
- Checked PR #484 on GitHub: all four `Release/build` targets (`linux-x64`, `linux-arm64`, `darwin-arm64`, `darwin-x64`), `CI/changes`, and `CI/desk` passed.

### Not checked

- Live installation, systemd unit swap/rollback on a real host, macOS, and Bash 3.2 execution (covered by the static empty-array check in `service-install.test.ts` and the author's Bash 3.2.57 run).
- `CI/ts`, `CI/controls`, and `CI/evals` were still running on PR #484 at review time; `atelier merge` gates on them passing.
