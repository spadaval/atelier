---
schema: atelier.item
schema_version: 3
id: atelier-0tvd
title: Compare role guidance with a short prompt on decisions under pressure
status: open
mission: atelier-crnm
labels: []
priority: medium
blocked_by:
- atelier-cdgo
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-26T19:24:55.277Z
---

## Goal

Determine how little guidance busy agents need at the point of a decision.
Give the lead a recommendation per role, including where the safest answer
is to retain the existing text.

## Ready for review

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
review path in place.

## Scope

Existing eval fixtures and small candidate documents or test builds.
Keep historical baselines reproducible. Do not install the candidates.
