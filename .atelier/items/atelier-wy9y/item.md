---
schema: atelier.item
schema_version: 3
id: atelier-wy9y
title: Make each of the five projects readable one workflow at a time
status: building
mission: atelier-ghx8
labels: []
priority: medium
blocked_by: []
implementers:
- thread:delegated-task:command%3Amcp%3A133ec20e-9cf5-429e-93b5-fb20e5b96506%3Adelegate-task%3A60a7b1d0-df21-4fe3-929d-8acf0ebaec50
ready: null
trivial: null
caused_by: null
created_at: 2026-12-14T00:11:50.567966503Z
---

## Goal

Sumeet wants to open one file and comfortably understand a whole workflow.
Treat this as a design heuristic. Reduce how much code a project author
has to read and maintain, including the helpers behind the imports.
Each workflow should make its data, eligible actors, transitions, conditions
and effects easy to find together. Keep ordinary JavaScript values and use
functions where they help.

## Done when

- [ ] Rework all five projects in ts/trials/ewfq/examples in place. A reader of the single-workflow construction, film or journal atelier.ts should see the actual workflow there. For localization and Kiln, group by coherent workflow and keep directly related logic together. Use imports for genuine reuse or another complete workflow. Explain any split that improves readability.
- [ ] Simplify the implementation. Remove redundant schema and type declarations, scattered one-use callbacks, ceremonial wrappers and duplicate representations. Use typed inline functions or small local queries where they make decisions easier to follow. Preserve useful constructors and composition. No minifying, giant expressions, arbitrary line limits, moving complexity into the runner or hiding domain policy in shared code. Compare all project sources and any new shared authoring code before and after.
- [ ] The RFI still offers a roster and zero or more required disciplines, typed and validated. A reply derives its discipline from the actor. Preserve spoof refusal and drawing history. Make it easy to see why a manager may designate or close. Keep the journal report-count edit, Film selection checks, translation and ship freshness, and Kiln delivery checks clear at their points of use.
- [ ] Keep one target per transition and all existing behavior, including the seven scenarios, cross-item reads, partial batches, input checks and negative type tests. Verify edits really change outcomes, including the stricter journal stopping on r1. Adapt test imports and fixtures to the simpler authoring API without weakening assertions. Avoid tests that prescribe a file count or list obsolete helper paths.
- [ ] Update the README to link directly to complete workflows, show small reproducible edits and give a pasteable command. Run from a clean checkout, typecheck the project and all examples and run all trial tests. Report any tradeoffs.

## Scope

Keep changes inside ts/trials/ewfq and this item. Start with the examples.
An ergonomic typing helper is worthwhile only if it simplifies real workflows.
Preserve the execution model, earlier trials and existing command. This is
an isolated API trial at atelier-75lp. No production delivery, host changes
or live migrations. Stop at submit and return the review task to the lead.
Do not delegate or merge.
