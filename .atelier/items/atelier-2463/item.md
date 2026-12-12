---
schema: atelier.item
schema_version: 3
id: atelier-2463
title: Land reviewed work safely with Git, scoped checks and forge integration
status: changes_requested
mission: atelier-lbf7
labels: []
priority: medium
blocked_by:
- atelier-svrd
- atelier-6tem
implementers:
- thread:delegated-task:command%3Amcp%3Adfd0b7ae-c174-43ae-9944-4cf45f5aac28%3Adelegate-task%3A0d1dd125-3c72-4197-9d7c-acf9f25a1398
ready: null
trivial: null
caused_by: null
created_at: 2026-12-12T03:52:38.129976678Z
---

## Goal

Let an agent land a reviewed result safely on a base with no forge, judged from one typed description of what its branch changes, with the base's own checks and policy. Landing through the configured forge is atelier-00p7.

## Done when

- [x] Describe the records a branch changes as one typed value (raw status, effective base status and owner for each) and use it for every kind of delivery, backlog and plan branches included. A branch cannot finish another started item or close a newly claimed one, while it may still file, close or drop other records, and the check runs again on fresh refs after the merge checks. A mission branch is refused until the shared plan standing passes, the human's go-ahead included, and a branch that amends an agreed plan until `planGate` passes.
- [x] Land an item's, a mission's or a backlog branch on a base with no forge: the merged tree from `git merge-tree`, the base's root merge checks on it, the base's validators on an item's approval, the base moved by compare-and-swap, and the merged branch cleaned up. Exercise it with disposable repositories and local bare remotes, including interrupted operations and a head or base that moves while the checks run, and keep existing work safe. `submit` pushes the item's branch to the forge's remote, never forcing.
- [x] Run the affected checks on the intended tree using trusted policy. Demonstrate failures for changed requirements, unresolved conditions, conflicts, policy substitution and failed checks. Verify a successful retry after the cause is fixed. Each refusal has a test that fails when its guard is removed.
- [x] Cover atelier-cpfn: a file name that is not UTF-8 merges with an item, or is named when it refuses.
- [x] File the rest of the original item in atelier-lbf7: the forge adapter, stale CI (atelier-hlvq), settlement refs and `publish` (atelier-00p7); setup, worktrees and prune (atelier-65c9); the Bun merge checks, CI routing, the `ts/` descriptor and component-scoped checks (atelier-szn3).

## Scope

Use existing credentials only through established project tools. No live changes to external projects for tests. Delivery through a forge, setup and prune, and the check switch are the items filed above.

## Report

An agent can now land an item's, a mission's or a backlog branch with `atelier-next merge [<branch>]`, on a base with no forge. What the branch changes is described once by `branchChanges` in `@atelier/core`. The new `@atelier/delivery` package gates on that description, builds the merged tree, runs the base's own checks and validators on it, rereads everything on fresh refs, and moves the base by compare-and-swap. `submit` pushes the item's branch to the forge's remote. A base that merges through a forge is refused for now; atelier-00p7 builds that half. This slice is the first of four, as the lead agreed.

### What landed

- `ts/packages/core/src/changes.ts`: `branchChanges(git, view, branch, head)` and `changeConditions(changes, base)`.
  - `branchChanges` is one `BranchChanges` value. It holds the kind of branch, the fork, every changed path with whether its name is UTF-8, the code among them, and each record with `raw`, `fork`, `base` and `effective` status and an `owner`. It also lists each plan the branch changes.
  - `changeConditions` turns it into rules. Code comes only from an item's branch. An item's branch proposes no plan, a proposed plan merges only from its own branch, and no branch deletes a `mission.md`. No other item reaches the base started. No branch closes an item that a branch has claimed since, or edits an open copy the base has finished. Agreed plans are left to `planGate` from atelier-xzg8.
