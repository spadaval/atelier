---
schema: atelier.item
schema_version: 3
id: atelier-9ej1
title: Keep judgments tied to the right revision and specialist in three cases
status: in_review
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

- [x] For Kiln, decide against a tracked accepted ship with (blueprint, tool, kit) = ("bp:a", "b", "mk"). Accept ("bp", "a:b", "mk") with corresponding passing evidence. The original decision must become stale and stay readable. Keep the unknown state for missing maker-kit evidence. Test the actual transitions.
- [x] For localization, approve ("a\0b", "c"), then edit source and translation to ("a", "b\0c") using embedded null characters. Report stale and identify both changed fields. In both projects compare structured inputs directly or use lossless identities. Remove duplicated custom hash loops. Short display labels must not decide equality.
- [x] In construction, a reply from specialist:mep with discipline "structural" cannot satisfy the structural rule. Bind the discipline to the project's actor mapping, preserve the ordinary RFI without the extra prerequisite, and prove that the actual structural specialist can unblock designation. This models actor roles in a fixture and makes no claim to authenticate people.
- [x] Fix the unlinked delivery regression in ewfq.test.ts. Exercise recordProgress on the unlinked item before completion, check the specific missing link reason, then show the item can complete independently. Run all five examples and their tests and typechecks.

## Scope

Only the domain examples and focused tests in ts/trials/ewfq. The batch
item atelier-ze6x owns the central runner, engineering, coordination and
batch tests. Keep these changes disjoint, adding domain tests separately
if useful. No production work. Submit and return the task for independent
review by the lead's reviewer. Do not delegate or merge.

## Report

### What changed

- **Kiln (`ts/trials/ewfq/examples/kiln/drydock.ts`)**: Removed the custom `shortDigest` hash loop, changed `shipRevision` to a lossless `JSON.stringify` identity over `{ blueprint, tool, makerKit }`, recorded `toolDigest` on `Judgment`, and compared structured fields (`blueprintDigest`, `toolDigest`, `makerKitDigest`, `tracksMakerKit`) directly in `assessQuestionFitness` while keeping the `unknown` state when maker-kit evidence is missing.
- **Localization (`ts/trials/ewfq/examples/localization/catalog.ts`)**: Removed the duplicated custom hash loop in `fingerprint` (replaced with lossless `JSON.stringify([sourceText, localText])`) and changed `translationFreshness` to decide freshness directly from structured equality (`!sourceChanged && !localTextChanged`) rather than comparing display labels.
- **Construction (`ts/trials/ewfq/examples/construction/site.ts`, `ts/trials/ewfq/examples/construction/atelier.ts`)**: Added `SpecialistDisciplines`, `disciplineForActor`, `actorMatchesDiscipline`, and actor-mapped `hasDisciplineReply` / `hasStructuralReply`. Bound `specialistDisciplines` (`specialist:mep -> mep`, `specialist:structural -> structural`, modeling fixture actor roles without claiming to authenticate people) onto `reply.validate` and `designate.requires` in `construction/atelier.ts` via plain object/array spread, leaving the base `rfi` workflow in `site.ts` without the extra structural prerequisite.
- **Tests (`ts/trials/ewfq/ewfq.test.ts`, `ts/trials/ewfq/domains.test.ts`)**: Fixed the unlinked delivery test in `ewfq.test.ts` to call `recordProgress` on `unlinked-task` before completion, assert the exact missing-link refusal (`Item "unlinked-task" is not linked to any delivery.`), and then complete `unlinked-task` independently. Added `domains.test.ts` covering the Kiln delimiter-shift transition and unknown-state cases, the Localization embedded-null pair and both-fields-changed reporting, short-label non-authoritative equality checks, custom hash loop removal, and Construction actor-to-discipline enforcement plus base RFI preservation.

### Verification

- `cd ts && bun test trials/ewfq/` — 22 pass, 0 fail across `domains.test.ts` and `ewfq.test.ts` (252 assertions).
- `cd ts && bun run typecheck` — passed cleanly.
- `cd ts && ./node_modules/.bin/tsc --noEmit -p trials/ewfq/examples/tsconfig.json` — passed cleanly.
- `cd ts && bun trials/ewfq/run.ts` — passed cleanly (6/6 cases, including all five examples and examples typecheck).
- `cd ts && bun test packages/cli/test/dogfood.test.ts` — 6 pass, 0 fail.
- Disjoint from `atelier-ze6x`: untouched `workflow.ts`, `engineering.ts`, `run.ts`, and `README.md`.
