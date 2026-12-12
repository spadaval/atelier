---
schema: atelier.item
schema_version: 3
id: atelier-rd78
title: 'Close the gaps the final verification found: stale doc claims and what the parity comparison covers'
status: building
mission: atelier-lbf7
labels: []
priority: medium
blocked_by: []
implementers:
- thread:delegated-task:command%3Amcp%3A165c8fdf-d2bd-4a42-9b05-2fb3f608f7d6%3Adelegate-task%3Afbfc86e8-fa54-41c4-a2a9-710204a94dab
ready: null
trivial: null
caused_by: null
created_at: 2026-12-12T21:19:43.560128801Z
---

## Goal

The independent final verification of atelier-lbf7 at e64b548a3 found no runtime defect, three stale documentation claims, and a parity comparison that covers less than its documents suggest. Make the documents true and the comparison's coverage explicit.

## Done when

- [ ] `README.md` no longer advertises `merge --trivial`, and its account of a mission's plan merge names the human's go-ahead. `ts/README.md` no longer says `latest` keeps the skill's implementer and reviewer roles, nor that the extension CI job runs against Rust and Bun. A search of `README.md`, `ts/README.md` and `docs/` for other claims the built `atelier` contradicts (commands it refuses, Rust in CI) finds none, or they are fixed.
- [ ] `ts/scripts/parity.ts` compares, against a Rust `atelier` named on the command line, each item's blocker identities and whether it waits on a human, wherever the Rust tool's output carries that fact. Run against the installed 0.10.0 on this repository's history, with the result recorded in `ts/parity/real-repositories.json`. A fact the Rust output does not carry is listed in `ts/parity/README.md` as not compared, with the reason.
- [ ] `ts/parity/README.md` says plainly what is compared live, what replays a record, that the other repositories' comparisons are saved summaries from earlier runs and are not rerun in CI, and why. `docs/upgrade.md`'s untested list adds the skipped `handoff-guard` integration test.

## Scope

`README.md`, `ts/README.md`, `docs/`, `ts/parity/`, `ts/scripts/parity.ts` and `compare.ts`. No behaviour change in the tool. No other repository is read or changed.
