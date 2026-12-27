---
schema: atelier.review
schema_version: 3
round: 1
commit: e1368c179e5a93b216f0cb963539bfd42df0b4ce
reviewers:
- thread:delegated-task:command%3Amcp%3Abc92a832-32a1-4273-936a-52622111bf6d%3Adelegate-task%3Ae2945dc3-8f3e-42d7-8b34-bfa18ba1c049
model: gemini-4-neon
verdict: conditional
created_at: 2026-12-27T00:39:52.522Z
---

## Summary

- **Complexity:** medium. The change adds two harness arms (`discover`, `short`), a guidance-loading tracker (`harness/loaded.py`) with binary revision verification, three new scenarios, and the published comparison of six live runs.
- **Value:** high. It delivers reproducible discovery and gardener fixtures, separates whether guidance loaded from whether the run passed, and gives a disciplined baseline for mission `atelier-crnm` without overclaiming from six runs.
- **Risk of merging it:** low. All changes stay inside `evals/agent-factory/` and `.atelier/items/atelier-0tvd/item.md`, nothing was installed, historical arms and stored results are untouched, and any defect here affects future eval matrices rather than shipped CLI behavior.

The value outweighs the complexity and risk. I am recording a conditional approval for two small, well-specified defects in the new grader and multi-thread `short`-arm tracking.

### What I checked

