---
schema: atelier.item
schema_version: 3
id: atelier-b5ms
title: Port or drop the Rust behaviours the Bun tool still lacks, and run the evals on it
status: changes_requested
mission: atelier-lbf7
labels: []
priority: medium
blocked_by:
- atelier-43ls
implementers:
- thread:delegated-task:command%3Amcp%3A829a2ea2-96d4-4a45-95ec-3cefb4c79f67%3Adelegate-task%3A6034845c-f53f-47d1-be45-7877a6da52a3
ready: null
trivial: null
caused_by: null
created_at: 2026-12-12T14:34:36.786162784Z
---

## Goal

Nothing a user or agent relied on in the Rust tool disappears by accident at the cutover: each behaviour the Bun tool lacks is ported or dropped on purpose, and the Agent Factory evals run on the Bun tool.

## Done when

- [x] For each of these, the Bun tool ports it or `ts/README.md` says why it is dropped: the pre-commit hook's record rules beyond `check --staged`; the review brief's component standards; the post-approval notice; component lines in `show` and `log --component`; `log --summary` and `--all`; `list`'s filters (`--deferred`, `--disputed`, `--startable`).
- [x] Core's configuration reader refuses or accepts `schema_version = 3.0` as the Rust tool does, with a test.
- [ ] `evals/agent-factory/test.sh` passes against the Bun `atelier` in CI, and its harness invokes no Cargo build. Scenarios whose fixtures depended on a Rust-only behaviour are changed or listed as retired with the reason.
- [x] The guard-removal controls for delivery cleanup (atelier-65c9) and `publish` (atelier-tjyv) are committed and run in CI, or listed in the Report as not rerun.

## Scope

`ts/packages/`, `evals/agent-factory/` and their CI steps. Not the client fallbacks (atelier-dmqp).

## Report

Each Rust behaviour on the list is now ported or dropped with a reason in `ts/README.md` ("Behaviours ported or dropped at the cutover"). The evals line is not done: it is split to atelier-gfm4.

- Pre-commit record rules: ported to `ts/packages/cli/src/hooks.ts`. Staged records and config must read, status changes follow the lifecycle table (`ts/packages/core/src/transitions.ts`, copied from the Rust action table), no record change in a commit on the base, and the catch-up import exemption. `ATELIER_SKIP` passes every rule except an unread record or an invalid descriptor. Tests: `ts/packages/cli/test/hooks.test.ts`.
- Pre-push base exception and post-checkout status line: dropped, presentation or replaced by merge's own checks (README says why).
- Review brief component standards: ported (`reviewStandards` in `ts/packages/cli/src/components.ts`), tests in `components.test.ts`.
- Post-approval notice, component line in `show`, `log --component`, `log --summary`, `--since`, `--until`: dropped as presentation; `atelier affected` and `log <id>` cover them, and `log` refuses the dropped flags naming the replacement. `log --all` and `list --deferred`, `--disputed`, `--startable` already existed.
- `schema_version = 3.0`, `"3"` or a missing version: refused in config and front matter, as Rust's `u32` reader does. Test in `ts/packages/core/test/reader.test.ts`.
- Latest workflow implementer and reviewer roles now name this build's commands, gardening names `atelier patterns`, and `forms.test.ts` checks every command the latest guidance names exists.
- Evals: split to atelier-gfm4. Nearly all 48 scenarios fail on the Bun tool for semantic reasons (plan go-ahead, `merge --trivial`, worktree naming, review text), which is a port of its own. Landed here: harness fixes that work with either tool (fixtures hard-link the binary and clean up on setup failure, so a run no longer fills `/tmp`; helpers commit records only when something is staged, since the Bun tool commits its own).
- Controls: `ts/packages/delivery/test/controls.ts` removes 98 guards (atelier-65c9's cleanup, setup and prune guards, and atelier-tjyv's publish guards) one at a time, running only each guard's covering test file, judged by JUnit. All 98 caught locally in 7.5 minutes; CI job `controls` runs it with a 20-minute limit. New publish tests isolate six guards nothing caught before. Not rerun: the branch check in `unwritable`, reachable only by a race between two reads.

### Responses

- 1-e7uf.1: fixed in a30cdde7773df7ea43f271bfe4c99ded3032e173
- 1-e7uf.2: fixed in a30cdde7773df7ea43f271bfe4c99ded3032e173
- 1-e7uf.3: fixed in a30cdde7773df7ea43f271bfe4c99ded3032e173
- 1-e7uf.4: fixed in a30cdde7773df7ea43f271bfe4c99ded3032e173
- 2-dtnf.2: fixed in 22fe4401a71bf9e090fa2d9dbfce3715cd1c0e3f
- 2-dtnf.5: fixed in 22fe4401a71bf9e090fa2d9dbfce3715cd1c0e3f
- 3-3kff.2: fixed in 4540c80f081045a55490baffb21da049c1c460d2
