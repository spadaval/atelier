---
schema: atelier.review
schema_version: 3
round: 2
commit: 137293b8f249cf0d376fb9e8df7d9173f3f3dd4a
reviewers:
- thread:delegated-task:command%3Amcp%3A5d096ad4-7f38-4d7e-ab43-e35a8e69fffc%3Adelegate-task%3Ac91c9481-de1b-4baf-b6e3-250e68a372ef
model: claude-fable-5-2
verdict: approve
created_at: 2026-12-04T06:08:19.213334802Z
---

## Summary

All four findings from round 1 are fixed in bff7c36b4, and I found nothing in that commit that blocks the merge. One new problem, in code that commit did not touch, is deferred as Finding 5 and filed as atelier-gl2y.

What I checked and how:

- Read `git diff 0736d8d2 137293b8` and the whole of `crates/atelier-cli/src/publish.rs` as it now stands.
- Ran `cargo nextest run -j 4 --locked --no-fail-fast -p atelier-cli -p atelier-core`: 459 passed, 1 skipped, the Report's number. `cargo fmt -- --check` passes. On the pull request, `test`, `extension`, `changes` and `plan` pass on 137293b8.
- Built the branch (0.9.0) and ran it in a scratch clone with no forge and no merge checks. Each carried finding below quotes what that showed. I also ran a bare `publish` from a linked worktree, which still prints the `git worktree remove` line for that checkout, and a one-shot publish whose commit a failing pre-commit hook stopped: the resume replayed the command and landed the drop once.

What I could not check: a real forge. Pushing the resolved head of Finding 3 to an open pull request ran only through the tests' fake `gh`, in the `BEHIND` case. I did not test Windows.

Two things for whoever merges. The pull request now conflicts with `master` in `crates/atelier-cli/src/main.rs`, since atelier-s3s8 merged, so `atelier merge` will ask for a base merge first. And the first test run here failed five publish tests only because my `TMPDIR` was under `~/.cache`; Finding 5 is the cause.

## Finding 1: Important: a refused one-shot publish leaves a worktree and a branch that nothing removes
Recommendation: fix now
Was: 1-bae4.1
Response: fixed in bff7c36b4
Now: fixed

A refusal now removes the worktree and branch it made (`discard_empty`, `publish.rs:286`) and prints no resume line. In the scratch clone, `publish set atelier-zzzz --priority low`, `publish lead atelier-zzzz`, `publish set atelier-c1z3 --blocked-by atelier-zzzz` and `publish drop` on a done item each exited 1 with the record command's own refusal, and `git worktree list` and `git branch --list 'backlog/*'` showed nothing left. `an_unknown_item_leaves_no_private_branch_or_checkout` covers the first case.

## Finding 2: Important: one-shot publish describes its private checkout as the caller's, and drops the command's own output
Recommendation: fix now
Was: 1-bae4.2
Response: fixed in bff7c36b4
Now: fixed

`publish lead atelier-wrwr` from the base checkout now prints "You now lead mission ..." with the mission's items, then "Deleted local branch backlog/publish-lead-..." and no "this checkout is on a detached HEAD". `publish drop` from a detached linked worktree prints "Dropped item ..." and no `git worktree remove` line, and leaves that worktree as it was. The line now comes from `cleanup::deleted` (`cleanup.rs:128`), only when the command ran in the checkout that held the merged branch.

## Finding 3: Important: after a conflict, doing what the refusal says makes the operation impossible to resume
Recommendation: fix now
Was: 1-bae4.3
Response: fixed in bff7c36b4
Now: fixed

Resume now accepts the prepared head with the base merged on top of it in phase `Prepared` as well (`publish.rs:348`), and a refusal names the private worktree on stderr ("Private publish checkout: ..."). I repeated round 1's case: a pending `publish set atelier-c1z3 --priority medium`, the same line changed on `master`, the conflict refusal, then `git merge master`, a resolution and a commit in the named worktree. The next `publish --resume` merged it, and removed the worktree and the branch. `resume_accepts_the_authors_resolution_of_a_conflicting_base_merge` covers it.

## Finding 4: Shrink: the journal of prepared record contents and the second write path in `save_with`
Recommendation: fix now
Was: 1-bae4.4
Response: fixed in bff7c36b4
Now: fixed

`Phase::Writes`, `install_records`, `Repo::prepare_records` and the branch in `save_with` are gone; no reference to them is left under `crates/`. Core's only change is the `summary` field on `plan::Done`. An interrupted operation restores `.atelier` in its own worktree and runs the journaled command again. `publish set atelier-c1z3 --priority high`, with the value it already had, answered "The requested records are already up to date." and left no commit, worktree or branch.

## Finding 5: Useful: in a clone under `~/.cache`, every one-shot publish leaves its private worktree, and the cleanup command it prints does nothing
Recommendation: defer

The sweep after a merge refuses any worktree under `~/.cache` or `~/.t3/worktrees` (`protected`, `crates/atelier-cli/src/prune.rs:171` and `:311`), and a publish's own worktree sits under the clone's `.git`. So in a clone that lives in one of those directories, a successful one-shot publish ends with:

```
Kept private checkout /home/.../.cache/.../scratch2/.git/atelier-publish-set-18edf8357282b671-v0im. Resume cleanup with `atelier publish --resume backlog/publish-set-18edf8357282b671-v0im`.
```

That command prints "already landed" and the same line again, and `atelier prune` keeps the worktree as "protected checkout location". Only `git worktree remove` by hand clears it. The record change itself lands correctly.

The same rule fails five tests in `crates/atelier-cli/tests/publish.rs` at `assert!(!private.exists())` when `TMPDIR` is under `~/.cache`, because they run with the real `HOME`.

This code did not change since round 1, and a clone under those directories is unusual, so it does not block. Filed as atelier-gl2y on this branch.
