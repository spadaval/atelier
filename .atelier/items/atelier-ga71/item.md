---
schema: atelier.item
schema_version: 3
id: atelier-ga71
title: Allow atelier set on any merging branch, including started items and open base copies
status: in_review
mission: atelier-kdnh
labels: []
priority: high
blocked_by: []
implementers:
- thread:delegated-task:command%3Amcp%3A160182d3-661b-4e6b-a015-7a56daacd4f4%3Adelegate-task%3Add0d35fb-edc3-4486-a9e4-8e1795b8e5f0
ready: null
trivial: null
caused_by: null
created_at: 2026-12-10T21:31:21.475244281Z
---

## Goal

Make `atelier set` usable mid-implementation on any merging Atelier branch (`backlog/<slug>`, a started item branch, or a non-dropped mission branch) for open items, the branch's own started item, and another started item's open base copy, while protecting merge-order invariants and unifying item-update branch placement (`decisions.md` Fork 1, `architecture.md` §1).

## Done when

- [x] `crates/atelier-core/src/plan.rs` defines a single merging-branch placement predicate (`Belongs::ItemUpdate`) used by `new` and item `set`: allows strictly `backlog/<slug>`, active `STARTED` item branches, and non-dropped mission branches; refuses (as rules) base checkout, detached HEAD, unrecognized non-Atelier branches (directing callers to `atelier start --backlog <slug>`), done/dropped item branches, and dropped mission branches (incorporating `atelier-5q9j` criterion 1).
- [x] `atelier set` on an item branch's **own started item** works across all `STARTED` statuses (`building`, `in_review`, `changes_requested`, `approved`), patches the checkout working copy while preserving dirty body edits/status/implementers/reviews/unspecified fields, does not invalidate an existing approval, and refuses if the effective base is terminal (`done`/`dropped`) or if the remote owner branch is ahead.
- [x] `atelier set` on **another open item** (including one newly filed on this branch) patches its local checkout copy, refuses if the effective base is terminal or if a base item is missing from a stale checkout (directing the caller to sync), and prints guidance noting it lands with this branch's merge — printing `atelier publish set ...` **only** when the item already exists on the base (not for branch-only items). A test proves `atelier new` + `atelier set --labels needs-human` on an item branch, after push and fetch in a second clone before the filing branch merges, is visible in `atelier list --needs-human --proposed` and plain `atelier list` (remaining proposed and ineligible to start).
- [x] `atelier set` on **another started item** whose `open` record exists on the effective base and in this checkout patches the local `open` checkout copy (never copying a `STARTED` status) and prints a warning naming its holder/branch, noting `show`/`list` read the owner branch until it merges/syncs (and `needs-human` on a started item is not listed), and flagging `--title`/`--mission`/`--blocked-by` conflict risk vs. `--labels`/`--priority`/`--caused-by`.
- [x] `atelier set` refuses early on a foreign `start --new` (branch-only) started item naming its owner branch, refuses terminal (`done`/`dropped`) items as a rule, and refuses moving an item into or out of a proposed mission from an item branch (while allowing moves into/out of agreed missions).
- [x] `atelier merge` validates an approved item's requirements against the **merged tree's** copy of its `item.md` (catching a requirement edited and landed on base by another branch after approval), validates `merge --trivial`'s checklist against the merged tree (catching an unticked box added on base since fork), retains `merge::started()` refusing foreign `STARTED` items, and refuses a stale foreign open-item edit when the target item is already terminal (`done`/`dropped`) on the current base.
- [x] `cargo fmt -- --check`, `cargo clippy --all-targets -- -D warnings`, and `cargo nextest run -p atelier-core -p atelier-cli` pass.

## Scope

In: `crates/atelier-core/src/{plan.rs,say.rs,repo.rs}`, `crates/atelier-cli/src/{plan.rs,merge.rs,output.rs}`, and unit/integration tests in `crates/atelier-core` and `crates/atelier-cli`.
Out: `list --needs-human` proposed-item filter semantics (`work.rs`/`views.rs`); `drop`, `close`, finding settlement, PR cleanup, and drop-recovery warnings (`atelier-djql`); `Done when` → `Ready for review` rename (`atelier-hv2c`, `atelier-eegm`); docs/evals/skills updates (`atelier-eegm`, `atelier-pm0z`).

## Report

`atelier set` updates the target's checkout copy. A foreign started item keeps its open status here, and the command names the holder and explains when its edits become visible. The direct CLI offers a separate publish command only for a target already on the base.

`atelier merge` now checks the merged record against the branch's approving review, checks the merged checklist for trivial merges, and refuses a stale edit of an item that has finished on the base.

Formatting and workspace Clippy passed. All 592 enabled core and CLI tests passed. The suite leaves its host timing benchmark ignored by default. Regression tests cover dirty records in all four started statuses, an owner update fetched from another clone, visibility of a proposed needs-human item, and both merge orders.
