---
schema: atelier.item
schema_version: 3
id: atelier-cy8h
title: Let agents inspect typed transition tables and see exactly which condition failed
status: building
mission: atelier-ghx8
labels: []
priority: medium
blocked_by: []
implementers:
- thread:delegated-task:command%3Amcp%3A9c867a94-2080-4cb4-b738-9213a5ba3956%3Adelegate-task%3A2f23a7da-790b-49a8-be2f-ad96fcc9422b
ready: null
trivial: null
caused_by: null
created_at: 2026-12-14T02:49:43.487017190Z
---

## Goal

Rework the five live trial examples in ts/trials/ewfq around typed,
introspectable state machines. Sumeet wants agents to learn intent from
descriptions and see conditions in the actual code. A project author
should never have to translate a predicate into a second English rule
or maintain a parallel explanation of it.

## Done when

- [ ] Each project remains an ordinary object mapping item types to workflows. Write readable transition tables as arrays of records using typed, first-class state, action and role values. A row looks like `{ from: review, on: accept, to: accepted, by: editor, requires: ({ item }) => currentReports(item).length >= 1, apply: ... }`. Use explicit self-loops. Use separate rows for journal accept from review and from the editor desk, sharing the action and its input. Keep completion independent from having outgoing transitions. Preserve readable stable IDs for stored status and requests. Check matching by (state, action) and reject ambiguities.
- [ ] Exercise real TypeScript inference for item and action input, literal identities and workflow ownership. Reject wrong or foreign states (also with the same local ID), raw string references, wrong action inputs, non-boolean predicates and invalid graph references. Include negative compiler tests and runtime validation for malformed definitions. Keep inline code concise and type-safe.
- [ ] Document intent once on workflows, states, actions, roles and relevant schema fields. Allow row descriptions where context adds meaning. Make `by`, `requires` and input checks use typed boolean predicates or role values. No project-authored diagnostic strings, rule text, English descriptions or stringified copies of conditions for these checks. Keep ordinary domain functions, useful constructors, and one complete workflow readable in one place. Apply this also to the engineering workflow used in Kiln.
- [ ] Demonstrate runtime orientation with a documented command and serializable result. Show static documentation and graph edges for any of the five projects, including role descriptions, input fields, same-state actions and complete states. Inspect a loaded definition without invoking predicates or effects. Also show a concrete actor and item, current state, applicable rows, which conditions pass, fail or still need input, and relevant evidence. Reuse the real execution checks, recheck on act, avoid running effects during inspection. Surface original TypeScript and source locations for predicates with a way to find referenced helper definitions. Include the actual arguments of a parameterized rule. Do not use Function.toString, hardcoded line numbers or separate hand-written source text. Be explicit about unsupported source provenance. Demonstrate the journal with a changed report count and the resulting failed condition, source and evidence.
- [ ] Preserve the five cases, working edits, negative tests and the 101 action outcomes from ba0f5097a across all seven scenarios. Replace assertions about old English messages with checks that identify the real failed rule and evidence. Keep missing dependencies, authority, freshness, independent completion, histories, single-target writes, immutable reads, ordered batches and cycle diagnostics working. Keep state graphs and item dependency graphs distinct.
- [ ] Update the walkthrough and its runnable commands. Test a clean checkout, project and example typechecks, trial tests, actual changed rules and introspection (including no predicate execution for structural inspection). Report limitations. Keep examples readable end to end and explain any added machinery.

## Scope

Work inside ts/trials/ewfq, including the isolated public trial API, shared
engineering, five example projects, runner and tests. Use the installed
tools where practical. Keep earlier trials as historical evidence. No
production delivery, new host setup, live migration or external systems.
The decision at atelier-75lp is still Sumeet's. Return the independent review
task to the lead at submit. Do not delegate or merge.
