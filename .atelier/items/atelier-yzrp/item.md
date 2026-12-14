---
schema: atelier.item
schema_version: 3
id: atelier-yzrp
title: Let five projects expose typed operations independently of their state machines
status: building
mission: atelier-ghx8
labels: []
priority: medium
blocked_by: []
implementers:
- thread:delegated-task:command%3Amcp%3A8d7cb3a7-1cda-4761-a95a-4b9dc5f03681%3Adelegate-task%3A8cf8a012-a9db-4055-a83e-d93599c8ad10
ready: null
trivial: null
caused_by: null
created_at: 2026-12-14T06:49:39.138781623Z
---

## Goal

An author should be able to read a state machine on its own and provide
different ways of doing the work through its public API. Sumeet wants to
try this split in the five editable projects. A referee can add a report
without a transition. An editor can accept a manuscript from two states
through one operation. Agents need to discover both the permitted state
changes and the operations they can use here.

## Done when

- [ ] Rewrite Kiln including shared engineering, Journal, Construction, Localization and Film under ts/trials/ewfq. Keep each workflow readable end to end. Export a project with separate workflows and operations. Keep operations out of states and transition rows. Remove the Action registry and the need for self-loops to edit data. Show an ordinary typed state table with descriptions, authority, entry checks and continuing invariants where useful. Preserve legitimate reopen paths.
- [ ] Make the core usable with no operations installed. Demonstrate a direct update and a transition with a data patch, with schema, authority, edge, and invariant checks on the appropriate writes. Recheck before committing. A rejected write leaves the item unchanged. Make sure direct callers cannot bypass the important domain rules. Keep the one-target and immutable cross-item read boundary.
- [ ] Let operations use that same public API. State references constrain discovery, invocation and the TypeScript context. Show inferred typed inputs, a single state with state-specific data refinement and a multi-state operation. Test wrong states, foreign workflows and invalid input at compile time and runtime. Prefer simple typed functions and ordinary composition. Show the same workflow usable with different operation sets. Keep author code concise. Avoid duplicating policy between layers.
- [ ] Show the graph independently of available operations. Keep the orientation demo, typed descriptions, actor and item evidence and failed checks, including the changed Journal threshold. Never run operations during inspection. Replace the compiler source reconstruction with readable runtime predicate text via Function.prototype.toString.call on the original function and explicit bound arguments. Mark unavailable text honestly. Drop the previous trial's exact TypeScript spans and automatic helper tracing. Keep example typechecking.
- [ ] Verify the seven scenarios against 5e408c10d (101 operation attempts, including 31 refusals). Preserve authority, freshness, history, missing dependency checks, cycle diagnostics, refusal evidence, ordered partial batches and independent completion. Keep the runner comparable, explain any necessary representation changes and cover the new API directly. Update runnable walkthroughs, test live policy edits, run both typechecks, targeted tests, orientation and a clean checkout. Explain limitations and compare total author and runtime code.

## Scope

Keep this trial in ts/trials/ewfq. Start with the five consuming examples.
Aim for the shape operation({ state: review, by: referee, input: Report,
run }) and item.update(patch) or item.transition(accepted, patch). Exact
syntax is open. Keep state and role references typed. Use the existing
in-memory fixtures. No external integration, host upgrade, live migration,
production change or closure of atelier-75lp. Stop at atelier submit and
return the reviewer task to the lead. Do not delegate or merge.
