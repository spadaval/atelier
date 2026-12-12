---
schema: atelier.item
schema_version: 3
id: atelier-kv6l
title: Settlement claim refs and owner branches travel through the forge, so two clones cannot settle one finding twice
status: in_review
mission: atelier-lbf7
labels: []
priority: medium
blocked_by:
- atelier-00p7
implementers:
- thread:delegated-task:command%3Amcp%3Afd209648-f0eb-4e82-bb45-9c6039ffed64%3Adelegate-task%3A46736807-31e5-4a75-bf89-50a388f08605
ready: null
trivial: null
caused_by: null
created_at: 2026-12-12T09:52:23.532964596Z
---

## Goal

Keep a deferred finding from being settled twice when two clones settle it on different branches. atelier-xzg8 claims each settlement with the ref `refs/atelier/settlements/<item>/<finding>`, but that ref lives only in the clone that wrote it. Split from atelier-00p7, whose forge merge this builds on.

## Done when

- [x] Before the gate, `merge` fetches the owner branches of items the branch closes from the forge's remote, by name. A remote it cannot read holds the merge; it never passes it.
- [x] The Report shows that a second settlement of one finding from another clone already conflicts at merge and is refused there, with a test of two clones that proves it, so the settlement claim refs need not be pushed or fetched.

## Scope

`ts/packages/delivery` and the CLI's `merge` and `submit`, and their tests, against local bare remotes and the controlled forge from atelier-00p7.

## Report

A second clone can no longer settle a finding that another clone already settled, or close an item another clone has started, and land it. I took the item's second path for the claim refs: they stay local. Owner branches are fetched by name at merge. Building the test showed the second path was not yet true, so this change also fixes the gap it found.

### Which path, and why

The two clones' settlement lines already conflict: `takeFinding` and `dropFinding` both insert their line right after the finding's `Recommendation:` line, so the second branch's merge conflicts there. But the two-clone test showed the conflict alone is not a refusal. Merging the base in and keeping both lines landed, because the merge's read of the merged tree (`readAt`) never parses review findings, though `validateRecord` (pre-commit) rejects two settlement lines. Keeping only the second line also landed, replacing a settlement the base holds and orphaning the item the first one filed.

So `merge` now does two things on the merged tree (`recordsKept` in `ts/packages/delivery/src/merge.ts`):

- It runs `validateRecord` on each record the merge changes, as a commit of it is validated.
- It refuses a change to, or the removal of, any settlement the base holds.

With those, and round 1's rule that a taken item lands only with its own `Taken:` line, claim refs would add a ref namespace to push, fetch and lease, plus refusals for unreadable or conflicting remote refs. The two-clone tests show every resolution of a second settlement refused without them: both lines, the second line alone, the review removed, and the first line kept with the losing take's item. Pushing claims at `submit` would not cover backlog branches either, since they are never submitted. That is why claim refs stay local, as the README now says.

Owner branches need fetching either way. A close of an item started in another clone merges cleanly: the close lands first, and only the item's later merge conflicts. `start` already pushes the owner branch, so `merge` only has to read it.

### What landed

