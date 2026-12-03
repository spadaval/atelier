---
schema: atelier.item
schema_version: 3
id: atelier-8y7q
title: Add Verdict::Conditional and conditional merge verification in core and CLI
status: building
mission: atelier-m17y
labels: []
priority: high
blocked_by:
- atelier-ds10
implementers:
- thread:delegated-task:command%3Amcp%3Ab418fb1c-6e79-4f8d-a43e-62726a5143e1%3Adelegate-task%3Afd707712-86c8-4af4-9dd8-67d874510619
ready: null
trivial: null
caused_by: null
created_at: 2026-12-03T22:47:30.616592721Z
---

## Goal

Add item-only conditional approval (`atelier verdict conditional`) in `atelier-core` and `atelier-cli` on top of `atelier-ds10`, anchor conditions to the committed conditional verdict commit, verify post-verdict fix commits at `merge`, close conditionally discharged findings cleanly, keep Desk API compilation/typegen green, and prove the full conditional lifecycle with deterministic tests. See `.atelier/missions/atelier-m17y/architecture.md` and `decisions.md` for verified seams and settled decisions.

## Done when

- [ ] `Verdict::Conditional` (`verdict: conditional`) is supported in `atelier-core` and `atelier-cli` for items (`atelier verdict conditional`, `InReview` → `Approved`), requires at least one reviewer-owned open `fix now` finding in the current review file, and rejects omitted earlier reviewer-owned open findings.
- [ ] Plan reviews refuse `verdict conditional` in CLI dispatch, shared record validation (`records/validate.rs`), and plan approval counting (`plan.rs`).
- [ ] At `merge`, required conditional finding IDs are anchored to the committed conditional verdict; each condition requires one unambiguous `<finding>: fixed in <hash>` response (rejecting conflicting duplicates) resolving to a unique commit strictly after the committed conditional verdict commit and `<= HEAD` (tested so citing the reviewer's own verdict commit leaves the condition open, while citing a subsequent fix commit allows merge once other checks pass); `rebutted:` holds `merge` and directs the holder to `atelier submit` via `next()`/`status`; `not built:` holds for the lead as before.
- [ ] `git::approved_at()`, `log`, `pace`, `status` (holder and lead `approved_needs`), `show`, `verdict_recorded`, and finding closure (`is_open()` / discharged display) recognize `Verdict::Conditional`, never show bare `"approved"` while conditions remain open, and distinguish conditionally discharged findings (`fixed in <commit>, not re-reviewed`) from reviewer-confirmed fixes and open findings.
- [ ] Minimal `atelier-desk` enum (`api.rs`) and `desk/src/api/Verdict.ts` sync keeps the whole workspace compiling and `cargo test --workspace`, `atelier check`, and local `./evals/agent-factory/test.sh` passing against the built binary.

## Scope

In: `crates/atelier-core/`, `crates/atelier-cli/`, minimal `Verdict::Conditional` enum/typegen sync in `crates/atelier-desk/src/api.rs` and `desk/src/api/Verdict.ts`, and Rust integration tests.
Out: removing item code staleness (`atelier-ds10`), non-blocking post-approval branch-diff computation/display (`atelier-t7ry`), full Desk and T3 extension UI rendering (`atelier-nct8`), item review brief calibration prose / Agent Factory skill / docs (`atelier-7mw8`), and eval harness updates (`atelier-ck4r`).
