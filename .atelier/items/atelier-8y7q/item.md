---
schema: atelier.item
schema_version: 3
id: atelier-8y7q
title: Add Verdict::Conditional and remove item code staleness in core and CLI
status: open
mission: atelier-m17y
labels: []
priority: high
blocked_by: []
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-03T22:47:30.616592721Z
---

## Goal

Implement the Walking Skeleton for mission `atelier-m17y` in `atelier-core` and `atelier-cli`: add item-only conditional approval (`atelier verdict conditional`), replace item code/file staleness with a narrow post-approval acceptance-contract guard (`Goal`, `Done when`, `Scope` + ticked `Done when`), keep Desk API compilation/typegen green, and prove the full lifecycle with deterministic tests. See `.atelier/missions/atelier-m17y/architecture.md` and `decisions.md` for verified seams and settled decisions.

## Done when

- [ ] `Verdict::Conditional` (`verdict: conditional`) is supported in `atelier-core` and `atelier-cli` for items (`atelier verdict conditional`, `InReview` → `Approved`), requires at least one reviewer-owned open `fix now` finding in the current review file, and rejects omitted earlier reviewer-owned open findings.
- [ ] Plan reviews refuse `verdict conditional` in CLI dispatch, shared record validation (`records/validate.rs`), and plan approval counting (`plan.rs`), while plan-review staleness (`NotCounted::Stale`) remains enforced.
- [ ] At `merge`, required conditional finding IDs are anchored to the committed conditional verdict; each condition requires one unambiguous `<finding>: fixed in <hash>` response (rejecting conflicting duplicates) resolving to a unique commit strictly after `review.commit` and `<= HEAD`; `rebutted:` holds `merge` and directs the holder to `atelier submit` via `next()`/`status`; `not built:` holds for the lead as before.
- [ ] Item code/file staleness (`Condition::Stale`, `SinceApproval`, `Repo::since_approval()`, `Repo::filed()`, unused `git::added()`) is removed so `git merge origin/master` and post-approval code/whitespace edits merge without re-review while `merge.rs::counts()` still requires qualifying CI on `HEAD`; post-approval edits to `Goal`, `Done when`, or `Scope`, or any unticked `Done when` box, still block `merge`.
- [ ] `git::approved_at()`, `log`, `pace`, `status` (holder and lead `approved_needs`), `show`, `verdict_recorded`, and finding closure (`is_open()` / discharged display) recognize `Verdict::Conditional`, never show bare `"approved"` while conditions remain open, and distinguish conditionally discharged findings (`fixed in <commit>, not re-reviewed`) from reviewer-confirmed fixes and open findings.
- [ ] Minimal `atelier-desk` enum (`api.rs`) and `desk/src/api/Verdict.ts` sync keeps the whole workspace compiling and `cargo test --workspace` and `atelier check` passing (including rewritten merge race/staleness tests and new conditional-lifecycle tests).

## Scope

In: `crates/atelier-core/`, `crates/atelier-cli/`, minimal `Verdict::Conditional` enum/typegen sync in `crates/atelier-desk/src/api.rs` and `desk/src/api/Verdict.ts`, and Rust integration tests.
Out: non-blocking post-approval branch-diff computation/display (`atelier-t7ry`), full Desk and T3 extension UI rendering (`atelier-nct8`), item review brief calibration prose / Agent Factory skill / docs (`atelier-7mw8`), and eval harness updates (`atelier-ck4r`).