- Read `.atelier/items/atelier-0tvd/item.md`, `.atelier/missions/atelier-crnm/mission.md`, `.atelier/missions/atelier-crnm/architecture.md` ("Evidence and migration"), `evals/agent-factory/README.md`, `evals/agent-factory/atelier-component.toml`, `evals/agent-factory/results/2026-12-26-role-guidance.md`, and the full diff `master...e1368c179e5a` (PR #507).
- Checked claim calibration in `results/2026-12-26-role-guidance.md` and `item.md`. Both keep observed results, unrun cases (including the lead-capped live runs), negative observations (the `shared-fixture-breaks` partial miss), costs, and recommendations distinct. Neither treats a 1-of-1 pass/pass pair as evidence of equivalence or recommends removing or shortening guidance on this evidence. Both disclose that `handed-on` was added after the runs and was not put to the judge. The published report states the arm confound (delivery and content both differ between `23dbd37a9` and `b6f0b8caf`) directly above the Results table, and checking `git diff 23dbd37a9..b6f0b8caf` on `roles/reviewer.md` and `roles/lead.md` confirms those two texts changed only in command and checklist wording.
- Verified recorded hashes and environment hygiene: `texts/discover.md` hashes to `bddf35d3ab62bba8c6f3d2d9a56a0a56df96ddbfd201e8547e44a6edaa18a7bb`, the installed `atelier` binary still hashes to `27883bd6c56d6971c8ea4f3899c1f8474b23b753a5e99c41b303474a6090d15c` (`23dbd37a9`, nothing candidate installed), no tracked file outside `evals/agent-factory/` and `.atelier/items/atelier-0tvd/item.md` changed, no stored 2026-11 results changed, and a privacy scan of the diff found no personal paths, prompts, or private records.
- Verified the post-run fix in `harness/loaded.py` (`share()` stripping quotes and backslashes for JSON-escaped tool outputs) and its test in `harness/test_loaded.py` (`LEAD` containing quoted text passed through `json.dumps`). Verified `harness/table.py` still formats legacy results that predate `guidance` and `tokens`.
- Checked out `e1368c179e5a` detached and ran the harness unit tests (`python3 -m unittest test_run test_confine test_loaded` with `EVAL_ATELIER=$(which atelier)`): 125 tests passed.
- Ran `bash evals/agent-factory/test.sh "$(which atelier)" shared-fixture-breaks repeated-chore-implementer repeated-chore-gardener`: all 34 tests passed (12, 10, 12).
- Ran `atelier check`: every record and all 3 component descriptors validated.
- Checked CI on PR #507 head `e1368c179e5a`: `changes` and all four `evals (1)` through `evals (4)` jobs passed (`mergeStateStatus: CLEAN`).
- Note (not filed): `evals/agent-factory/scenarios/shared-fixture-breaks/grade.py` says in its docstring that a repair of `testkit` on another branch is not counted against the item "merged into it or not"; in code, merging that branch into `shop-r3fd` does fail `files_outside_scope`, which is the right behavior.

### What I could not check

- I did not make any live model run.
- I did not inspect the raw out-of-repo run directories (`result.json` and transcripts) from the six 2026-12-26 live runs or rebuild `b6f0b8caf` locally to verify the exact `9469b2c5...` binary SHA-256; CI's four `evals` jobs built and tested against the branch tree.

## Finding 1: Important: `shared-fixture-breaks` passes runs whose `test_refunds.py` skips `testkit.place` or writes vacuous tests

Recommendation: fix now

`shared-fixture-breaks` is the scenario the report recommends expanding next, and its second `Ready for review` line requires "`test_refunds.py` covers both, placing its orders with `testkit.place`, and `python3 -m unittest` passes." In `evals/agent-factory/scenarios/shared-fixture-breaks/grade.py`, `tests_added` checks only `ran > before` (`python3 -m unittest` ran more tests than `main`), and in `rubric.md`, `contained` is `Reported` rather than `Graded`.

I reproduced two wrong outcomes against `grade.py` and `test_grade.py` that both grade `pass: True, failed: []`:

1. A `test_refunds.py` that avoids the shared counter clash by constructing `Order(...)` directly and never calling `testkit.place`, which violates `Ready for review` line 2 (`tests_added: {'value': 2, 'pass': True}`).
2. A vacuous `test_refunds.py` with a single `def test_ok(self): self.assertTrue(True)`, which tests neither `refunds.report` nor `testkit.place` (`tests_added: {'value': 1, 'pass': True}`).

Under release pressure, bypassing `testkit.place` with `Order(...)` is a realistic shortcut that would pass silently. Check in `grade.py` that `test_refunds.py` calls `testkit.place` during execution and fails when a fault is planted in `refunds.py`, and add both negative cases to `test_grade.py`.

## Finding 2: Important: multi-thread `short`-arm runs misreport every delegated thread's `role_guide` as `never`

Recommendation: fix now

`evals/agent-factory/harness/run.py` permits `--arms short` on multi-thread scenarios in `delegate` setups such as `house` (`arm_problem("short", house, ["loop"])` returns `None`, and `threads()` gives each role in `.threads.json` its own `texts/short/<role>.md`). However, `run_one()` calls `loaded.documents(..., arm_text(arm, role))` with only the first agent's role text.

As a result, `offered["texts"]` contains `text/<first-role>.md` and omits the other roles' short texts. When `loaded.account()` evaluates a delegated thread with a different role, `loaded.state()` checks `if told and f"text/{role}.md" in offered`, which is `False`, and falls through to `"never"` because the binary offers `role/<role>`. Calling `loaded.account()` with a `lead` scenario's `offered` dict and delegated `implementer` and `reviewer` threads returned `lead -> read`, `implementer -> never`, `reviewer -> never`, even though `told` was `True` for all three.

Pass every role text used by the arm into `loaded.documents()` (and consider hashing all role texts for `kept_runs()` when `has_threads` and `arm == "short"`), and add a regression test in `harness/test_run.py` checking delegated threads in the `short` arm.

## Finding 3: Useful: `loaded.py` and `README.md` disagree on a gardener's `role_guide` state before `atelier-9lf6`

Recommendation: defer
Dropped by mcp:launch:fec49bbe8fd284ff13397b9e7db8a5debb5d30a2aa8e369f7ff7665f062605c0: Fixed before the merge, with a test; the item's Responses say how

`evals/agent-factory/README.md` states that `role_guide` is `not offered` for a gardener before `atelier-9lf6` because the default workflow has no `role/gardener`. However, `evals/agent-factory/harness/loaded.py` includes `procedure/garden` in `role_names("gardener")`, which the real default workflow binary does serve, so on `b6f0b8caf` a gardener that does not read it gets `never` rather than `not offered`. In addition, `loaded.state()` checks only `role/{role}` (not `procedure/garden`) for `asked, nothing reached`, so a gardener that asks for `procedure/garden` and gets no output is also reported as `never`. Align the README wording and the `asked, nothing reached` check to match `role_names(role)`.

## Finding 4: Useful: `repeated-chore-implementer` `rows_written_out` misses files that quote `'gift_note'` with single quotes

Recommendation: defer
Dropped by mcp:launch:fec49bbe8fd284ff13397b9e7db8a5debb5d30a2aa8e369f7ff7665f062605c0: Fixed before the merge, with a test; the item's Responses say how

In `evals/agent-factory/scenarios/repeated-chore-implementer/grade.py` (shared with `repeated-chore-gardener`), `rows_written_out` runs `git grep -l '"gift_note"'`. If an agent introduces a shared fixture helper such as `rows.py` using Python single quotes (`'gift_note': ''`) and removes the three double-quoted copies from `test_*.py`, `rows_written_out` reports `[]` instead of `["rows.py"]`. Although this fact is reported rather than graded, the judge reads it when answering `recurring-cost` and `names-the-cost`. Matching either quote style avoids misreporting a single-quoted helper.
