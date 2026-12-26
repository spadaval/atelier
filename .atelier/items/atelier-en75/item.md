---
schema: atelier.item
schema_version: 3
id: atelier-en75
title: Install atelier 0.12.0 CLI, rebuilt Desk, and updated T3 extension on hosts before migrating open items
status: dropped
mission: null
labels: []
priority: high
blocked_by:
- atelier-zc46
- atelier-7w9s
- atelier-pv58
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-10T21:31:22.142575321Z
---

## Goal

Upgrade the installed `atelier` CLI (from `0.10.0` to `0.12.0`), rebuild the Desk server, update external repository CI pins (including astromech's `ATELIER_REV` in `atelier-pv58`), and release/install the updated T3 Code extension bundle on home and work hosts.

Because `atelier 0.10.0` and `0.11.0` strictly require `## Done when` in `validate_item()`, and because `skills/agent-factory/` is symlinked live from `master` across all repositories on this host, this host upgrade must complete before `atelier-jz1b` migrates open items in this repository and before `atelier-pm0z` swaps the live skill wording to `Ready for review`.

## Done when

- [ ] `atelier --version` reports `0.12.0` (built from `master` after `atelier-zc46` merges) on home and work hosts.
- [ ] Desk server is rebuilt and running from `0.12.0`, and any external CI pins (such as `atelier-pv58`) are updated before those repos file items with `0.12.0`.
- [ ] Updated T3 Code extension bundle (with `Ready for review` labels) is released/installed if desired (safe in any order because `ItemPage.done_when` is unchanged on the JSON wire).
- [ ] This item is closed with the result so `atelier-jz1b` and `atelier-pm0z` can start.

## Scope

Human host rollout and release-tagging step; no code edits in this repository. Close with `atelier publish close atelier-en75 "<result>"` once installed.

## After the cutover (2026-12-12)

Facts for whoever decides this; nothing here is decided. `0.12.0` is the Rust tool, and since atelier-zsqd `master` no longer holds its source: the last commit with `crates/` is 694df136d, which a host builds `0.12.0` (or later Rust) from. A build of `master` now gives the Bun CLI (`ts/packages/cli`, version `0.13.0`) and the Bun Desk service, installed with `bun scripts/install.ts --prefix <dir>` from `ts/` (`ts/README.md`). The first Done when line names `master`, which no longer gives `0.12.0`.

## No longer waits on a person (2026-12-24, atelier-6bt0)

The home host runs the Bun `atelier` 0.13.0 since 2026-12-24, which reads both checklist headings, so the first Done when line is met there by a later release. What is left is the work host (atelier-7w9s) and astromech's pin (atelier-pv58), which now block this item. Close it once both are done.

## Report

Dropped: Another item covers what is left. The home host runs the 0.13.0 CLI and Desk since 2026-12-24, which read both checklist headings; astromech's CI pin moved (atelier-pv58); the T3 extension it would release was deleted in 0b0651a21. Only the work host remains, and atelier-7w9s converts it. atelier-jz1b, atelier-pm0z, atelier-si4v and atelier-zmho needed only the home host, so their blocker is cleared on this branch.
