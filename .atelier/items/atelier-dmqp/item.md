---
schema: atelier.item
schema_version: 3
id: atelier-dmqp
title: Remove the client fallbacks for the Rust Desk and test Desk, T3 and Pi against the Bun service alone
status: building
mission: atelier-lbf7
labels: []
priority: medium
blocked_by:
- atelier-43ls
implementers:
- thread:delegated-task:command%3Amcp%3A829a2ea2-96d4-4a45-95ec-3cefb4c79f67%3Adelegate-task%3Ac402dfcc-ba27-4f9d-8d53-fc20c01edea8
ready: null
trivial: null
caused_by: null
created_at: 2026-12-12T14:34:36.700282537Z
---

## Goal

The Desk's app, the T3 Code extension and Pi's extension read only the Bun Desk service and CLI, so their code stops carrying a second path for the Rust backend.

## Done when

- [ ] Each fallback listed in atelier-uzmq's Report, in `pi-extension/README.md` and in `desk/src/served.ts` is removed, and the fields it guessed are required in `desk/src/api/`. `desk/src/api/` is owned by `ts/packages/desk` (no longer generated from `crates/atelier-desk`), and a test fails when the service's responses and those types disagree.
- [ ] The Desk service's stated differences from Rust (times end in `Z`, item `ready` is null, `passed_over` is empty, mission history `action` is the subject's first word, `can_stop`) are each closed or listed in `docs/product/desk.md` as intended, with the reason.
- [ ] CI's `extension` job runs the T3 Code extension's tests against the Bun `atelier-desk` alone and builds no Rust. Pi's extension calls `atelier status --json` and its tests pass against the Bun build.
- [ ] The Desk's stop action and the T3 Code extension are exercised end to end against the Bun service on a disposable repository, and the result is in the Report.

## Scope

`desk/`, `t3-extension/`, `pi-extension/`, `ts/packages/desk` and the CI jobs that test them. Deleting the Desk's T3-only pages stays with atelier-yy4j.
