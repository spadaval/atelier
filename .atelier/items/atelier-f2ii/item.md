---
schema: atelier.item
schema_version: 3
id: atelier-f2ii
title: Run live LLM eval matrix and track escape rate for conditional approvals
status: open
mission: null
labels:
- needs-human
priority: medium
blocked_by:
- atelier-ck4r
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-03T22:57:51.892335272Z
---

## Goal

Run the paid live LLM evaluation matrix prepared in `atelier-ck4r` to measure reviewer calibration and recall impact of the `verdict conditional` item-review brief passage (per `docs/product/agent-factory.md`), and establish production escape-rate tracking (`caused_by` bugs tracing back to conditionally merged items) before or upon host rollout as decided by the human.

## Done when

- [ ] Human approves spend and confirms whether this live eval run precedes installing the updated `atelier` binary/brief on hosts or runs alongside rollout.
- [ ] Live matrix runs cover `conditional-mechanical`, `conditional-logic` (`atelier-prx5` and `atelier-8e8e` recall guards), `conditional-loop`, `conditional-rebut`, `conditional-lead`, and a regression check on `vacuous-test-review` and the four active replays (`evals/agent-factory/README.md`) with and without the new item-brief passage, reporting verdict shares, defect recall, and fix-now findings per review.
- [ ] Results are recorded under `evals/agent-factory/results/`, any calibration regression is filed or fixed, and a follow-up check tracks `caused_by` defects attributable to conditionally merged items.

## Scope

In: running live LLM cells via `evals/agent-factory/`, recording results under `evals/agent-factory/results/`, and documenting `caused_by` escape-rate findings.
Out: binary, Desk, skill, or deterministic fixture implementation (covered by mission `atelier-m17y`).
