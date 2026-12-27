---
schema: atelier.item
schema_version: 3
id: atelier-joa3
title: Give the trial's tsc test a 60 second limit, because it runs for 3 to 5 seconds against a 5 second default and failed master's CI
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
created_at: 2026-12-27T01:46:24.716Z
---

## Goal

Master's CI stops failing by chance on a test this mission did not touch. On
the merge of atelier-xusp (run 52038088915) the `ts` job failed on one test,
`ts/trials/ewfq/ewfq.test.ts`, "tsc checks state-specific refinements ...",
which "timed out after 5000ms" with 1146 other tests passing. The test runs
the TypeScript compiler several times. On three passing runs of the same day
it took 3151 ms and 4765 ms where its time was printed, against Bun's default
limit of 5000 ms, so a slower runner fails it.

## Ready for review

- [x] The test has its own limit of 60 seconds. Nothing else about it changes.
- [x] The test passes locally with the new limit.

## Scope

One line of `ts/trials/ewfq/ewfq.test.ts`.

## Report

The test's closing line gives it a 60 second limit. Merged by the mission's
lead without a reviewer: the diff is one argument to `test`. It hides
nothing: the compiler runs are as slow as before, and they are a historical
trial's negative type checks, which need no speed.

Not done: making the test faster, or looking for other tests that run close
to the default limit.
