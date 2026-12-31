---
schema: atelier.item
schema_version: 3
id: atelier-gb37
title: Decide which churn and ceremony counts atelier patterns should print
status: open
mission: null
labels: []
priority: low
blocked_by: []
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-31T07:47:07.330Z
---

## Goal

An idea Sumeet asked to have recorded and evaluated, not built (30 December
2026): `atelier patterns` prints churn and ceremony counts, so that process
that costs more than it catches shows up without anyone going looking.

Decide which counts would have changed a real decision. Candidates, each
already derivable from records: review rounds after the first that found no
fix-now finding; findings answered `not built`, rebutted and withdrawn, or
deferred and later dropped; items whose change was mostly documents;
record-only merges per mission; time from approval to merge. The design
record's Decisions cite counts like these each time a rule was removed, and
each was gathered by hand. Build none that nobody would act on.

## Ready for review

- [ ] The Report names the counts worth printing, the past decision each would have informed, and those rejected, and files an item for the ones to build.

## Scope

In: reading history and `ts/packages/core/src/patterns.ts`. Out: the
counts themselves.
