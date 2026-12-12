---
schema: atelier.item
schema_version: 3
id: atelier-uct9
title: Refuse start --new until a legacy mission's draft plan is agreed
status: done
mission: null
labels: []
priority: medium
blocked_by: []
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-12T06:03:17.577561003Z
---

## Goal

Keep new implementation work out of a mission until its legacy draft plan is agreed. A mission can remain draft on the base while Rust submission has changed its own branch copy to open. In that state, atelier-next start refuses an existing item, but atelier-next start --new --mission still creates a building item and its branch because claimNew checks only proposed and the counted status.

Found during round 3 of atelier-gz5j. The guard in ts/packages/core/src/lifecycle.ts:771 is unchanged by that item's round 2 fixes, so this is follow-up work rather than a condition of its approval.

## Done when

- [ ] With a mission draft on the base and open on its unmerged plan branch, claimNew and atelier-next start --new --mission refuse before creating an item or moving any ref. A regression fails when the agreement guard is removed.
- [ ] New implementation work still starts for an agreed open mission, and still refuses a missing, proposed or dropped mission. No-mission start --new still works.
- [ ] The refusal uses the same agreement rule as claim, set and drop, so an open branch copy cannot override the base's draft status.

## Scope

Fix the mission-agreement check in claimNew and verify its CLI path. Keep the item's lifecycle and branch allocation behavior intact. General mission-state presentation and other record operations are outside this item.

## Report

Fixed by atelier-vl73: claim and claimNew read one mission rule (missionUnmet), with agreement read from the base, so start --new in a mission that is a draft on the base and open on its branch is refused before any ref moves; tested in ts/packages/core/test/next.test.ts.
