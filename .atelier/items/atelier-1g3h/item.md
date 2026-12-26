---
schema: atelier.item
schema_version: 3
id: atelier-1g3h
title: Show the actual refusal in the six-project trial after an atelier.ts edit
status: dropped
mission: null
labels: []
priority: medium
blocked_by: []
implementers: []
ready: null
trivial: null
caused_by: atelier-ygil
created_at: 2026-12-13T09:18:39.397684470Z
---

## Goal

An author who changes a rule needs an accurate trace. At e576c4db6,
change minReports from 1 to 2 in ts/trials/ygil/examples/journal/atelier.ts
and rerun bun ts/trials/ygil/run.ts. The second editorial path refuses
acceptance because revision 2 has one report. The step's ok is false
and its reasons name the rule. Its summary still says the editor accepted
the manuscript. The text formatter prints that summary and omits the reason.

## Done when

- [ ] Reproduce the changed journal rule on a copy. Both text and JSON give the actual result and explain the missing report. Keep the nonzero exit for a failed scenario.
- [ ] Check the shared callCli and formatter paths for other success or refusal summaries that contradict the result after an edit. Test an unexpected success as well as an unexpected refusal.
- [ ] Keep all six unmodified scenarios passing and their intentional refusals visible.

## Scope

Limit this to the experimental runner and its tests. The CLI supplies
the correct outcome in the reproduced case. The fixed and programmable
designs use the same presenter.

## Report

Dropped: The need is gone. 306558afa (atelier-6bt0) deleted the experimental runner: ts/trials/ygil holds only comparison.md, and no callCli is left under ts/. This item's Scope was that runner and its tests.
