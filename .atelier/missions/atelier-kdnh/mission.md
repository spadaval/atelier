---
schema: atelier.mission
schema_version: 3
id: atelier-kdnh
title: Item updates on any merging branch and Done when to Ready for review rename
status: open
labels: []
lead: null
planners:
- 4fa73c59-d37a-457c-a899-33ec49e284d7
created_at: 2026-12-10T21:23:25.737238402Z
---

## Why

The human directed this on 2026-12-10 in thread `4fa73c59-d37a-457c-a899-33ec49e284d7` to remove two recurring workflow friction points in Atelier:

- **Updating items mid-implementation was essentially impossible.** `atelier set` refused both item branches (`Belongs::Backlog`) and started items (`status != Status::Open`), while `drop` (open items, or started items off a backlog branch), `close` (open items), and finding settlement (`new --from`, `drop <finding>`) were also restricted off item branches. Even filing a bug or `needs-human` item on an item branch (`atelier-fuzq`) left the agent unable to label or set fields on it without opening a separate backlog branch.
- **`Done when` was frequently misinterpreted as "the task is complete."** Agents put review approval or merge steps into `## Done when`, creating a catch-22 because `atelier submit` requires every box to be ticked *before* review begins. Renaming the section to `Ready for review` states the actual gate accurately.

## Outcome

- Any item update (`set`, `drop`, `close` on an open item, `new`, `new --from`, finding `drop`, and direct body edits) can be authored on **any merging Atelier branch** (`backlog/<slug>`, a started item branch, or a non-dropped mission branch), while keeping base commits, detached checkouts, unmerging branches (done/dropped items, dropped plans), mission plan edits on item branches, and landing foreign started statuses refused.
- `atelier set` works on open items anywhere, on the current branch's own started item (in any started status), and on another started item's open base copy (with a clear owner/conflict/visibility warning, refusing `start --new` branch-only targets early), while merge-order race checks protect approved items' merged-tree requirements and block stale foreign overwrites of terminal/started items.
- Dropping a started item warns safely about modified existing items and settled findings left behind on its branch (not only newly filed items), and merging any branch that drops a started item closes that item's pull request.
- `## Ready for review` is the canonical checklist section for new items, CLI output, help text, Desk UI, T3 extension UI, docs, and `skills/agent-factory/`, while `atelier-core` and `atelier-desk` permanently read legacy `## Done when` records and preserve `ItemPage.done_when` on the JSON wire for seamless extension compatibility.
- A clean rollout path into `atelier 0.12.0` gates the host upgrade (`atelier-en75`) before migrating this repository's currently open items (`atelier-jz1b`) so the host's installed `atelier 0.10.0` binary is never broken mid-rollout.

## Success criteria

- **set-on-any-branch (`atelier-ga71`):** Deterministic Rust integration tests prove `atelier set` succeeds on backlog, non-dropped mission, and started item branches for: (a) the branch's own started item across `building`, `in_review`, `changes_requested`, and `approved` (preserving dirty body edits and existing approvals), (b) another open item including one just filed on the branch (and `list --needs-human` from another clone sees a branch-filed & labelled item), and (c) another started item's open base copy (printing the owner/visibility/conflict warning and never copying a `STARTED` status); refuses `start --new` branch-only foreign targets, terminal items, dropped mission branches (`atelier-5q9j` placement), base checkouts, detached HEADs, and item-branch moves into/out of proposed missions; and `merge` refuses both an approved item whose merged-tree requirements changed on base since approval and a stale foreign edit to an item already terminal on base.
- **checklist-core-reader (`atelier-hv2c`):** Deterministic Rust tests in `atelier-core` and `atelier-desk` prove one fence-aware checklist resolver parses both `## Ready for review` and legacy `## Done when`; `validate_item` accepts either heading alone and refuses neither (naming `## Ready for review`), both together, or duplicate checklist headings; `actions::requirements` compares canonical checklist content across `(reviewed, head)` so a pure heading rename keeps approval while any content/checkbox edit under either heading invalidates it; and `atelier-desk`'s `ItemPage` serializes both headings identically into `done_when`.
- **remaining-branch-ops (`atelier-djql`):** Deterministic Rust integration tests prove `drop` (open items, started items, `carry_drop`, deferred findings), `close` (open items), and `new --from` work on any merging branch and refuse dropped mission branches with recovery guidance (`atelier-5q9j`); `merge` refuses a stale foreign `close` on an item that has since started or finished on base; `cleanup::dropped_here` closes a dropped started item's PR when dropped via an item or mission branch; and `plan::added_there` warns about modified existing items and settled findings on a dropped item branch with safe non-clobbering recovery commands.
- **ready-for-review-delivery (`atelier-eegm`):** `atelier new` / `start --new` / `new --from` write `## Ready for review`; `review` briefs render the canonical heading; CLI output, help, Desk UI, T3 extension UI, `AGENTS.md`, `docs/product.md`, `docs/design.md`, and `skills/agent-factory/` (with legacy compatibility gloss and no unproved review-guidance passages in `roles/reviewer.md`) use `Ready for review`; historical replay evals keep passing as legacy-read regression coverage alongside new deterministic eval coverage; and `cargo fmt -- --check`, `cargo clippy --all-targets -- -D warnings`, `cargo nextest run --workspace`, `target/debug/atelier check`, `evals/agent-factory/test.sh target/debug/atelier`, `desk` (`pnpm typecheck && pnpm test && pnpm build && pnpm e2e`), and `t3-extension` (`pnpm typecheck && pnpm build && node t3-extension/run-tests.mjs`) all pass.
- **release-and-rollout:** Before closing `atelier-kdnh`, the lead closes superseded open items `atelier-fuzq` and `atelier-5q9j` (once proven by landed items) and merges a closing `0.12.0` version-bump + `CHANGELOG.md` item documenting the upgrade order (including the warning that `0.12.0` writes `## Ready for review` which `0.10.0`/`0.11.0` refuse, and calling out `atelier-pv58`).
- **Explicitly not yet run or proven at mission close:** Installing `atelier 0.12.0`, rebuilding Desk, updating external CI pins (`atelier-pv58`), and releasing the updated T3 extension bundle on home/work hosts (human-gated in `atelier-en75`), and migrating this repository's currently open items from `## Done when` to `## Ready for review` (`atelier-jz1b`, blocked on `atelier-en75` because the host's installed `atelier 0.10.0` rejects records without `## Done when`).

