---
schema: atelier.item
schema_version: 3
id: atelier-z7m8
title: Plan one authoritative work record with shared capabilities for Atelier and Kiln
status: open
mission: null
labels: []
priority: medium
blocked_by: []
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-12T06:10:53.540243646Z
---

## Goal

Decide whether Atelier and Kiln should share one authoritative work record and a set of common capabilities, with Kiln keeping its own workflows, assets, evidence and ADE.

## Done when

- [ ] A plan compares keeping the two systems separate with sharing the work record and capabilities (identity, ownership, independent review, authorization, delivery evidence), and says what each costs and what Kiln-specific parts stay outside.
- [ ] The plan recommends a direction, talked over with the human while it is shaped.

## Scope

Planning only, after atelier-lbf7's cutover. The human asked on 2026-12-12 to save this idea and not act on it during the rewrite. The checkpoint behind it found three things in Kiln worth carrying into that plan: one merge delivered nine tasks whose records stayed `briefed`; an already built task was offered only blockout or cancellation because an untyped record was routed to a legacy workflow file although a typed default existed; and a persistent asset's criteria need fresh evidence and human acceptance that a merge does not give. atelier-lbf7's architecture.md records the assumptions Atelier makes on these points.

## No longer waits on a person (2026-12-24, atelier-6bt0)

The human asked to save this idea until the rewrite was done. It is a planning conversation to have with them when someone picks it up, not a decision that blocks anything.
