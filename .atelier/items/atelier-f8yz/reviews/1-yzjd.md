---
schema: atelier.review
schema_version: 3
round: 1
commit: 13951b37f93cc75e235c1325864acce51a1505c7
reviewers:
- thread:delegated-task:command%3Amcp%3A0af52810-b0fb-450b-9448-ab0207239899%3Adelegate-task%3A7b5c845a-9c37-436a-841c-744e6e40311d
model: null
verdict: approve
created_at: 2026-12-31T23:41:22.071Z
---

## Summary

- **Complexity:** low. The change adds one 20-line test helper (`heldAtRefWrite`) and rewrites the contention block in `ts/packages/cli/test/e2e.test.ts`, plus the follow-up item `atelier-ls8i`, with no production code changed.
- **Value:** high. It removes a timing-dependent CI flake that blocked unrelated merges, while exercising the atomic ref guard in `commitChange` directly.
- **Risk of merging it:** low. Only `e2e.test.ts` and `.atelier/items/` records change, and any regression shows immediately in CI and is easy to revert.

The value is worth the cost. The test fixes the cause of the flake instead of hiding it with a retry, sleep, skip or loosened check.

**Timing independence.** I traced every `git` call on the `atelier start <id>` path across `openSession`, `claim` (`ts/packages/core/src/lifecycle.ts`), `commitChange` (`ts/packages/core/src/commit.ts`) and `Git.exec` (`ts/packages/core/src/git.ts`). `commitChange` makes the only `update-ref` call in `start`, after `openSession` has read the item as open and after the early non-atomic `git.commit(ref)` check has passed. `Git.exec` spawns `"git"` via `PATH`, so the wrapper intercepts it; if it did not, `reached()` would throw when the child exited instead of passing. `won = cli(...)` and `f.git("for-each-ref")` run synchronously while the loser is held, `late.release()` runs after both, and every assertion on the loser runs after `await late.child.exited`. If an assertion throws before `release()`, `afterAll` deletes `tools` and `held`, so the wrapper loop exits within 50 ms. The ~100-byte stdin payload for `update-ref --stdin` fits well inside the OS pipe buffer, so `feed()` finishes writing before `exec git` reads it. One tiny leftover remains from the old contention block: `const env = (t: string) => envFor(w, t)` now has only one caller, 93 lines later in the interruption block, which could call `envFor(w, LEAD)` directly.

**Guard coverage.** Because the held process is stopped at `update-ref`, it has already passed `unmet("start", f)` and `commitChange`'s early `git.commit(ref)` check. Only the 40-zero old value in `git update-ref --stdin` (`ts/packages/core/src/commit.ts`) stops it from overwriting the winner's branch. Without that old value, the held `start` overwrites `refs/heads/<A>` and exits 0, breaking exit code, refusal text, `for-each-ref`, and the winner and loser checks on `item.md`.

**Report and follow-up item.** The diff touches no file under `ts/packages/*/src`. Commit `bb9068e0c` is the first parent of `atelier-uckh`'s merge, `04da708a9` is `master`, and `25e4fcf17` is the test change. The Report is honest that 0 failures in 20 runs on `bb9068e0c` and `master` do not reproduce the CI flake and cannot say whether `atelier-uckh` changed its rate. `atelier-ls8i` fairly states the quiet take-over problem and changes no behaviour of `start` on this branch.

**What I checked.** I read the full diff against `master`, `e2e.test.ts`, `lifecycle.ts`, `commit.ts`, `git.ts`, `feed.ts` and `atelier-ls8i/item.md`. In a separate worktree of `atelier-f8yz`, I ran `bun install --frozen-lockfile`, `bun run typecheck`, `bun test packages/cli/test/public-files.test.ts`, `atelier check`, and `bun test packages/cli/test/e2e.test.ts` whole three times in a row (all three passed, 68 assertions each).

**What I did not check.** I did not re-run the 20-run baselines on `bb9068e0c` or `master`, nor the 50-run streak on this branch. I did not modify `commit.ts` to re-run the negative control (the prompt forbids changing the code under review), so I verified that claim by code inspection. I did not test on macOS.

## Finding 1: Useful: heldAtRefWrite discards stderr when the held CLI exits before update-ref
Recommendation: defer
Dropped by thread:delegated-task:command%3Amcp%3A2c672bf0-24e7-43ba-88c2-3d0f7aff5624%3Adelegate-task%3Adf91a32c-4686-421d-a8bc-e90a21624e5e: fixed before the merge, in a4d75d8c6: the helper's error now quotes standard error too

`heldAtRefWrite` in `ts/packages/cli/test/e2e.test.ts` spawns the compiled CLI with `stderr: "pipe"`, but `reached()` only includes `child.stdout` in the error thrown when `child.exitCode !== null`. If `atelier` fails before `update-ref` with an error written to `stderr` (such as a runtime crash), the thrown message omits the cause. Include `child.stderr` alongside `child.stdout` in that error.
