---
schema: atelier.item
schema_version: 3
id: atelier-65c9
title: Set up clones, manage worktrees and prune landed branches with the new CLI
status: in_review
mission: atelier-lbf7
labels: []
priority: medium
blocked_by:
- atelier-2463
implementers:
- thread:delegated-task:command%3Amcp%3A631779df-f873-40c3-bce2-bea7b8419eb5%3Adelegate-task%3A3cd87af4-4371-4b1c-8e76-dda87574ff32
ready: null
trivial: null
caused_by: null
created_at: 2026-12-12T07:09:19.299200851Z
---

## Goal

Let an agent set up a clone and keep its checkouts tidy with the new CLI: hooks installed, a worktree per branch, and landed branches and checkouts removed without losing anyone's work.

## Done when

- [x] Port `setup`: install the hooks so they run the installed tracker's checks until the cutover, and record what `setup` records today, in a disposable clone with a local bare remote.
- [x] Port `prune` and the after-merge local cleanup: preview, then `--apply` removes clean checkouts of landed Atelier branches, clean detached checkouts at merged commits and the branches they free. It keeps the main and current checkouts, locks, dirty and unmerged work, and ignored local files such as `.env`. Each kept case has a test.
- [x] Give the worktree commands a test for interrupted operations: a checkout left by a killed command is recognised and removed only when nothing in it is unsaved.

## Scope

`ts/packages/delivery` or a new module beside it, the CLI's `setup` and `prune`, and their tests. The forge's cleanup is atelier-00p7's.

## Report

An agent can now set up a clone and prune landed work with `atelier-next setup [claude|codex]` and `atelier-next prune [--apply]`, and `merge` deletes the other landed Atelier branches after it lands. Nothing here was run outside disposable clones.

What changed, all in `ts/packages/delivery` and the CLI:

- `setup.ts`: ported from `setup.rs`. The hooks are the Rust tool's script byte for byte (`exec atelier check --hook <name>`), so until the cutover they run the installed tracker's checks, and each tool's `setup` finds the other's hooks its own. The harness settings are merged as Rust merges them, keys sorted as `serde_json` writes them.
- `prune.ts`: the preview, `--apply` under the merge lock, and `afterMerge`, which `merge` now calls after its own cleanup on both of its paths.
- `worktrees.ts`: what a checkout holds, the processes using it, the branches a rebase or bisect reserves, and the merge's sweep of checkouts killed merges left. The sweep moved here from `checks.ts`.

Evidence, per checklist line:

