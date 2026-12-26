---
schema: atelier.item
schema_version: 3
id: atelier-pm0z
title: Update skills/agent-factory from Done when to Ready for review after 0.12.0 host install
status: dropped
mission: null
labels: []
priority: medium
blocked_by: []
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-10T21:41:21.839597783Z
---

## Goal

Swap `Done when` → `Ready for review` across the live symlinked `skills/agent-factory/` once `atelier-en75` confirms `atelier 0.12.0` is installed on the host, so agents across all repositories switch terminology in lockstep with the CLI (`decisions.md` Fork 2, `docs/product/agent-factory.md`).

## Done when

- [ ] Installed `atelier --version` on the host is `>= 0.12.0`.
- [ ] `skills/agent-factory/` (`roles/{planner,implementer,reviewer,lead}.md`, `procedures/{backlog,garden}.md`) replaces `Done when` with `Ready for review` (and notes where helpful that legacy records may still hold `Done when`), adding no unproved review-guidance passages to `roles/reviewer.md` (`docs/product/agent-factory.md`).
- [ ] `evals/agent-factory/test.sh target/debug/atelier` and `atelier check` pass.

## Scope

In: `skills/agent-factory/`.
Out: CLI/Desk/extension code (`atelier-eegm`), open-item record migration (`atelier-jz1b`), or new unproved review-guidance passages in `roles/reviewer.md`.

## No longer blocked (2026-12-26)

The home host, whose installed tool goes with the linked skill, runs the Bun
0.13.0 since 2026-12-24, and astromech's CI builds 0.13.0. The work host has
not been through the cutover: it keeps its older tool, skill and records
until atelier-7w9s converts it, so it does not hold this back. The eval
line's `target/debug/atelier` was the Rust build: give `test.sh` the Bun
`atelier` built from `ts/`. atelier-zmho rewrites the same skill, so whoever
starts either should look at the other first.

## Report

Dropped: The Bun command transition in atelier-zmho includes the checklist and legacy record checks so the shared skill changes only once
