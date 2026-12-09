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

`.github/workflows/ci.yml` decides which jobs run from `atelier affected <base> <head>` and the six `atelier-component.toml` descriptors, and `scripts/ci-jobs.sh` with its test is deleted. Today the path rules live twice, in the script and in the descriptors, and `crates/atelier-cli/tests/dogfood_components.rs` exists to keep the two in step. Mission `atelier-8sic` left this as a follow-up for after the released binary is in CI and this repository has opted in (`atelier-oz72`).

The two do not agree everywhere today, on purpose. The dogfood test lists each difference with its reason; the ones this item must settle:

- The script's `rust` job runs on any path it does not recognise (`scripts/x.sh`, `.atelier/workflow.yaml`, a CI workflow file). Such a path touches no component. Either a root rule keeps the catch-all, or the gap is accepted and recorded.
- A change under `skills/agent-factory/` touches the `agent-factory-evals` component, while CI's evals job runs only when `evals/` changes.
- `agent-factory-evals` does not watch `crates/**`, although its tests run the binary. In CI the evals job may need it.

## Done when

- [ ] CI builds or downloads an `atelier` binary before choosing jobs, and chooses them from `atelier affected <base> <head>` on the pull request's base and head.
- [ ] Every case in `scripts/ci-jobs.test.sh` either selects the same jobs as before or is listed in the item's Report as a decided difference, with its reason.
- [ ] `scripts/ci-jobs.sh`, `scripts/ci-jobs.test.sh` and the parts of `dogfood_components.rs` that compare against them are deleted, and `AGENTS.md`'s description of how CI picks its jobs is updated.
- [ ] A docs-only pull request and a Rust pull request each run the expected jobs on GitHub.

## Scope

In: `.github/workflows/ci.yml`, `scripts/ci-jobs.sh`, `scripts/ci-jobs.test.sh`, the descriptors' `watch` lists, `crates/atelier-cli/tests/dogfood_components.rs`, `AGENTS.md`.
Out: the merge checks themselves and `.atelier/config.toml` (`atelier-oz72`).
