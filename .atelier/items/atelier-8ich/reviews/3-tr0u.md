---
schema: atelier.review
schema_version: 3
round: 3
commit: 423d7f63f337fbd36c9020af99f6ad67ac695710
reviewers:
- thread:delegated-task:command%3Amcp%3A17ed1f4a-8838-4cc6-b233-7b804d4aeb36%3Adelegate-task%3Aed41af48-808b-4b7b-8779-8881647b79c5
model: gpt-6.1-sol
verdict: changes
created_at: 2026-12-12T05:17:27.330236059Z
---

## Summary

Reviewed the changes from 271e0b07ecac4d352b83482d0859b13873f6917b through 423d7f63f337fbd36c9020af99f6ad67ac695710 and checked both carried findings. Their original failures are fixed. The new closure overlay introduces Finding 3: it substitutes a whole branch record for fields the merge retains from the newer base, allowing a done mission with unfinished work.

In `ts/`, `bun run typecheck` passes and `ATELIER_BASELINE=/home/supadava/projects/atelier/target/debug/atelier bun test` passes all 61 tests against Rust 0.11.0. Both new round-2 regressions pass. The previous review's three independent probes also pass, including replacement-reviewer recovery, the competing-copy refusal and closing a branch that finishes its proposed item. Additional disposable-repository probes confirm preservation and explicit reconciliation of a replacement reviewer's local writeup, and reproduce both closure failures below. They use fresh sessions, the exported operations, the Rust `set` command and ordinary Git commits and merges. No production or test file in the repository was changed.

I did not repeat the earlier whole-change reviews or historical replay. I could not independently read PR CI: T3's `pull_request_read` refused with "This thread's project has no recognised remote. Pass host or url", including when supplied the repository URL.

## Finding 1: Give a stale item review a supported recovery path
Recommendation: fix now
Was: 2-fo5j.2
Response: fixed in 2fdd55aa14ecde349bddbbe90050c95e3ac90f7f
Now: fixed

The takeover now recognizes a clean historical copy of the same review and refreshes its front matter. Both the new regression and the independent previous-round probe create the replacement checkout after the first review exists, move the code, take over, edit only the Summary and successfully approve. A further probe leaves an uncommitted local writeup untouched, verifies the reconciliation instruction and reaches a verdict using the committed review with that writeup restored.

## Finding 2: Count unfinished items that the closing branch itself introduces
Recommendation: fix now
Was: 2-fo5j.4
Response: fixed in 2fdd55aa14ecde349bddbbe90050c95e3ac90f7f
Now: fixed

The closing branch's changed item records now override the globally selected competing proposals. The new regression and the independent previous-round probe both refuse closure when the unrelated branch has the done copy but the closing branch still introduces the open copy. The target branch stays unchanged, and closure succeeds on the branch that actually finishes the proposed item. Finding 3 covers a different regression introduced by applying this override to whole records of existing items.

## Finding 3: Preserve newer base fields when checking the items a mission close would merge
Recommendation: fix now

`ts/packages/core/src/lifecycle.ts:344-353` reads whole item records from the closing branch whenever any part of their file differs from the merge base. At lines 1179-1181, those stale records replace the current item's status and mission, even when the closing branch never changed those fields. A Git merge combines independent edits, so this is not the item state the branch delivers.

Reproduced on valid records, without a race or a merge conflict:

1. Start with open mission M, its Result written, and open item I with `mission: null` on the base.
2. Fork `backlog/close-m` and commit only a clarification in I's Goal. Its status and mission stay unchanged.
3. On another backlog branch, run `atelier set I --mission M`, commit and merge that assignment into the base.
4. As M's planner, call `close(s, M, undefined, "backlog/close-m")`. It incorrectly succeeds: `deliveredItems` reads the old `mission: null`, and `statuses.delete(I)` removes the current open member from the checks.
5. Merge `backlog/close-m` normally. Git retains the newer mission assignment and the Goal edit. The shared reader now reports M as `done` and I as `open` in M. Rust 0.11.0's `atelier check` exits 0, so record validation does not catch the unfinished mission.

The same cause also refuses valid closure: start with open I already in M, fork a branch with only that Goal clarification, then close I with its result on another backlog branch and merge it. The shared reader sees I as done, but closing M on the older branch refuses with `I is open, proposed on backlog/close-m`, because its unchanged old status replaces the base's completion.

Evaluate membership and completion as the merge would combine them with the current base, using the shared reader's completed-item semantics. An unrelated edit to an item file must neither erase a newer mission assignment nor undo its completion for these checks. Add regressions for both sequences: the first must refuse with I's identity and leave the target unchanged; the second must allow closure. Preserve the competing-proposal regression that this round fixes.
