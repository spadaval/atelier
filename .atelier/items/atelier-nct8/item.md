---
schema: atelier.item
schema_version: 3
id: atelier-nct8
title: Support conditional verdicts, discharged findings, and post-approval changes in Desk and T3 extension
status: building
mission: atelier-m17y
labels: []
priority: high
blocked_by:
- atelier-8y7q
- atelier-t7ry
implementers:
- thread:delegated-task:command%3Amcp%3Abdecbf5f-00c8-4e0c-a13d-f00d41a033be%3Adelegate-task%3Acdb4b0c1-2c18-4e6f-985c-0c46c5cf752a
ready: null
trivial: null
caused_by: null
created_at: 2026-12-03T22:47:30.867345458Z
---

## Goal

Ensure `atelier-desk`, the Desk web app (`desk/`), and the T3 Code extension (`t3-extension/`) accurately read and display conditional verdicts, open-condition status qualifiers, conditionally discharged findings, conditional history events, and non-blocking post-approval changes so host readers are fully ready before any `verdict: conditional` record is written.

## Done when

- [ ] `atelier-desk` exposes conditional verdict state, discharged finding state, open-condition needs, and post-approval `changed_since` data from `atelier-core`, with generated TypeScript types in `desk/src/api/` in sync (`atelier-desk` `tests/types.rs` passes).
- [ ] Desk UI (`Reviews.tsx`, `Item.tsx`, `findings.ts`, `mission.ts`, `Disputed.tsx`) renders `conditional` reviews distinctly (never falling back to "no verdict yet" or error tone), qualifies `approved` items while conditions remain open, renders discharged conditional findings apart from open and reviewer-confirmed findings, and reuses `ChangedSince` on approving item reviews for post-approval changes.
- [ ] `t3-extension` (`src/mission/model.ts`, `src/home/ProjectHome.tsx`, and tests) does not label an item with open conditions as "merging", shows the open-condition qualifier on loose started items on Project Home, and routes conditional verdict history subjects accurately instead of falling back to "building".
- [ ] `docs/architecture/desk.md` and `docs/product/desk.md` match the updated Desk API contract and UI behavior.
- [ ] Rust Desk tests, `desk/` tests, and `t3-extension` tests pass.

## Scope

In: `crates/atelier-desk/`, `desk/`, `t3-extension/`, `docs/architecture/desk.md`, `docs/product/desk.md`, and their test suites.
Out: installing Desk or releasing a `t3-extension-v*` tag (human/host rollout).
