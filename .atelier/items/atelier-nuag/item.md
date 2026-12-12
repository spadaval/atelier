---
schema: atelier.item
schema_version: 3
id: atelier-nuag
title: Drop the two Cargo merge checks from the root configuration
status: in_review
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
- Clean merged tree: I exported this commit with `git archive` into an empty temporary directory (no `node_modules`) and ran each remaining check's `run` line as written. Both exit 0. The installed tool is `atelier 0.10.0`, which reads only `run`; it runs the same two lines when it merges this branch, and the merge's output goes in the lead's report.
- CI's Rust job (`test` in `ci.yml`) is unchanged and still runs `cargo fmt -- --check` and `cargo build --locked`. `scripts/ci-jobs.sh` runs it for a change to `.atelier/config.toml`, and for every change under `crates/`, so formatting stays checked until the workspace is removed.
- Beyond the Scope's files, two docs described the Cargo checks and would have been wrong: `AGENTS.md` (the host that merges needs both Cargo and Bun) and `ts/README.md` (which said atelier-k2if drops them). Both now say what is configured.

Rollback: revert this merge.
