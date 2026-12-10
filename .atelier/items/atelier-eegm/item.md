---
schema: atelier.item
schema_version: 3
id: atelier-eegm
title: Switch CLI, Desk UI, T3 extension UI, docs, and evals from Done when to Ready for review
status: in_review
mission: atelier-kdnh
labels: []
priority: high
blocked_by:
- atelier-hv2c
- atelier-djql
implementers:
- thread:delegated-task:command%3Amcp%3Ac7049b0c-059d-4d28-a47f-ebb602c184d5%3Adelegate-task%3Abfba8767-93c6-4977-9327-5c62ddb3a6e3
ready: null
trivial: null
caused_by: null
created_at: 2026-12-10T21:31:22.008862797Z
---

## Goal

Complete the `Done when` → `Ready for review` rename across the CLI writer, review briefs, publish checks, CLI output/help, Desk web UI, T3 Code extension UI, repository documentation, and deterministic evals — while keeping `ItemPage.done_when` stable on the Desk JSON wire, preserving historical replay eval fixtures as legacy-read regression coverage, and leaving the live symlinked `skills/agent-factory/` untouched until `atelier-pm0z` runs after `0.12.0` is installed on the host (`decisions.md` Fork 2, `architecture.md` §2).

## Done when

- [x] `crates/atelier-cli/src/plan.rs::ITEM_BODY` writes `## Ready for review`; `review::brief()` renders the item's checklist section under the canonical `## Ready for review` heading (even for legacy `## Done when` items); `plan::dropped_copy()` and `publish::unfinished_item()` use `atelier-core`'s shared checklist accessor.
- [x] All user-facing CLI output, help text, and error messages (`actions.rs` `ChangedRequirements` reporting `Ready for review`, `say.rs`, `output.rs`, `view_output.rs`, `main.rs`) use `Ready for review` (with unambiguous unmet phrasing `Not ticked under Ready for review: <line>`), and `crates/atelier-cli/tests/status_size.rs` and all Rust tests pass.
- [x] Desk web UI (`desk/src/pages/{Item,MissionControl,ThisThread}.tsx` and e2e specs) and T3 extension UI (`t3-extension/src/thread/ThisThread.tsx`, `t3-extension/src/references/HoverCard.tsx` replacing `"completion checks"`, fixtures, and `test-thread.mjs`) display `Ready for review` with unambiguous tally wording while keeping `ItemPage.done_when` unchanged on the JSON wire.
- [x] `AGENTS.md`, `docs/product.md` (including updating the old placement rows for `new --from` and `drop`), and `docs/design.md` (including updating the old placement descriptions and adding a Decisions table entry) document both branch-agnostic item updates and `Ready for review`.
- [x] `skills/agent-factory/` is left untouched in this item (deferred to `atelier-pm0z` after `atelier-en75` installs `0.12.0`, so live symlinked skill files across all repositories stay in sync with the installed `0.10.0` binary until upgrade).
- [x] `evals/agent-factory/` keeps historical replay scenarios and legacy graders intact as legacy-read coverage, adds deterministic coverage for `## Ready for review` and branch-agnostic item updates, and `evals/agent-factory/test.sh target/debug/atelier` passes.
- [x] Full checks pass: `cargo fmt -- --check`, `cargo clippy --all-targets -- -D warnings`, `cargo nextest run --workspace`, `target/debug/atelier check`, `desk` (`pnpm typecheck && pnpm test && pnpm build && pnpm e2e`), and `t3-extension` (`pnpm typecheck && pnpm build && node t3-extension/run-tests.mjs`).

## Scope

In: `crates/atelier-cli/`, `crates/atelier-core/src/{actions.rs,say.rs}`, `desk/`, `t3-extension/`, `AGENTS.md`, `docs/{product.md,design.md}`, `evals/agent-factory/`.
Out: Renaming `ItemPage.done_when` on the JSON wire; `skills/agent-factory/` (`atelier-pm0z`); version bump and `CHANGELOG.md` (`atelier-zc46`); installing binaries (`atelier-en75`); migrating open items in `.atelier/items/` (`atelier-jz1b`).

## Report

New items use `## Ready for review`. The CLI prints that heading even when
reviewing an older item. A drop that copies a branch-only item keeps its
original checklist heading and content. Both Desk surfaces show the
number of ticked boxes using the existing `done_when` field.

Updated the command tables and branch guidance for filing, editing,
dropping and closing items and settling findings. The deterministic eval
files and reprioritizes an item from a second thread on a started item's
branch. The costly-hardening setup fills the checklist created by
`new --from`. The historical replays, legacy graders, existing item
headings and live Agent Factory skill retain their original format.

### Validation

- Rust formatting, Clippy with warnings denied, and `target/debug/atelier check` passed. The workspace test run passed all 691 enabled tests. The host timing benchmark is ignored by default.
- Desk typecheck, build, 71 unit tests and 140 desktop and phone browser tests passed.
- T3 extension typecheck, build and all seven browser/fixture suites passed, including the thread card and hover card tallies.
- `evals/agent-factory/test.sh target/debug/atelier` passed. The lead-status test keeps its original 2,048-byte ceiling.
