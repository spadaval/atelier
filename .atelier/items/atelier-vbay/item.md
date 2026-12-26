---
schema: atelier.item
schema_version: 3
id: atelier-vbay
title: Split CI's evals job, which runs up to 19m48s and is killed at 20 minutes
status: building
mission: null
labels: []
priority: medium
blocked_by: []
implementers:
- mcp:736bba91-0769-47ef-8bf6-439d2989651f
ready: null
trivial: null
caused_by: null
created_at: 2026-12-25T01:06:10.937Z
---

## Goal

A pull request that changes `ts/` or `evals/` gets its CI result in under 9 minutes, the longest `atelier merge` waits, and is not failed by a time limit.

The `evals` job runs every scenario of `evals/agent-factory/test.sh` one after another. Its last five full runs on 2026-12-24 and 2026-12-25 took 14 to 20 minutes. The slowest, on `master`, took 19m48s, and the job's `timeout-minutes` is 20. Every merge of a code change therefore exits 3 at least once and has to be run again.

## Ready for review

- [ ] The slowest `evals` job of a full CI run ends in under 9 minutes.
- [ ] Every scenario and harness test still runs. A scenario added later runs without editing the workflow, or CI fails until it is listed.

## Scope

In: `.github/workflows/ci.yml` and `evals/agent-factory/test.sh`. The script already takes scenario names, so a matrix over groups of them is one way; it needs a way to run the harness tests alone.

Out: raising the time limit in place of making the job faster.
