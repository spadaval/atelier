---
schema: atelier.review
schema_version: 3
round: 1
commit: 0901f1dd857abeb4d098f111354ba59dc30e7e8a
reviewers:
- thread:delegated-task:command%3Amcp%3A5d096ad4-7f38-4d7e-ab43-e35a8e69fffc%3Adelegate-task%3A1f51c2b7-65c0-4291-8025-0c3d8701d795
model: claude-fable-5-2
verdict: conditional
created_at: 2026-12-04T05:21:30.163512815Z
---

## Summary

Size of the change:

- **Complexity:** medium. One new module (`crates/atelier-cli/src/submission.rs`)
  that rewrites files `submit` did not write before, plus a change to every
  record render.
- **Value:** high. The mission's Outcome names it, and six earlier items
  record host `git diff --check` failures it removes.
- **Risk of merging it:** medium. Every repository that shares the installed
  binary gets trimmed records on its next write, but each rewrite shows in a
  diff and a revert undoes it.

The value is worth the cost, and no Done when line asks for more than the
Outcome needs.

What I checked:

- Read the whole diff against `master`, and the code it calls: `commit_paths`
  and `write_and_commit`, `base_tip`, `planned_here`, `verdict` and
  `plan_verdict`, `save_with`, `requirements` and `plan::changed_sections`.
- Ran `cargo nextest run -p atelier-core -p atelier-cli` on the head: 442
  passed, 1 skipped. CI's `test` job on pull request 329 passed formatting,
  Clippy, `atelier check` and 519 tests on the merge with `master`. The
  Report's 515 is the branch alone; the other 4 came with `atelier-s2ho`.
- Reverted the `actions.rs` change locally:
  `normalizing_legacy_requirements_after_approval_still_merges` then fails
  with "changed: Goal, Done when, Scope", so the test proves that line.
- Added a throwaway test that merges a base holding a new legacy record with
  trailing whitespace into a started item's branch and submits. The record
  stayed byte-identical and the submit commit held only the item's file.
- Each Done when line holds. The tests the fifth line lists exist and test
  what it says: `document.rs` (fences, CRLF, EOF), `records.rs` (no-op
  writes of all three kinds), `scenarios.rs` (verdict leaves
  `.atelier/other.md` alone), `branches.rs` (the three branch kinds, a glob
  character in a file name, staged and unstaged local edits), `hooks.rs`
  and `merge.rs`.
- The `:(literal)` pathspecs in `commit_paths` are needed: without them
  `.atelier/notes[1].md` also commits `.atelier/notes1.md`. Its other
  callers pass plain paths.

What I could not check: records in other repositories that use this binary,
the Desk and the extension (CI skipped both, as the change touches neither),
and the Report's line that the lead confirmed the refusal on local edits.
The refusal itself is tested.

## Finding 1: Important: a write to a legacy mission with a trailing space inside a plan section now needs two plan reviews
Recommendation: fix now

`render_mission` now trims every line, so `lead`, `set`, `close` and `drop`
rewrite the whole of a legacy `mission.md`. The item side got the matching
comparison (`requirements` in `crates/atelier-core/src/actions.rs:1206`),
but the mission side did not: `changed_sections` in
`crates/atelier-core/src/plan.rs:481` compares each plan section after
`str::trim`, which ignores whitespace at the section's ends only. A space
or tab at the end of a line inside Why, Outcome, Success criteria, Scope or
Authority therefore reads as a changed plan once the file is rewritten.

How I know: in
`an_agreed_missions_record_changes_merge_on_check_and_its_plan_needs_two_reviews`
(`crates/atelier-cli/tests/planning.rs:2397`) I changed the agreed
mission's Why from `Asked for.\n` to `Asked for.  \nMore.\n`. The `lead`
change, which merges on `check` today, was refused:
"Mission demo-m1ss: backlog/lead changes its plan: its Why. Its plan has no
review. 0 of 2 count." On `master` the same file is written back untrimmed
and merges.

How often: none of the 20 missions on this repository's `master` has
trailing whitespace on any line, so it does not happen here today. It
happens in any repository whose agreed mission was written by hand with a
trailing space, on the first `lead` or `close` after it installs this
binary. The Goal promises that post-approval checks are preserved.

The outcome I would accept without reading it: `changed_sections` compares
each plan section under the same rule as item requirements
(`normalize_markdown` on both sides), and a test in
`crates/atelier-cli/tests/planning.rs` shows `atelier lead` on an agreed
mission with a trailing space on an inner line of a plan section merging
with no plan review. CI's `test` job, which `merge` waits for, runs it.

## Finding 2: Useful: records committed by hand with no later submit still reach the base untrimmed
Recommendation: defer

Trimming runs at an Atelier write and at `submit`. Three ordinary paths
have neither after the hand edit:

- A backlog branch that goes from `git commit` straight to `atelier merge`,
  as `a_backlog_branch_merges_its_record_changes_once_check_passes_with_no_review`
  does. `new` writes a clean template, but the Goal and Done when written
  into it afterwards are not trimmed.
- An item a reviewer files on the item's branch after its verdict.
- A hand edit to a file in the item's directory after approval, other than
  `item.md`, which `merge` rewrites.

`atelier-gwq5` plans to trim on `publish`, which covers the first path only
when the branch is published instead of merged. Trimming the same
branch-changed Markdown in `merge` would cover all three. The Done when
lines here name `submit` and `verdict` only, so this is for later work.
