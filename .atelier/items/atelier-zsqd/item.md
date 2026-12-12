---
schema: atelier.item
schema_version: 3
id: atelier-zsqd
title: Remove the Rust workspace and its CI, keeping the recorded parity evidence readable
status: building
mission: atelier-lbf7
labels: []
priority: medium
blocked_by:
- atelier-43ls
- atelier-dmqp
- atelier-b5ms
- atelier-gfm4
- atelier-nuag
implementers:
- thread:delegated-task:command%3Amcp%3Aa3fc072a-0f3f-4efe-84e2-a200a09a3c0f%3Adelegate-task%3A769b63c5-9e84-4286-86ad-0d2cb549588d
ready: null
trivial: null
caused_by: null
created_at: 2026-12-12T14:34:36.958529498Z
---

## Goal

The repository builds, tests and ships without a Rust toolchain. The Rust workspace and every job, file and check that served it are gone, while what it proved stays readable.

## Done when

- [ ] `crates/`, `Cargo.toml`, `Cargo.lock`, `rust-toolchain.toml`, `dist-workspace.toml`, Cargo entries in `.github/dependabot.yml` and the Rust jobs and steps in `.github/workflows/` are removed. `scripts/ci-jobs.sh` and its test no longer name a Rust job or path.
- [ ] The parity comparisons that built a Rust baseline in CI keep their recorded results in the repository, readable without a Rust build, and the tests that compared live against Rust either read that record or are listed as retired.
- [ ] Component descriptors for the removed crates are deleted, and the remaining descriptors' `watch` lists name no removed path. `atelier check` passes.
- [ ] Docs that tell a reader to run Cargo (`AGENTS.md`, `README.md`, `CONTRIBUTING.md`, `docs/`) point to the Bun commands, and `docs/design.md` records that the Rust implementation was retired and where its history lives.
- [ ] The installed 0.10.0 tool lands this merge with every remaining check running, as the Report shows.

## Scope

Removal and the docs that name what was removed. No behaviour changes in `ts/`. Rollback is by reverting this merge.
