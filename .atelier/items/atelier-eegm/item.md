---
schema: atelier.item
schema_version: 3
id: atelier-eegm
title: Switch CLI, Desk UI, T3 extension UI, docs, skills, and evals from Done when to Ready for review
status: open
mission: atelier-kdnh
labels: []
priority: high
blocked_by:
- atelier-hv2c
- atelier-djql
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-10T21:31:22.008862797Z
---

## Goal

Complete the `Done when` → `Ready for review` rename across the CLI writer, review briefs, publish checks, CLI output/help, Desk web UI, T3 Code extension UI, repository documentation, `skills/agent-factory/`, and deterministic evals — while keeping `ItemPage.done_when` stable on the Desk JSON wire and preserving historical replay eval fixtures as legacy-read regression coverage (`decisions.md` Fork 2, `architecture.md` §2).

## Done when

- [ ] `crates/atelier-cli/src/plan.rs::ITEM_BODY` writes `## Ready for review`; `review::brief()` renders the item's checklist section under the canonical `## Ready for review` heading (even for legacy `## Done when` items); `plan::dropped_copy()` and `publish::unfinished_item()` use `atelier-core`'s shared checklist accessor.
- [ ] All user-facing CLI output, help text, and error messages (`say.rs`, `output.rs`, `view_output.rs`, `main.rs`) use `Ready for review` (with unambiguous unmet phrasing `Not ticked under Ready for review: <line>`), and `crates/atelier-cli/tests/status_size.rs` and all Rust tests pass.
- [ ] Desk web UI (`desk/src/pages/{Item,MissionControl,ThisThread}.tsx` and e2e specs) and T3 extension UI (`t3-extension/src/thread/ThisThread.tsx`, `t3-extension/src/references/HoverCard.tsx` replacing `"completion checks"`, fixtures, and `test-thread.mjs`) display `Ready for review` with unambiguous tally wording while keeping `ItemPage.done_when` unchanged on the JSON wire.
- [ ] `AGENTS.md`, `docs/product.md`, and `docs/design.md` document both branch-agnostic item updates and `Ready for review` (including a Decisions table entry in `docs/design.md`).
- [ ] `skills/agent-factory/` replaces `Done when` with `Ready for review`, adds a brief legacy-heading gloss in `roles/implementer.md` and `roles/planner.md` so live symlink users on `0.10.0` (or older items) continue working, and adds no unproved review-guidance passages to `roles/reviewer.md` (`docs/product/agent-factory.md`).
- [ ] `evals/agent-factory/` keeps historical replay scenarios and legacy graders intact as legacy-read coverage, adds deterministic coverage for `## Ready for review` and branch-agnostic item updates, and `evals/agent-factory/test.sh target/debug/atelier` passes.
- [ ] Full checks pass: `cargo fmt -- --check`, `cargo clippy --all-targets -- -D warnings`, `cargo nextest run --workspace`, `target/debug/atelier check`, `desk` (`pnpm typecheck && pnpm test && pnpm build && pnpm e2e`), and `t3-extension` (`pnpm typecheck && pnpm build && node t3-extension/run-tests.mjs`).

## Scope

In: `crates/atelier-cli/`, `crates/atelier-core/src/say.rs`, `desk/`, `t3-extension/`, `AGENTS.md`, `docs/{product.md,design.md}`, `skills/agent-factory/`, `evals/agent-factory/`.
Out: Renaming `ItemPage.done_when` on the JSON wire; version bump and `CHANGELOG.md` (lead's closing `0.12.0` item); installing binaries (`atelier-en75`); migrating open items in `.atelier/items/` (`atelier-jz1b`).
