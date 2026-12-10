---
schema: atelier.item
schema_version: 3
id: atelier-djql
title: Allow drop, item close, and finding settlement on any merging branch with PR cleanup and drop recovery
status: in_review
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

- [x] `drop` (open items, started items via `dropped_copy()`, `carry_drop`, and deferred findings), `close` (open items), and `new --from` use the unified merging-branch placement predicate from `atelier-ga71`, refuse dropped mission branches with recovery guidance (`atelier-5q9j` criterion 1), and print `atelier publish drop|close ...` **only** for one-shot commands supported by `publish` on a target that exists on base (never for `new --from`, `drop <finding>`, or branch-only items). Mission-level `close`, `drop`, `set`, `lead`, and plan `respond` remain on `Belongs::Backlog`.
- [x] `atelier merge` refuses a stale foreign `close` (transitioning another item to `done`) if that item has since started on an unmerged owner branch or reached a terminal state on the current base (skippable via `ATELIER_SKIP`).
- [x] `crates/atelier-cli/src/cleanup.rs::dropped_here()` inspects any merging branch (excluding `own` on an item branch), not only `Named::Backlog`, so dropping a started item via an item or mission branch closes its open pull request when that branch merges.
- [x] Drop-recovery warnings (`added_there()` / `output::dropped_adds()` and `drop_mission()` for proposed plans) run both when dropping a started item AND when dropping a proposed mission (excluding the dropped mission's own plan items, fulfilling `atelier-5q9j` criterion 2): they detect newly added items, modified existing items, and settled review findings (committed or uncommitted, local or fetched), printing safe non-clobbering recovery guidance (path-scoped diff / commit cherry-pick) for existing items and settlements while keeping `git checkout <ref> -- <dir>` only for newly added items.
- [x] Integration tests cover every command on item, mission, and backlog branches, manual body edits, `publish` parity, PR close on item-branch drop, stale foreign `close` refusal, concurrent finding settlement conflicts, and drop-recovery output for both a dropped started item and a dropped proposed mission holding non-plan items/edits/settlements.
- [x] `cargo fmt -- --check`, `cargo clippy --all-targets -- -D warnings`, and `cargo nextest run -p atelier-core -p atelier-cli` pass.

## Scope

In: `crates/atelier-cli/src/{plan.rs,cleanup.rs,merge.rs,output.rs}`, `crates/atelier-core/src/{plan.rs,say.rs}`, and CLI integration tests.
Out: `Done when` → `Ready for review` writer/UI/docs/evals (`atelier-eegm`); release prep (`atelier-zc46`); host rollout, open-item migration, and live skill swap (`atelier-en75`, `atelier-jz1b`, `atelier-pm0z`).

## Report

`drop`, `close` and finding settlement now work on any branch that will merge: a backlog branch, a started item's branch, or a mission's branch that is not dropped. Before this, an implementer who found an item to drop or close mid-work had to open a separate backlog branch.

What changed:

- `drop` of an open item, `close` of an open item, `carry_drop`, `new --from` and `drop <finding>` use the merging-branch rule from atelier-ga71. A started item dropped off its own branch goes through `drop_on_carrier`, which replaces `drop_on_backlog`. Off a merging branch, the refusal still names the item's own checkout. Mission `drop`, `close`, `set` and `lead` stay on backlog branches. `Belongs::Settle` and `rule_drop_off_branch` are gone.
- `atelier publish drop|close ...` is suggested only for an item already on the base. It is never suggested for a finding, a mission or an item filed on the branch. The suggestion appears when the command is refused on the base, and as "To publish this change separately" when it writes a foreign item, the same rule ga71 gave `set`.
- `merge` refuses a branch that closes an item which has since started on an unmerged branch, or which is now done or dropped on the base. Both are skippable rules.
- A start can no longer slip in while a closing merge runs its checks (review finding 1-drqc.1). `start` takes the merge lock just around creating an existing item's branch, and refuses if this clone's base ended the item meanwhile. `merge` reads the closed items' owner branches again just before landing, fetching them from the forge first. If that fetch fails, merge goes on only when the forge says the branch does not exist. Otherwise it refuses, as a skippable rule (review finding 2-2isc.2). The lock covers starts and merges in one clone. Between clones, a small window remains: a claim pushed after the merge's last fetch, whose own check of the base runs before the forge finishes merging. The forge offers no atomic check that would close it.
- `cleanup::dropped_here` checks every branch except an item branch's own item. Merging an item or mission branch that drops a started item now closes that item's pull request.
- Dropping a started item or a proposed plan names three kinds of work its branch leaves behind: items the base lacks, edits to items the base holds, and settled findings. It covers committed and uncommitted work, local and fetched. An item the base lacks keeps `git checkout <ref> -- <dir>`. Any other change gets `git diff --full-index <fork> <ref> -- <dir> | git apply --3way`, which keeps what the base changed since. A plan's own items are left out. The proposed-plan note goes through the new `atelier_core::plan::drop_mission_noting`, so the Desk's `drop_mission` callers are unchanged.

Tests: the new `crates/atelier-cli/tests/carriers.rs` covers each command on item, backlog and mission branches. It also covers a hand edit merged with an item branch, the dropped-plan refusal for six commands, and the plan's recovery commands run against a base that changed meanwhile, then `atelier check`. Two regressions use the merge's hold seam: one starts the item through `atelier start` while the merge is held, and the other makes the owner branch directly, as a fetched claim from another clone. Both fail without the fix. A two-clone forge test in `cleanup.rs` pushes a claim during a held closing merge and covers a failed fetch, a successful fetch and no claim. The failed-fetch case lands the close without the fix. It also covers recovery output for a dropped started item from its own checkout and from elsewhere, the stale-close guard in both cases with its skip, and two branches settling one finding. That conflict surfaces at the second merge. `cleanup.rs` adds the pull-request close on an item-branch merge. `publish.rs` shows that the suggested `publish drop` and `publish close` land the same record the branch carries.

Existing tests that used the unnamed `scratch` branch as a stand-in for a backlog branch now record on a backlog branch. The `plan()` and `planned()` helpers do this for them. The cleanup test that said an edited base item is not named now expects it under the new section.

Checks: `cargo fmt -- --check` and `cargo clippy --all-targets -- -D warnings` pass. `cargo nextest run -p atelier-core -p atelier-cli -p atelier-desk` passed 691 tests, with 1 skipped by default. CI runs the evals only when `evals/` changes, so I ran `evals/agent-factory/test.sh target/debug/atelier` against this build, and every fixture and harness test passed.

For atelier-eegm, which documents branch-agnostic updates: these docs still describe the old placement. They are `docs/product.md` rows for `new --from` (line 303) and `drop` (line 319), and `docs/design.md` lines 481, 482 and 509 to 513.

### Responses

- 1-drqc.1: fixed in 0fc6ef040b901b0463788870f2831ed4ffbf2491
- 2-2isc.2: fixed in 22c6eda92dc420257978a1aa04062f1f1dfc13e5
