---
schema: atelier.item
schema_version: 3
id: atelier-n248
title: Run Atelier engineering through the public workflow tools
status: open
mission: null
labels:
- needs-human
priority: low
blocked_by:
- atelier-zhpk
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-13T07:03:28.587517567Z
---

## Goal

Deferred by Sumeet’s 14 December scope decision. Revisit this work after
the public core and eval ship, when engineering adoption is wanted.

Make Atelier itself a demanding consumer of its public workflow tools, from planning and independent review through delivery and follow-up.

## Done when

- [ ] Exercise the public engineering preset on a disposable copy of Atelier. Reconcile docs/product.md, ts/README.md, command help and bundled guidance with the chosen design. Distinguish installed behavior from opt-in capabilities. Keep the linked skill and AGENTS.md workflow instructions unchanged.
- [ ] Run the engineering suite for zero config, latest and local customization. Show additions and deliberate replacement. List any authority unavailable to an external project and justify it against the recorded choice.
- [ ] Tests cover the engineering handoffs, guard failures and historical outcomes in architecture.md, including the difference between authorization, judgment and delivery.

## Scope

Own engineering policy, guidance and ordinary project helpers. Replace trial implementations with supported examples. Keep ordinary projects usable with no configuration.

## Why it is still labelled needs-human (2026-12-24, atelier-6bt0)

The human set it aside on 2026-12-14 until they want engineering adoption. Nothing here needs their approval.
