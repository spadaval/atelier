---
schema: atelier.item
schema_version: 3
id: atelier-gfm4
title: Run the Agent Factory evals' fixtures on the Bun atelier in CI
status: building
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

- [ ] `evals/agent-factory/test.sh ts/dist/atelier` passes, and CI's `evals` job runs it on the Bun build with no Cargo step.
- [ ] Each scenario whose fixture depended on a Rust-only behaviour is changed to this build's form, or listed in `evals/agent-factory/README.md` as retired with the reason.
- [ ] Each grader still fails a run that breaks its rule: for each changed scenario, its fixture tests include a failing path that passes nothing it should not.

## Scope

`evals/agent-factory/` and the `evals` job in `.github/workflows/ci.yml`. Not the Agent Factory skill (atelier-zmho), and no live model runs. Small defects the fixtures expose in the Bun build are fixed in `ts/` with a test; larger ones are filed in the mission.
