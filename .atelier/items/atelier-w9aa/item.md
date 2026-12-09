---
schema: atelier.item
schema_version: 3
id: atelier-w9aa
title: Set the version to 0.11.0 and document the components rollout in CHANGELOG.md
status: building
mission: atelier-8sic
labels: []
priority: medium
blocked_by:
- atelier-8zsg
implementers:
- thread:delegated-task:command%3Amcp%3Ad62e278a-9288-45f4-8b8e-89783765365f%3Adelegate-task%3A56e0fabc-0ee2-43f0-b293-67b24759f23e
ready: null
trivial: null
caused_by: null
created_at: 2026-12-09T00:50:45.186282901Z
---

## Goal

Close out mission `atelier-8sic` as a release: bump Atelier's workspace version from `0.10.0` to `0.11.0` (leaving `atelier-desk` at `0.0.0`) and add the `0.11.0` section to `CHANGELOG.md`. The section says what the mission shipped, what changes for a repository that does not opt in, and the binary-first order in which hosts, the Desk and pinned CI must be upgraded before any repository sets `components = true` or gives a root `[[merge_check]]` a `name`, `cwd` or `paths`. Do not push a release tag or install host binaries, the Desk, or the extension.

## Done when

- [ ] `Cargo.toml` sets `[workspace.package].version = "0.11.0"` and `Cargo.lock` updates `atelier-core` and `atelier-cli` to `0.11.0` while `atelier-desk` stays `0.0.0`; `cargo build --locked -p atelier-cli` produces `target/debug/atelier --version` reporting `0.11.0`.
- [ ] `CHANGELOG.md` has a `[0.11.0]` section that leads with what a reader gains, in the voice of the `0.10.0` entry, and covers: in-tree `atelier-component.toml` descriptors behind `components = true`; root `[[merge_check]]` `name`, `cwd` and `paths`; diff-scoped merge checks with component `setup`, the four reported outcomes and no merged checkout when nothing is selected; component standards in the `atelier review` brief and the non-blocking post-approval notice; `atelier affected`, the `Components:` line in `atelier show` and `atelier log --component`; and descriptor validation in `atelier check`, the pre-commit hook and `atelier merge`.
- [ ] The section states every change that reaches a repository which has not opted in, each checked against the merged code and the items' Reports rather than copied from this list: `ATELIER_SKIP` names a check only when the check's colon is followed by a space or the end, and a reason is read left to right taking the longest identity at each boundary; `atelier check`, the pre-commit hook and `atelier merge` validate every `atelier-component.toml` present even with `components` unset, and refuse one at the repository root or under `.atelier/`; root merge checks are validated when the config is read (non-empty `run`, unique identities except byte-identical unnamed ones); merge diffs count submodule changes whatever Git's ignore settings say.
- [ ] The section has an "Updating a host" list in the `0.10.0` entry's form giving the binary-first order: no record-schema change, so records and hooks stay; `components = true` and root `name`/`cwd`/`paths` make a 0.10.0 or older reader refuse the config outright, so every reader of a repository (each host's CLI, the Desk server, and pinned CI such as astromech's `ATELIER_REV`, tracked in `atelier-pv58`) is upgraded before that repository opts in; the symlinked `skills/agent-factory/` on this host goes live with `master`, so the CLI is installed in the same step; and `atelier` itself opts in through `atelier-oz72`, after the rollout.
- [ ] `cargo fmt -- --check`, `cargo clippy --all-targets --locked -- -D warnings`, `cargo metadata --locked --format-version 1 > /dev/null`, and `target/debug/atelier check` pass; no release tag is pushed and no host binary, Desk, or extension is installed.

## Scope

In: `Cargo.toml`, `Cargo.lock`, and `CHANGELOG.md`.
Out: setting `components = true` in `.atelier/config.toml` (`atelier-oz72`), `.github/workflows/ci.yml`, release tags, installing anything, and other repositories.