- `ts/packages/delivery/src/forge.ts`: `fetchBranches(git, remote, names)`. It runs `git ls-remote --heads` for exactly those names, fetches the ones the forge has into their tracking refs, and removes the tracking ref of each one it does not have, as `fetch --prune` would for that one name. There are no wildcards, and nothing on the remote changes. If the remote cannot be listed or a fetch fails, it returns the error.
- `ts/packages/delivery/src/merge.ts`: `fetchOwners` fetches `<prefix><id>` for each item the branch closes (open at the fork, done at the head, not the branch's own). It runs before the gate in `beforeLock`, so nothing is pushed and no pull request opens for a refused close. It runs again at the reread under the lock, before `changeConditions` is checked fresh. An unreadable remote refuses with `forge`. `recordsKept` runs after the merged tree is built, in the forge path and the local one.
- `ts/README.md`: step 3 of the merge, and a "Two clones" paragraph under "Through the forge".

### Evidence

Run in `ts/` after merging master: `bun run typecheck` passes, and `bun test` gives 444 pass, 3 skip, 0 fail. The new tests are under "two clones of one forge" in `packages/delivery/test/forge.test.ts`. The second clone is a plain `git clone` of the fake forge's bare repository. Nothing calls GitHub or this repository's remote.

1. Owner branches (line 1):
   - "a close of an item another clone has started is refused…": clone 2 claims `t-b` and pushes it. Clone 1, which never fetched it, closes `t-b` on a backlog branch. Its merge is refused `started elsewhere`, naming the holder, and the backlog branch was never pushed to the forge.
   - "a branch deleted on the forge no longer holds the close…": clone 1 has a stale tracking ref of `t-b`. The forge's `t-b` then points at a commit whose object is gone, so `ls-remote` lists it and the fetch fails. The merge is refused `forge`. Once the forge's branch is deleted, the close lands, and the stale tracking ref is gone.
   - "an item another clone starts while the merge runs is read again under the lock…": an unreadable branch pushed in `afterChecks` refuses `forge`, and a claim pushed in `afterChecks` refuses `started elsewhere`.
   - "fetchBranches fetches and removes only the named branches…": an unnamed tracking ref is kept, and a remote that does not exist returns an error.
2. Settlements (line 2), "two clones that settle one deferred finding cannot both land it": clone 1 takes `t-d/1-rv.1` and clone 2 drops it, each before either lands. Clone 1 lands. Clone 2's merge is refused `conflict` on the review. With the base merged in and both lines kept, it is refused `invalid records`. With only its own line, it is refused `settled`. With the review removed, it is refused `settled`. The forge's base never moves.
3. Negative controls: a script removed each of 11 guards in turn and ran the five tests. The guards are both owner fetches, both of their refusals, the `ls-remote` failure, removing a stale tracking ref, the fetch failure, `validateRecord` on the merged tree, the kept settlement, a removed review, and the `recordsKept` refusal. The first run left one alive, the refusal of an unreadable owner at the reread. Its test now isolates it, and every removal fails a test.

### Limitations

- Two settlements written identically (the same thread dropping with the same reason) merge cleanly into one line. That is one settlement, not two.
- A landed settlement can no longer be changed by any merge, a typo fix included, and no override passes that. The refusal is absolute because the other merged-tree refusals are.
- A claim pushed after the reread fetch and before the forge merges is not seen. The window is the forge's merge call alone.
- A taken item is recognised by the first line of its Goal, as `takeFinding` writes it. An item written by hand from a finding without that line is not tied to it.
- `refs/atelier/settlements/*` still guards only threads that share one repository's refs (worktrees), as atelier-xzg8 built it.

### Questions

- The checklist was rewritten for the path taken. Its second line, "`submit` pushes the branch's settlement claim refs", was dropped, and the alternative line now says the claim refs need not travel. The lead asked me to choose the path; a reviewer should judge the rewrite.

### Round 1

All three findings held, and each of the reviewer's probes merged before the fix. Each fix is at the cause, with a test under "two clones of one forge".

- 1-gexo.1: `branchChanges` judged an owner branch by the one copy the view chose, the local copy when the two diverged. It now reads the other copy too, and a started copy decides the owner's status and holder (`ts/packages/core/src/changes.ts`). The test diverges a local `t-b` that leaves the item open from the other clone's claim; the close is refused `started elsewhere` before anything is pushed.
- 1-gexo.2: a fetched owner whose record did not read became an owner with no status, so not started. The owner is now marked `unread` where either copy does not read, and `changeConditions` refuses the close as `invalid records`, which no override passes. The test pushes a `status: broken` owner while the checks run, then with it already on the forge; both refuse.
- 1-gexo.3: `recordsKept` protected the settlement line but not the item filed with it. An item the merge adds whose Goal opens with `takeFinding`'s `Taken from deferred finding <name>, in <review>:` line now lands only where the merged review marks that finding taken into that item. The test reproduces take against take, resolved by keeping the winning line; the merge refuses `settled` and names the item to remove, and with it removed the branch lands.

Negative controls were run again over 17 guards: the 11 earlier ones, both copies of a diverged owner, the started copy winning, the unread mark and its refusal, and finding and checking a taken item. Every removal fails a test. `bun test` gives 447 pass, 3 skip, 0 fail.

### Round 2

Findings 2 and 3 were judged fixed. Both open findings held, and the reviewer's probes now refuse or land as they should.

- 2-ezac.1 (1-gexo.1 kept): the round 1 fix read the other copy only when the copy the view chose was unmerged. A clone whose own `t-b` was the base itself, so merged, therefore hid the forge's unmerged claim. `branchChanges` now collects every unmerged copy of the owner branch, the chosen one if unmerged and the diverged other one if the base does not hold it. A started copy decides, and a merged copy neither owns nor hides. The test runs this case twice: with the claim on the forge before the merge, refused before the close is pushed, and with it pushed while the checks run.
- 2-ezac.4: the taken-from line was matched anywhere in the item. It is now read only as the first non-empty line of the Goal (`takenFrom` in `deferred.ts`, beside `takeFinding`, which writes it). The test lands an ordinary item that quotes the line in a code example and one that quotes it after the Goal's first line. I first skipped fenced lines as the review suggested. A negative control showed that adds nothing, since a fence's opening line never matches, and skipping fences would let a marker placed after a fence count as a take. So it reads the first line plainly.

Negative controls ran over 20 guards, the 17 earlier ones and the three new ones, and every removal fails a test. After merging master, `bun test` gives 482 pass, 3 skip, 0 fail.

### Responses

- 1-gexo.1: fixed in db7f52191ae535aa5cc21a4dc314af52e6f80eae
- 1-gexo.2: fixed in db7f52191ae535aa5cc21a4dc314af52e6f80eae
- 1-gexo.3: fixed in db7f52191ae535aa5cc21a4dc314af52e6f80eae
- 2-ezac.1: fixed in cca9e30f754272a52db26b63fe8b8ac21fa0b5c0
- 2-ezac.4: fixed in cca9e30f754272a52db26b63fe8b8ac21fa0b5c0
