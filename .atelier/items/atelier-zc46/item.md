---
schema: atelier.item
schema_version: 3
id: atelier-zc46
title: 'Prepare Atelier 0.12.0 release: version bump and CHANGELOG.md rollout notes'
status: in_review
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

- [x] `Cargo.toml` and `Cargo.lock` set `atelier-core` and `atelier-cli` to `0.12.0` (`atelier-desk` stays `0.0.0`), and `target/debug/atelier --version` prints `atelier 0.12.0`.
- [x] `CHANGELOG.md` includes a `[0.12.0]` entry summarizing branch-agnostic item updates (`set`, `drop`, `close`, finding settlement, merge guards, PR cleanup, drop recovery) and the `Done when` → `Ready for review` rename, explicitly warning that `0.12.0` writes `## Ready for review` which `0.10.0`/`0.11.0` refuse, and listing the host rollout order (`atelier-en75` CLI/Desk/CI-pin install including `atelier-pv58`, then `atelier-jz1b` open-item migration and `atelier-pm0z` live skill swap).
- [x] No Git tag is pushed and no host binary is installed.
- [x] `cargo fmt -- --check`, `cargo clippy --all-targets -- -D warnings`, `cargo nextest run --workspace`, and `target/debug/atelier check` pass.

## Scope

In: `Cargo.toml`, `Cargo.lock`, `CHANGELOG.md`.
Out: Pushing Git release tags, installing host binaries (`atelier-en75`), migrating open items (`atelier-jz1b`), or swapping `skills/agent-factory/` (`atelier-pm0z`).

## Report

The workspace is at 0.12.0, and `CHANGELOG.md` says what a host must do before anyone files an item with it. `Cargo.toml` sets the workspace version, so `atelier-core` and `atelier-cli` read 0.12.0 in `Cargo.lock`, and `atelier-desk` stays 0.0.0. `target/debug/atelier --version` prints `atelier 0.12.0`. No tag was made or pushed, and nothing was installed.

The `[0.12.0]` entry covers updates on any merging branch (`set`, `drop`, `close`, `new --from`, finding settlement), the merge guards, pull-request cleanup, drop recovery, and the rename to `## Ready for review`. Its rollout order is `atelier-en75` (every host's CLI, the Desk, CI pins including `atelier-pv58`, the optional extension), then `atelier-jz1b` and `atelier-pm0z`.

I checked the incompatibility warning against the installed 0.10.0 in a scratch clone with one item renamed to `## Ready for review`. `atelier check` exits 1 with "Done when: the item has no `## Done when` section", and `check --hook pre-commit` refuses the staged item. `list`, `status` and `show` still run. `merge` in 0.10.0 and in 0.11.0 (`records_at`) validates every record in the merged tree. So one such item on a base refuses every older merge in that repository. The entry says so, and tells readers not to file with 0.12.0 until every reader of the repository is upgraded.

For the lead: `atelier-pv58` asks astromech's pin to reach a commit "at or after 3f97eaae8". Astromech's CI runs `atelier check`, so after 0.12.0 its pin must reach the 0.12.0 merge commit, or its first new item fails CI. The changelog says this. The item's own checklist still names 3f97eaae8 and should be updated outside this item's scope.

Checks: `cargo fmt -- --check`, `cargo clippy --all-targets -- -D warnings`, `cargo nextest run --workspace` (691 passed, 1 skipped by default) and `target/debug/atelier check` passed. The check's three empty-Why warnings were already there.
