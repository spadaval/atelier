---
schema: atelier.review
schema_version: 3
round: 1
commit: 2d2b3de7b5efda718275f7a9a23bf185a3f53b00
reviewers:
- thread:delegated-task:command%3Amcp%3Aeefa48db-cf27-4c62-ae3a-5b3701a6e7ae%3Adelegate-task%3A52f8cee1-cd08-4732-af44-46bf6fb4cd50
model: gpt-6.1-sol
verdict: changes
created_at: 2026-12-04T00:11:24.607958121Z
---

## Summary

Complexity: high. A new verdict crosses the item state machine, Git-backed merge checks, record closure, plan refusal, and several CLI views.
Value: high. This implements the mission's conditional-approval lifecycle and removes a second review for mechanical fixes.
Risk of merging it: high. An incorrect condition check can silently merge an unfixed condition without the lead's ruling.

The outcome is worth building, and the scope is proportionate. I reviewed the diff at 2d2b3de7b5efda718275f7a9a23bf185a3f53b00 against master, the mission's architecture and decisions, the shared action and validation paths, and the integration tests. I ran `TMPDIR=/home/supadava/.cache/atelier-tmp cargo nextest run --workspace -j 4`: 495 passed, 1 skipped. `cargo fmt -- --check` and `target/debug/atelier check` passed. I used the built CLI in independent scratch repositories to reproduce the merge and display failures below. No implementation file was changed.

I did not rerun the 12-minute eval harness or the Desk app's TypeScript tests locally. At the last CI read, the test and extension jobs passed, the Desk job was pending, and evals were skipped. Full Desk and extension rendering is explicitly outside this item; the unchanged `model::is_open`/Desk `open` behavior remains for atelier-nct8 as the Report says.

## Finding 1: Critical: Keep an anchored not-built condition blocked after its review is edited
Recommendation: fix now

Done when line 3 requires conditions to remain anchored to the committed verdict and `not built:` to hold merge for the lead. `conditional::unmet` returns no condition for `Answer::NotBuilt` (`crates/atelier-core/src/conditional.rs:90`). `Repo::unfixed` therefore discards that anchored term (`crates/atelier-core/src/repo.rs:879`), relying on the separate lead check over the current, mutable `item.open_findings()` (`crates/atelier-core/src/actions.rs:1095`).

Reproduced with one committed conditional finding: change its `Recommendation: fix now` to `Recommendation: defer`, answer its original ID `not built: out of scope`, and commit. `atelier check` passes and the implementer's plain `atelier merge` succeeds, marks the item done, and deletes its branch. No fix was made, no later review ran, and no lead gave a ruling. Editing the recommendation removed the only lead hold even though the anchor still contains the original fix-now condition.

Derive the lead hold from the anchored term too, so changing the head review cannot remove it. Add a regression that performs this edit and requires a lead hold without `ATELIER_SKIP`.

## Finding 2: Critical: Check condition commits before show and overview report an item approved
Recommendation: fix now

Done when line 4 says approval surfaces must never show bare `approved` while conditions remain unmet. `item_view` builds its entry without checkout evidence and `annotate` only adds the approval timestamp (`crates/atelier-core/src/show.rs:102` and `:134`). The record-only path trusts every `fixed in` response (`crates/atelier-core/src/conditional.rs:90`). The Git-checked replacement in `commands::approved_needs` is called only for the lead's status entries (`crates/atelier-cli/src/commands.rs:97`), leaving `show`, mission views, and ordinary overview entries with different condition results.

Reproduced by answering a condition `fixed in <the conditional verdict commit>` and committing the response. The holder's `status` correctly says `1 fix to make`, and `merge` refuses because the fix is not after the verdict. At the same head, `show <id>` says `Status: approved, held by t1, approved since ...`, omits the unmet condition from its needs, and still lists that finding as open. This is the exact invalid-commit case line 3 requires the system to detect.

Use the judged branch tip's anchored, Git-checked conditions consistently when constructing these entries. Test `show` and overview output with the verdict commit or an invalid commit response, alongside the existing holder/lead tests.

## Finding 3: Critical: Qualify an approval while one of its conditions waits on the lead
Recommendation: fix now

Done when line 4 also fails on the normal `not built` path, without any review edits. `Answer::NotBuilt` is omitted from conditional unmet terms (`crates/atelier-core/src/conditional.rs:90`), and `Condition::is_fix` excludes `WaitsOnLead` (`crates/atelier-core/src/actions.rs:672`). Consequently `Entry::fixes` is empty while an actual condition remains unresolved.

Reproduced with a normal conditional verdict followed only by `<finding>: not built: out of scope`: `merge` correctly holds for the lead, but the holder's status begins `Status: approved since ...` with no condition qualifier, and `show` also reports bare `approved`. The status body mentions the lead hold, but the approval label violates the explicit requirement and summary views can suggest the item is ready.

Keep a visible conditional qualifier until the lead rules or the finding is fixed. Cover this pending-lead case in holder, lead, and show output tests; a later paragraph about a hold should not be the only indication in the approval display.

## Finding 4: Important: Do not report unfinished conditions as fixes merged without another round
Recommendation: fix now

`pace` counts every conditional verdict, regardless of item status or later review rounds (`crates/atelier-core/src/pace.rs:106`), but its output calls every counted verdict `approved on conditions, fixed with no further round` (`crates/atelier-cli/src/view_output.rs:813`). A newly conditional item with an unanswered finding is already counted as fixed, and a conditional verdict followed by a rebuttal and another round remains in that count.

The new `a_lead_sees_the_fixes_left_as_merge_checks_them` test asserts this claim immediately after conditional approval, before any fix or merge (`crates/atelier-cli/tests/conditional.rs:468`). Its adjacent assertion correctly reports one fix still to make. The test therefore locks in contradictory evidence about review savings.

Either label the existing number as conditional verdicts without claiming discharge, or count only completed conditional lifecycles that merged without a later round. Add coverage for an unanswered condition and a conditional verdict that goes back through review.
