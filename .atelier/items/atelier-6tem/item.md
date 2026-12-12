---
schema: atelier.item
schema_version: 3
id: atelier-6tem
title: Record a lead's override and hold round 3 for the lead's ruling in the new CLI
status: building
mission: atelier-lbf7
labels: []
priority: medium
blocked_by:
- atelier-gz5j
implementers:
- thread:delegated-task:command%3Amcp%3A66eaf391-6cfe-4fa5-9c0f-fae109757699%3Adelegate-task%3A8a16f313-b97a-4652-9c60-3900846c01e0
ready: null
trivial: null
caused_by: null
created_at: 2026-12-12T05:33:11.699003675Z
---

## Goal

Let a lead depart from a rule on the record, and make repeated review rounds wait for the lead.

## Done when

- [ ] A lead can pass a refused operation with a reason, recorded as the `Atelier-Skip` trailer the current tool writes, and a history view prints it. Someone who is not the lead of the mission, or an empty reason, is refused.
- [ ] A reason passes a failed check only when it names the check's command, as the current tool's rule does. Expose that as a typed function for atelier-2463's merge.
- [ ] Round 3 or later asking for changes waits on the lead's ruling: the next submit is refused until the lead rules to fix, merge past it, reshape the item or drop it. The tests show each ruling's outcome.
- [ ] Disposable-repository tests include negative controls that fail when the guard is removed. Record the operations in `ts/README.md`.

## Scope

Record operations and the history view. Split out of atelier-gz5j. Running checks and merging belong to atelier-2463.
