---
schema: atelier.item
schema_version: 3
id: atelier-djql
title: Allow drop, item close, and finding settlement on any merging branch with PR cleanup and drop recovery
status: building
mission: atelier-kdnh
labels: []
priority: high
blocked_by:
- atelier-ga71
implementers:
- thread:delegated-task:command%3Amcp%3A160182d3-661b-4e6b-a015-7a56daacd4f4%3Adelegate-task%3A1ce35f58-5e6a-40cc-86ff-15f195a7ced1
ready: null
trivial: null
caused_by: null
created_at: 2026-12-10T21:31:21.874270423Z
---

## Goal

Finish opening remaining item-updating commands (`drop`, `close` on an open item, `carry_drop`, `new --from`, and `drop <finding>`) to any merging branch on top of `atelier-ga71`'s placement predicate, complete both criteria of `atelier-5q9j` (including non-plan recovery warnings when dropping a proposed mission), guard stale foreign `close` at merge, widen PR cleanup on drop, and make drop-recovery warnings cover modified existing items and settled findings safely (`decisions.md` Fork 1, `architecture.md` §1).

## Done when

- [ ] `drop` (open items, started items via `dropped_copy()`, `carry_drop`, and deferred findings), `close` (open items), and `new --from` use the unified merging-branch placement predicate from `atelier-ga71`, refuse dropped mission branches with recovery guidance (`atelier-5q9j` criterion 1), and print `atelier publish drop|close ...` **only** for one-shot commands supported by `publish` on a target that exists on base (never for `new --from`, `drop <finding>`, or branch-only items). Mission-level `close`, `drop`, `set`, `lead`, and plan `respond` remain on `Belongs::Backlog`.
- [ ] `atelier merge` refuses a stale foreign `close` (transitioning another item to `done`) if that item has since started on an unmerged owner branch or reached a terminal state on the current base (skippable via `ATELIER_SKIP`).
- [ ] `crates/atelier-cli/src/cleanup.rs::dropped_here()` inspects any merging branch (excluding `own` on an item branch), not only `Named::Backlog`, so dropping a started item via an item or mission branch closes its open pull request when that branch merges.
- [ ] Drop-recovery warnings (`added_there()` / `output::dropped_adds()` and `drop_mission()` for proposed plans) run both when dropping a started item AND when dropping a proposed mission (excluding the dropped mission's own plan items, fulfilling `atelier-5q9j` criterion 2): they detect newly added items, modified existing items, and settled review findings (committed or uncommitted, local or fetched), printing safe non-clobbering recovery guidance (path-scoped diff / commit cherry-pick) for existing items and settlements while keeping `git checkout <ref> -- <dir>` only for newly added items.
- [ ] Integration tests cover every command on item, mission, and backlog branches, manual body edits, `publish` parity, PR close on item-branch drop, stale foreign `close` refusal, concurrent finding settlement conflicts, and drop-recovery output for both a dropped started item and a dropped proposed mission holding non-plan items/edits/settlements.
- [ ] `cargo fmt -- --check`, `cargo clippy --all-targets -- -D warnings`, and `cargo nextest run -p atelier-core -p atelier-cli` pass.

## Scope

In: `crates/atelier-cli/src/{plan.rs,cleanup.rs,merge.rs,output.rs}`, `crates/atelier-core/src/{plan.rs,say.rs}`, and CLI integration tests.
Out: `Done when` → `Ready for review` writer/UI/docs/evals (`atelier-eegm`); release prep (`atelier-zc46`); host rollout, open-item migration, and live skill swap (`atelier-en75`, `atelier-jz1b`, `atelier-pm0z`).
