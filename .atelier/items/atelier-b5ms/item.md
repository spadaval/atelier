---
schema: atelier.item
schema_version: 3
id: atelier-b5ms
title: Port or drop the Rust behaviours the Bun tool still lacks, and run the evals on it
status: open
mission: atelier-lbf7
labels: []
priority: medium
blocked_by:
- atelier-43ls
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-12T14:34:36.786162784Z
---

## Goal

Nothing a user or agent relied on in the Rust tool disappears by accident at the cutover: each behaviour the Bun tool lacks is ported or dropped on purpose, and the Agent Factory evals run on the Bun tool.

## Done when

- [ ] For each of these, the Bun tool ports it or `ts/README.md` says why it is dropped: the pre-commit hook's record rules beyond `check --staged`; the review brief's component standards; the post-approval notice; component lines in `show` and `log --component`; `log --summary` and `--all`; `list`'s filters (`--deferred`, `--disputed`, `--startable`).
- [ ] Core's configuration reader refuses or accepts `schema_version = 3.0` as the Rust tool does, with a test.
- [ ] `evals/agent-factory/test.sh` passes against the Bun `atelier` in CI, and its harness invokes no Cargo build. Scenarios whose fixtures depended on a Rust-only behaviour are changed or listed as retired with the reason.
- [ ] The guard-removal controls for delivery cleanup (atelier-65c9) and `publish` (atelier-tjyv) are committed and run in CI, or listed in the Report as not rerun.

## Scope

`ts/packages/`, `evals/agent-factory/` and their CI steps. Not the client fallbacks (atelier-dmqp).
