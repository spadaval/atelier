# Lead Notes — Mission `atelier-kdnh`

## 2026-12-10 — Refine `atelier-eegm` and close `atelier-5q9j` after `atelier-hv2c`, `atelier-ga71`, and `atelier-djql`

- **Refined `atelier-eegm`:**
  - Added `crates/atelier-core/src/actions.rs` to Scope and Done when line 2 so `Condition::ChangedRequirements` switches to always reporting `"Ready for review"` alongside the rest of the CLI wording (`atelier-hv2c` kept it naming the head record's heading to preserve existing CLI test output until `atelier-eegm`).
  - Noted the old placement doc lines flagged by `atelier-djql` (`docs/product.md` rows for `new --from` and `drop`, and `docs/design.md` placement paragraphs) in Done when line 4.
- **Closed `atelier-5q9j`:** Both Done when criteria are proven on `master` by `atelier-ga71` (refusing writes on dropped mission branches, naming `atelier start --backlog`) and `atelier-djql` (naming non-plan items, modified existing items, and settled findings left behind when dropping a proposed mission, verified by `crates/atelier-cli/tests/carriers.rs::a_dropped_plan_names_what_else_its_branch_changed_and_refuses_more`).
