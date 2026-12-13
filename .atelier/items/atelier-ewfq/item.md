---
schema: atelier.item
schema_version: 3
id: atelier-ewfq
title: Run five case studies with one workflow per item type and one write per transition
status: building
mission: atelier-ghx8
labels: []
priority: medium
blocked_by: []
implementers:
- thread:delegated-task:command%3Amcp%3A7a74e372-f428-43c7-982d-127504147c0b%3Adelegate-task%3A04ad436f-5bdb-4636-8fa6-78b85508802d
ready: null
trivial: null
caused_by: null
created_at: 2026-12-13T19:26:01.182974931Z
---

## Goal

Let Sumeet judge the actual TypeScript behind five working projects. Each
project exports a plain object keyed by work item type. Each value is one
workflow with a schema, initial status, named statuses and transitions.
One transition can read other work and change only its own item. Coordinate
work by sequencing actions and deriving facts from what has already happened.

## Done when

- [ ] Provide five editable, typechecked `atelier.ts` examples and their helpers. Use ordinary objects and functions. Show an imported engineering workflow alongside Kiln's own workflow. Use object or array spread for a real policy edit. Keep storage, Git, casting untyped fields, hand-rendered records and manual input decoding out of the workflows.
- [ ] Give one command for all five cases. Exercise real definitions, show actual actors, transitions, outcomes and refusal reasons, and document how to change a rule. Test sequencing, failed prerequisites and unchanged other items, including a write attempt through a read reference. Recheck requirements on execution. Keep the API small and the examples easy to read together.
- [ ] Kiln links a design question to the accepted ship revision. A new revision ages a prior judgment without rewriting it. Show unknown fitness for missing maker-kit evidence. Independently complete compiler and runtime work against one delivery with different outcomes. Leave unrelated work untouched.
- [ ] Journal allows the editor to accept or consult again on the same revision. Referees cannot accept. Keep the evidence. Construction lets specialists reply without moving the RFI, a manager designate then close it, and a revised drawing reopen it with historical answers intact. Add a structural response requirement using composition outside the base workflow.
- [ ] Localization derives per-locale approval freshness from shared source and local text. Show both kinds of edits without cascading writes. Film lets a supervisor select take 3 while 4 exists. Refuse duplicate takes and retain the exact selection and rationale.
- [ ] Include a simple parent waiting on unfinished children and demonstrate closing them in order. Show which work blocks progress when mandatory dependencies form a cycle. Distinguish an ordinary reopen loop. Explain limits of the trial.

## Scope

A new isolated API trial under `ts/trials` for the human design checkpoint.
Keep earlier trials as evidence. Use the same cases as atelier-ygil, with
lightweight disposable inputs. An in-memory runner is fine for this API
question. No production runtime, host changes, migration or live integrations.
Prefer typed pure queries and transformations with inferred or explicit inputs.
Avoid preset switches, kind routing options, builders, custom merge semantics,
conditional guard factories and special fields for particular industries in core.
Write the examples first. Keep helpers visible and simple. A domain fact
such as a take or reply need not become a separate work item. Use separate
items where their actions have independent lifecycles. No multi-item patch
or automatic cascading updates. Report any awkward parts of the API.
