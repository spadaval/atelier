---
schema: atelier.review
schema_version: 3
round: 1
commit: e2699a3a6b173e3c36cdb1060c91fdf511364fd5
reviewers:
- thread:delegated-task:command%3Amcp%3Aa43a3b3b-14c9-4712-8809-0d1118171ff9%3Adelegate-task%3Aa58a8c3c-4f81-4d67-b1c2-cc01b1ab900a
model: gpt-6.1-sol
verdict: changes
created_at: 2026-12-12T05:02:28.641268805Z
---


## Summary

Changes requested. I read the diff at e2699a3a6b173e3c36cdb1060c91fdf511364fd5, the lifecycle and Git-writing code, the reader and action rules they call, the CLI, Pi change, tests and replay scripts. The four Done when lines fit the mission's Outcome; none needs shrinking.

Verified:

- `bun run typecheck` in `ts/` passes.
- `ATELIER_BASELINE=/home/supadava/projects/atelier/target/debug/atelier bun test` in `ts/` passes all 56 tests. The baseline reports Rust Atelier 0.11.0, and the lifecycle tests use it to check their written branches.
- `node --test` in `pi-extension/` passes all 13 tests.
- `bun scripts/replay.ts` against atelier, life-on-rails, astromech, buildbook, demiurge and cosplay-studio reproduces 819 accepted verdicts, no refused or skipped historical verdicts, and 4,095 controls refused for their intended reasons.
- Additional Bun probes used the repository's disposable `Fixture` and public operations with a fresh session per call. They reproduce all five findings below without changing repository source files.

The existing positive mission, standalone item, allocation and client tests pass. They do not cover the failed transitions below, so they do not establish the Report's broader claims about preserving uncommitted work, independent actors, recovery and unfinished outcomes. The integration subprocesses execute `bun main.ts`, rather than the compiled executable described in the Report. I did not build the standalone executable or repeat Rust's full suite. I could not inspect PR #367's CI: T3's PR reader rejects this scratch thread with "This thread's project has no recognised remote. Pass host or url", while its schema rejects both `host` and `url` arguments.

## Finding 1: Preserve staged record content when synchronizing a worktree
Recommendation: fix now

`ts/packages/core/src/commit.ts:145-153` checks only the working file against the parent and accepted draft. It never checks the worktree's index. After updating the branch, lines 130-131 overwrite the file and run `git add`, replacing any staged version as well.

Reproduced on a started item's checkout: write a unique Scope, `git add` the item record, then restore the working file to HEAD while retaining the staged Scope. A second thread's `claim` succeeds. Before the call, `git diff --cached` contains the unique Scope; afterward `git show :<item-path>` no longer contains it and the staged change is gone. The lost text was never committed, so the branch reflog cannot restore it.

Check both the index and working file before a write and preserve or refuse staged content the operation did not consume. Add this case alongside the existing dirty-working-file test. The operation must not report success after erasing another thread's staged record.

## Finding 2: Give a stale item review a supported recovery path
Recommendation: fix now

`ts/packages/core/src/lifecycle.ts:737` returns an existing holder's review unchanged. Its takeover path at lines 738-742 also retains the old reviewed commit. Meanwhile `verdict` at lines 892-895 refuses every verdict if code changed since that commit, and `submit` at lines 639-640 refuses the item's `in_review` status.

Reproduced: submit an item, open a review, commit a code change, and attempt approval. It correctly refuses with `stale` and tells the reviewer to run `review` again. Running that command succeeds with `written: null`, but the next approval is still stale; the implementer's resubmission is refused with `wrong status`. A replacement reviewer inherits the same stale commit. The workflow cannot continue through its supported operations while retaining the new code.

The existing lifecycle test works around this by reverting the code before continuing. Implement recovery that preserves review history and allows the current code to be reviewed, then test that sequence through a successful verdict without a revert or manual front-matter changes.

## Finding 3: Check submission ownership against the committed implementer history
Recommendation: fix now

`ts/packages/core/src/lifecycle.ts:631-640` replaces the committed item with the entire local draft before checking its holder and status. The draft is intended to supply a checklist and Report, but it can also replace `implementers`; line 647 then commits that replacement.

Reproduced with fresh sessions: thread A starts and implements an item. In that branch's working record, replace `implementers: [A]` with `[B]`, without committing it. Thread B's `submit` succeeds although B never claimed the item. A can then run `review`, write a Summary and give `verdict approve` on its own code. All three operations succeed because A's implementation history has been erased by `submit`.

Judge the caller and lifecycle transition from the committed record, and reject or preserve controlled history fields when accepting a body draft. Test that a submission cannot remove earlier implementers or authorize an unrelated caller, and that the original implementer remains barred from review.

## Finding 4: Count unfinished items that the closing branch itself introduces
Recommendation: fix now

`ts/packages/core/src/lifecycle.ts:1051` excludes every proposed item from the close checks, including items already committed on the same backlog branch that will carry the mission's closure. Those records become agreed in the very merge that marks the mission done.

Reproduced: merge a mission whose Result is written; use `file` to add an open item in that mission on `backlog/close-new`; then call `close(mission, undefined, "backlog/close-new")` as its planner. It succeeds. Merging the resulting branch leaves the mission `done` and its new item `open`. `missionView` already includes that proposed item and says the mission is not closable, so the write operation also contradicts its own shared reader.

Evaluate closure against the items the target branch would deliver, together with the current state of existing mission items. Refuse this case with the unfinished item's identity and leave the branch unchanged. Add a regression covering filing and closing on the same branch.

## Finding 5: Include held plan reviews in status and next-action output
Recommendation: fix now

The new `openPlanReview` operation in `ts/packages/core/src/lifecycle.ts:790` creates durable review responsibility, but `Work.orient` at `ts/packages/core/src/orientation.ts:325-326` only derives held and reviewing entries from items. The role lines added in `ts/packages/cli/src/render.ts:62-63` therefore cannot describe a mission's planner or plan reviewer, and line 79 incorrectly says the reviewer holds nothing.

Reproduced: `plan` as one thread, `review <mission>` as another in a detached checkout, then `status` as that reviewer. Its output is "You hold nothing", followed by the generic proposed mission. It gives neither the held review file nor a verdict command. The JSON orientation likewise omits that responsibility. This loses the resume information the session hooks and workflow client need after an interruption, contrary to the Done when requirement to show each agent its next useful action.

Expose held plan reviews in the shared orientation and render their review file and next command. Exercise `status` and its client parsers for a plan reviewer, including after reopening a fresh session, rather than only for an item reviewer.
