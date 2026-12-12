---
schema: atelier.item
schema_version: 3
id: atelier-00p7
title: 'Merge through the forge: pull requests, CI on the head, the forge''s merge and publish'
status: approved
mission: atelier-lbf7
labels: []
priority: medium
blocked_by:
- atelier-2463
implementers:
- thread:delegated-task:command%3Amcp%3A631779df-f873-40c3-bce2-bea7b8419eb5%3Adelegate-task%3Aa5beb727-24cd-40d0-9ca2-949e983676e3
ready: null
trivial: null
caused_by: null
created_at: 2026-12-12T07:09:19.126819912Z
---

## Goal

Let `atelier-next merge` land work in a repository whose base merges through its forge, so this repository can deliver items with the new CLI. Settlement refs are atelier-kv6l's, and `publish` with the end-to-end test is atelier-tjyv's. atelier-2463 lands branches only on a base with no forge, and refuses a forge's base.

## Done when

- [x] Exercise the forge adapter with a controlled transport, never a live forge: head identity, finding or opening the pull request, CI outcomes and the bounded wait, and the forge's merge with its refusals (behind, blocked, conflicting, merged late). Catch the local base up after the merge, close the pull requests of items the branch dropped, and delete the merged branch on the remote under a lease.
- [x] Judge CI only on a run of the branch's head, or of an earlier commit the head differs from only in item and mission records, and wait when the forge has none yet (atelier-hlvq). A test covers a head pushed after a failed run of the commit before it.
- [x] Document in `ts/README.md` each intentional difference of the forge merge from the Rust `atelier merge`.

## Scope

`ts/packages/delivery`, the forge adapter shared with the Desk, and the CLI's `merge` and `submit`, and their tests. No live calls to GitHub from tests. Setup, worktrees and prune are atelier-65c9's; the check switch and components are atelier-szn3's.

## Report

`atelier-next merge` now lands work through the forge, so this repository can deliver items with the new CLI. It pushes the branch, finds or opens its pull request and waits for CI on the branch's head before taking the lock. Then it judges everything against the forge's base as just fetched. It has the forge merge exactly the judged head, catches this clone up, closes the pull requests of items the branch dropped, and deletes the branch on the forge under a lease. `submit` now opens the pull request. As the lead agreed, this item was narrowed to that first slice. Settlement claim refs went to atelier-kv6l, and `publish` with the creation-to-closure test went to atelier-tjyv, both blocked by this item.

### What landed

- `ts/packages/core/src/forge.ts`: one `Forge` interface, which the Desk and delivery share. The Desk's `Forge` is now `Pick<Forge, "listPullRequests" | "checks">`, re-exported from `ts/packages/desk/src/forge.ts` under the same names and import path. `GitHubForge` moved there from the Desk. It runs `gh` through a `GhTransport`, which tests replace, and closing a pull request is its exported `closePullRequest`, for atelier-femt. Every answer is read strictly, so a run or merge state missing a field a decision needs is a `ForgeError`, never a default. `githubRepository` ports the Rust URL parser.
- `Config` gains `forgeProvider` and `ciWorkflow`. `Reason` gains `forge`, which no override passes, and `ci`.
- `ts/packages/delivery/src/forge.ts`: `forgeOf` resolves the repository, accepting GitHub only, from the remote's URL as configured. It also holds the CI judgment (`countsFor`, `judgeCi`, `ciStops`, `waitForCi`), `pullRequest`, `forgeMerge` and its reading of the forge's refusals, `catchUp`, `closeDropped`, `deleteRemoteBranch` and `share`, plus a `NotYet` failure that the CLI exits 3 on.
- `ts/packages/delivery/src/merge.ts`: with a forge, `beforeLock` fetches the base, judges the gate, refuses a conflict, checks the sign-in, pushes without forcing, finds or opens the pull request and waits for CI. Then `land` does the following under the lock:
  - It fetches the base again and refuses a local base ahead of the forge's.
  - It requires the head CI was waited for, runs the checks and validators, fetches the base again at the reread, and reads CI once more.
  - It has `throughForge` merge the pull request with the merge's message and trailers.
  - A branch already landed on the forge, as after a kill, gets only the cleanup.
- CLI: `merge` passes the forge, prints progress to stderr, and exits 3 on `NotYet`. `submit` uses `share`. `run` takes an optional `deps.forge`, for tests.
- `ts/README.md`: the "Through the forge" section and the differences from Rust.

### Evidence

Run in `ts/`: `bun run typecheck` passes, and `bun test` gives 439 pass, 3 skip, 0 fail after merging master. The forge tests are `packages/delivery/test/forge.test.ts` (32 tests). They run against `packages/delivery/test/fake-forge.ts`, a `gh` transport over a local bare repository reached as `https://github.com/t/t.git` through `insteadOf`. Nothing calls GitHub.