- Setup: `test/setup.test.ts` runs in a clone of a local bare remote (`test/clone.ts`). It covers the three hooks written once for every worktree, a second run that changes nothing, a non-executable hook of Atelier's, kept hooks (executable, not executable, a symbolic link), a taken `<name>.local`, a run stopped after the move, `core.hooksPath` outside the clone, the CLI's exit codes, and the harness merge (other hooks kept, an older setup's handler replaced, a new file, five unreadable shapes, a symbolic link, codex). With `ATELIER_BASELINE` set, two clones from the same start (kept hooks, an unsorted settings file with a control character and non-ASCII text) get identical bytes from the Rust `setup` and from ours. Each tool's second run on the other's output changes nothing, and the installed pre-commit hook refuses a broken record. I ran it against the installed `atelier 0.10.0`; CI runs it against the build from the same commit.
- Prune: `test/prune.test.ts` keeps, each with its reason: the main and current checkouts, locked, under `~/.t3/worktrees` and `~/.cache`, private to another command, missing (still registered after `--apply`), moved, unlinked, unmerged branch, detached outside the base, in use by a process, mid-bisect, `.env`, a changed file, an untracked file, an assume-unchanged file, and a branch a stopped rebase reserves. It removes clean checkouts of a landed branch and a detached one with ignored build output, and deletes five kinds of landed branch (done, dropped, started on base, done mission, merged backlog). It keeps an open item's branch, a mission's open branch, `backlog/active`, `t3/` branches (including with `branch_prefix = "t3/"`), a symbolic branch and an unmerged one. Five tests change the checkout or branch between the judgment and the removal. The others cover the refusal with an unanchored base, the lock (exit 3, nothing removed), the CLI, and `afterMerge` leaving every checkout and the branch a reviewer has out.
- Interrupted: `test/interrupted.test.ts` SIGKILLs a real `atelier-next merge` while its check runs. The base is unchanged and its checkout is left. That checkout is kept while the orphaned check process still works there, kept with an untracked file, and kept with a commit no branch has. Once clean, the next merge removes it and lands. A checkout Git left locked `initializing` is removed by either tool's name; a deliberate lock, a lost `.git` link or a bisect keeps it. A user checkout whose tracked files were partly deleted, as a killed `git worktree remove` leaves it, is removed. With a changed file too it is kept, and with its `.git` gone it is kept.
- Controls: `bun test/controls.ts` removes each guard in turn, and a test fails for every one of the 71 (run after merging atelier-00p7). `--texts` checks only that each guard's text is still in its file, in seconds.

Typecheck, `bun test` in `packages/delivery` (159 pass, 4 skipped without `ATELIER_BASELINE`, five runs in a row) and `packages/cli` (17 pass) pass locally after merging master with atelier-00p7.

Differences from the Rust tool, on purpose:

- A tracked file that is only missing does not keep a checkout, since its commit holds it. Rust keeps it, which would strand a checkout a killed removal left. Such a removal is forced after a recheck.
- A checkout a process on this host is using is kept (from `/proc`, else `lsof`; kept when neither can be read). Rust only spared the invoking one.
- The merge's sweep no longer runs `git worktree prune`, which dropped the registration of any user checkout whose directory was gone. It no longer force-removes a killed merge's checkout: one holding unsaved work, a commit only it reaches, or the command's own directory is kept and said, and an unregistered directory with a merge checkout's name is kept rather than deleted.
- `prune --apply` refuses when only the checkout's configuration names the base.
- A private checkout in the Git directory other than a merge's (Rust's `publish` checkouts) is kept; `publish` is atelier-00p7's, which can add its ownership check.

Limitations:

- `status` does not yet print Rust's "no hooks" line or the pile-up count. `hooksInstalled` is exported for it.
- Two guards have no control: the host that cannot list processes, and a settings file changed while `setup` runs. Both are hard to provoke in a test.
- A landed branch's checkout whose HEAD differs from the branch tip read moments earlier has no control either. It only matters in a race.
- Floats such as `1.0` and integers above 2^53 in a settings file are written as JavaScript writes them, not as `serde_json` does.
- `bun test/controls.ts` takes about nine minutes, so CI does not run it.

### Round 1 fixes

All five round-1 findings held when I reproduced them, and each was fixed with a regression test and a control. The cause they share: the sweep trusted a leftover's name and shape (merge-named, two parents, unregistered) as proof that its contents were the tool's own. It now judges the contents and Git's state every time.

- Finding 1 (unregistered directory deleted): an unregistered merge-named directory is now kept with its reason, in the preview and by the sweep (`leftovers` in `worktrees.ts`). Test: "a directory with a merge checkout's name that Git has not registered is kept".
- Finding 2 (two parents treated as disposable): a leftover is kept while its HEAD or HEAD's reflog reaches a commit no branch, remote-tracking branch or tag holds, unless that commit is the unchanged trial merge: two parents whose clean `git merge-tree` rebuilds the same tree (`stranded`, `trialMerge`). The amended merge is kept. The killed-merge test now also keeps a commit that is only in the reflog. I did not apply the reflog rule to users' checkouts, whose HEAD must already be on landed work. There, every `--amend` leaves a commit in the reflog, so the rule would keep nearly every real checkout.
- Finding 3 (prune removes its own directory): `leftoverHeld` keeps a leftover holding the command's directory or repository. `prune` passes its own, and `merge`'s sweep defaults to the process's directory and the repository. Test: a `prune --apply` subprocess started inside a leftover keeps it.
- Finding 4 (a base named like an item): `landed` excludes the configured base branch again. Test: base `t-done` with a done item `t-done`, detached main checkout, through preview, `--apply` and `afterMerge`.
- Finding 5 (null hook containers): only an absent `hooks` or event list is defaulted (`Object.hasOwn`), so an explicit `null` meets the existing refusals. Both null forms were added to the refusal cases, which check the file is unchanged.

