---
schema: atelier.item
schema_version: 3
id: atelier-c63p
title: 'Desk human actions on the TypeScript service: stop, plan go-ahead and answers, record half'
status: building
mission: atelier-lbf7
labels: []
priority: medium
blocked_by:
- atelier-9gat
implementers:
- thread:delegated-task:command%3Amcp%3Ad19d7450-0ff9-4fb4-9851-f9d60f8195f3%3Adelegate-task%3A489ac0b4-1f97-450e-b170-3b5e04dad8f4
ready: null
trivial: null
caused_by: null
created_at: 2026-12-12T08:48:18.546790326Z
---

## Goal

Let the human act from the Desk on the TypeScript service through `@atelier/core`'s operations, with the authority and failure cases tested. The Rust Desk can only stop a proposed plan. The mission asks that plan authorization, human questions and the stop reach their decision makers (atelier-lbf7, success criteria).

## Done when

- [ ] `POST /api/action` stops a proposed plan on its own branch, and an agreed mission on a backlog branch, with core's `drop`. The drop is written in the Desk's own clone and never in a served checkout. Landing an agreed mission's backlog branch is delivery's job and is out of scope. The forge side, pushing and closing the pull request, goes through a typed `Forge` interface that this item defines and tests with a stand-in. The stop is tested through to the committed record, including a mission that merged since the last fetch and a branch that moved.
- [ ] The human records a plan's go-ahead from the Desk with core's `recordGoAhead`, under the configured caller, for the plan commit they read. The Desk shows what is still owed from `authorizePlan`'s standing.
- [ ] Each refusal has a test that fails when its guard is removed: a missing app header or a foreign `Origin`, an unknown repository or record, an empty or multi-line reason, a caller who may not act, a stale branch, and core's `Refused` passed through with its conditions.
- [ ] `docs/architecture/desk.md` describes each action, its request and response shapes, and what each writes.

## Scope

The record half only: pushing and closing pull requests waits on atelier-femt. Answering a needs-human question was split to atelier-r56m (lead, 2026-12-12), since no core operation writes an answer yet. The Desk app's controls for the new actions are in scope. Keep the Rust service working until atelier-k2if.
