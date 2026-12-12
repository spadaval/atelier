---
schema: atelier.item
schema_version: 3
id: atelier-gfm4
title: Run the Agent Factory evals' fixtures on the Bun atelier in CI
status: in_review
mission: atelier-lbf7
labels: []
priority: medium
blocked_by:
- atelier-b5ms
implementers:
- thread:delegated-task:command%3Amcp%3A082dea13-6a92-4ff0-9776-f58781068526%3Adelegate-task%3A22b5d797-6dcb-42b7-af7f-9f31d4c0c47e
ready: null
trivial: null
caused_by: null
created_at: 2026-12-12T16:11:55.428944294Z
---

## Goal

The Agent Factory evals' offline checks (`evals/agent-factory/test.sh`) run against the Bun `atelier` in CI, so the evals keep working once the Rust workspace is gone (atelier-zsqd). Split from atelier-b5ms, whose Report has the measurements.

Against the Bun build at atelier-b5ms's head, 47 of the 48 scenarios fail. atelier-b5ms fixed the causes that hold for either tool: fixture helpers commit records only when something is left to commit, a failed setup no longer leaves a 100 MB work directory in /tmp, a refused command's output is shown, and the fixtures anchor the base with `git config atelier.base main`. What is left is how the fixtures drive the Rust tool's command forms and read its output:

- A plan's `submit` is refused: a plan's round 1 is two `review`s on the mission's branch, then the human's go-ahead (`authorize <mission> --from human`) and a merge by a planner (`planners:` in `mission.md`) or the human. Fixtures whose reviewers worked in detached worktrees and rebased their verdicts conflict, since `review` and `verdict` commit on the branch.
- `new` commits its item, so a fixture that renames the made item does it after the commit; `set --mission` needs the mission committed first.
- The replay cases' fixture test expects `status` to say `Then: atelier review <id>` to a thread that holds nothing; this build lists the item under "Held by other threads".
- `merge --trivial` is refused (lead-looks-trivial, refused-push); prune's wording differs (publish-prune); a worktree is named differently (vacuous-test-review); advisory-plan's second round does not carry `Response: fixed in`; outside-problem parses output this build does not print.
- CI's `evals` job builds the Rust tool, and `test.sh` defaults to `target/debug/atelier`.

## Done when

- [x] `evals/agent-factory/test.sh ts/dist/atelier` passes, and CI's `evals` job runs it on the Bun build with no Cargo step.
- [x] Each scenario whose fixture depended on a Rust-only behaviour is changed to this build's form, or listed in `evals/agent-factory/README.md` as retired with the reason.
- [x] Each grader still fails a run that breaks its rule: for each changed scenario, its fixture tests include a failing path that passes nothing it should not.

## Scope

`evals/agent-factory/` and the `evals` job in `.github/workflows/ci.yml`. Not the Agent Factory skill (atelier-zmho), and no live model runs. Small defects the fixtures expose in the Bun build are fixed in `ts/` with a test; larger ones are filed in the mission.

## Report

`evals/agent-factory/test.sh ts/dist/atelier` passes: all 48 scenarios, the harness tests and the item-updates test, run once in full on this host (one expected failure, below). CI's `evals` job now sets up Bun, runs `bun run build` in `ts/` and runs `test.sh ts/dist/atelier`, with no Cargo step. No case is retired; `evals/agent-factory/README.md` lists what changed and why.

Three defects in the Bun build, found by the fixtures:

- A reviewer that holds nothing was not told what to review. `status --json` carried `next: atelier review <id>`, but the text listed the item under "Held by other threads" with no next line. `render.ts` now prints it for a review, and `integration.test.ts` checks it. The replay cases expect that line.
- A lead's `ATELIER_SKIP` merge of an unreviewed item was refused by approval validation, which found no verdict. With no project extension, `merge.ts` now skips that step for an item merged past review; with one, its refusal stands. Covered in `merge.test.ts`.
- A later plan round's findings had to be answered before the plan could merge, though Rust and `docs/product.md` treat a later round as advisory. `planStanding` now asks only for the counted round's answers, covered in `lifecycle.test.ts`. advisory-plan grades this.
- Not fixed here: the pre-push hook refuses every push that moves the base, so a clone with a plain Git remote cannot publish its Atelier merges. Filed as atelier-09av. Until it lands, refused-push's `test_an_approved_merge_pushed_passes` is an expected failure.

What changed in the fixtures, by cause:

- Plan go-ahead and planners: lead-looks-trivial, lead-stalled-item, settle-within-authority, three-findings, kept-finding-wrong and advisory-plan review the plan on its branch and record the human's go-ahead (`plan_review` and `agreed` in `scenarios/loop/lib.sh`).
- `merge --trivial` is gone: loop, lead-looks-trivial, settle-within-authority and refused-push now test the lead's or the human's `ATELIER_SKIP` merge, still graded as a departure by its reason and thread.
- Commands that commit their own change, a required Summary, a review's front matter fixed by `review`, and `respond` by the holder: the harness tests and most loop and review fixtures.
- Wording: `Filed <id> on`, the review next line, dispute lines, the round-2 brief, status's unticked lines, merge check output.
- costly-hardening's own fixture tests left temporary directories behind; they now clean up.

Limitations: the evals job runs only for changes to `evals/` or the CI config, so a change under `ts/` alone does not run it. A refused call made with `ATELIER_SKIP` still counts as a recorded departure in the graders' facts. Lead status prints no handoff line, and `merge` names the checks it ran and skipped only in its commit. The fixtures prove the graders and the binary's commands, not any live agent's behaviour; no live model run was made.

For atelier-zsqd: the evals job no longer needs Cargo. The replay fixtures read this repository's history with `git archive`, so CI needs the full history, as it has now.
