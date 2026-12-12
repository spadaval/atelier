---
schema: atelier.item
schema_version: 3
id: atelier-tjyv
title: Port publish onto the forge merge, and test the assembled workflow from creation to closure
status: approved
mission: atelier-lbf7
labels: []
priority: medium
blocked_by:
- atelier-00p7
implementers:
- thread:delegated-task:command%3Amcp%3Afd209648-f0eb-4e82-bb45-9c6039ffed64%3Adelegate-task%3A50855abc-65d7-4f7b-a9fa-c46d2019b405
ready: null
trivial: null
caused_by: null
created_at: 2026-12-12T09:52:23.646436314Z
---

## Goal

Let `atelier-next publish` land backlog records in one command through the forge, so this repository can deliver with the new CLI, and show the whole workflow works end to end. Split from atelier-00p7, whose forge merge it reuses.

## Done when

- [x] Port `publish` (lead, set, drop, close and bare publish, with `--resume`) on atelier-00p7's merge path, in a private worktree it records and locks.
- [x] Test the assembled workflow from creation to closure against the controlled forge, and document in `ts/README.md` each intentional difference from the Rust `atelier merge` and `publish`.

## Scope

`ts/packages/delivery`, the CLI's `publish`, and their tests. No live calls to GitHub from tests.

## Report

`atelier-next publish` now lands backlog records in one command through the forge, so this repository can deliver records with the new CLI. An end-to-end test drives the compiled CLI from a proposed mission to its close against a controlled forge, through each refusal and recovery the mission asks for.

### What landed

- `ts/packages/delivery/src/publish.ts`: `publish(dir, caller, { command?, resume?, ... })`.
  - `lead`, `set`, `drop` and `close <item>` fetch the forge's base, make `backlog/publish-<command>-<nonce>` at it in a private checkout under the common Git directory, write the record with core's operation, and land the branch with atelier-00p7's `merge`.
  - Bare `publish` commits a backlog checkout's record files, trimmed, refuses unrelated files and a new item without its checklist or Scope, and merges.
  - The checkout's ownership record (`atelier-publish.json`, the branch only) and its `flock` (`atelier-publish.lock`) live in its own Git administration directory. `ownedCheckout` is exported for atelier-65c9's `prune`.
  - There is no journal. `--resume` reads Git and the forge again: detached or branch gone means landed; nothing beyond the base and no merge of it means the command never wrote; behind the base means the base is taken in; otherwise it merges. `finalRead` is the one function that makes the last read before any removal.
- CLI: `publish` with its subcommands and `--resume`; exit 3 for not yet or a held lock. `set`'s flags are shared through `fieldsOf`. `Deps` gains `ciWait` and `ciPoll`, for tests.
- `ts/packages/cli/test/fake-gh.ts`: a `gh` executable over `FakeGitHub`, with its state in a JSON file, so the compiled CLI reaches a controlled forge.
- `ts/README.md`: "Publish", "Differences from the Rust `merge` and `publish`" (local merge, forge merge and publish), and "From creation to closure".

### Evidence

Run in `ts/` after merging master: `bun run typecheck` passes, and `bun test` gives 493 pass, 3 skip, 0 fail without `ATELIER_BASELINE` after round 1 and merging master.

1. Publish (line 1): `packages/delivery/test/publish.test.ts`, 20 tests after round 1 against `FakeGitHub` and without a forge.
   - `set`, `lead`, `drop` and `close` land in one call. The private checkout and branch are removed, here and on the forge, and the caller's checkout is untouched.
   - A refused command leaves no checkout, branch or pull request. A mission close and a clone ahead of the forge are refused before anything is made.
   - Resume: a forge `BEHIND` stop, then the forge's base moving, is taken in and lands (the merged head holds the newer base). A merge the forge queued and finished later is only cleaned up, with one `gh pr merge`. A run killed after its record commit lands. A checkout killed before its command wrote is removed and says to run it again. A checkout a merge already detached is removed.
   - A private checkout without an ownership record, or naming another branch, is refused and kept. A held publish lock is `Locked`, and the resume lands once it is free. A checkout holding a stray file is kept on landing and named.
   - Bare publish refuses an unfinished new item and a stray file (committing nothing), trims what it commits, and lands. It refuses an empty branch, the base and an item's branch.
