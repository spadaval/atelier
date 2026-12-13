---
schema: atelier.item
schema_version: 3
id: atelier-mqnp
title: Make the five examples express project policy without nested workflow overrides
status: building
mission: atelier-ghx8
labels: []
priority: medium
blocked_by: []
implementers:
- thread:delegated-task:command%3Amcp%3Afaa3da4c-7ad5-4234-9013-5e964355bf80%3Adelegate-task%3A3757d67f-047e-4143-a807-6c819324f7ce
ready: null
trivial: null
caused_by: null
created_at: 2026-12-13T21:35:42.832945880Z
---

## Goal

Let someone reading each of the five atelier.ts files see what that team
chose. Sumeet wants plain JS workflows as the result. Authors can construct,
combine or import them in whichever way makes the policy easiest to read.
The construction example currently rebuilds two transitions through nested
spreads just to require one discipline. Remove that burden and the underlying
boilerplate throughout the examples.

## Done when

- [ ] Construction exports a project using requestForInformation({ specialists, requiredReplies: ["structural"] }). The domain constructor builds one workflow directly, with no prebuilt RFI to patch. Derive reply discipline from the actor mapping and reject attempts to claim another discipline. Demonstrate zero, one and several required disciplines with the current drawing. Preserve official answers, authority and reopening.
- [ ] Journal authors can set the report count for requesting revisions in one place. Use a single parameterized rule and keep both editor paths. Film authors can add a selection check such as takePassedQc without reconstructing the workflow. Retain the exact take, take existence and duplicate protections. Localization shows simple composition of reusable source and translation workflows, preserving typed locale authority and derived freshness.
- [ ] Kiln extends the imported engineering workflow without nested copies at the call site. Show a small typed helper for combining transitions or extending a workflow. Keep how existing requirements survive explicit, preserve all ordinary engineering checks and other workflows, add progress, and avoid mutating any imported definition. Avoid implicit recursive merging and framework-wide policy switches.
- [ ] All five entry points and their helpers are concise, typed and easy to follow. Keep plain functions and literals where appropriate. Remove obsolete factories, copy-pasted policy, empty arrays and comments that narrate the syntax. Do not merely hide boilerplate behind another import. All authoring paths return the same ordinary Workflow values. Show policy variants in focused tests, including unchanged defaults, invalid configuration and type errors.
- [ ] Update the walkthrough with the actual entry points and reproducible edits. Run the clean-checkout command, example and root typechecks, all trial tests and all seven scenarios. Ensure runner output describes the actual policy in use. Retain regression coverage for one-target writes, ordering, partial batches, actor checks and revision evidence.

## Scope

Rework the existing ts/trials/ewfq examples, helpers, tests and walkthrough
in place. Keep the runtime and project model stable. A small pure authoring
helper may sit alongside them. Keep the earlier paired trials untouched.
No production code, host changes or migrations. Delivery still awaits
atelier-75lp. Submit and return the review task to the lead. Do not delegate
or merge.
