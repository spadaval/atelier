---
schema: atelier.item
schema_version: 3
id: atelier-hv2c
title: Support Ready for review alongside legacy Done when in core and Desk
status: in_review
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

- [x] `crates/atelier-core/src/records/{body.rs,store.rs}` provide one shared fence-aware checklist resolver recognizing level-2 `## Ready for review` and legacy `## Done when`, used by `ItemDir::done_when()` (and a canonical `checklist_section()` accessor) without auto-rewriting legacy headings on save.
- [x] `crates/atelier-core/src/records/validate.rs` requires `## Goal` and **exactly one** checklist heading (`## Ready for review` or `## Done when`): accepts either alone, refuses neither (naming `## Ready for review`), refuses having both in one item (telling the author to keep only `## Ready for review`), and refuses duplicate checklist headings.
- [x] `crates/atelier-core/src/actions.rs` compares canonical checklist section contents (normalized Markdown) across `(reviewed, head)` regardless of whether either commit uses `## Ready for review` or `## Done when`, with tests proving each distinct outcome: (a) an unticked checkbox under either heading blocks `submit`, `merge`, and `merge --trivial`; (b) a changed, fully ticked checklist section (edited bullet or added prose under either heading) invalidates a prior approval at `merge` (`actions::next` returns `Some(Action::Submit)`) and **permits `submit`** for a fresh review; (c) a pure heading rename with identical normalized content preserves approval; and (d) `merge --trivial` has no reviewed revision to compare and requires only that every box is ticked.
- [x] `crates/atelier-desk` keeps `ItemPage.done_when: Vec<DoneWhen>` unchanged on the JSON wire (`desk/src/api/ItemPage.ts` unchanged), and tests in `crates/atelier-desk/tests/` prove an item with `## Ready for review` and an identical item with `## Done when` serialize identically into `done_when`.
- [x] `crates/atelier-cli/src/plan.rs::ITEM_BODY` remains `## Done when` in this item so existing CLI tests and host behavior stay unaffected until `atelier-eegm`.
- [x] `cargo fmt -- --check`, `cargo clippy --all-targets -- -D warnings`, `cargo nextest run -p atelier-core -p atelier-desk`, and `target/debug/atelier check` pass.

## Scope

In: `crates/atelier-core/src/{records/{body.rs,store.rs,validate.rs},actions.rs}`, `crates/atelier-desk/tests/`, and `crates/atelier-core/tests/`.
Out: Switching `ITEM_BODY`, CLI messages/briefs/publish, Desk UI labels, T3 extension UI labels, docs, and evals (`atelier-eegm`); live skill swap (`atelier-pm0z`); migrating open items (`atelier-jz1b`).

## Report

An item's checklist now reads the same under `## Ready for review` and a legacy `## Done when`, everywhere `atelier-core` and the Desk read it. No record is rewritten, and the CLI still writes `## Done when` (`ITEM_BODY` unchanged).

- `records/body.rs` holds the one resolver: `CHECKLIST_HEADING`, `LEGACY_CHECKLIST_HEADING`, `checklist_headings`, `checklist_section` (prefers `Ready for review`) and `checklist`, the old wrapped-line, fence-aware parser. `ItemDir::done_when()` reads through it, and `ItemDir::checklist_section()` is new. The constants are exported from `records`.
- `records/validate.rs` requires `## Goal` and exactly one checklist heading. Neither is reported on field `Ready for review` ("no `## Ready for review` section"); both say to keep only `## Ready for review`; a repeated heading is named. A heading inside a fence counts for nothing.
- `actions.rs::requirements` compares the checklist slot's normalized content between the reviewed commit and the head, whichever heading each uses.
- Tests: `crates/atelier-core/tests/checklist.rs` builds real repositories and judges `merge`, `next` and `submit` as the CLI does. It covers (a) an unticked box under either heading blocking `submit`, `merge --trivial` and an approved `merge`; (b) an edited bullet or added prose, under the same or a renamed heading, refusing `merge` with `ChangedRequirements`, `next` returning `Submit`, and `submit` running; (c) a rename either way, including whitespace-only differences, keeping approval; (d) `merge --trivial` passing any fully ticked checklist. `tests/records.rs` covers every validation case and that a write keeps `## Done when`. `crates/atelier-desk/tests/desk.rs` shows two items differing only in heading serialize identical `done_when` arrays, with no new wire field.

One deviation from `architecture.md` §2: `ChangedRequirements` names the checklist by the heading the head's record uses, not always `Ready for review`. A legacy item still reports `changed: Done when`, so the CLI's `merge.rs` test and host output stay unchanged until `atelier-eegm`, which can switch the wording with the rest of the CLI. A `## Ready for review` item reports `changed: Ready for review`.

Gap until `atelier-eegm`: `review.rs::brief`, `plan.rs::dropped_copy` and `publish.rs::unfinished_item` in the CLI still look up `"Done when"` by name. A hand-written `## Ready for review` item would get a brief without its checklist and be refused by `publish`. Nothing writes that heading yet, and those three are in `atelier-eegm`'s scope.

Checks run: `cargo fmt -- --check`, `cargo clippy --all-targets -- -D warnings`, `cargo nextest run --workspace` (673 passed, 1 skipped), and `target/debug/atelier check` (valid; its three empty-Why warnings were there before).
