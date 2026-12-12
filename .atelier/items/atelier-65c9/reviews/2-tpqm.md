---
schema: atelier.review
schema_version: 3
round: 2
commit: 7aa3cd25187be930c798dc11798b5b4b0ecdd5ae
reviewers:
- thread:delegated-task:command%3Amcp%3Af20d226a-f292-46ea-923c-bdf99eb710a6%3Adelegate-task%3Ac973279d-0616-49ea-9a3e-da1a7bf9d4a0
model: gpt-6.1-sol
verdict: changes
created_at: 2026-12-12T10:44:29.167195090Z
---

## Summary

Checked the five carried findings and the changes between `1715484ff6ef796bad268d2caba4bdcda92f67af` and `7aa3cd25187be930c798dc11798b5b4b0ecdd5ae` in this item's source, tests, controls, README and Report. All five earlier findings are fixed in their reproduced cases. The new shared inventory introduces the removal race below.

Validation passed: `bun run typecheck` in `ts/`; delivery's `bun test` (72 pass, two baseline-dependent tests skipped); `ATELIER_BASELINE=$(command -v atelier) bun test test/setup.test.ts` (14 pass, including those two parity tests); and CLI's `bun test` (16 pass). The delivery run includes the real SIGKILL merge test and the new regressions. Additional probes used disposable repositories, including an actual CLI invocation in a clone through a local bare remote. No production checkout was pruned.

I did not run the nine-minute mutation controls, which rewrite source files. I could not read PR #396's CI state: `pull_request_read` returned "This thread's project has no recognised remote. Pass host or url." despite the explicit repository; its advertised arguments expose neither host nor URL. Scope, unchanged checklist lines and untouched Report claims retain the earlier round's judgment.

## Finding 1: Critical: the unregistered-directory sweep deletes unsaved files without inspection
Recommendation: fix now
Was: 1-j8b0.1
Response: fixed in 3f753b8eb3d850a5983162dca933e58bdda09d48
Now: fixed

`leftovers` now reports unregistered merge-named paths as kept. The new regression checks preview, apply and the merge sweep, and verifies that recovery notes remain.

## Finding 2: A merge commit with recovery work is treated as disposable solely because it has two parents
Recommendation: fix now
Was: 1-j8b0.2
Response: fixed in 3f753b8eb3d850a5983162dca933e58bdda09d48
Now: fixed

`stranded` checks commits reached from HEAD and its reflog, and `trialMerge` exempts only a clean two-parent merge whose reconstructed tree matches. The amended-content and reflog-only recovery regressions pass, while an unchanged trial merge remains removable.

## Finding 3: The merge sweep can remove the checkout from which prune is running
Recommendation: fix now
Was: 1-j8b0.3
Response: fixed in 3f753b8eb3d850a5983162dca933e58bdda09d48
Now: fixed

`leftoverHeld` now protects the invoking directory and repository before other judgments. The CLI subprocess regression runs from the leftover itself and preserves it; the explicit merge-sweep protection also passes.

## Finding 4: A configured base whose name matches an item can be deleted
Recommendation: fix now
Was: 1-j8b0.4
Response: fixed in 3f753b8eb3d850a5983162dca933e58bdda09d48
Now: fixed

`landed` excludes `view.config.baseBranch` independently of its record or checkout occupancy. The detached-main, item-named-base regression checks preview, apply and after-merge cleanup and retains the branch.

## Finding 5: Setup replaces null hook containers that Rust refuses
Recommendation: fix now
Was: 1-j8b0.5
Response: fixed in 3f753b8eb3d850a5983162dca933e58bdda09d48
Now: fixed

`mergeHooks` defaults only absent properties. Both explicit-null forms are refused with unchanged file bytes in the passing refusal regression.

## Finding 6: Critical: the sweep deletes recovery work added while it inspects other leftovers
Recommendation: fix now

`ts/packages/delivery/src/worktrees.ts:335` waits for `leftovers` to judge every checkout before removing any of them. At line 340 it then removes each candidate using only the saved path and force count. It never checks that candidate's current HEAD, reflog, ignored files, processes or registration again. The new batching creates an interval spanning every later checkout's process scan, Git commands and merge reconstruction. The merge lock does not stop someone recovering work there. Git's unforced removal deletes ignored local files and does not protect an unreferenced detached commit.

Reproduced through the real CLI in a disposable clone with a local bare remote: commit `.gitignore` containing `.env`, then add two clean detached worktrees at `.git/atelier-next-merge-4200` and `.git/atelier-next-merge-4201`, both at `master`. A temporary Git wrapper writes `RECOVERY=unsaved` to the first worktree's `.env` when `status` inspects the second. `atelier-next prune --apply --repo <clone>` exits 0, prints that both worktrees were removed, and deletes the recovery file. The wrapper only schedules the write; it forwards every command to the real Git. A separate probe at the same point commits a new `recovered.txt` in the first checkout: `sweep` removes it and its HEAD reflog too, with no ref containing the recovery commit afterward.

Re-read each candidate immediately before removal, including its registration and locks, current commit and reflog reachability, processes, Git operations and unsaved files, and derive any force flag from that fresh judgment. A decision made before inspecting the other candidates cannot authorize removal afterward. Add regressions for an ignored local file and a unique recovery commit appearing in an earlier candidate while a later one is inspected, through the shared sweep used by prune and merge. Both must survive, while unchanged clean leftovers must still be removed.
