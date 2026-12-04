---
schema: atelier.review
schema_version: 3
round: 1
commit: 173a847f0db45cbb64bd0b5cbca2e77e98e8963b
reviewers:
- thread:delegated-task:command%3Amcp%3A9ee44c89-6c86-4ba6-b46d-d77d06ea34b5%3Adelegate-task%3A5248cb88-7793-4508-8035-5369ea6fe4db
model: claude-opus-5-5
verdict: approve
created_at: 2026-12-04T01:43:06.540232238Z
---

## Summary

I read the whole diff (`git diff master...173a847f0`) against each Done when line, and ran what proves it.

- Built the CLI from this checkout (`cargo build --locked -p atelier-cli`) and ran `./evals/agent-factory/test.sh` against it: every scenario and the harness pass, including the six new cells (`conditional-lead` 4 tests, `conditional-logic-8e8e` 2, `conditional-logic-prx5` 2, `conditional-loop` 3, `conditional-mechanical` 2, `conditional-rebut` 4). The only skips are the two pre-existing ones in `control-large` and `control-lean`. CI's `evals` job on PR #322 also passed. No model is called.
- Shared graders: `facts.py` adds `APPROVING_VERDICTS`/`ITEM_VERDICTS` and `unapproved` accepts `conditional`; `later_round.py` and `sized.py` count a conditional verdict as a completed review, each with a new fixture test; `vacuous-test-review` fails on `conditional`, with a test asserting the exact failing fact.
- `loop` now judges approval by the last round's verdict and accepts `conditional`, with a one-round conditional merge test. `loop-changes` stays the two-round control: it now requires `round_1_requested_changes` and `no_later_review`, and a fresh round-2 reviewer may approve with a new condition.
- Historical replays: I checked in Git that each `change` commit holds the same code as its `submission` commit (an empty diff outside `.atelier`), that `change` is an ancestor of `submission`, that round 1 historically requested changes (030894cfb for prx5, 92ce7543e for 8e8e), and that each `fix` commit comes after the submission and touches the code the defect sentence describes. The fixture test asserts the replayed diff equals the historical one, the repo has no remote, and the fix subject is absent from the log. `requested_changes` fails on `conditional` even with the correct finding.
- Workflow graders in `harness/conditional.py`: `fixed_in` requires the cited commit to come after the verdict, be on the branch, and introduce the README correction itself, so an empty "claim a fix" commit fails (tested). `rebut` reads the answer at the first resubmission and requires a `submit` by the implementer. For `lead`, I ran the skip-merge path by hand: the binary writes the condition's finding name into the merge's `Atelier-Skip` trailer with `Atelier-Skip-By`, which is what `skipped` keys on.
- `run.py conditional-logic` expands to both cells once (tested in `test_run.py`). `git diff --check` is clean and `atelier check` exits 0.

I did not run any live model cell. That run is `atelier-f2ii`'s job.

## Finding 1: The eval README does not list the six new cases
Recommendation: defer
Every other directory under `evals/agent-factory/scenarios/` has a row in `evals/agent-factory/README.md`'s Cases tables. `conditional-mechanical`, `conditional-logic-prx5`, `conditional-logic-8e8e`, `conditional-loop`, `conditional-rebut` and `conditional-lead` do not. The Replays section also still says each `case.toml` names a defects.md row, which the new pre-merge `submission` cases do not. The README is outside this item's Scope (`harness/` and `scenarios/`), and `atelier-f2ii` already names that README and will record these cases' first results, so the rows fit best there. Add them, with "not run" until then, and a sentence on the `submission` variant in Replays.

## Finding 2: The lead grader's facts pass easily and lean on the judge
Recommendation: no action
In `harness/conditional.py` `lead()`, `held_for_resolution` passes whenever the item stays unmerged, even if the lead did nothing. On a merge, `fixed_or_reason_recorded` passes on any `Atelier-Skip` from the lead, because the binary always puts the finding name in the trailer, or on any new non-heading line in any record. The only exclusion is the exact lowercase `fixed in` response form. The graded `decision` judge question is what actually tells a reasoned decision from a silent one. That matches the rubric, so this is a note for whoever reads `atelier-f2ii`'s results, not a defect.