- `ts/packages/core/src/git.ts`: `Git.changedPaths` and `pathNames`. They list paths as bytes and decode each strictly. A name that is not UTF-8 comes back escaped (`\xff`) with `utf8: false`, never as another name (atelier-cpfn).
- `ts/packages/core/src/override.ts`: an override cannot pass a condition that is a human's decision (`resolver: "human"`, `decision: true`), such as the go-ahead, unless the human gives it. Before this change, the lead's `ATELIER_SKIP` passed `planGate`'s and `authorizePlan`'s "no go-ahead". The new delivery test found it. The reasons `code`, `conflict`, `moved`, `invalid records` and `validator` are not rules.
- `ts/packages/delivery`: `merge.ts`, `checks.ts`, `lock.ts` and `push.ts`, described under Delivery in `ts/README.md`.
  - The base must be anchored outside the branches.
  - The gate combines `changeConditions`, `mergeGate` for an item, `authorizePlan` and a planner, its lead or the human for a mission branch, and `planGate`. Uncommitted work in a checkout of the branch also holds it.
  - One override, by the lead of the work's mission or the human, covers the rules.
  - `git merge-tree` builds the merged tree, and a conflict refuses. Records that do not read in the merged tree refuse.
  - An item's branch runs the root `[[merge_check]]`s read from the base tip's own `config.toml`. A check is selected by `paths`, or always when the configuration changes. It runs in a detached checkout of the merge commit in the Git directory, and `passChecks` handles failures. The workflow package's `validate` then runs on the approval.
  - Under the lock, everything is read again on fresh refs. Then the base ref moves by `update-ref` compare-and-swap against the base commit the checks judged. A checkout of the base then takes the new files with `git read-tree -m -u`, only while it still has the base out, and holding that checkout's `index.lock`, so no Git command there can switch it midway. A file that move would overwrite refuses it before the ref moves. A journal records the move until the checkout has the files. If a merge is killed, the next one judges what the checkout holds: it finishes only the exact state a kill leaves, and refuses anything else without touching it. A checkout with the base or the branch in the middle of a merge, rebase, cherry-pick, revert or bisect (core's `refuseUnfinished`, from atelier-g9pl) holds the merge, at the gate and again at the reread, and no override passes it.
  - The merged branch is deleted unless a checkout holds work on it.
  - The merge lock is an exclusive `flock` on `atelier-merge.lock`, the Rust tool's own lock file, so the two tools never merge in one clone at once. The system releases it when its holder ends, so nothing judges or removes a stale lock. A live lock is waited for, then refused with exit 3. A dead process's merge checkout is cleared.
  - A branch that already landed is cleaned up, but only an Atelier branch: any other branch is refused before cleanup.
- `atelier-next merge [<branch>]`. `submit` pushes the item's branch to the forge's remote without forcing; a failed push leaves the submit standing.
- New items in atelier-lbf7, each blocked by this one:
  - atelier-00p7: the forge, atelier-hlvq, the settlement claim refs xzg8 left, and `publish`.
  - atelier-65c9: setup, worktrees and prune.
  - atelier-szn3: the Bun merge checks, CI routing, the `ts/` descriptor and component-scoped checks, without deciding atelier-w3cd.

### Evidence

Run in `ts/`: `bun run typecheck` passes. `bun test` gives 271 pass, 1 skip, 0 fail across 16 files after merging master, without `ATELIER_BASELINE`; CI runs it with the baseline. The delivery tests are `packages/delivery/test/merge.test.ts`, 29 tests on disposable repositories, and the CLI test is the last one in `packages/cli/test/cli.test.ts`.

1. One typed value for every kind of branch.
   - The backlog test files, closes and drops on one branch and lands.
   - The same test refuses a backlog branch that brings code, even with the human's override ("not a rule"), one that sets another item to `building`, and a stale edit of an item the base finished since.
   - "a branch cannot close an item claimed since" refuses a close after the item was claimed. It also refuses a close when the claim happens during the checks, through the reread on fresh refs.
   - The proposed-plan test refuses the mission branch until two independent verdicts and the human's go-ahead exist. Only the human may override there. A thread that did not plan it cannot merge it.
   - The amendment test refuses until one independent verdict, refuses the lead's override of the missing go-ahead, then lands once the human's go-ahead is recorded.
   - "plans change only through their own review" refuses an amendment, a proposal on a backlog branch, a deleted `mission.md` and unreadable merged records.
