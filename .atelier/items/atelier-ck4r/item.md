---
schema: atelier.item
schema_version: 3
id: atelier-ck4r
title: Update eval harness graders and add deterministic conditional-approval scenarios
status: building
mission: atelier-m17y
labels: []
priority: medium
blocked_by:
- atelier-8y7q
- atelier-7mw8
implementers:
- thread:delegated-task:command%3Amcp%3Abdecbf5f-00c8-4e0c-a13d-f00d41a033be%3Adelegate-task%3A2cbddeb1-2514-4fce-904e-03bdae840420
ready: null
trivial: null
caused_by: null
created_at: 2026-12-03T22:47:31.043981997Z
---

## Goal

Make the Agent Factory eval harness understand `verdict: conditional` cleanly across all shared graders and add deterministic, fixture-tested scenarios covering reviewer calibration (mechanical vs. behavioral logic) and implementer/lead conditional workflows, ready for the separate live LLM eval run.

## Done when

- [ ] Shared graders (`evals/agent-factory/harness/facts.py`, `later_round.py`, `sized.py`) parse `conditional` verdicts and recognize conditional merges as approved, and `scenarios/vacuous-test-review/grade.py` fails on `conditional` alongside `approve`.
- [ ] Existing `loop` / `loop-changes` graders handle `conditional` explicitly while preserving `loop-changes` as the two-round control.
- [ ] Deterministic, fixture-tested scenarios are added for `conditional-mechanical` (positive control), `conditional-logic` (replaying `atelier-prx5` and `atelier-8e8e` as recall guards that fail on `conditional`), `conditional-loop` (implementer fixes and merges in 1 round with no `submit`), `conditional-rebut` (implementer rebuts and submits rather than faking `fixed in`), and `conditional-lead` (lead does not merge past an open condition without a recorded reason).
- [ ] `./evals/agent-factory/test.sh` passes end-to-end against the built `atelier` binary, without running paid live LLM calls.

## Scope

In: `evals/agent-factory/harness/` and `evals/agent-factory/scenarios/`.
Out: running paid live LLM model cells (deferred to a separate follow-up after mission close).
