---
schema: atelier.item
schema_version: 3
id: atelier-j3sx
title: Set the version to 0.9.0 and document reader-first rollout in CHANGELOG.md
status: changes_requested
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

- [x] The workspace version in `Cargo.toml` is `0.9.0`, `Cargo.lock` agrees (`cargo metadata --locked --format-version 1 > /dev/null` passes), and `atelier-desk` keeps its own version (`0.0.0`) matching the `0.8.0` bump convention (`atelier-fbte`).
- [x] `CHANGELOG.md` has a `0.9.0` entry in the style of the `0.8.0` entry, written from `git log cc97add1f..origin/master --first-parent`, accurately describing all agent-, skill-, CLI-, Desk-, and extension-visible changes since `0.8.0` (including `atelier-m17y`, `atelier-56c7` `log --summary`/`--until`, and the skill/lead improvements landed since `0.8.0`).
- [x] The `### Updating a host` section explains backward/forward compatibility clearly (`0.9.0` reads all `0.8.0` records as-is, while `verdict: conditional` is rejected by `0.8.0` and older binaries/readers) and spells out the exact reader-first upgrade order: update `atelier-desk` + Desk app, T3 Code extension, and repository CI pins (`ATELIER_REV`, e.g. `atelier-pv58`) BEFORE installing a `0.9.0` `atelier` binary that writes `verdict: conditional` (and notes where the deferred live eval item `atelier-f2ii` sits — before installing the binary that prints the new item review brief on a host, or after it by the human's explicit word — plus that symlinked skill checkouts on a host update when `master` is pulled).
- [x] `git diff --check`, `atelier check`, and `cargo metadata --locked --format-version 1 > /dev/null` pass.

## Scope

In: `Cargo.toml`, `Cargo.lock`, `CHANGELOG.md`.
Out: pushing release tags, cutting GitHub releases, installing binaries on this host, or modifying unrelated repositories (`mission.md` Authority).

## Report

The workspace now says 0.9.0, and `CHANGELOG.md` has a 0.9.0 entry that tells a host to update its readers before it installs a binary that writes `verdict: conditional`.

- `Cargo.toml` and `Cargo.lock`: `atelier-cli` and `atelier-core` move to 0.9.0. `atelier-desk` stays at 0.0.0, as `atelier-fbte` left it.
- `CHANGELOG.md`: the 0.9.0 entry follows the 0.8.0 entry's layout. I wrote it from the Reports and Done when lines of every item in `git log cc97add1f..origin/master --first-parent`: the six `atelier-m17y` items, `atelier-56c7` (`log --summary`, `--until`), `atelier-3km9` (lead merges, living `architecture.md`/`decisions.md`), the skill items `atelier-vc63`, `atelier-pncb` and `atelier-vth5`, and the repository-only changes `atelier-5vql` and `atelier-nw1j`. I left out record-only merges (`backlog/close-oqsz`, the mission plan and lead claim, `backlog/file-m17y-release`).
- `### Updating a host` gives the order: Desk at or after `c27adac5f`, an extension newer than `t3-extension-v0.3.0` or from a checkout at or after `c27adac5f`, and `ATELIER_REV` pins (`atelier-pv58`). Then `atelier-f2ii`, which runs before the install unless the human says otherwise. Then the binary. It also says when a symlinked skill checkout picks up the 7mw8 skill.

I checked the compatibility claim against a real 0.8.0 binary, built in debug from `cc97add1f` in a scratch clone, on a copy of `master` with one merged review flipped to `verdict: conditional`. `status`, `list`, `show <item>` and `show <mission>` exit 2 with `unknown variant 'conditional'`, `check` exits 1, and `log <item>` passes over the commit with a warning. The same build's `verdict --help` lists only `approve` and `changes`.

For the lead: the rollout order is already broken on this host. `~/.cargo/bin/atelier` was installed at 2026-12-03 20:39 local time from `~/projects/atelier`. It reports 0.8.0, but its `verdict --help` offers `conditional`, so it was built after `2e556157f`. The Desk at `~/.local/share/atelier-desk/` is from 2026-11-22 and cannot read a conditional review. Any reviewer on this host can write `verdict: conditional` now, and once one merges, the running Desk will fail on this repository until it is reinstalled. I installed nothing. No `verdict: conditional` record is on `master` yet (`git grep` finds the string only in prose).

Evidence on this branch: `cargo metadata --locked --format-version 1 > /dev/null`, `git diff --check` and `atelier check` pass. The last printed "Every record is valid: 299 items, 19 missions and config.toml."

### Responses

- 1-rprj.1: fixed in 06ecabee4
