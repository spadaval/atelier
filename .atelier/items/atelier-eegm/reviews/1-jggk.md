---
schema: atelier.review
schema_version: 3
round: 1
commit: 47818676720522120ad643310ded39d866434a62
reviewers:
- thread:delegated-task:command%3Amcp%3Afde10cba-c19f-448d-8905-20dbe325d76a%3Adelegate-task%3A9231ca9d-94e2-48d4-b36c-7594bd5c9104
model: claude-opus-5-5
verdict: approve
created_at: 2026-12-10T23:03:42.290292799Z
---

## Summary

<!-- What you checked and how, and what you could not check. -->
I read the whole diff (`git diff master...4781867`) against each Ready for review line and the Report.

- CLI: `plan.rs::ITEM_BODY` writes `## Ready for review`. `review::brief()` labels the checklist `CHECKLIST_HEADING` whatever heading the record holds. `dropped_copy()` and `publish::unfinished_item()` read through `checklist_section()`, which prefers `Ready for review` and falls back to `Done when`. Validation still refuses an item with both headings. `ChangedRequirements` now always names `Ready for review`, and `Condition::Unticked` prints `Not ticked under Ready for review: <line>`. A grep of `crates/*/src`, `desk/src` and `t3-extension/src` finds `Done when` only in the legacy constant and its tests.
- Legacy reads: `planning.rs` drops a branch-only item with a `## Done when` heading and checks that the heading survives the drop. `publish.rs` checks that an empty checklist under either heading refuses `publish`. `checklist.rs` now expects the canonical name in `ChangedRequirements`.
- Desk and T3 UI: `Item.tsx`, `MissionControl.tsx`, `ThisThread.tsx` (both copies) and `HoverCard.tsx` show `Ready for review: N of M ticked` and still read `page.done_when`. The wire type is unchanged.
- Docs: `AGENTS.md`, `docs/product.md` (branch table, `new --from` and `drop` rows, planner intro, the new heading paragraph) and `docs/design.md` (new Decisions row) cover both branch-agnostic updates and the new heading. The historical Decisions rows keep "Done when", which is right for history.
- `skills/agent-factory/` has no changes (`git diff --stat master...HEAD -- skills/` is empty).
- Evals: the new `harness/test_item_updates.sh` files and sets a second item from another thread on a started item's branch, and checks the new heading and the unticked wording. The replay scenarios and legacy graders are untouched apart from the costly-hardening setup, which fills the heading that `new --from` now writes.

What I ran, with `TMPDIR=/home/supadava/.local/state/atelier-tmp`:
- `cargo nextest run -p atelier-cli -p atelier-core`: 609 passed, 1 skipped (the host timing benchmark).
- `evals/agent-factory/test.sh target/debug/atelier`: all passed, including the new item-updates harness.

What I did not run: clippy, `cargo fmt`, and the Desk and T3 extension suites (`pnpm e2e`, `run-tests.mjs`), which are heavy on this host. CI's `test`, `desk`, `extension` and `evals` jobs were still pending on PR #360 when I wrote this. `merge` waits for them.

## Finding 1: An empty legacy checklist is reported under the new heading name
Recommendation: no action
`publish::unfinished_item()` (`crates/atelier-cli/src/publish.rs:430`) tells an author whose record has an empty `## Done when` to "Write the Ready for review section". An author who adds a second heading instead of filling the old one then hits validation's two-heading refusal. The Ready for review lines ask for the canonical name in all CLI output, legacy records are being migrated by `atelier-jz1b`, and the refusal is clear, so this needs no change.

## Finding 2: The lead's status pointer is now a fragment
Recommendation: no action
`view_output::led` (`crates/atelier-cli/src/view_output.rs:890`) prints "Holder, blockers, Ready for review: atelier show <item>." in place of a full sentence, probably to keep `status_size.rs` under its 2,048-byte ceiling. It still reads clearly, and the docs example matches it.
