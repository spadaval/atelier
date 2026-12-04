---
schema: atelier.review
schema_version: 3
round: 1
commit: 0736d8d22b633da299f2041e6b7beb5cf3f6607b
reviewers:
- thread:delegated-task:command%3Amcp%3A5d096ad4-7f38-4d7e-ab43-e35a8e69fffc%3Adelegate-task%3Ab4144d01-98b3-4de0-b7c7-37eef45a94c4
model: claude-fable-5-2
verdict: changes
created_at: 2026-12-04T05:54:34.063781016Z
---

## Summary

The happy paths work, and the cleanup guards held everywhere I pushed on them. Three failure paths of one-shot `publish` leave the caller stuck or misinformed, and one mechanism is larger than the Outcome needs, so the verdict is changes requested.

Size of the whole change:

- **Complexity: high.** It adds per-operation state (a journal and a lock in each private worktree's Git administration directory), two commands, and a second write path through `save_with` that every record command now has to stay compatible with.
- **Value: high.** The mission Outcome's "One-shot `atelier publish` & safe cleanup" point is this item.
- **Risk of merging it: medium.** `prune --apply` and the sweep after every merge delete worktrees and branches. Every removal is non-forced and guarded, and each failure I found leaves something behind instead of losing it.

What I checked and how:

- Read the whole diff (`git diff master...0736d8d2`), with `architecture.md` section 5 and decision 4 of mission atelier-wrwr beside it.
- Ran `cargo nextest run -j 4 --locked --no-fail-fast -p atelier-cli -p atelier-core`: 456 passed, 1 skipped, with `TMPDIR` under `$HOME`. `cargo fmt -- --check` passes. The pull request's `test`, `extension`, `changes` and `plan` checks pass. The Report's 200-branch timing test is the existing ignored `list` test; I did not rerun it.
- Ran the built binary (0.9.0) against this clone, read-only. `atelier prune` lists 24 worktrees and 11 branches for removal and keeps 66 worktrees under `~/.t3/worktrees` and `~/.cache`, 4 dirty ones and 3 spikes, each with its reason. That matches the 24 the plan expected. `status` in the main checkout names the same counts. It takes 2.8 s there against 1.1 s for the installed 0.8.0 (a debug build against a release one), until the 24 are pruned.
- In a scratch clone with no forge, ran one-shot `publish` for `set`, `drop` and `lead` from the base checkout, from a subdirectory and from a detached linked worktree; bare `publish` with a new item (empty sections refused, an unrelated untracked file refused, trailing whitespace trimmed in the landed record); a refused command; a dirty base checkout; and a pending operation whose record changed on the base. The findings below quote that output.

What I could not check: a real forge. Everything forge-shaped (push, the pull request, `BEHIND`, `BLOCKED`, `UNKNOWN`) was exercised only through the tests' fake `gh`. I did not test Windows.

Each Done when line holds on its main path. Findings 1 and 3 are about the third line, on what happens after a failure.

## Finding 1: Important: a refused one-shot publish leaves a worktree and a branch that nothing removes
Recommendation: fix now

When the record command itself refuses, `continue_private` returns the refusal (`crates/atelier-cli/src/publish.rs:263`) and leaves the private worktree, its branch and its journal in phase `Command`. `resume_message` then adds a resume line. This is any mistyped ID and any rule refusal, so it will happen in normal use.

In the scratch clone:

```
$ atelier publish set atelier-zzzz --priority low
`atelier set atelier-zzzz` refused; nothing changed.
  atelier-zzzz: no item or mission has this ID in this checkout or on a branch
Resume with `atelier publish --resume backlog/publish-set-18edf76ddde620b4-3y3i`.
```

`git worktree list` then shows `.git/atelier-publish-set-18edf76ddde620b4-3y3i` (25 MB, a full checkout) on branch `backlog/publish-set-18edf76ddde620b4-3y3i`. Running the same command again made a second pair. The resume command prints the same refusal again. `atelier prune --apply` keeps both: "publish head has no confirmed landing" for the worktree and "checked out" for the branch. The automatic sweep keeps them for the same reason, and `status` does not count them. Only `git worktree remove` and `git branch -D` by hand clear them.

This is where Done when line 3 ("prints the exact resume command so retrying lands the existing branch") gives a command that cannot land anything. A refusal before anything is written should remove the worktree and branch it just made and print no resume line. No test covers a refused one-shot command.

## Finding 2: Important: one-shot publish describes its private checkout as the caller's, and drops the command's own output
Recommendation: fix now

A successful one-shot publish prints `merge`'s text for the private checkout and nothing from the record command. From the base checkout, on `master`:

```
$ atelier publish lead atelier-to83
...
Merged backlog/publish-lead-18edf770d21ede0e-li9g into master with merge commit 820cc85.
Deleted branch backlog/publish-lead-18edf770d21ede0e-li9g here; this checkout is on a detached HEAD at 9005727. For further changes, run `atelier start --backlog <slug>` or `atelier start <id>`.
Removed worktree .../.git/atelier-publish-lead-18edf770d21ede0e-li9g.
```

Three things are wrong with it:

- "this checkout is on a detached HEAD at 9005727" is false. The caller's checkout is still on `master`. The line (`output::branch_deleted`) describes the private worktree, which the next line removes.
- From a detached linked worktree the run also ends with "To remove this checkout from another checkout: git worktree remove /home/.../wt1", naming the caller's own working checkout. `continue_private` calls `prune::after_merge(repo)` with the caller's `Repo` (`publish.rs:360`), and `inspect` prints that line for any detached invoking checkout (`prune.rs:254`). A reviewer or lead who publishes from a detached checkout is told how to delete the checkout it is working in, though the publish never touched it.
- The record command's text is discarded (`publish.rs:262`). Plain `atelier lead atelier-to83` prints "You now lead mission ..." and the mission's items, which is half of what its help says it does ("and see what each of its items needs"). `publish lead` prints none of it. `drop` loses its list of items filed on the dropped item's branch and how to carry them over.

The outcome I would accept: a one-shot publish prints the record command's own text, says nothing about "this checkout" that is not true of the caller's checkout, and prints the `git worktree remove` line only when the caller's checkout held the branch that merged.

## Finding 3: Important: after a conflict, doing what the refusal says makes the operation impossible to resume
Recommendation: fix now

When the prepared branch conflicts with the base, the refusal tells the caller to merge the base in on that branch, resolve and commit, and then gives the resume command. Resume then refuses for good, because the head is no longer the one in the journal (`publish.rs:341`, "prepared publish head moved"). Only phase `Behind` accepts a head that is the prepared head plus a base merge (`publish.rs:327`), and that phase is set only when the forge answers `BEHIND`. A conflict comes back as a refusal (`DIRTY` from the forge, or the local merge check), so the phase stays `Prepared`.

In the scratch clone, with one publish left pending and the same record changed on the base meanwhile:

```
$ atelier publish --resume backlog/publish-set-18edf78ba022549c-h6y5
`atelier merge` refused: backlog/publish-set-18edf78ba022549c-h6y5 does not merge cleanly into master; these conflict: .atelier/items/atelier-c1z3/item.md. Nothing changed.
Merge master in with `git merge master` on branch backlog/publish-set-18edf78ba022549c-h6y5, resolve the conflicts and commit. ...
Resume with `atelier publish --resume backlog/publish-set-18edf78ba022549c-h6y5`.
```

After `git merge master`, a resolution and a commit in the private worktree:

```
$ atelier publish --resume backlog/publish-set-18edf78ba022549c-h6y5
atelier: prepared publish head moved
Resume with `atelier publish --resume backlog/publish-set-18edf78ba022549c-h6y5`.
```

The same holds with a forge: `output::forge_conflicts` gives the same instruction. Running `atelier merge` inside the private worktree would land it, but `lock_landed` then never matches the journal, so neither the sweep nor `prune` removes that worktree.

The case is a pending publish (exit 3 or a failure) while another change to the same record lands, which is the concurrent-merge case Done when line 3 names. Resume should accept the prepared head with the base merged on top of it in phase `Prepared`, as it already does in phase `Behind`. The refusal should also say where the private worktree is, since the caller never made it and the text only names the branch.

## Finding 4: Shrink: the journal of prepared record contents and the second write path in `save_with`
Recommendation: fix now

The Outcome needs a resume that does not duplicate records or open a second pull request. Recording the command, the start commit and the prepared head gives that. The change also journals every rendered record before writing it (`Phase::Writes`), adds `Repo::prepare_records` and a branch in `save_with` that returns rendered text and writes nothing (`crates/atelier-core/src/plan.rs:322`, `repo.rs:161` and `repo.rs:235`), and installs the files itself with `install_records` (`publish.rs:372`), which keeps "any third version" of a file in a worktree under `.git/` that only this tool writes.

The private worktree is owned by the operation and sits at a recorded start commit. If the process stops between the write and the commit, resume can discard what is uncommitted there and run the journaled command again; phase `Command` already reruns it. That removes `Phase::Writes`, `install_records`, `prepare_records` and the `save_with` branch, about 90 lines and the one change this item makes to how records are written in core.

The second write path already behaves differently from the first, because it skips `Store::write_item`'s unchanged-record guard. On a record with trailing spaces on the base, `atelier set atelier-dwpe --priority medium` with the value it already had left the file untouched (`git status` was empty). `atelier publish set atelier-dwpe --priority medium` landed commit 57f2ca6 and a merge that changed one line of whitespace, where the unchanged case should answer "The requested records are already up to date." Any later record command that writes outside `save_with`, or reads back what it wrote, would go wrong under publish in the same quiet way.

The case this machinery protects, a hand edit inside `.git/atelier-publish-*` between a failed commit and the resume, is the only one `failed_commit_resumes_its_prepared_mutation_without_overwriting_local_edits` shows, and it is hypothetical.

## Finding 5: Useful: in a clone under `~/.cache` or `~/.t3/worktrees`, publish never removes its own private worktree
Recommendation: defer

`inspect_tree` applies `protected(path)` to private publish worktrees too (`prune.rs:322`). A clone whose `.git` is under `~/.cache` or `~/.t3/worktrees` therefore keeps every `.git/atelier-publish-*` worktree after a successful publish, and prints "Kept private checkout ... Resume cleanup with `atelier publish --resume ...`", which keeps it again each time. A private worktree with a matching ownership record is this tool's own, so the location rule should not apply to it.

I hit this through the tests: with `TMPDIR=$HOME/.cache/...`, `failed_commit_resumes_its_prepared_mutation_without_overwriting_local_edits` fails at `assert!(!private.exists())` (`crates/atelier-cli/tests/publish.rs:347`). The same run passes with `TMPDIR` outside `~/.cache`, and CI is unaffected.

## Finding 6: Useful: on a backlog branch nothing the CLI prints names `atelier publish`, and the help text got thinner
Recommendation: defer

Only the base-checkout refusal and `--help` mention `publish`. After `atelier new` or `atelier set` on a backlog branch the guidance is still "commit it, then run `atelier submit` and `atelier merge` on that branch" with a `git add ... && git commit` line (`crates/atelier-core/src/say.rs:633`), and `status` there says nothing of it. An agent that follows what the commands print keeps the old sequence, so bare `publish` will go unused for batches and `new`. The mission's docs item (atelier-l95v) covers documents and the skill, not this text.

Moving `set`, `close` and `lead` into the shared `RecordCommand` also dropped "in this checkout, on a backlog branch, and commit nothing" from their help, and `atelier publish --help` does not say that it commits, pushes, merges and removes its worktree, or what exit status 3 and `--resume` mean.
