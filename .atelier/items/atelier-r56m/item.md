---
schema: atelier.item
schema_version: 3
id: atelier-r56m
title: Answer a needs-human question from the Desk through a core answer operation
status: building
mission: atelier-lbf7
labels: []
priority: medium
blocked_by:
- atelier-c63p
implementers:
- thread:delegated-task:command%3Amcp%3Ad2dbbbfe-41c7-4096-ba46-67aaade81e9b%3Adelegate-task%3A648e30b7-769b-4d32-87e7-71ced95a2a36
ready: null
trivial: null
caused_by: null
created_at: 2026-12-12T09:43:09.565094966Z
---

## Goal

Let the human answer an item labelled `needs-human` from the Desk, so their answer is a record and the item no longer waits on them. No operation writes an answer today: core and Rust read a `## Decisions` entry with `Answer by <thread>: <answer>`, and nothing writes one (docs/design.md, What `escalate` and `decide` wrote). Split from atelier-c63p, which built the Desk's stop and go-ahead.

## Done when

- [ ] A core `answer(session, id, words)` operation writes the human's answer to a needs-human item as a Decisions entry that both the TypeScript and the Rust readers accept, and removes the `needs-human` label in the same commit, on a branch that will merge. It is refused for an item that is not labelled `needs-human` or is finished, for empty or multi-line words, and for a caller other than the human.
- [ ] `POST /api/action` with `action: answer` calls it in the Desk's own clone under the configured caller, as atelier-c63p's go-ahead does, and the Desk's item page offers the control when the service can act.
- [ ] The same authority tests as the go-ahead, each with a control that fails when its guard is removed: a missing app header, a foreign `Origin`, the wrong method, an unknown repository or record, an item in the wrong state, a moved branch, and core's `Refused` passed through with its conditions.
- [ ] `docs/architecture/desk.md` and `ts/README.md` describe the action and the record it writes.

## Scope

The TypeScript service, `@atelier/core` and the Desk app. The Rust service stays as it is until atelier-k2if.
