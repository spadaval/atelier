---
schema: atelier.item
schema_version: 3
id: atelier-dz9w
title: Let projects define and persist typed workflows through a public API
status: building
mission: atelier-ghx8
labels: []
priority: medium
blocked_by:
- atelier-75lp
implementers:
- thread:delegated-task:command%3Amcp%3Ac57a56d3-668d-4856-9365-2b4bcd5b9b28%3Adelegate-task%3Adfcce9b3-2c8d-4890-89e5-37310833acad
ready: null
trivial: null
caused_by: null
created_at: 2026-12-13T07:03:28.439278031Z
---

## Goal

Let a project describe valid work and move it forward through a small
public TypeScript API. A script and the CLI must use the same core.
Follow the delivery contract in .atelier/missions/atelier-ghx8/architecture.md
and the decision in decisions.md. The earlier trials are design evidence.

## Done when

- [ ] Put the supported API in ts/packages. An external consumer can define a typed workflow per item type with ordinary objects, first-class states, descriptions, schema, optional state refinements and predicates, transitions and optional authority. Demonstrate inference and negative type tests, including invalid states and cross-workflow targets. Inspect the graph and item-specific eligibility, checks and evidence without executing writes. Use readable runtime function text and bound arguments where available.
- [ ] Provide public create, read, list, update and transition paths over durable Git-friendly YAML in a separate opt-in layout. Support stable item IDs, current actor, related-item reads and a transition with an optional patch. Keep prose and history accessible. Exercise from an external caller and a second process or checkout. Validate IDs and paths. Reject duplicate creation. Reuse the existing TypeScript workspace and conventions where useful.
- [ ] Check the item schema and current state for validity before changing existing work. Validate the proposed record and destination invariants and enforce transition eligibility and authority. Show a review required before completion, in-state edits without self-loops, a reopen, and a failed mutation leaving its target unchanged. Permit ordinary valid data edits without a mutation policy table. Verify sequential calls see prior successful writes and cannot roll them back. A refused mutation must be visible to callers and stop an uncaught script.
- [ ] Test an accepted definition change removing an occupied state or invalidating a field. Preserve the original data for inspection, explain the invalid state, refuse writes and recover after manual correction. Use Git to recover the earlier judgment and its subject. Show independent branches can claim work while a second claim on the same branch fails against current state.
- [ ] Document the public contract, storage and limits. Run the workspace typecheck, focused tests and atelier check. Verify unconverted v3 records are untouched.

## Scope

Own the core, public types, persistence and tests. Keep it independent
of eval loading and CLI flags, which belong to atelier-8kyf. No operations,
action registry, before/after hooks, field-level permissions, generic
write guards, multi-write transactions, new concurrency protocol or AST
source recovery. No dependency on ts/trials. Leave existing v3 commands,
Agent Factory and AGENTS.md intact. Use disposable repositories.
No host changes, migration or heavy local builds. Stop at atelier submit
and return the reviewer task to the lead. Do not delegate or merge.
