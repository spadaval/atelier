---
schema: atelier.item
schema_version: 3
id: atelier-uzmq
title: Desk and T3 show plan standing, how an item ended and a proposal's reason from the served model
status: building
mission: atelier-lbf7
labels: []
priority: medium
blocked_by:
- atelier-9gat
implementers:
- thread:delegated-task:command%3Amcp%3Ad19d7450-0ff9-4fb4-9851-f9d60f8195f3%3Adelegate-task%3Aebc13453-5c04-46f5-8fa7-bdfa3234d8a7
ready: null
trivial: null
caused_by: null
created_at: 2026-12-12T08:48:18.780598811Z
---

## Goal

Make the Desk and the T3 extension show the shared model's facts instead of deriving their own. Today they say a plan proceeds without the human's go-ahead, call every done item merged, and hide why a proposal on a backlog branch exists (atelier-lbf7 notes, architectural checkpoint).

## Done when

- [ ] The TypeScript Desk serves plan standing (`PlanStanding`), `Entry.ended`, `Entry.next` with `unmet`, `Entry.decisions`, `Entry.waitsOnHuman`, `MissionSummary.begun` and a proposal's branch and reason, as optional fields of the existing responses.
- [ ] The Desk no longer says a plan proceeds without the human's go-ahead: it shows the standing's go-ahead state and what is owed. T3 says merged only where `ended.how` is `merged`. A proposal on a backlog branch shows its reason.
- [ ] Each client copy in `ts/README.md`'s table is replaced by the served field when it is present. When it is absent, as from the Rust service, the client falls back to its current derivation. Tests cover both cases.
- [ ] The Report lists every fallback by file and function, so atelier-k2if can remove them at cutover.

## Scope

`desk/` and `t3-extension/`, plus the optional fields in `ts/packages/desk`. atelier-k2if removes the fallbacks.
