---
schema: atelier.item
schema_version: 3
id: atelier-7mw8
title: Update item review brief, Agent Factory skill, and docs for conditional approvals
status: building
mission: atelier-m17y
labels: []
priority: high
blocked_by:
- atelier-8y7q
- atelier-t7ry
implementers:
- thread:delegated-task:command%3Amcp%3Abdecbf5f-00c8-4e0c-a13d-f00d41a033be%3Adelegate-task%3Ab33a07e2-f62c-450e-8723-c3d3bb9a95f8
ready: null
trivial: null
caused_by: null
created_at: 2026-12-03T22:47:30.961595113Z
---

## Goal

Give item reviewers a crisp, calibrated verdict choice in the CLI brief without bloating `roles/reviewer.md`, steer implementers cleanly through conditional fixes vs. rebuttals, and update Atelier's skill and documentation to match the new conditional-approval and post-approval-staleness behavior.

## Done when

- [ ] The item review brief in `crates/atelier-cli/src/output.rs` (kept separate from the plan review brief) presents `atelier verdict conditional` with the checkability criterion (*use `conditional` only when every remaining fix has one specified outcome you would accept without reading, verified by the diff alone or a named check `merge` runs; default `Critical:` and any finding requiring edits to `Goal`, `Done when`, or `Scope` to `changes`*) and `verdict_recorded` prints accurate next steps for `conditional`.
- [ ] `skills/agent-factory/roles/implementer.md` guides implementers through conditional findings (`fixed in <commit>` then `atelier merge` directly, not `atelier submit`; `rebutted:` → `submit`; `not built:` → lead), while `skills/agent-factory/SKILL.md` and `docs/product/agent-factory.md` accurately account for reviewer-authorized conditional discharge without adding unverified review checklists to `roles/reviewer.md`.
- [ ] `AGENTS.md`, `README.md`, `docs/product.md`, and `docs/design.md` match the shipped binary for `verdict conditional`, the narrow post-approval requirements guard, `atelier-t7ry`'s clipboard post-approval visibility, and the removal of item code staleness (recorded in `## Decisions` and `## Tried and removed`), and remaining stale-approval wording in CLI output/hints is cleaned up.
- [ ] `cargo test --workspace`, `atelier check`, local `./evals/agent-factory/test.sh` against the built binary, relative doc/skill link checks, and `git diff --check` pass.

## Scope

In: `crates/atelier-cli/src/output.rs` (brief/verdict text), `skills/agent-factory/`, `AGENTS.md`, `README.md`, `docs/product.md`, `docs/design.md`, `docs/product/agent-factory.md`.
Out: live LLM evaluation runs (`atelier-f2ii`), Desk docs (`atelier-nct8`), and version bump / `CHANGELOG.md` (handled in closing mission item once all delivery items merge).
