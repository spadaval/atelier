---
schema: atelier.item
schema_version: 3
id: atelier-0c7j
title: Update Desk and T3 extension for advisory plan reviews and answered plan findings
status: building
mission: atelier-wrwr
labels: []
priority: high
blocked_by:
- atelier-s3s8
- atelier-wurt
implementers:
- thread:delegated-task:command%3Amcp%3A5d096ad4-7f38-4d7e-ab43-e35a8e69fffc%3Adelegate-task%3Aa31f853c-398b-499f-9457-bbd8c0c6b53e
ready: null
trivial: null
caused_by: null
created_at: 2026-12-04T04:04:36.065039626Z
---

## Goal

Keep `atelier-desk`, the Desk web app (`desk/`), the T3 Code extension (`t3-extension/`), and Desk documentation aligned with `atelier-s3s8` and `atelier-wurt` so proposed missions accurately show round-1 review completion, answered/declined finding counts, and merge readiness, answered plan findings close cleanly rather than staying open forever on agreed missions, and Desk amendment detection matches core's policy.

## Done when

- [ ] `atelier-desk` exposes shared plan-review eligibility, answered/declined round-1 finding counts, and declined plan findings in Proposed, Mission, and Disputed API responses, aligns amendment detection with core's shared policy, and renders answered plan findings as closed/discharged rather than permanently open on agreed missions.
- [ ] Generated TypeScript API types (`desk/src/api/`), Desk UI views (`desk/`), T3 extension views (`t3-extension/`), `docs/architecture/desk.md`, and `docs/product/desk.md` are updated to match.
- [ ] `cargo test -p atelier-desk`, `desk/` (`pnpm typecheck`, `pnpm test`, `pnpm build`, `pnpm e2e`), and `t3-extension` (`pnpm typecheck`, `pnpm build`, `node t3-extension/run-tests.mjs`) pass.

## Scope

`crates/atelier-desk/`, `desk/`, `t3-extension/`, `docs/architecture/desk.md`, and `docs/product/desk.md`.
