---
schema: atelier.item
schema_version: 3
id: atelier-en75
title: Install atelier 0.12.0 CLI, rebuilt Desk, and updated T3 extension on hosts before migrating open items
status: open
mission: null
labels:
- needs-human
priority: high
blocked_by:
- atelier-eegm
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-10T21:31:22.142575321Z
---

## Goal

Upgrade the installed `atelier` CLI (from `0.10.0` to `0.12.0`), rebuild the Desk server, update external repository CI pins (including astromech's `ATELIER_REV` in `atelier-pv58`), and release/install the updated T3 Code extension bundle on home and work hosts.

Because `atelier 0.10.0` and `0.11.0` strictly require `## Done when` in `validate_item()`, this host upgrade must complete before `atelier-jz1b` migrates open items in this repository to `## Ready for review` (otherwise local pre-commit hooks and `atelier merge` on older host binaries will refuse the migrated records).

## Done when

- [ ] `atelier --version` reports `0.12.0` (built from `master` after `atelier-kdnh`'s release item merges) on home and work hosts.
- [ ] Desk server is rebuilt and running from `0.12.0`, and any external CI pins (such as `atelier-pv58`) are updated before those repos file items with `0.12.0`.
- [ ] Updated T3 Code extension bundle (with `Ready for review` labels) is released/installed if desired (safe in any order because `ItemPage.done_when` is unchanged on the JSON wire).
- [ ] This item is closed with the result so `atelier-jz1b` can start.

## Scope

Human host rollout and release-tagging step; no code edits in this repository. Close with `atelier publish close atelier-en75 "<result>"` once installed.
