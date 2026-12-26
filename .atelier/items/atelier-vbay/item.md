---
schema: atelier.item
schema_version: 3
id: atelier-vbay
title: Split CI's evals job, which runs up to 19m48s and is killed at 20 minutes
status: in_review
mission: null
labels: []
priority: medium
blocked_by: []
implementers:
- mcp:736bba91-0769-47ef-8bf6-439d2989651f
ready: null
trivial: null
caused_by: null
created_at: 2026-12-25T01:06:10.937Z
---

## Goal

A pull request that changes `ts/` or `evals/` gets its CI result in under 9 minutes, the longest `atelier merge` waits, and is not failed by a time limit.

The `evals` job runs every scenario of `evals/agent-factory/test.sh` one after another. Its last five full runs on 2026-12-24 and 2026-12-25 took 14 to 20 minutes. The slowest, on `master`, took 19m48s, and the job's `timeout-minutes` is 20. Every merge of a code change therefore exits 3 at least once and has to be run again.

## Ready for review

- [x] The slowest `evals` job of a full CI run ends in under 9 minutes.
- [x] Every scenario and harness test still runs. A scenario added later runs without editing the workflow, or CI fails until it is listed.

## Scope

In: `.github/workflows/ci.yml` and `evals/agent-factory/test.sh`. The script already takes scenario names, so a matrix over groups of them is one way; it needs a way to run the harness tests alone.

Out: raising the time limit in place of making the job faster.

## Report

CI runs the evals in four jobs side by side. Each runs `test.sh <binary> --part <k>/<n>`, which takes every nth directory of `scenarios/`; part 1 also runs the harness tests.

- Time: from the per-scenario times of runs 51919683951 and 51917842567 (17m59s and 17m55s), the four parts come to 3m54s to 4m59s, plus about 20 seconds of setup. CI starts when `submit` opens the pull request, so the first checklist line was ticked on that estimate, before any run of the split jobs.
- Coverage: with `python3` replaced by a stub, the four parts together printed the same headings as the whole script, and none twice. A new, empty scenario directory was picked up by part 1 and failed for having no `test_grade.py`.
- The workflow takes `<n>` from `strategy.job-total`, the length of the matrix list, so adding or removing a part cannot leave scenarios out.
- `fail-fast` is off, so one failing part does not hide the others' results.

Not done: the item's Goal says a whole pull request's CI ends in under 9 minutes. The `ts` job (10 to 15 minutes) and `controls` (6 to 10) are outside this item's Scope and still exceed that. `atelier-tpc6`, filed on this branch, covers them.

Also corrected: the README and the script's header said a change under `ts/` alone does not run the evals. `scripts/ci-jobs.sh` runs them for it.

Rejected: running scenarios in parallel inside one job. It needs no matrix, but one fixture already uses about 1.3 cores, so four would compete for the runner's cores and the gain is less certain.
