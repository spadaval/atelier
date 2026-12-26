---
schema: atelier.item
schema_version: 3
id: atelier-8miw
title: Give the server's guard controls their own CI job, because the ts job reaches its 20 minute limit
status: building
mission: atelier-crnm
labels: []
priority: medium
blocked_by: []
implementers:
- mcp:launch:fec49bbe8fd284ff13397b9e7db8a5debb5d30a2aa8e369f7ff7665f062605c0
ready: null
trivial: null
caused_by: null
created_at: 2026-12-26T23:37:05.524Z
---

## Goal

CI's `ts` job stops being cancelled at its 20 minute limit when every step
passed. On atelier-cdgo's pull request (run 52022443833) `bun test` took 11
minutes 54 seconds and the server's guard controls 7 minutes 8 seconds, and
the job was cancelled 2 seconds after its last step succeeded. On master the
same two steps already took 17 minutes 19 seconds before this mission (run
51958181735), and the mission's later items add tests.

## Ready for review

- [x] The server's guard controls run in their own job, `server-controls`, with the same condition, checkout, Bun version, Git identity and install as `controls`, and no longer in `ts`.
- [x] `AGENTS.md` names the jobs as they now are.
- [x] `scripts/ci-jobs.test.sh` and `ts/packages/cli/test/dogfood.test.ts` pass.

## Scope

`.github/workflows/ci.yml` and the sentence in `AGENTS.md` that lists CI's
jobs. No test, timeout or selection rule changes.

## Report

The step `bun test/controls.ts` in `ts/packages/server` moved from the `ts`
job to a new `server-controls` job. Nothing else runs differently. Merged as
trivial by the mission's lead: the diff moves one step and copies the
`controls` job's setup. Rerunning the cancelled job is what lets
atelier-cdgo merge meanwhile; that rerun hides nothing once this lands.

Not measured: whether the new job's own time (about 7 minutes of controls
plus install) stays stable. It has 20 minutes.
