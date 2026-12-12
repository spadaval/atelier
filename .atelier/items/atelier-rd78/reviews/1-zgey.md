---
schema: atelier.review
schema_version: 3
round: 1
commit: 48f5c84d4879a8decb0fee990c6bfcb8e1c43499
reviewers:
- thread:delegated-task:command%3Amcp%3A76023b85-87cc-4f7f-a775-7aef7b06b027%3Adelegate-task%3Aae0187d3-ba4d-4c99-88b9-d6928fa2486c
model: gpt-6.1-sol
verdict: conditional
created_at: 2026-12-12T21:26:34.695948006Z
---

## Summary

Reviewed the complete diff to master, the Done when lines and Report, the Rust list formatter retained at 694df136d, the Bun reader and command forms, workflow guidance, CI routing and the parity records. The named fixes to `merge --trivial`, plan authorization, latest's roles, the extension job and the skipped integration test are correct. The additional documentation sweep and the description of CI coverage still have the gaps below.

`bun run typecheck` passed. The baseline tests passed both with the saved 0.12.0 answers and live against the installed Rust 0.10.0: 18 items, 3 blockers, 16 waiting flags and no unexpected differences. The command-form and override tests passed (24 tests), as did the handoff-guard integration test. The built Bun executable refused `merge --trivial` with its replacement. A live comparison of a read-only mirror of this repository passed with 372 items, 20 blockers, 63 waiting flags and no differences. Its extra proposed follow-up item accounts for the increase from the saved run's 371 items, 19 blockers and 62 waiting flags; the base commit is still 5f7826294.

No tool behavior change or parity defect was found. I did not rerun the full suites, rebuild the executables or read the other repositories. Their historical summaries cannot be independently re-established within this scope. The PR's CI run was still in progress when inspected; its release workflow had succeeded.

## Finding 1: The top-level README still promises behavior the Bun build dropped
Recommendation: fix now

`README.md:218` still says `merge` and `show` list changes since approval, and `README.md:250` says post-checkout prints `status`. The same page's heading at line 246 and sentence at line 250 promise that every rule can be passed with a reason. These are unqualified descriptions beside installation instructions for the Bun build. They contradict `ts/README.md:151` and `ts/README.md:153`, `ts/packages/cli/src/hooks.ts:48`, and the narrower override in `ts/packages/core/src/override.ts`. The command-form tests also confirm that Atelier's post-checkout hook produces no status output. For example, an agent's override cannot supply the human's plan go-ahead, and a proposal cannot be passed by the override. The first Done when line requires the search for remaining contradictory claims to leave none uncorrected.

Conditional acceptance: make a documentation-only edit that replaces the automatic post-approval notice promise with `git diff <reviewed-commit> <branch>`, removes the promise that post-checkout prints status, and changes the blanket override heading and sentence to say that a mission's lead or the human can pass some rules, linking to the Bun reference's "The lead's override" section for its limits. These concrete text changes are sufficient; no tool change is requested.

## Finding 2: The product reference does not mark the refused mission and backlog submit forms
Recommendation: fix now

The new statement at `docs/product.md:24` says commands the Bun build refuses are marked there. However, the command table at `docs/product.md:371` still presents `submit` on mission and backlog branches without such a warning. Both forms are refused, as `ts/README.md:131` and the passing test at `ts/packages/cli/test/forms.test.ts:122` demonstrate. Marking only `merge --trivial` and `log --component` leaves an unsupported command in the very command-form search required by the first Done when line. The opening's Rust qualification is useful, but the promise that the refused forms are marked is incomplete.

Conditional acceptance: retain the row's Rust description and append this Bun qualification: "The Bun build refuses submit here: push a mission's branch and have two independent threads run review <mission>; on a backlog branch use publish." Formatting the command names as code is sufficient. No broader rewrite of the Rust reference is required.

## Finding 3: The parity reference still overstates when CI replays the comparisons
Recommendation: fix now

The new bullet at `ts/parity/README.md:17`, the heading at line 65 and the replay description at line 171 say these tests run on every change. CI's `ts` job is conditional on `scripts/ci-jobs.sh`; record-only changes and top-level Markdown changes skip it. `ts/README.md:218` already describes that selection accurately. This matters to the item's purpose of making the comparison's coverage explicit. In addition, `ts/parity/README.md:93` still says the comparison reads only IDs and statuses, although this change adds label headings and blocker and waiting flags.

Conditional acceptance: replace the three "every change" claims with "whenever CI's ts job runs", and replace "the comparison reads only IDs and statuses from them" with "the comparison reads the fields listed under What a comparison compares above". This corrects the coverage statements without changing CI or the comparison.