1. The forge adapter and the forge's merge (checklist line 1):
   - "an approved item is pushed, gets a pull request…": the pull request is opened with the item's title. `gh pr merge` gets `--match-head-commit` with the judged head, and the forge's merge commit has the base and head as parents and ends with `Atelier-Merge: t-a`. The local base and checkout catch up, and the branch is deleted on the forge, from the tracking refs and here.
   - "the forge's refusals": `BEHIND`, `BLOCKED` with a required review, and `UNKNOWN` are `NotYet`. `DIRTY` refuses as a conflict, and an unknown state refuses. Each leaves both bases unchanged and the pull request open, then the branch lands.
   - "a head pushed to the forge after it was judged refuses": the forge's head moved, so the merge refuses, and the non-forcing push refuses until the commit is brought in. Then the branch lands, and the base holds that commit.
   - "an answer that comes too late is read again": the forge merged, so the merge stands. "a forge that says the pull request merged at another head" refuses, and the next run reads the forge's base and only cleans up.
   - "killed after the forge merged": the next run reads the forge and only cleans up, with no second `gh pr merge`.
   - Deleting under a lease: a commit pushed after the merge keeps the forge's branch. "a branch that landed only in this clone" is not deleted on the forge, and a local base with its own commits is never moved back.
   - "a backlog branch that drops an item closes the item's pull request" with the comment, leaves the pull request of an item it only files, and asks for no CI runs.
   - An unknown provider, a signed-out `gh`, and a remote URL that names no GitHub repository each refuse before anything is pushed. "an item's gate holds before anything is pushed".
   - The forge's base is read again: one moved while CI was waited for lands in one attempt on the new base, and one moved while the checks ran refuses, then lands.
   - "the GitHub adapter": the URL cases ported from Rust. Exit 4 reads as signed out. A run without `head_sha`, a missing `workflow_runs`, unreadable JSON, a merge state without `mergeStateStatus`, and a spent deadline are each `ForgeError`s.
   - `packages/cli/test/cli.test.ts`, last test: `submit` opens pull request #1, `merge` refuses failed CI with exit 1, exits 3 while the forge says `BEHIND`, then lands through the forge.
2. CI only on the head (line 2, atelier-hlvq): "CI counts only for the head" first refuses a failed run of the head. After a fix is pushed, it waits (`NotYet`, "no run on" the new head) instead of judging the failed run, and lands once the new head's run passes. Neither refusal reaches the lock or the checks. "a run on an earlier commit counts only when…" checks `judgeCi` directly: a run counts through a records-only descendant but not a code one, and an unknown SHA never counts. A later failure decides, a run still in progress after a failure is waited for, and a cancelled run decides nothing. "CI is read again under the lock" refuses a failed rerun that appears during the checks. "only the lead's reason naming the workflow" covers the implementer's override, a reason that does not name `ci.yml`, an unreadable forge that even the lead's named reason cannot pass, and the trailer on the forge's merge commit.
3. Differences from Rust (line 3) are listed in `ts/README.md` under "Through the forge".
4. Negative controls: a script removed each of 35 guards in turn and ran `forge.test.ts` and `cli.test.ts`. Every removal failed at least one test.
   - The guards: both CI counting rules; the latest-run and cancelled rules; the unreadable forge never passing; the override naming the workflow and needing the lead; CI refusing in the wait, waited for at all, and read again under the lock; `--match-head-commit`; merged late only at the judged head; a moved head; `DIRTY`, `BEHIND`, `UNKNOWN` and `BLOCKED`; catch-up moving only forward; the remote delete's lease and its wait for the forge's base; closing dropped pull requests and only those; a local base ahead, both before and under the lock; the waited head; both fetches of the base; the gate before the push; the sign-in; a refused push; the provider; the GitHub URL; signed-out detection; strict run parsing; `share` opening the pull request.
   - The first run missed 8. Seven were covered by a later layer or had no test of their path, and each now has a test that isolates it. The eighth, signed-out detection, was hidden because the fake's error text named `gh auth login` itself; it now has an adapter test.

### Departures from the Rust tool

Listed in `ts/README.md`:

- The forge's base is fetched before judging and again at the reread, and a moved base refuses.
- A local base ahead of the forge's is refused.
- The merge state is read strictly.
- A CI failure or pending run passes only by a reason that names the workflow.
- Catch-up uses the same leased push as the local merge.
- The pull request's text is new.

Also:

- `Merged.commit` with a forge is the forge's base after catch-up.
- Progress lines go to stderr.

### Limitations

- `gh` is assumed installed and signed in on hosts. The forge's own protection (required reviews and checks) still applies, and is read only as `BLOCKED` or a review decision.
- A pending CI run passes with the lead's override naming the workflow, as in Rust. The forge's branch protection may still hold it.
- The CI wait is 9 minutes at a 15-second poll, as in Rust. The CLI does not let a caller change them.
- With a forge, the base's checkout is never merged into, only caught up. A dirty checkout is left behind, and the cleanup says so.
- Settlement claim refs and owner-branch fetching are atelier-kv6l's. Until it lands, a close of an item claimed in another clone is caught only if this clone has fetched that claim.

