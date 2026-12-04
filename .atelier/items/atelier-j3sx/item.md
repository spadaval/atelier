---
schema: atelier.item
schema_version: 3
id: atelier-j3sx
title: Set the version to 0.9.0 and document reader-first rollout in CHANGELOG.md
status: building
mission: atelier-m17y
labels: []
priority: medium
blocked_by: []
implementers:
- thread:delegated-task:command%3Amcp%3Abdecbf5f-00c8-4e0c-a13d-f00d41a033be%3Adelegate-task%3A40d41dd9-353f-447a-9529-b60b85fe6c25
ready: null
trivial: null
caused_by: null
created_at: 2026-12-04T01:52:11.185331672Z
---

## Goal

All six delivery items of mission `atelier-m17y` (`atelier-ds10`, `atelier-8y7q`, `atelier-t7ry`, `atelier-nct8`, `atelier-7mw8`, `atelier-ck4r`) have merged to `master`, adding `verdict: conditional` (a new record enum spelling that `0.8.0` and older binaries reject), removing item code staleness in favor of a narrow post-approval requirements guard, and surfacing non-blocking post-approval branch changes in `merge`, `show`, and the Desk. Bump the workspace version from `0.8.0` to `0.9.0` and add the `0.9.0` entry to `CHANGELOG.md` covering every user- and agent-visible change since `0.8.0` (`cc97add1f..origin/master`) and giving the exact reader-first host upgrade order (without pushing a release tag or installing binaries).

## Done when

- [ ] The workspace version in `Cargo.toml` is `0.9.0`, `Cargo.lock` agrees (`cargo metadata --locked --format-version 1 > /dev/null` passes), and `atelier-desk` keeps its own version (`0.0.0`) matching the `0.8.0` bump convention (`atelier-fbte`).
- [ ] `CHANGELOG.md` has a `0.9.0` entry in the style of the `0.8.0` entry, written from `git log cc97add1f..origin/master --first-parent`, accurately describing all agent-, skill-, CLI-, Desk-, and extension-visible changes since `0.8.0` (including `atelier-m17y`, `atelier-56c7` `log --summary`/`--until`, and the skill/lead improvements landed since `0.8.0`).
- [ ] The `### Updating a host` section explains backward/forward compatibility clearly (`0.9.0` reads all `0.8.0` records as-is, while `verdict: conditional` is rejected by `0.8.0` and older binaries/readers) and spells out the exact reader-first upgrade order: update `atelier-desk` + Desk app, T3 Code extension, and repository CI pins (`ATELIER_REV`, e.g. `atelier-pv58`) BEFORE installing a `0.9.0` `atelier` binary that writes `verdict: conditional` (and notes where the deferred live eval item `atelier-f2ii` sits — before installing the binary that prints the new item review brief on a host, or after it by the human's explicit word — plus that symlinked skill checkouts on a host update when `master` is pulled).
- [ ] `git diff --check`, `atelier check`, and `cargo metadata --locked --format-version 1 > /dev/null` pass.

## Scope

In: `Cargo.toml`, `Cargo.lock`, `CHANGELOG.md`.
Out: pushing release tags, cutting GitHub releases, installing binaries on this host, or modifying unrelated repositories (`mission.md` Authority).
