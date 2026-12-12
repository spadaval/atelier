---
schema: atelier.item
schema_version: 3
id: atelier-qnjx
title: Choose CI's jobs with atelier affected in place of scripts/ci-jobs.sh
status: open
mission: null
labels: []
priority: medium
blocked_by:
- atelier-oz72
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-09T04:01:12.704456514Z
---

## Goal

`.github/workflows/ci.yml` decides which jobs run from `atelier affected <base> <head>` and the four `atelier-component.toml` descriptors (`ts/`, `desk/`, `t3-extension/`, `evals/agent-factory/`), and `scripts/ci-jobs.sh` with its test is deleted. Today the path rules live twice, in the script and in the descriptors, and `ts/packages/cli/test/dogfood.test.ts` (ported from the Rust `dogfood_components.rs`) exists to keep the two in step. Mission `atelier-8sic` left this as a follow-up for after the released binary is in CI and this repository has opted in (`atelier-oz72`).

The two do not agree everywhere today, on purpose. The dogfood test lists each difference with its reason in `DIFFERENCES`. Since the Rust workspace left (atelier-zsqd), the script has no `rust` job and a path it does not recognise runs no job, and `agent-factory-evals` watches `ts/**`, so two of the three differences first listed here are gone. The ones this item must settle:

- A change under `skills/agent-factory/` touches the `agent-factory-evals` component, while CI's evals job runs only when `evals/` changes.
- A change to the CI workflow or to `scripts/ci-jobs.sh` runs every CI job and touches no component (`CI_ITSELF`).

## Done when

- [ ] CI builds the Bun `atelier` from `ts/` (or installs a released one) before choosing jobs, and chooses them from `atelier affected <base> <head>` on the pull request's base and head.
- [ ] Every case in `scripts/ci-jobs.test.sh` either selects the same jobs as before or is listed in the item's Report as a decided difference, with its reason.
- [ ] `scripts/ci-jobs.sh`, `scripts/ci-jobs.test.sh` and the parts of `dogfood.test.ts` that compare against them are deleted, and `AGENTS.md`'s description of how CI picks its jobs is updated.
- [ ] A docs-only pull request and a `ts/` pull request each run the expected jobs on GitHub.

## Scope

In: `.github/workflows/ci.yml`, `scripts/ci-jobs.sh`, `scripts/ci-jobs.test.sh`, the descriptors' `watch` lists, `ts/packages/cli/test/dogfood.test.ts`, `AGENTS.md`.
Out: the merge checks themselves and `.atelier/config.toml` (`atelier-oz72`).
