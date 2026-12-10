---
schema: atelier.item
schema_version: 3
id: atelier-zc46
title: 'Prepare Atelier 0.12.0 release: version bump and CHANGELOG.md rollout notes'
status: building
mission: atelier-kdnh
labels: []
priority: high
blocked_by:
- atelier-eegm
implementers:
- thread:delegated-task:command%3Amcp%3Ac7049b0c-059d-4d28-a47f-ebb602c184d5%3Adelegate-task%3Ae4e28156-695c-4971-b6d8-44050aecf7b1
ready: null
trivial: null
caused_by: null
created_at: 2026-12-10T21:41:21.730783261Z
---

## Goal

Bump `atelier-core` and `atelier-cli` to `0.12.0` (`Cargo.toml`, `Cargo.lock`) and add the `[0.12.0]` entry to `CHANGELOG.md` so `atelier-en75` becomes eligible only once the `0.12.0` commit exists on `master`, without tagging or installing binaries (`decisions.md` Fork 3).

## Done when

- [ ] `Cargo.toml` and `Cargo.lock` set `atelier-core` and `atelier-cli` to `0.12.0` (`atelier-desk` stays `0.0.0`), and `target/debug/atelier --version` prints `atelier 0.12.0`.
- [ ] `CHANGELOG.md` includes a `[0.12.0]` entry summarizing branch-agnostic item updates (`set`, `drop`, `close`, finding settlement, merge guards, PR cleanup, drop recovery) and the `Done when` → `Ready for review` rename, explicitly warning that `0.12.0` writes `## Ready for review` which `0.10.0`/`0.11.0` refuse, and listing the host rollout order (`atelier-en75` CLI/Desk/CI-pin install including `atelier-pv58`, then `atelier-jz1b` open-item migration and `atelier-pm0z` live skill swap).
- [ ] No Git tag is pushed and no host binary is installed.
- [ ] `cargo fmt -- --check`, `cargo clippy --all-targets -- -D warnings`, `cargo nextest run --workspace`, and `target/debug/atelier check` pass.

## Scope

In: `Cargo.toml`, `Cargo.lock`, `CHANGELOG.md`.
Out: Pushing Git release tags, installing host binaries (`atelier-en75`), migrating open items (`atelier-jz1b`), or swapping `skills/agent-factory/` (`atelier-pm0z`).
