---
schema: atelier.item
schema_version: 3
id: atelier-f8yz
title: Make the end-to-end test of two threads starting one item not depend on the processes overlapping
status: building
mission: null
labels: []
priority: high
blocked_by: []
implementers:
- thread:delegated-task:command%3Amcp%3A0af52810-b0fb-450b-9448-ab0207239899%3Adelegate-task%3A60351ba1-b38b-4d38-9cf8-0a1f7a2a097a
ready: null
trivial: null
caused_by: null
created_at: 2026-12-31T15:30:34.992Z
---

## Goal

`ts/packages/cli/test/e2e.test.ts`, about line 225, starts `atelier start A`
as two threads at once and expects one to win and the other to be refused
(`expect(codes.slice().sort()).toEqual([0, 1])`). On 31 December 2026 CI's
`ts` job failed there on pull request #549 at `5e5bdfb01` with `[0, 0]`: the
two processes ran one after the other, and the second took the item over,
which `start` allows. Nothing in that pull request touches `start`.

So the test passes only when the two processes overlap, and fails a merge's
CI when they do not. Since mission atelier-a7yt every command loads
`atelier.ts` in a child process before it does anything else, which changes
when each of the two reaches its write; whether that made the failure more
likely is not known. First find out how often it fails: run the test file
whole twenty times on the commit before atelier-uckh (`bb9068e0c`) and on
`master`.

What the test is for is the guard that refuses the loser of a real race. If
that guard can only be shown by forcing the overlap, force it (hold one
process at the write, as the delivery package's lock tests do) instead of
hoping for it.

## Ready for review

- [ ] The Report says how often the test failed in twenty whole-file runs on `bb9068e0c` and on `master`.
- [ ] The test shows the loser of a race is refused and keeps nothing without depending on timing, and passes fifty whole-file runs in a row.
- [ ] If a second `start` by another thread after the first has finished should not be a quiet take-over, the Report says so and files that; this item changes no behaviour of `start`.

## Scope

In: that test. Out: `start` and its take-over rule.
