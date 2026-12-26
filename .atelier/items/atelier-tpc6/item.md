---
schema: atelier.item
schema_version: 3
id: atelier-tpc6
title: Bring CI's ts and controls jobs under the 9 minutes atelier merge waits
status: open
mission: null
labels: []
priority: medium
blocked_by: []
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-26T09:22:34.586Z
---

## Goal

A pull request that changes `ts/` gets its whole CI result in under 9 minutes, the longest `atelier merge` waits. Since `atelier-vbay` split the `evals` job, `ts` and `controls` are the slowest jobs, so a merge that starts soon after a push can still exit 3.

Four runs on 2026-12-26 (51919683951, 51917842567, 51917961776 and 51922177742) spent, in minutes:

| Step | Time |
| --- | --- |
| `ts`: `bun test` | 5.7 to 9.2 |
| `ts`: `bun test/controls.ts` in `packages/server` | 3.1 to 4.9 |
| `controls`: `bun test/controls.ts` in `packages/delivery` | 4.9 to 7.9 |
| `controls`: `bun test/controls.ts` in `packages/cli` | 1.3 to 2.0 |

## Ready for review

- [ ] The slowest job of a full CI run ends in under 9 minutes.
- [ ] Every test file and guard control still runs. One added later runs without editing the workflow, or CI fails until it is listed.

## Scope

In: `.github/workflows/ci.yml` and the scripts those jobs run. `bun test` alone reached 9.2 minutes, so moving the server's controls to another job is not enough.

Out: raising a time limit in place of making a job faster.
