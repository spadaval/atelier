---
schema: atelier.item
schema_version: 3
id: atelier-9ej1
title: Keep judgments tied to the right revision and specialist in three cases
status: building
mission: atelier-ghx8
labels: []
priority: medium
blocked_by: []
implementers:
- thread:delegated-task:command%3Amcp%3Ad998a2b0-4d04-49ca-9c29-6dc72cd69537%3Adelegate-task%3Afae9445a-e743-4129-873a-6add24ce74bb
ready: null
trivial: null
caused_by: null
created_at: 2026-12-13T20:07:28.760107259Z
---

## Goal

Make the examples answer two questions accurately. Is this still the
version that was judged? Did a structural specialist actually reply?
Keep the answers in ordinary project functions. Sol independently reviewed
atelier-ewfq after merge and the lead reproduced the findings on 68bade141.

## Done when

- [ ] For Kiln, decide against a tracked accepted ship with (blueprint, tool, kit) = ("bp:a", "b", "mk"). Accept ("bp", "a:b", "mk") with corresponding passing evidence. The original decision must become stale and stay readable. Keep the unknown state for missing maker-kit evidence. Test the actual transitions.
- [ ] For localization, approve ("a\0b", "c"), then edit source and translation to ("a", "b\0c") using embedded null characters. Report stale and identify both changed fields. In both projects compare structured inputs directly or use lossless identities. Remove duplicated custom hash loops. Short display labels must not decide equality.
- [ ] In construction, a reply from specialist:mep with discipline "structural" cannot satisfy the structural rule. Bind the discipline to the project's actor mapping, preserve the ordinary RFI without the extra prerequisite, and prove that the actual structural specialist can unblock designation. This models actor roles in a fixture and makes no claim to authenticate people.
- [ ] Fix the unlinked delivery regression in ewfq.test.ts. Exercise recordProgress on the unlinked item before completion, check the specific missing link reason, then show the item can complete independently. Run all five examples and their tests and typechecks.

## Scope

Only the domain examples and focused tests in ts/trials/ewfq. The batch
item atelier-ze6x owns the central runner, engineering, coordination and
batch tests. Keep these changes disjoint, adding domain tests separately
if useful. No production work. Submit and return the task for independent
review by the lead's reviewer. Do not delegate or merge.
