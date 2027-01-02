---
schema: atelier.item
schema_version: 3
id: atelier-ylrj
title: Find why two threads starting one item at once both succeeded in CI, and make the loser's refusal certain
status: done
mission: null
labels: []
priority: medium
blocked_by: []
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-31T01:47:26.445Z
---

## Goal

`ts/packages/cli/test/e2e.test.ts` starts one item from two threads at once
and expects one `atelier start` to exit 0 and the other 1: "one wins, the
other is refused and keeps nothing". On 31 December 2026, CI's `ts` job on
pull request 526 (run 52879368513, a change to documents only) saw both exit
0, at the line `expect(codes.slice().sort()).toEqual([0, 1])`. The failed job
passed when run again, with no change to the code.

Either two threads can both be told they hold one item, which is a fault in
`start`, or the test's race does not always overlap and the second start is
then a legitimate one of some other kind. Find which, with the steps that
reproduce it, and fix that. Running the job again hid it once already.

## Ready for review

- [ ] The Report says which of the two it is, with a run that reproduces two
  successes locally or the reason that cannot happen.
- [ ] If `start` let both through, a test holds that it no longer does. If
  the test was wrong, it now fails only when `start` is.

## Scope

In: `atelier start`'s claim of an item and the contention case in
`ts/packages/cli/test/e2e.test.ts`. Not in: any other test's timing.

## Report

Answered by atelier-f8yz, merged as 60c079a76. It was the test, not a fault in start: when the two starts really overlap, the compare-and-swap on the branch refuses the second. Two exits of 0 happen when the second start reads after the branch exists and takes the item over. The test now forces the overlap, so it fails only when start does. Whether start should take over silently is atelier-ls8i.
