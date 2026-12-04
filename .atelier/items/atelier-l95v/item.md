---
schema: atelier.item
schema_version: 3
id: atelier-l95v
title: Update docs, Agent Factory skill, and eval harness for advisory plan reviews, atelier respond, and publish/prune
status: building
mission: atelier-wrwr
labels: []
priority: high
blocked_by:
- atelier-wurt
- atelier-gwq5
implementers:
- thread:delegated-task:command%3Amcp%3A5d096ad4-7f38-4d7e-ab43-e35a8e69fffc%3Adelegate-task%3A1cf5e32f-5be1-432b-9618-fc28ab1160bc
ready: null
trivial: null
caused_by: null
created_at: 2026-12-04T04:04:36.139300715Z
---

## Goal

Bring Atelier's product specification, design record, Agent Factory skill, `AGENTS.md`, `README.md`, and eval harness (`evals/agent-factory/`) into full alignment with every behavior shipped in `atelier-wrwr`, including revising the 2026-11-13 design decisions for `atelier publish` and `atelier prune` with the empirical evidence from `decisions.md`, and adding deterministic eval scenarios for the new workflows.

## Done when

- [ ] `docs/product.md`, `docs/design.md`, `docs/product/agent-factory.md`, `AGENTS.md`, and `README.md` match the shipped binary: advisory round-2+ plan reviews, 1-reviewer amendments with finding answers, `atelier respond` (including `## Plan responses`), auto-trimmed Markdown writes, expanded CI reuse & record-only CI skip, and the 4th Git-acting command `atelier publish` + `atelier prune` (revising the 2026-11-13 "Three commands act on Git" and "Tried and removed" entries with the new evidence).
- [ ] `skills/agent-factory/` (`roles/planner.md`, `roles/implementer.md`, `roles/lead.md`, `procedures/backlog.md`, `procedures/garden.md`, `SKILL.md`) reflects `atelier respond`, advisory round-2+ plan review, `atelier publish`, and `atelier prune`, while keeping `roles/reviewer.md` lean.
- [ ] Deterministic fixture-tested scenarios in `evals/agent-factory/` cover `atelier respond`, advisory round-2 plan review, and `atelier publish`/`atelier prune`, and `./evals/agent-factory/test.sh target/debug/atelier` plus `target/debug/atelier check` pass.

## Scope

`docs/{product,design}.md`, `docs/product/agent-factory.md`, `AGENTS.md`, `README.md`, `skills/agent-factory/`, and `evals/agent-factory/`.
