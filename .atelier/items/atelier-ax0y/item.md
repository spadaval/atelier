---
schema: atelier.item
schema_version: 3
id: atelier-ax0y
title: Decide whether a repository's operating profile, its audience and whether downtime is fine, changes what plans and reviews ask for
status: open
mission: null
labels: []
priority: low
blocked_by: []
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-31T07:47:04.248Z
---

## Goal

An idea Sumeet asked to have recorded and evaluated, not built (30 December
2026): a repository says who uses it and whether brief downtime is fine
(`audience`, `downtimeOk`), and plan and review briefs carry that, so that
an agent stops proposing staged rollouts, compatibility periods and
rollback services for a tool one person uses.

Decide from evidence whether to build it. The evidence to gather: plan
items and review findings across the tracked repositories that asked for
such machinery and were later declined, dropped or reverted, with their
IDs; and one eval case run with and without the line. If the count is
small or the line changes nothing, drop this item and say so.

## Ready for review

- [ ] The Report gives the count with IDs, the eval result, and the decision with its reason.

## Scope

In: reading history, one eval case. Out: the field itself.
