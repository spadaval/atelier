---
schema: atelier.item
schema_version: 3
id: atelier-k2if
title: Validate the cutover, ship the Bun CLI and retire the Rust implementation
status: building
mission: atelier-lbf7
labels: []
priority: medium
blocked_by:
- atelier-femt
- atelier-65c9
- atelier-2k5x
- atelier-r56m
- atelier-kv6l
- atelier-tjyv
implementers:
- thread:delegated-task:command%3Amcp%3Aa220163b-847d-43b7-b343-96de02717dde%3Adelegate-task%3Aadb8f788-6d39-42ba-aa0a-0c80ec8873df
ready: null
trivial: null
caused_by: null
created_at: 2026-12-12T03:52:38.405579830Z
---

## Goal

Make the TypeScript implementation the one Atelier users build, test and install.

## Done when

- [ ] Remove superseded Rust components and obsolete guidance. Update hooks, CI, packaging, repository instructions, component descriptors and supported evaluations. Ensure development and release paths use the new implementation.
- [ ] Rehearse clean installation and rollback on disposable checkouts, including historical data. Validate the complete mission and standalone paths, both workflows, extensions, Desk and T3 together without a Rust runtime or build dependency.
- [ ] Record evidence and limitations, compatibility changes and upgrade instructions. Verify the old tool can land this change without weakening checks.
- [ ] Reconcile outstanding Rust items and intervening work as decisions.md describes. Exercise Pi and session hooks. Include an upgrade path for pinned source installs such as atelier-pv58.
- [ ] The cutover evidence compares next actions as well as states, with the negative cases from atelier-vl73, and lists the intended behaviour differences: the human's go-ahead on plans, who may set or drop work, and the per-clone trust of a project extension.

## Scope

No public release, host installation or destructive migration. Keep historical evidence accessible.