2. End to end (line 2): `packages/cli/test/e2e.test.ts` builds `atelier-next` with `bun build --compile` (about 0.3 s here) and runs it with `fake-gh.ts` as `gh`. Nine thread identities, 71 assertions, about 16 s.
   - Plan stage: plan, file two items, self-review of the plan refused, two plan reviews (`changes` and `approve`). `authorize --json` names the unanswered finding as the planner's and the go-ahead as the human's decision. The merge is refused for both, then for the go-ahead alone, an agent's `ATELIER_SKIP` cannot pass it, and the human's go-ahead lets the plan merge through the forge.
   - `publish lead` lands.
   - Two concurrent `start`s of one item: exactly one exits 0, and the loser is in no record.
   - Item rounds: submit opens the pull request; self-review refused; `changes`; the next submit refused with "no response"; merge refused; `status` says changes requested; fix, `respond --fixed`, round 2 approved.
   - Merge refusals: the base's merge check fails on the merged tree. A run stale for the post-approval code fix waits (exit 3, in process for a short wait). A head another clone pushed to the forge is refused without forcing. Then it lands through the forge with the `Atelier-Merge:` trailer.
   - A `publish drop` killed with SIGKILL after the forge merged; the resume says it already merged and makes no second `gh pr merge`.
   - The Result: `close` is refused without it and accepted after it is written on `backlog/result-x`; bare `publish` lands it and the mission reads done.
   - A standalone `start --new` item is reviewed and merged.
   - End: `check` passes, the mission and items are finished, no pull request is open, and the local base equals the forge's.
   - The intentional differences are in `ts/README.md` under "Differences from the Rust `merge` and `publish`".
3. Negative controls: a script removed each of 17 publish guards in turn and ran `publish.test.ts` and `e2e.test.ts`. The guards were ownership by branch, the ownership record, the publish lock, `finalRead`'s dirt check, never-wrote detection, taking the base in, removal on refusal, the mission close refusal, a clone ahead, records only, unfinished items, trimming, nothing to publish, removal after landing, the detached path, ownership on resume and the backlog-branch rule. The first run missed six, each because no test isolated it. Each now has a test that does, and every removal fails.

### Departures from the Rust tool

Listed in `ts/README.md`. In short, there is no journal or command replay, the base is taken in whenever the branch lacks it, a private branch is judged by the ordinary gate, the ownership record has new content each tool refuses from the other, bare publish needs no checkout, there is no post-landing `prune`, and exit 3 covers held locks.

### Limitations

- The end-to-end test covers setup only by `git config atelier.base`. `setup` is atelier-65c9's, and the Desk's stop action is atelier-femt's. The race is two processes in one clone; across clones it waits on atelier-kv6l's settlement refs.
- The stale-CI step runs the CLI in process, since the compiled CLI waits 9 minutes for CI and has no setting for it.
- A kill between `git worktree add` and the ownership record leaves a checkout publish refuses. The message says to remove it with `git worktree remove`.
- I could not reach the lead's thread to propose splitting `publish` from the end-to-end test (its id did not resolve), so both are here as two commits, 0a6a14da3 and ead3a7729.

### Round 1

All three findings held, and each reproduction behaved as the review said. They had one cause: publish wrote in a checkout (a base merge, a record commit, a trim) before establishing that the write was its own. The fix is one guard, `unwritable`, read before every commit or merge publish makes in a checkout. The checkout must have the branch itself out and no merge, rebase, cherry-pick, revert or bisect in progress. Before anything is trimmed, every record path it would touch must also be a regular file (`irregular`). `finalRead` shares the operation markers (`operationIn`), and the sequencer is now among them.

- 1-ssdo.1: `land` refuses a private checkout on another branch before any write, whether or not the base moved. Two tests switch it to `personal-work`, one with the base advancing and one without. Both branches, the checkout's HEAD and the forge's base are unchanged.
- 1-ssdo.2: a symbolic link to a file outside the checkout, with trailing blank lines, is refused. The outside file is byte for byte the same, and the index and the branch are unchanged.
- 1-ssdo.3: a backlog checkout with `git merge --no-commit` in progress is refused. HEAD, `MERGE_HEAD`, the staged change and the base are unchanged.
- Negative controls: removing the branch check in `land`, the batch's guard, the regular-file check or the operation check each fails a test. The head check inside `unwritable` is a second layer behind `land`'s for the private path, and no test isolates it.

### Round 2

The review approved on one condition, 2-kbbr.4, which held. Round 1's fix listed the records to trim before the batch commit and reused that list after it. A record the branch had added and the batch deleted stayed in the list, and `git add` failed on it. The list is now read again after the batch commit. The `irregular` check still covers every path before anything is written, and the fresh list holds only paths it checked. The test "2-kbbr.4: a record the branch added and the batch deletes lands with the rest in one call" fails with the stale list and passes now.

### Responses

- 1-ssdo.1: fixed in 3150222bee47dd4cd5ffa2e785144c067302025a
- 1-ssdo.2: fixed in 3150222bee47dd4cd5ffa2e785144c067302025a
- 1-ssdo.3: fixed in 3150222bee47dd4cd5ffa2e785144c067302025a
- 2-kbbr.4: fixed in 07a7aa14967e46cbef54f87edd7e9030306aa8f8
