---
schema: atelier.review
schema_version: 3
round: 4
commit: 55e6e0f2552bab43e54da954c609227b21028e68
reviewers:
- thread:delegated-task:command%3Amcp%3Af295964f-3777-4baa-8faa-a3818bf85ced%3Adelegate-task%3A2a118983-0ee4-4bbb-a51a-03e39f81b7cb
model: gpt-6.1-sol
verdict: changes
created_at: 2026-12-12T09:12:47.387265257Z
---

## Summary

Reviewed the two carried findings and the changes from 389eb0df8cbea6b267ba16817294ea607c1d7abb through 55e6e0f2552bab43e54da954c609227b21028e68 in the paths this branch changes, including the recovery implementation, unfinished-operation guard, tests and changed Report claims. I left the earlier whole-change judgments and untouched requirements alone.

On Linux, `bun run typecheck` passes, and the delivery and CLI suites pass all 39 tests. Disposable-repository probes killed real child processes with SIGKILL after the base move and immediately after index installation, including installation during recovery. Other probes exercised an ordinary path-limited commit between the base move and checkout update, and ran the recovery command exactly as printed for filenames containing spaces and a literal wildcard. The remaining problems are below.

I did not rerun the reported 48 negative controls or test macOS. I could not verify PR #382's CI: `pull_request_read` with the repository and PR number returned "This thread's project has no recognised remote. Pass host or url", while the tool's arguments provide neither host nor URL.

## Finding 1: [P2] Recover the base checkout after interruption before deleting the landed branch
Recommendation: fix now
Was: 3-qnz2.2
Response: fixed in 77851b4cb196610680178657ebb59e986e19c3ef
Now: fixed

`recover` no longer treats a base advanced past `j.to` as proof that the checkout took the merged files. It inspects the checkout under its index lock and refuses while the stale index differs from HEAD, retaining the journal and branch. The new path-limited-commit regression passes, including preservation of the later commit and successful cleanup after the printed restore command settles its simple filename. Finding 4 covers the separate live-move path that still drops the journal on base advancement.

## Finding 2: [P2] Preserve staged work when replaying a journal whose checkout already finished
Recommendation: fix now
Was: 3-qnz2.4
Response: fixed in 77851b4cb196610680178657ebb59e986e19c3ef
Now: kept

The new `installing` marker protects the initial installation, but recovery calls the same `install` function with an empty callback at `ts/packages/delivery/src/merge.ts:360-362`. It therefore installs the recovered index while leaving the journal's phase as `moved`. A second interruption reopens the original overwrite window.

I killed a backlog merge with SIGKILL in `afterBaseMoved`, retried it in a child process, and killed that recovery immediately after its actual `renameSync(next, index)` succeeded. After removing the stale `index.lock`, the checkout was clean but the journal still said `moved`. I then ran `git restore --source=master^1 --staged --worktree -- .` to stage a deliberate reversal. The next retry returned Success, restored the record, cleared its staged deletion, deleted the delivery branch and removed the journal. The same real-process probe against the initial installation correctly refuses and preserves the staged deletion, so that part of the response holds.

Record the installation phase during recovery too, before replacing its index, so an interrupted recovery cannot replay over work staged afterward. Add a regression that interrupts recovery after installation, stages the full reversal, and verifies that another retry refuses without changing the index, files, branch or journal.

## Finding 3: [P2] Print recovery paths as complete literal arguments
Recommendation: fix now

At `ts/packages/delivery/src/merge.ts:369-375`, recovery joins `git diff --name-only` output with spaces and inserts it directly into a shell command. The result neither quotes shell arguments nor disables Git pathspec expansion. Following the advice can discard staged work outside the merge.

I interrupted a backlog merge that added `.atelier/items/t-new/item.md` and a file literally named `.atelier/items/t-new/extra*.md`. I then created and staged an unrelated `.atelier/items/t-new/extra-user.md`. The refusal printed `git restore --source=HEAD --staged --worktree -- .atelier/items/t-new/extra*.md .atelier/items/t-new/item.md`. Running it exactly as printed exited 0, deleted the user's added file and cleared its staged addition, while leaving the literal merged file staged as deleted. A separate probe with `extra with space.md` produced three unmatched pathspecs and failed to settle the checkout.

Read the complete path list without line-based decoding and produce a command that preserves both shell argument boundaries and literal Git filenames. Do not replace paths after the tenth with a literal `...`. Verify that the printed command restores only the interrupted merge's paths, handles spaces and wildcard characters, and preserves unrelated staged work.

## Finding 4: [P2] Retain an unsettled checkout when the base advances during the live move
Recommendation: fix now

At `ts/packages/delivery/src/merge.ts:417-429`, both a checkout switched to another branch and one still on the base whose HEAD advanced return `{ left: true }`. The latter can still have the pre-merge index and files. Dropping its journal here bypasses the recovery checks added for Finding 1, and cleanup then deletes the delivery branch.

I merged a backlog branch adding `.atelier/items/t-new/item.md`, with an existing `notes.md` on master. In `afterBaseMoved`, before the checkout lock was acquired, I edited notes and ran `git commit --only -m "Notes while merge runs" -- notes.md`. Merge returned Success, said the checkout no longer had master out at the judged commit, deleted the delivery branch and removed the journal. The checkout was still on master at that later commit, its tree contained the merged record, and its index retained `D  .atelier/items/t-new/item.md` with the file absent on disk. A subsequent ordinary commit can remove the record just landed.

Distinguish a checkout that switched away from one still on the base with a changed HEAD. Preserve the journal and clearly refuse an unsettled index, or safely settle it against the current HEAD, before reporting cleanup complete. Add a regression with that path-limited commit during the live move, preserving the commit and requiring repair or refusal before the branch and journal are removed.
