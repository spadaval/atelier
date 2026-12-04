---
schema: atelier.item
schema_version: 3
id: atelier-1luf
title: Set the version to 0.10.0 and document the rollout in CHANGELOG.md
status: in_review
mission: atelier-wrwr
labels: []
priority: high
blocked_by: []
implementers:
- thread:delegated-task:command%3Amcp%3A5d096ad4-7f38-4d7e-ab43-e35a8e69fffc%3Adelegate-task%3Aa5f9265c-b458-4d63-9c7e-0cecde52d4ac
ready: null
trivial: null
caused_by: null
created_at: 2026-12-04T07:52:47.345598070Z
---

## Goal

Bump Atelier's workspace version from `0.9.0` to `0.10.0` (leaving `atelier-desk` at `0.0.0`) and add the `0.10.0` section to `CHANGELOG.md` covering every change shipped in `atelier-wrwr` (and `atelier-nk2b`), zero record-schema breaks for older host binaries and repo CI pins (`astromech`), and the host upgrade order (including this machine's symlinked `skills/agent-factory/` needing `atelier 0.10.0` installed). Do not push a release tag or install host binaries, Desk, or extension.

## Done when

- [x] `Cargo.toml` sets `[workspace.package].version = "0.10.0"` and `Cargo.lock` updates `atelier-core` and `atelier-cli` to `0.10.0` while `atelier-desk` stays `0.0.0`; `cargo build --locked -p atelier-cli` produces `target/debug/atelier --version` reporting `0.10.0`.
- [x] `CHANGELOG.md` has a `[0.10.0]` section covering: advisory round-2+ plan reviews (2 completed round-1 verdicts + answered findings, removal of plan staleness and `two-split-rounds`, 1-reviewer post-merge amendments with `mission.md` deletion guard), `atelier respond` (`### Responses` and `## Plan responses`), auto-trimmed Markdown writes, expanded CI reuse and record-only CI skip, `atelier publish` and `atelier prune` + ownership-based post-merge cleanup, Desk and T3 extension alignment, docs/skill/eval updates, zero record-schema breaks for `0.9.0`/`0.8.0` readers and CI pins (noting `0.9.0`'s `verdict: conditional` reader-first requirement still applies when upgrading directly from `0.8.0`), and the host rollout order (including symlinked `skills/agent-factory/`).
- [x] `cargo fmt -- --check`, `cargo clippy --all-targets --locked -- -D warnings`, `cargo metadata --locked --format-version 1 > /dev/null`, and `target/debug/atelier check` pass; no release tag is pushed and no host binary, Desk, or extension is installed.

## Scope

`Cargo.toml`, `Cargo.lock`, and `CHANGELOG.md`.

## Report

The locked CLI build reports `atelier 0.10.0`. Cargo changed only the
`atelier-cli` and `atelier-core` package versions in the lockfile. The
Desk package stays at `0.0.0`.

The release notes cover the eight implementation items merged since
0.9.0, including the CLI help and the Desk's treatment of amendments.
The host instructions pair the CLI install with the pull that updates
the symlinked Agent Factory skill and carry forward the reader-first
rollout for a host upgrading from 0.8.0.

In a temporary checkout of the 0.8.0 records, the new CLI wrote a plan
answer with `respond 1-0pno.1 --fixed`. The 0.8.0 (`cc97add1f`) and
0.9.0 (`05fcbd6de`) release binaries each passed `atelier check` on
the resulting 284 items and 18 missions and read the answered mission
with `atelier show atelier-61gh`.

Formatting, all-target locked Clippy, locked metadata, the locked CLI
build and the built binary's repository check all passed. The check
reported the existing empty Why sections on three missions. Verification
used checkout builds only. No release tag or host installation was made.
