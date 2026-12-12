---
schema: atelier.item
schema_version: 3
id: atelier-nuag
title: Drop the two Cargo merge checks from the root configuration
status: open
mission: atelier-lbf7
labels: []
priority: medium
blocked_by: []
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-12T14:34:36.873686297Z
---

## Goal

The installed tool can still land the merge that removes the Rust workspace, because the root merge checks no longer run Cargo. This merge only deletes the two Cargo checks; atelier-szn3 proved the order.

## Done when

- [ ] `.atelier/config.toml` holds no Cargo merge check, and its comment says why they went. The Bun merge checks are unchanged.
- [ ] `ts/packages/delivery/test/repository-checks.test.ts` and any test that reads the root checks pass on the new configuration, and the Report shows the installed 0.10.0 tool running the remaining checks on a clean merged tree with no `node_modules`.
- [ ] CI's Rust job still runs `cargo fmt -- --check` until atelier-zsqd removes the workspace, so no format check is lost in between.

## Scope

`.atelier/config.toml` and the tests that read it. Nothing else.
