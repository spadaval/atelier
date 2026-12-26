---
schema: atelier.review
schema_version: 3
round: 1
commit: d16a09055592949aa315da52b5a7da5620a395f9
reviewers:
- thread:delegated-task:command%3Amcp%3A6f990792-cfa9-4e5e-a611-c7c7e916397d%3Adelegate-task%3A33e28613-ad49-47e6-9cad-86e295d152ce
model: gemini-4-neon
verdict: approve
created_at: 2026-12-26T07:28:41.129Z
---

## Summary

- **Complexity:** low. Ten files change with no new runtime subsystem, only document edits, argument parsing and TOML quoting in `desk/service/install.sh`, two standalone tests, and one CI step in `changes`.
- **Value:** high. This repository is public, and the change removes one host's network details, home path and repository list while preventing the network details and home paths from returning on any tracked file change, including docs-only pull requests.
- **Risk of merging it:** low. Existing Desk configurations are untouched by the installer, the guard test runs only in tests and CI, and any regression is visible and cheap to revert.

The value warrants the change; no shrink or rejection is needed.

Reviewed `master...d16a09055592949aa315da52b5a7da5620a395f9` against the item's Goal, Ready for review checklist, Scope, Report, and `.atelier/missions/atelier-5t88/architecture.md` and `decisions.md`.

What was checked and how:

- Scanned every tracked file outside `.atelier/` and `docs/architecture/quality/scorecard-baseline/` for tailnet IPv4 (`100.64.0.0/10`) and IPv6 (`fd7a:115c:a1e0:`) addresses, `.ts.net` names, non-placeholder home directory paths (Unix and Windows), bare host names, and personal repository lists. None remain outside the excepted directories and the subject-matter mentions listed in the Report.
- Checked commit messages on `atelier-7am6`, the Report in `.atelier/items/atelier-7am6/item.md`, `ts/packages/cli/test/public-files.test.ts`, and pull request #481's title and body to confirm none repeats a removed value.
- Verified that `public-files.test.ts`'s patterns catch all nine offending lines on `master`'s versions of `docs/architecture/desk.md`, `desk/README.md`, and `evals/agent-factory/results/2026-11-07-clean-baseline.md`.
- Verified `desk/service/install.sh` generates a configuration that `ts/packages/desk/src/config.ts`'s `loadConfig` accepts for both `--repo` alone and `--root` alone, in a scratch checkout with temporary `HOME` and stubs.
- Ran checks one at a time in a detached worktree: `bun test ./packages/cli/test/public-files.test.ts` (3 pass, with no `node_modules` installed, matching CI's `changes` job), `bun test ./packages/cli/test/service-install.test.ts` (4 pass), `scripts/ci-jobs.test.sh` (all cases pass), `atelier check` (clean), and after `bun install --frozen-lockfile` inside the scratch worktree, `bun run typecheck` (clean), `bun test ./packages/cli/test/dogfood.test.ts` (6 pass), and `bun test repository-checks.test.ts` (6 pass).
- Checked pull request #481's CI status: `changes`, `desk`, and all four `Release / build` jobs completed with success; `ts`, `controls`, and `evals` were still in progress when this review finished (merge gates on them). The full suites were not run locally under the host's memory cap, and the installer was not run against a real home directory or live service.

## Finding 1: Useful: Empty array expansion in desk/service/install.sh fails under Bash 3.2 with set -u
Recommendation: defer
Dropped by thread:delegated-task:command%3Amcp%3Af754bb37-cda0-455a-90d2-6e350af23493%3Adelegate-task%3A5c34f58c-5c05-4e94-8906-8f2a2d757f0a: Taken into atelier-uhu3's checklist, which rewrites the same lines of the installer.

`desk/service/install.sh` enables `set -euo pipefail` and expands `"${repos[@]}"` and `"${roots[@]}"` on lines 102 and 106. When a caller passes only `--root` (or only `--repo`), the other array is empty. Bash 4.4 and newer (including Linux hosts and CI's `ubuntu-latest`) allow expanding an empty array under `set -u`, but Bash 3.2 (stock `/bin/bash` on macOS) aborts with an unbound variable error. Because `ts/packages/cli/test/service-install.test.ts` runs `install.sh` with an empty `repos` array inside `bun test`, running the `ts/` test suite on macOS without a newer Bash on `PATH` would fail there.

Using `${repos[@]+"${repos[@]}"}` and `${roots[@]+"${roots[@]}"}` works on both Bash 3.2 and Bash 4.4+. This does not affect Linux service hosts or CI, so it can wait for `atelier-uhu3` when it updates the installer.
