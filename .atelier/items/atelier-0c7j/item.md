---
schema: atelier.item
schema_version: 3
id: atelier-0c7j
title: Update Desk and T3 extension for advisory plan reviews, answered plan findings, and structured front matter
status: open
mission: atelier-wrwr
labels: []
priority: high
blocked_by:
- atelier-s3s8
- atelier-wurt
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-04T04:04:36.065039626Z
---

## Goal

Keep `atelier-desk`, the Desk web app (`desk/`), the T3 Code extension (`t3-extension/`), and Desk documentation aligned with `atelier-isfl`, `atelier-s3s8`, and `atelier-wurt` so proposed missions accurately show round-1 review completion, answered/declined findings, and merge readiness, answered plan findings do not appear open forever on agreed missions, and Desk mission stops write through the config-gated structured writer.

## Done when

- [ ] `atelier-desk` exposes shared plan-review eligibility, answered/declined round-1 finding counts, and declined plan findings in Proposed / Mission / Disputed API responses, aligns amendment detection with core's shared policy, and renders answered round-1 plan findings as closed/discharged rather than permanently open.
- [ ] `atelier-desk`'s mission stop action routes through core's config-gated structured writer (`dropped_reason` when `structured_front_matter = true`, legacy `Dropped:` when `false`), and `atelier-desk` reads both legacy and structured YAML records seamlessly (including partial readability diagnostics without HTTP 500).
- [ ] Generated TypeScript API types (`desk/src/api/`), Desk UI views (`desk/`), T3 extension views (`t3-extension/`), `docs/architecture/desk.md`, and `docs/product/desk.md` are updated to match.
- [ ] `cargo test -p atelier-desk`, `desk/` (`pnpm typecheck`, `pnpm test`, `pnpm build`, `pnpm e2e`), and `t3-extension` (`pnpm typecheck`, `pnpm build`, `node t3-extension/run-tests.mjs`) pass.

## Scope

`crates/atelier-desk/`, `desk/`, `t3-extension/`, `docs/architecture/desk.md`, and `docs/product/desk.md`.