### Round 1

All five findings held, and the reviewer's reproductions failed as described. Each fix is at the cause, with a test in `forge.test.ts` under "round 1's findings".

- 1-2jte.1: Git's `updateInstead` refuses untracked files in the way but overwrites ignored ones. Its `receive-pack` takes no `--no-overwrite-ignore`. `inTheWay` (new `ts/packages/delivery/src/checkout.ts`) lists each path the incoming tree adds that exists in the base's checkout, and each file standing where the tree needs a directory. Catch-up then leaves the base behind and says why, and the merge without a forge refuses. Both tests check the file survives and that, once it is moved aside, the base moves.
- 1-2jte.2: a successful `gh pr merge` now counts only once `gh pr view` says `MERGED` at the judged head. An open pull request is a `NotYet`, and nothing is closed or deleted. The fake forge gained a `queued` mode. Fixing this showed the fake reported a merged pull request's head as the branch's current tip, which GitHub does not, so the fake now keeps the merged head.
- 1-2jte.3: before the lock the forge and its CI workflow are read from the fetched base, and under the lock they are read again and compared, so a change refuses as moved. The test changes the policy during the wait, and also pushes one this clone has not fetched, which is waited on at once.
- 1-2jte.4: the pull requests to close are read from the landing merge commit on the forge's base, the commit with the head as a later parent, on the first attempt and on a rerun. No merge commit (a squash, or a base that does not hold the head) closes nothing and says so.
- 1-2jte.5: a run without a readable RFC 3339 `created_at` is a `ForgeError`, runs are ordered by the time they name, and `judgeCi` calls a run without a time unreadable.

Negative controls were run again over 47 guards, the 35 earlier ones and the new ones. The first pass missed three. The time-ordering test could not tell text order from time order, and it now does. Reading the forge after the fetch was masked by the comparison under the lock, and the unfetched-policy case now isolates it. A check that the forge's base holds the head before closing anything was redundant with finding the landing merge, so I removed it. With those, every guard's removal fails a test.

### Round 2

Both findings held. 2-ntcc.1: the round 1 guard checked each path with `lstat` on Git's display name, which is escaped for a name that is not UTF-8, so it looked for a different file and let the ignored one be overwritten. 2-ntcc.6: it asked only whether something existed at the path, so a clean tracked file the merge turns into a directory, or the reverse, counted as being in the way.

The cause of both was guessing from the filesystem what Git would overwrite. `inTheWay` now asks Git: it reads `git status --porcelain=v1 -z --ignored=traditional --untracked-files=all` in the base's checkout and holds the base only when an untracked or ignored path is at, under or above a path the merge changes (`git diff --name-only -z --no-renames`). Both lists are compared as raw bytes. Tracked paths never appear there, so Git replaces them as it does without the guard. Tests under "round 2's findings" in `forge.test.ts` cover an ignored file with byte `0xff` in its name through the forge and without one, clean replacements in both directions through both paths, and an untracked file inside a directory the merge turns into a file, which is held. The reviewer's reproductions in `/tmp/atelier-00p7-round2-review.test.ts` pass, except its control asserting the old guard's `["cache"]`, which now correctly returns nothing. The controls script removed each of the guard's 8 conditions in turn, and every removal failed a test.

### Round 3

The review approved on one condition, 3-xldu.3, which held. Even with `--untracked-files=all`, Git lists an ignored nested repository as one entry, `cache/`, with a trailing slash. The guard then looked for paths under `cache//`, found none, and let the merge overwrite `cache/a.txt`. `inTheWay` now drops the trailing slash before comparing. The test "an ignored nested repository where the merge brings files is never overwritten" in `forge.test.ts` checks, through the forge and without one, that the file survives and the local base stays put, and that once the repository is moved aside the base catches up or the merge lands. With the slash kept, that test fails.

### New items

- atelier-kv6l: settlement claim refs and owner branches through the forge.
- atelier-tjyv: `publish` and the end-to-end test from creation to closure.

### Responses

- 1-2jte.1: fixed in 14066108b9ad7de23ded8723fafb03e529c9f2c7
- 1-2jte.2: fixed in 14066108b9ad7de23ded8723fafb03e529c9f2c7
- 1-2jte.3: fixed in 14066108b9ad7de23ded8723fafb03e529c9f2c7
- 1-2jte.4: fixed in 14066108b9ad7de23ded8723fafb03e529c9f2c7
- 1-2jte.5: fixed in 14066108b9ad7de23ded8723fafb03e529c9f2c7
- 2-ntcc.1: fixed in c193b8e6b814f84aec8619ff9a64e098f358c618
- 2-ntcc.6: fixed in c193b8e6b814f84aec8619ff9a64e098f358c618
- 3-xldu.3: fixed in b0364f5aa15eeac9689ab93be0ea9a16ba7d78bf