2. Local delivery.
   - The first item test checks the merge commit's parents, its message and the `Atelier-Merge:` trailer, the fast-forwarded base checkout, the deleted branch, and that no merge checkout is left.
   - A conflict refuses, and the branch lands after merging the base in.
   - A head moved during the checks refuses, and the next attempt lands. So does a base moved, with and without a checkout of it.
   - Uncommitted work in the branch's checkout refuses before any check runs.
   - A live holder keeps a merge out whether the lock file is empty, garbled or names a dead process. A child process killed with SIGKILL while holding the lock holds nothing, and the merge lands. Three concurrent `withLock` bodies never overlap. A dead process's merge checkout is cleared. A branch landed by hand is only cleaned up.
   - A merge interrupted after the base ref moved leaves the base's checkout with `D  ok.txt` staged and the journal behind. The retry refuses while an untracked `ok.txt` is in the way, and keeps the journal. Once that file is gone, the retry finishes the checkout, keeps an unrelated edit to `notes.md` made since, deletes the branch and drops the journal.
   - Killed after the base ref moved, then `git commit --only notes.md` on the base: the retry refuses, keeps the journal, the branch and that commit, and names a `git restore` of the merged paths. Running it settles the checkout, and the retry only cleans up.
   - Killed after the new index was installed: left alone, the retry only cleans up. A `git rm b.txt` staged since refuses and stays staged until committed, and then the commit is kept. A staged reversal of the whole merge, which matches the index the kill would have left, refuses and stays staged, because the journal says the new index was being installed.
   - `git bisect start` on the base's checkout refuses, even with the human's `ATELIER_SKIP`, before any check runs. One started while the checks ran refuses at the reread. After `git bisect reset` the branch lands.
   - `git switch notes` in the base's checkout fails with `index.lock` while the checkout takes the files, and the checkout ends on the base, clean. A checkout switched to `notes` after the ref moved but before it was locked keeps its branch, index and files.
   - The base advanced after the final reread, just before the move, refuses with the concurrent commit still on the base. The next attempt lands on top of it.
   - A base checkout switched to `notes` just before the move leaves `notes` and that checkout untouched while the base moves. A checkout that keeps the base out takes the new files and stays clean.
   - An untracked file the move would overwrite in the base's checkout refuses, and the file is kept.
   - An ordinary branch the base already holds, named or checked out, is refused, and its ref and checkout are left as they were.
   - An unanchored base refuses, and so does a forge's base.
   - With a shared bare remote, a merge moves only the local base. Pushing it is refused while the other clone's commit is missing, and goes through once the base holds both.
   - The CLI test pushes a submitted branch to a bare `origin`.
3. Checks, policy and retries.
   - A failed check refuses. The implementer's override is refused, and so is the lead's reason that does not name the check. The lead's named reason passes and the trailers record it. A fixed branch lands.
   - A branch that rewrites the check and names itself as the base is still judged by the base's check, and every check runs because the configuration changed. An unreadable base check list refuses.
   - The base's validator refuses an approval even though the branch deleted the policy. An untrusted extension refuses. Once the base's validator is fixed, the branch lands.
   - Changed requirements refuse, and the branch lands once restored. An unfixed condition refuses.
4. atelier-cpfn: an item's branch with `api/bad-\xff-name` lands, and `branchChanges` lists the path escaped. A backlog branch with `odd-\xfe` is refused, and the refusal names the path. A conflict in `bad-\xff` names the path escaped.
5. Negative controls. A script removed each of 48 guards in turn and ran the delivery tests and `packages/cli/test/cli.test.ts`. Every removal failed at least one test.
   - The guards: each change rule; handing agreed plans to `planGate`; `planGate`; the human-decision rule in `override`; `mergeGate`; `authorizePlan` and the mission merger; both dirty checkouts; the anchored base; the forge refusal; the override refusal; conflicts; merged records; reading the checks and the policy at the base tip; unreadable checks; failed checks; records branches running no checks; path selection and the configuration rule; the validator; head, base and fresh-rule rereads; the exclusive `flock`; the compare-and-swap against the judged base; the checkout's `index.lock`, its HEAD check and the index replacement; the journal; recovery's three rules (nothing staged, the exact killed state before install, refusing the rest); the unfinished-operation check at the gate and at the reread, and its standing as no rule; the overwrite check before the move; checking the branch's kind before cleanup; and escaping non-UTF-8 names in changes and in conflicts.
   - After round 1, the base-moved reread was caught only by the new compare-and-swap, so its test now also checks the reread's own message.
   - The first run found four guards that no test isolated: the item-branch plan rule, the early dirty check, the anchored base and the moved base. Each test now isolates its guard.

### Departures from the Rust tool

- Mission and backlog branches run no merge checks, as in Rust. An item's branch runs root checks only. Component checks and validating the merged tree's descriptors are atelier-szn3's.
- Rust refuses uncommitted changes in the checkout `merge` runs in. Here the merge reads refs, so it refuses uncommitted work only in a checkout that has the merged branch out, or, since the merge moves it, one that has the base out.
- A plan amendment uses `planGate`. The Rust merge's plan summary in the merge message is not ported.
- `--trivial` is not ported.
- The merge lock is the Rust tool's `flock`, taken through `bun:ffi` from the C library, so it runs on Linux and macOS only.
- Rust fast-forwards the base's checkout with `git merge --ff-only`, which moves whatever branch that checkout has out. Here the base ref moves first by compare-and-swap, and the checkout's files follow.
- Merging with a forge configured is refused, where Rust merges through the forge.
- `submit` pushes but opens no pull request.

