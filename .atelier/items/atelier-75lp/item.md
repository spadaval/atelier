---
schema: atelier.item
schema_version: 3
id: atelier-75lp
title: Decide the architecture with Sumeet from the runnable examples
status: done
mission: atelier-ghx8
labels:
- needs-human
priority: medium
blocked_by:
- atelier-19s9
- atelier-ygil
- atelier-8gf9
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-13T07:03:28.290886571Z
---

## Goal

Give Sumeet a concrete architecture choice before investing in production implementation. The lead presents the two trials together once both are independently reviewed.

## Done when

- [x] Sumeet can edit the runnable examples, compare behavior and inspect public versus privileged code. Show cost, lost capability, failure cases and the recommended design.
- [x] Record Sumeet’s explicit decision and its basis in decisions.md. Only an affirmative choice of a delivery direction allows the lead to close this item and release downstream work.

## Scope

Keep needs-human until Sumeet decides. If he requests changes, iterate on the trials. If he stops the effort, keep dependents blocked until dropped or replanned. A reviewer verdict cannot authorize implementation.

## Report

On 14 December 2026 Sumeet chose the programmable workflow core and atelier eval after reviewing the examples. Deliver those now and defer operations. The rationale and bounds are in .atelier/missions/atelier-ghx8/decisions.md.
