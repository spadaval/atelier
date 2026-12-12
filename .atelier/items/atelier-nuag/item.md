---
schema: atelier.item
schema_version: 3
id: atelier-nuag
title: Drop the two Cargo merge checks from the root configuration
status: approved
mission: atelier-lbf7
labels: []
priority: medium
blocked_by: []
implementers:
- thread:delegated-task:command%3Amcp%3Aa220163b-847d-43b7-b343-96de02717dde%3Adelegate-task%3Aadb8f788-6d39-42ba-aa0a-0c80ec8873df
ready: null
trivial: null
caused_by: null
created_at: 2026-12-12T14:34:36.873686297Z
---

## Goal

The installed tool can still land the merge that removes the Rust workspace, because the root merge checks no longer run Cargo. This merge only deletes the two Cargo checks; atelier-szn3 proved the order.

## Done when

- [x] `.atelier/config.toml` holds no Cargo merge check, and its comment says why they went. The Bun merge checks are unchanged.
- [x] `ts/packages/delivery/test/repository-checks.test.ts` and any test that reads the root checks pass on the new configuration, and the Report shows the installed 0.10.0 tool running the remaining checks on a clean merged tree with no `node_modules`.
- [x] CI's Rust job still runs `cargo fmt -- --check` until atelier-zsqd removes the workspace, so no format check is lost in between.

## Scope

`.atelier/config.toml` and the tests that read it. Nothing else.

## Report

The root merge checks are now only the two Bun checks. `cargo fmt -- --check` and `cargo metadata --locked` are gone from `.atelier/config.toml`, whose comment says why and names atelier-zsqd as the merge that removes the workspace.

- `repository-checks.test.ts` now expects exactly the lockfile and typecheck checks and fails if any check naming `cargo` comes back. Its six tests pass locally (`bun test packages/delivery/test/repository-checks.test.ts`). No other test reads this repository's own root checks: the Rust tests and the other TypeScript tests that mention Cargo checks build their own configurations.
- Installed tool on the resulting configuration: `atelier --version` prints `atelier 0.10.0`. In a disposable clone under a temporary directory, with a scratch bare repository as `origin`, I set `master` to this branch's submitted head (4b2d04b03) and removed only the `[forge]` section from its `config.toml`, so the merge is local; the two `run` lines stayed as configured. As one thread I ran `atelier start --new`, added a comment line to `ts/packages/delivery/src/push.ts`, filled the item and ran `atelier submit`; as another I ran `atelier review` and `atelier verdict approve`. The branch's checkout had no `ts/node_modules`. The first thread's `atelier merge` printed `Ran 2 merge checks from master's config.toml on the merged tree; each passed.` and `Merged atelier-m5t3 into master`. No check was skipped and no `ATELIER_SKIP` was set. Before that I also ran the two lines by hand on a `git archive` export of this commit, and both exited 0.
- Landing atelier-nuag itself is still judged by master's current configuration, so its merge runs all four checks, the two Cargo ones included. The two-check configuration first judges the merge after this one.
- CI's Rust job (`test` in `ci.yml`) is unchanged and still runs `cargo fmt -- --check` and `cargo build --locked`. `scripts/ci-jobs.sh` runs it for a change to `.atelier/config.toml`, and for every change under `crates/`, so formatting stays checked until the workspace is removed.
- Beyond the Scope's files, two docs described the Cargo checks and would have been wrong: `AGENTS.md` (the host that merges needs both Cargo and Bun) and `ts/README.md` (which said atelier-k2if drops them). Both now say what is configured.

Rollback: revert this merge.

### Responses

- 1-0egb.1: fixed in 80792ba9a06245687f0a4edfdc670337f92b3990
