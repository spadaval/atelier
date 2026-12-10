# Lead Notes — Mission `atelier-kdnh`

## 2026-12-10 — Refine `atelier-eegm` and close `atelier-5q9j` after `atelier-hv2c`, `atelier-ga71`, and `atelier-djql`

- **Refined `atelier-eegm`:**
  - Added `crates/atelier-core/src/actions.rs` to Scope and Done when line 2 so `Condition::ChangedRequirements` switches to always reporting `"Ready for review"` alongside the rest of the CLI wording (`atelier-hv2c` kept it naming the head record's heading to preserve existing CLI test output until `atelier-eegm`).
  - Noted the old placement doc lines flagged by `atelier-djql` (`docs/product.md` rows for `new --from` and `drop`, and `docs/design.md` placement paragraphs) in Done when line 4.
- **Closed `atelier-5q9j`:** Both Done when criteria are proven on `master` by `atelier-ga71` (refusing writes on dropped mission branches, naming `atelier start --backlog`) and `atelier-djql` (naming non-plan items, modified existing items, and settled findings left behind when dropping a proposed mission, verified by `crates/atelier-cli/tests/carriers.rs::a_dropped_plan_names_what_else_its_branch_changed_and_refuses_more`).

## 2026-12-10 — Mission close updates (`atelier-pv58`, `atelier-fuzq`, end-to-end verification)

- **Updated `atelier-pv58`:** Raised astromech's required minimum `ATELIER_REV` pin from `3f97eaae8` to `3066eb0ba` (`0.12.0`), per `atelier-zc46`'s handoff, because `0.12.0` writes `## Ready for review` which older Atelier versions reject in `atelier check`.
- **Updated `atelier-fuzq`:** Narrowed its Goal to note that `atelier set` now works on any merging branch (`atelier-ga71`), leaving optional `new --labels` convenience sugar and the view-layer question of plain `list --needs-human` proposed-item visibility.
- **Verification note:** Fresh read-only end-to-end verification at `3066eb0ba` passed all Rust, Desk, T3 extension, eval, and scratch-repo checks. Two minor non-blocking leftovers noted in `mission.md` `## Result`: one stale phrase in `atelier merge --help` (`crates/atelier-cli/src/main.rs:246`) and mission-branch PR-close coverage (verified via disposable tests during verification; item and backlog branches are in the committed suite).
