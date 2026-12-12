---
schema: atelier.item
schema_version: 3
id: atelier-rd78
title: 'Close the gaps the final verification found: stale doc claims and what the parity comparison covers'
status: approved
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

- [x] `README.md` no longer advertises `merge --trivial`, and its account of a mission's plan merge names the human's go-ahead. `ts/README.md` no longer says `latest` keeps the skill's implementer and reviewer roles, nor that the extension CI job runs against Rust and Bun. A search of `README.md`, `ts/README.md` and `docs/` for other claims the built `atelier` contradicts (commands it refuses, Rust in CI) finds none, or they are fixed.
- [x] `ts/scripts/parity.ts` compares, against a Rust `atelier` named on the command line, each item's blocker identities and whether it waits on a human, wherever the Rust tool's output carries that fact. Run against the installed 0.10.0 on this repository's history, with the result recorded in `ts/parity/real-repositories.json`. A fact the Rust output does not carry is listed in `ts/parity/README.md` as not compared, with the reason.
- [x] `ts/parity/README.md` says plainly what is compared live, what replays a record, that the other repositories' comparisons are saved summaries from earlier runs and are not rerun in CI, and why. `docs/upgrade.md`'s untested list adds the skipped `handoff-guard` integration test.

## Scope

`README.md`, `ts/README.md`, `docs/`, `ts/parity/`, `ts/scripts/parity.ts` and `compare.ts`. No behaviour change in the tool. No other repository is read or changed.

## Report

The documents now say what the built `atelier` does, and the Rust comparison checks blockers and waiting on a human. A live run against the hosts' Rust 0.10.0 on a mirror of this repository at 5f7826294 found 0 differences in 371 items, 19 blockers and 62 items' waiting on a human.

1. Stale claims. `README.md` no longer offers `merge --trivial`: it says only a lead or the human passes the rules, with `ATELIER_SKIP`. Its merge table and its mission section now name the human's go-ahead, recorded with `atelier authorize`. In `ts/README.md`, `latest` lists its own `implementer` and `reviewer` roles (`LATEST_DOCUMENTS` in `ts/packages/workflow/src/bundled.ts`), and only `procedure/readiness` stays the skill's. The `extension` job is described as running against the Bun Desk alone, as `.github/workflows/ci.yml` does. `ts/dist/atelier merge --trivial x` refuses, naming `ATELIER_SKIP`.
2. The search for other contradicted claims covered `README.md`, `ts/README.md` and `docs/`. It found the Rust-only forms `--trivial` and `log --component` in `docs/product.md`, and the same forms, plus `log --summary`, `--since` and `--until`, across `docs/design.md`, whose header said it matched the code. `product.md` now marks each form the Bun build refuses, and its opening says its command, merge and component sections were written for the Rust 0.10.0 tool, with `docs/rust-differences.md` right where they disagree. `design.md` gains a second exception that says the same. Rewriting both pages for the Bun build is filed as atelier-si4v, blocked by atelier-en75, since hosts still run the Rust tool those pages describe. No other doc claims Rust in CI.
3. Parity. `ts/scripts/parity.ts` now reads each `list` line's `blocked by` (the identity and status of each blocker that is not done) and the label heading it sits under. For every item it compares labels and those blockers. It compares waiting on a human on an open item's line, and on a started item through its `needs-human` label heading. The report gains `blockersCompared` and `waitsCompared`. The replayed fixture test now compares 3 blockers and 16 items' waits against the recorded 0.12.0 answers, with 0 differences. Its control test shows a blocker difference, a waits difference and a label difference reported. `ts/parity/real-repositories.json` records the new run as `latest`, and both it and the zsqd run say what they compared.
4. `ts/parity/README.md` opens with what runs where. Nothing is live in CI. The fixture is replayed from a record. `compare.ts` and `ATELIER_BASELINE` are live by hand. The other repositories are saved summaries, not rerun, because CI has neither Rust nor those repositories. It lists what is compared, then what Rust's output does not carry and so is not compared: done blockers, a finished item's waiting, and unmet conditions, decisions, deferred findings, rounds and plan standing. It also lists what Rust carries but the comparison never read: priority, reviewer, approval time and branch.
5. `docs/upgrade.md`'s Not tested list adds the `handoff-guard` test, which CI skips because the tool is not installed there. It passed on this host (`bun test packages/cli/test/integration.test.ts -t handoff-guard`).

Checks run here: `bun run typecheck`, `bun test packages/core` (172 pass), `bun test packages/cli/test/dogfood.test.ts packages/cli/test/forms.test.ts` (18 pass), and `ts/dist/atelier check`.

### Responses

- 1-zgey.1: fixed in fa9bbaec347e634319132c254eab3354775a83f2
- 1-zgey.2: fixed in fa9bbaec347e634319132c254eab3354775a83f2
- 1-zgey.3: fixed in fa9bbaec347e634319132c254eab3354775a83f2
