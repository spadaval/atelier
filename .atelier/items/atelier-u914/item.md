---
schema: atelier.item
schema_version: 3
id: atelier-u914
title: 't3-instance start times out on today''s T3 Nightly: it waits for a ''Worked for'' marker the timeline no longer shows, and its default free model is gone'
status: dropped
mission: null
labels: []
priority: medium
blocked_by: []
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-12T10:00:55.607082928Z
---

## Goal

`node t3-extension/t3-instance.mjs start` could not start a test instance on 2026-12-12 (found while running atelier-78a5's extension check). Two causes, both in the harness, not in T3 Code or the Desk:

- The default model `opencode/beam-free` is no longer among the free models OpenCode lists, so `start` refuses it unless `--model` names another (`opencode/big-pickle` worked).
- After the model answers, `start` waits up to 180 s for the conversation to show `Worked for`, which T3 Code Nightly v0.1.11-nightly.20261117.4851 did not show for a one-word answer. The answer was in the timeline within seconds (two `[data-timeline-row-id]` rows, the last reading "ready"), and `start` timed out and left the instance running.

A start that cannot tell a finished turn wastes three minutes each time and blocks every extension check that needs the instance.

## Done when

- [ ] `t3-instance.mjs start` with no `--model` picks a free model the instance's OpenCode lists, or names the free ones in its refusal and the README says how to choose.
- [ ] `start` knows the first turn has ended from T3 Code's own state (the thread's status, or the timeline's end-of-turn marker in the current build), not from the text "Worked for", and a short answer passes.
- [ ] A start and `test-contract.mjs` run once on this host after the fix.

## Scope

`t3-extension/t3-instance.mjs` and its README section only.

## Report

Dropped: The need is gone. 0b0651a21 (atelier-ddsy) deleted t3-extension/ on 2026-12-17; T3 Code's Atelier interface now lives in the spadaval/t3code fork. t3-instance.mjs and test-contract.mjs, this item's whole Scope, went with it.
