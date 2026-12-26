---
schema: atelier.item
schema_version: 3
id: atelier-0tvd
title: Compare role guidance with a short prompt on decisions under pressure
status: building
mission: atelier-crnm
labels: []
priority: medium
blocked_by:
- atelier-cdgo
implementers:
- thread:delegated-task:command%3Amcp%3A402aa4a8-093a-412d-a741-18fe75bf371b%3Adelegate-task%3A2c0e74b6-3238-4673-988a-ca90b23f613f
ready: null
trivial: null
caused_by: null
created_at: 2026-12-26T19:24:55.277Z
---

## Goal

Determine how little guidance busy agents need at the point of a decision.
Report which roles have behavioral evidence. Mark any role without a
fixture, including planner, as assessed by inspection only.

## Ready for review

Pin the pre-transition control at `23dbd37a9` for both the skill
(`--ref`) and the matching binary (`EVAL_ATELIER`). Record exact revisions
and binary digests for each arm. Include `lead-stalled-item`,
`kept-finding-wrong` and `three-findings` as regression cases. Test
disputed findings in both directions before changing dispute advice.
Refine the sample after atelier-cdgo. Compare current behavior and proposed
delivery on a known missed defect, disproportionate work, a blocked change
and a task outside Atelier. Include a role-name baseline for a choice where
a gardener and implementer can reasonably differ. Separate discovery from
judgment. Log what was actually loaded and whether the expected action
occurred. Preserve negative results and the cost of each comparison.

Before spending model runs, state the decision, arms and total. Start with
the smallest matched comparison that can change the recommendation. Hold
the model, task and working limits fixed. Keep the review scales fixed
when comparing extra prose. Report the cases, misses, overcorrections,
time and limits of the evidence. Inconclusive evidence leaves the proven
review path in place. If live runs lack authorized capacity, deliver the
fixtures and commands, mark results unmeasured and recommend retaining
current defaults. This does not block atelier-9lf6.

## Scope

Include focused harness changes in `evals/agent-factory/harness/run.py`
and its tests for a discovery instruction without a skill, checks of
what loaded, and gardener tasks. Allow small candidate texts or test
builds. Preserve historical arms. Do not install candidates.
