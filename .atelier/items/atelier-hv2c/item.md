---
schema: atelier.item
schema_version: 3
id: atelier-hv2c
title: Support Ready for review alongside legacy Done when in core and Desk
status: building
mission: atelier-kdnh
labels: []
priority: high
blocked_by: []
implementers:
- thread:delegated-task:command%3Amcp%3A160182d3-661b-4e6b-a015-7a56daacd4f4%3Adelegate-task%3A42474cf1-0b31-4277-93dd-12412ac0eb81
ready: null
trivial: null
caused_by: null
created_at: 2026-12-10T21:31:21.738835638Z
---

## Goal

Introduce one fence-aware checklist resolver in `atelier-core` so all readers, validators, approval requirement checks, and `atelier-desk` accept `## Ready for review` alongside legacy `## Done when` permanently, while keeping `ItemPage.done_when` stable on the Desk JSON wire and leaving the CLI writer on `## Done when` until `atelier-eegm` (`decisions.md` Fork 2, `architecture.md` §2).

## Done when

- [ ] `crates/atelier-core/src/records/{body.rs,store.rs}` provide one shared fence-aware checklist resolver recognizing level-2 `## Ready for review` and legacy `## Done when`, used by `ItemDir::done_when()` (and a canonical `checklist_section()` accessor) without auto-rewriting legacy headings on save.
- [ ] `crates/atelier-core/src/records/validate.rs` requires `## Goal` and **exactly one** checklist heading (`## Ready for review` or `## Done when`): accepts either alone, refuses neither (naming `## Ready for review`), refuses having both in one item (telling the author to keep only `## Ready for review`), and refuses duplicate checklist headings.
- [ ] `crates/atelier-core/src/actions.rs` compares canonical checklist section contents (normalized Markdown) across `(reviewed, head)` regardless of whether either commit uses `## Ready for review` or `## Done when`, with tests proving each distinct outcome: (a) an unticked checkbox under either heading blocks `submit`, `merge`, and `merge --trivial`; (b) a changed, fully ticked checklist section (edited bullet or added prose under either heading) invalidates a prior approval at `merge` (`actions::next` returns `Some(Action::Submit)`) and **permits `submit`** for a fresh review; (c) a pure heading rename with identical normalized content preserves approval; and (d) `merge --trivial` has no reviewed revision to compare and requires only that every box is ticked.
- [ ] `crates/atelier-desk` keeps `ItemPage.done_when: Vec<DoneWhen>` unchanged on the JSON wire (`desk/src/api/ItemPage.ts` unchanged), and tests in `crates/atelier-desk/tests/` prove an item with `## Ready for review` and an identical item with `## Done when` serialize identically into `done_when`.
- [ ] `crates/atelier-cli/src/plan.rs::ITEM_BODY` remains `## Done when` in this item so existing CLI tests and host behavior stay unaffected until `atelier-eegm`.
- [ ] `cargo fmt -- --check`, `cargo clippy --all-targets -- -D warnings`, `cargo nextest run -p atelier-core -p atelier-desk`, and `target/debug/atelier check` pass.

## Scope

In: `crates/atelier-core/src/{records/{body.rs,store.rs,validate.rs},actions.rs}`, `crates/atelier-desk/tests/`, and `crates/atelier-core/tests/`.
Out: Switching `ITEM_BODY`, CLI messages/briefs/publish, Desk UI labels, T3 extension UI labels, docs, and evals (`atelier-eegm`); live skill swap (`atelier-pm0z`); migrating open items (`atelier-jz1b`).