### Round 2 fix

Finding 6 held: the sweep judged every leftover, then removed each on that earlier judgment, so work begun in one while the others were judged was lost. Each candidate is now judged again, from its current registration, just before Git removes it, and Git's force comes from that fresh judgment (`sweep` in `worktrees.ts`). This is the rule `prune` already applied to users' checkouts. Tests: an ignored `.env` and a recovery commit made in two leftovers after they were judged both survive the shared sweep, while an unchanged one beside them is removed, and `prune --apply` keeps one that gained a `.env` the same way. The new guard's control is in `test/controls.ts`. A window of a few Git commands remains between the last judgment and the removal, as for any check-then-act on a working tree.

### Round 3 fix

Finding 2 held, and with the six before it, it was one defect: removal was decided from an earlier or partial read of the checkout. Now exactly one function makes the final read of a checkout and returns either the reason to keep it or the complete instruction to remove it, force flag included, and the removal uses nothing else. For a killed merge's checkout that is `judgeLeftover` in `worktrees.ts`, which `sweep` calls just before `removeCheckout`. For a user's checkout it is `last` in `prune.ts`, which reads the registration again and passes it with a fresh process listing to the same `judge` the preview uses. The old `leftoverHeld` and `remove` are gone. Force is never chosen from a missing tracked file alone: any untracked, changed or ignored local file other than build output keeps the checkout, whatever else is true of it. The after-merge cleanup removes no checkout; it deletes only branches, after reading the checkouts and reserved branches again, with a compare-and-swap on the tip it judged.

Regressions (`test/interrupted.test.ts`): an ignored `.env` and a missing `saved.txt` plus an untracked `recovery.txt` written just before the last read both keep their checkouts, while one with only a missing tracked file is removed. A leftover switched to a branch after it was judged is kept, and a user's checkout that gains untracked work beside a missing tracked file just before removal is kept. The new guards' controls are in `test/controls.ts`.

The window between that one read and Git's own removal remains: a process can still write into the checkout in the few milliseconds between `git status` and `git worktree remove`, and that write would be lost. Closing it would need Git to remove only what it just inspected, which it cannot do.

### Merging atelier-00p7

atelier-00p7's forge merge landed after round 4. The after-merge cleanup now runs last on all three of `merge`'s paths: the local merge, the forge's merge after its catch-up, and the rerun after the forge merged. It still deletes only local branches, never moves the base, and never deletes a branch on the forge's remote.

Keeping both sides was not enough. When the catch-up's overwrite guard leaves the local base behind, the base every command reads is the forge's, which holds the merged branch, so the cleanup deleted the branch the merge had just kept for its rerun, and the rerun refused with "this clone has no local branch". atelier-00p7's own test 1-2jte.1 caught it. Now `prune` and the cleanup count work as landed, and a detached checkout as inside the base, only once the local base branch holds it too. Tests in `test/forge.test.ts`: the cleanup ends both forge paths, and with the local base behind, the merged branch and a checkout at its head are kept by the merge and by `prune --apply` until the rerun catches up. Each of the four new guards has a control. This changes behaviour the round-4 review approved, so it goes to a fresh review.

### Responses

- 1-j8b0.1: fixed in 3f753b8eb3d850a5983162dca933e58bdda09d48
- 1-j8b0.2: fixed in 3f753b8eb3d850a5983162dca933e58bdda09d48
- 1-j8b0.3: fixed in 3f753b8eb3d850a5983162dca933e58bdda09d48
- 1-j8b0.4: fixed in 3f753b8eb3d850a5983162dca933e58bdda09d48
- 1-j8b0.5: fixed in 3f753b8eb3d850a5983162dca933e58bdda09d48
- 2-tpqm.6: fixed in b6e33cc10a649e9b616ff8d522350a7587102fcc
- 3-cibw.2: fixed in 1a798f6f4a79a4e16e5e8d49c99ab83b8163933e
