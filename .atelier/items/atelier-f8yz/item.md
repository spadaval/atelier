---
schema: atelier.item
schema_version: 3
id: atelier-f8yz
title: Make the end-to-end test of two threads starting one item not depend on the processes overlapping
status: approved
mission: null
labels: []
priority: high
blocked_by: []
implementers:
- thread:delegated-task:command%3Amcp%3A0af52810-b0fb-450b-9448-ab0207239899%3Adelegate-task%3A60351ba1-b38b-4d38-9cf8-0a1f7a2a097a
- thread:delegated-task:command%3Amcp%3A2c672bf0-24e7-43ba-88c2-3d0f7aff5624%3Adelegate-task%3Adf91a32c-4686-421d-a8bc-e90a21624e5e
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

- [x] The Report says how often the test failed in twenty whole-file runs on `bb9068e0c` and on `master`.
- [x] The test shows the loser of a race is refused and keeps nothing without depending on timing, and passes fifty whole-file runs in a row.
- [x] If a second `start` by another thread after the first has finished should not be a quiet take-over, the Report says so and files that; this item changes no behaviour of `start`.

## Scope

In: that test. Out: `start` and its take-over rule.

## Report

The race in `ts/packages/cli/test/e2e.test.ts` is now forced, so the test can
no longer refuse a merge because two processes happened not to overlap. No
file under `ts/packages/*/src` changed.

**How often it failed.** `bun test packages/cli/test/e2e.test.ts`, whole, one
run at a time on one Linux host:

| Code | Runs | Failed |
|---|---|---|
| `bb9068e0c`, before atelier-uckh | 20 | 0 |
| `master` at `04da708a9` | 20 | 0 |
| This branch at `25e4fcf17` | 50 | 0 |

The first two rows do not reproduce the CI failure, so they cannot say
whether atelier-uckh made it more likely. The cause was shown another way:
with the second of the old test's two processes started 3 seconds late, the
old test fails with CI's answer, `[0, 0]`.

**The guard.** `claim` in `ts/packages/core/src/lifecycle.ts` calls
`commitChange` in `ts/packages/core/src/commit.ts`, which builds the commit
and then makes the item's branch with `git update-ref --stdin`, giving
forty zeros as the old value. Git makes the branch only if it does not exist.
The loser's `update-ref` fails, and `start` exits 1 with "was made by another
thread first". An earlier look in `commitChange` for an existing branch gives
the same message, but it is not atomic.

For either to fire, the loser must have read the item as open before the
winner's `update-ref` makes the branch. For the compare-and-swap itself, the
loser must also be past the earlier look. A `start` that reads the item after
the branch exists finds it `building` and takes it over with exit 0, which is
the `[0, 0]`.

**How the test forces the overlap.** One thread's `start` runs with a `git`
first on its `PATH` that stops at `update-ref` and runs the real Git for
everything else. The test waits until that process has arrived there, runs the
other thread's `start` to its end, then lets the first go on. The held thread
is always the loser. The test expects its exit 1 and the refusal's text, that
no ref in the repository changed after the winner's `start`, and that the
item's record on the branch names the winner and not the loser.

With the old value removed from the `update-ref` input, the new test fails:
the held thread's `start` exits 0.

**A second start after the first has finished** should not be a quiet
take-over, in my view. Which answer the second thread gets depends on
milliseconds, and the thread that lost the item is not told until its `submit`
is refused. That is filed as atelier-ls8i. Nothing about `start` changed here.

**Not tested.** The test holds one process and does not let two
`update-ref` commands run at the same instant, so it relies on Git's own ref
lock for that case. It covers two threads in one clone, not two clones. The
runs were on Linux only.

### After the approval

Review 1-yzjd approved the item and deferred one finding: the helper's error
for a `start` that ends before it writes a ref quoted standard output alone.
The lead that started this work took the item over to fix that before the
merge, since the item is in no mission and only its holder may merge it, and
since that error is the first thing a reader sees if this test ever fails
again. The error now quotes standard error too. The path has no test: the
whole file passed once more with the change, which does not reach it.