## Scope

Items, in dependency order (see `decisions.md` and `architecture.md`):

1. **Walking Skeleton — `atelier-ga71` (high):** Unify merging-branch placement (`Belongs::ItemUpdate`, rejecting dropped mission branches), allow `atelier set` on any merging branch for open items, own started items, and other started items' open base copies, and add the merged-tree requirement and stale-foreign-edit merge guards.
2. **Enabler (parallel with `atelier-ga71`) — `atelier-hv2c` (high):** Add the unified `## Ready for review` / legacy `## Done when` checklist resolver, strict single-heading validation, semantic `actions::requirements` diffing, and Desk `ItemPage.done_when` parity tests (keeping the writer on `## Done when` until `atelier-eegm`).
3. **Delivery — `atelier-djql` (high, blocked by `atelier-ga71`):** Move `drop` (items and findings), `close` (open items), `carry_drop`, and `new --from` onto the merging-branch placement predicate, add the stale foreign `close` merge guard, widen PR cleanup (`cleanup::dropped_here`) to all merging branches, and extend drop-recovery warnings (`added_there`) for modified items and settled findings.
4. **Delivery — `atelier-eegm` (high, blocked by `atelier-hv2c`, `atelier-djql`):** Switch `ITEM_BODY` and all CLI output/briefs/publish checks, Desk UI, T3 extension UI, docs, `skills/agent-factory/`, and deterministic evals from `Done when` to `Ready for review`, keeping `ItemPage.done_when` on the JSON wire and historical replay fixtures intact.

Before closing `atelier-kdnh`, the lead files and merges a closing `0.12.0` version-bump and `CHANGELOG.md` item (without tagging or installing binaries) and closes `atelier-fuzq` and `atelier-5q9j` with references to the landed items.

Post-rollout follow-ups tracked outside the mission (so `atelier-kdnh` can close once `0.12.0` lands on `master`):
- **`atelier-en75` (`needs-human`, high, blocked by `atelier-eegm`):** Human installs `atelier 0.12.0` CLI, rebuilds Desk, updates CI pins (`atelier-pv58`), and releases the updated T3 extension bundle.
- **`atelier-jz1b` (medium, blocked by `atelier-en75`):** Migrate currently open (`open`/`ready`/`draft`, skipping any with an unmerged branch) items in this repository from `## Done when` to `## Ready for review` (heading line only).

**Out of scope:**
- Renaming `ItemPage.done_when` on the Desk JSON wire API.
- Allowing mission plan edits (`mission.md` plan sections, `design.md`) on item branches, or allowing a branch to land another item in a `STARTED` status.
- Auto-rewriting `## Done when` to `## Ready for review` on save, or migrating historical `done`/`dropped` items or frozen replay eval fixtures.
- Adding `atelier new --labels` sugar (unnecessary once `atelier set --labels` works on any branch; may be filed separately later if wanted).
- Installing host binaries, pushing release tags, or editing external repositories under this mission.

## Authority

- **Human-only limits:** Do not rename `ItemPage.done_when` on the Desk JSON wire; do not run the open-item heading migration (`atelier-jz1b`) before `atelier-en75` confirms the upgraded binary is installed on the host; do not install host binaries, push release tags, or edit unrelated repositories; do not add unproved review-guidance passages to `skills/agent-factory/roles/reviewer.md` (`docs/product/agent-factory.md`).
- **Lead authority:** May refine later items' checklists as earlier items land (`roles/lead.md`), settle review disputes within `decisions.md` and `architecture.md`, close `atelier-fuzq` and `atelier-5q9j` once proven by landed items, file and merge the closing `0.12.0` release-prep item, and file follow-up items for discoveries outside scope. Any reversal of the human's decisions in `decisions.md` returns to the human.

## Result
