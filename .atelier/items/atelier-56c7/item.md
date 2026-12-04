---
schema: atelier.item
schema_version: 3
id: atelier-56c7
title: Add atelier log --summary and --until for lifecycle window metrics, and simplify garden.md
status: in_review
mission: null
labels: []
priority: medium
blocked_by: []
implementers:
- mcp:48236bd3-c844-432a-9410-3a414098d49c
ready: null
trivial: null
caused_by: null
created_at: 2026-12-04T01:28:20.541080728Z
---

## Goal

Add `atelier log --summary` and `--until <TIME>` so gardeners, mission checkpoints, and humans can get typed lifecycle window metrics directly from `atelier` instead of piping `atelier log` and `atelier list` through brittle `awk`/`grep` scripts (which currently misfire on proposed `(on ...)` lines in `atelier list`). Update `skills/agent-factory/procedures/garden.md`, `skills/agent-factory/procedures/checkpoint.md`, `docs/product.md`, and `docs/design.md` to use it.

## Done when

- [x] `atelier log` accepts `--until <TIME>` (RFC 3339 or `YYYY-MM-DD`, inclusive) alongside `--since <TIME>`, filtering plain and `--all` log output and refusing `--since` after `--until`.
- [x] `atelier log [id] --summary [--since <TIME>] [--until <TIME>]` computes typed metrics from full item histories for items merged in `[since, until]`: window bounds and merged item list, median and worst-item durations (whole minutes, halves up; tie-break by earliest merge) for `building`, `in_review`, `changes_requested`, and `approved`, median and worst rounds, take-overs, skips by rule, disputes by outcome, current open/blocked item counts by status (excluding proposed branches), unsettled deferred findings count, and prioritized thread-reading picks (up to 6 plus count of remaining candidates). Works for the whole repo, one mission, or one item, and handles 0 merged items cleanly.
- [x] Unit tests in `atelier-core` and CLI integration tests in `crates/atelier-cli/tests/log.rs` cover `--until`, `--summary` (pre-window starts, medians/rounding/tie-breaks, skips, disputes, open/blocked/deferred counts excluding proposed branches, mission filtering, 0-merged-items window, thread-pick ordering, and `--since > --until` refusal).
- [x] `skills/agent-factory/procedures/garden.md` uses `atelier log --summary` in Steps 2–3 (removing the brittle `awk`/`grep` pipelines and fixing line 106 to `atelier log <id> --all`), `skills/agent-factory/procedures/checkpoint.md` notes `atelier log <mission> --summary`, and `docs/product.md` and `docs/design.md` document `--until` and `--summary`.
- [x] `cargo fmt -- --check`, `cargo clippy --all-targets --locked -- -D warnings`, `cargo nextest run -p atelier-core -p atelier-cli`, and `atelier check` pass.

## Scope

`crates/atelier-core/src/{lib.rs,log.rs,summary.rs}`, `crates/atelier-cli/src/{main.rs,history.rs}`, `crates/atelier-cli/tests/log.rs`, `skills/agent-factory/procedures/{garden.md,checkpoint.md}`, and `docs/{product.md,design.md}`. No changes to `atelier-desk`, `desk/`, `t3-extension/`, or `SKILL.md` / `roles/reviewer.md`.

## Report

Implemented typed lifecycle window summaries (`atelier log --summary`) and upper window bounds (`atelier log --until`), and simplified the garden and checkpoint procedures to use them directly:

- `crates/atelier-core/src/log.rs`: added `Happened::status_move()` returning the `Move` recorded by any status-transitioning action.
- `crates/atelier-core/src/summary.rs` & `crates/atelier-core/src/lib.rs`: added `summarize(repo, of, since, until)` computing `Summary` from unfiltered item histories for items merged in `[since, until]` — median and worst-item durations (exact integer halves-up minute rounding; earliest merge breaks ties) for `building`, `in review`, `changes requested`, and `approved`, median and worst rounds, take-overs, skips grouped by rule name, disputes by outcome, current non-proposed open and blocked item counts by status, unsettled deferred findings count, and up to 6 prioritized thread-reading picks (plus remaining candidate count). Added 4 unit tests.
- `crates/atelier-cli/src/main.rs` & `crates/atelier-cli/src/history.rs`: added `--until <TIME>` and `--summary` (mutually exclusive with `--all`) to `atelier log`, refusing `--since > --until`, filtering `--until` on plain/`--all` log, and rendering the dense Markdown summary.
- `crates/atelier-cli/tests/log.rs`: added 3 CLI integration tests covering `--until`, `--since > --until` refusal, pre-window starts, disputes, take-overs, skips, deferred findings, excluding proposed backlog items from open counts, empty windows, and mission scoping.
- `skills/agent-factory/procedures/garden.md`, `skills/agent-factory/procedures/checkpoint.md`, `docs/product.md`, and `docs/design.md`: replaced the brittle `awk`/`grep` pipelines in `garden.md` Steps 2–3 with `atelier log --summary`, fixed `atelier log <id> --all` on Step 3, referenced `atelier log <mission> --summary` in `checkpoint.md`, and documented `--until` and `--summary`.

### Validation

- `cargo fmt -- --check` — passed
- `cargo clippy --all-targets --locked -- -D warnings` — passed
- `cargo nextest run -p atelier-core -p atelier-cli` — passed (including all 4 new `atelier-core::summary` unit tests and 3 new `atelier-cli` `log` integration tests)
- `atelier check` — passed (`Every record is valid: 298 items, 19 missions and config.toml.`)
- Live smoke check on this repository (`./target/debug/atelier log --summary --since 2026-11-27` and `./target/debug/atelier log atelier-m17y --summary`) — verified accurate window counts, durations, non-proposed open counts, and prioritized thread picks.