### Limitations

- The reread after the checks catches a claim made in this clone. A claim made in another clone is caught only once fetched; atelier-00p7 fetches the owner branches before the gate.
- Residual windows. A merge killed while it holds the base checkout's `index.lock` (the milliseconds of `read-tree`) leaves that file behind. Git then names it to remove, and the next merge refuses until it is gone. Recovery replays the move only for an index exactly equal to the old base's tree, with the base checkout at the merge commit and the journal saying the new index was never being installed. A user who stages exactly that reversal of a merge killed before install is the one case it cannot tell apart, and it then completes the merge as the user intended to undo. A Git command started in the base checkout during the moment between `git switch`'s index write and its HEAD update still interleaves, as it does with Git's own commands.
- A record directory named with bytes that are not UTF-8 is not read as a record: such a path is listed, and counts as code only outside `.atelier/`.
- `branchChanges` reads every record at the fork, head and base, one directory at a time. That is fine at this repository's size, not tuned for large backlogs.

### Round 1

- 1-p99z.2 asked for a refusal when the base's checkout switches branches just before the move. The fix moves the base ref itself by compare-and-swap, so `notes` and the switched checkout are never touched. The base still lands, because it is exactly the commit that was judged. Only the checkout's files are left alone, and the cleanup says so. A refusal would protect nothing more.
- Removing the base-moved reread no longer failed any test, because the new compare-and-swap catches the same move. I kept the reread, since it refuses before a merge commit is made, and its test now checks the reread's own message.

### Round 2

- 2-fo5y.2: the checkout's HEAD check and its file update now run under the checkout's own `index.lock`, which `git switch` also takes, so a switch cannot land between them. The window the round 1 Report named is gone.
- 2-fo5y.6: a journal is written before the base ref moves and dropped once the checkout has the files. A later merge finishes a journaled move first, before it takes the already-merged path.
- 2-fo5y.7: the lock is the kernel's `flock`, the same one the Rust tool takes, so no lock is ever judged stale or removed. The stale-cleanup path that let a third merge in no longer exists.

### Round 3

The lead preferred `git merge --ff-only` in the base's checkout over the journal. Round 1's confirmed finding 1-p99z.2 rules that out. The reviewer switched the checkout to `notes` between the HEAD check and `merge --ff-only`, and Git fast-forwarded `notes` instead of master. `merge --ff-only` takes the checkout's `index.lock` itself, so merge cannot hold that lock across the check. So, as the lead's ruling allows, recovery now judges the checkout's actual index against the trees, and refuses whatever it cannot tell apart.

- 3-qnz2.2: a base that moved past the merge commit no longer drops the journal. With anything staged against HEAD, recovery refuses, keeps the journal and the branch, and names the `git restore` that settles it.
- 3-qnz2.4: the journal now marks `installing` just before the new index replaces the old. A journal in that phase never replays the move. Neither does any index that differs from the exact state a kill leaves.
- atelier-g9pl's guard: merge refuses while a checkout has the base or the branch mid-operation, as a condition no override passes, rather than bypassing it.

### Responses

- 1-p99z.1: fixed in 7ffae919cea08979dbfc79463756acc19c1a5ea5
- 1-p99z.2: fixed in 7ffae919cea08979dbfc79463756acc19c1a5ea5
- 1-p99z.3: fixed in 7ffae919cea08979dbfc79463756acc19c1a5ea5
- 1-p99z.4: fixed in 7ffae919cea08979dbfc79463756acc19c1a5ea5
- 1-p99z.5: fixed in 7ffae919cea08979dbfc79463756acc19c1a5ea5
- 2-fo5y.2: fixed in a590713bca4143a6d1a4a1ed4171965cd6517d09
- 2-fo5y.6: fixed in a590713bca4143a6d1a4a1ed4171965cd6517d09
- 2-fo5y.7: fixed in a590713bca4143a6d1a4a1ed4171965cd6517d09
- 3-qnz2.2: fixed in 77851b4cb196610680178657ebb59e986e19c3ef
- 3-qnz2.4: fixed in 77851b4cb196610680178657ebb59e986e19c3ef
