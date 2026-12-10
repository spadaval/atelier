---
schema: atelier.mission
schema_version: 3
id: atelier-kdnh
title: Item updates on any merging branch and Done when to Ready for review rename
status: done
labels: []
lead: mcp:launch:30e678ba6f775c5ad7691360119e0d7681e016e7e821163d1c0bfdd7a4da4e99
planners:
- 4fa73c59-d37a-457c-a899-33ec49e284d7
created_at: 2026-12-10T21:23:25.737238402Z
---

## Why

The human directed this on 2026-12-10 in thread `4fa73c59-d37a-457c-a899-33ec49e284d7` to remove two recurring workflow friction points in Atelier:

- **Updating items mid-implementation was essentially impossible.** `atelier set` refused both item branches (`Belongs::Backlog`) and started items (`status != Status::Open`), while `drop` (open items, or started items off a backlog branch), `close` (open items), and finding settlement (`new --from`, `drop <finding>`) were also restricted off item branches. Even filing a bug or `needs-human` item on an item branch (`atelier-fuzq`) left the agent unable to label or set fields on it without opening a separate backlog branch.
- **`Done when` was frequently misinterpreted as "the task is complete."** Agents put review approval or merge steps into `## Done when`, creating a catch-22 because `atelier submit` requires every box to be ticked *before* review begins. Renaming the section to `Ready for review` states the actual gate accurately.

## Outcome

- Any item update (`set`, `drop`, `close` on an open item, `new`, `new --from`, finding `drop`, and direct body edits) can be authored on **any merging Atelier branch** (`backlog/<slug>`, a started item branch, or a non-dropped mission branch), while refusing base commits, detached checkouts, unrecognized custom branches that `atelier merge` cannot land, unmerging branches (done/dropped items, dropped plans), mission plan edits on item branches, and landing foreign started statuses.
- `atelier set` works on open items anywhere, on the current branch's own started item (in any started status), and on another started item's open base copy (with a clear owner/conflict/visibility warning, refusing `start --new` branch-only targets early), while merge-order race checks protect approved items' merged-tree requirements, guard `merge --trivial` against unticked boxes merged from base, and block stale foreign overwrites of terminal/started items.
- Dropping a started item or a proposed mission warns safely about non-plan items, modified existing items, and settled findings left behind on its branch, and merging any branch that drops a started item closes that item's pull request.
- `## Ready for review` is the canonical checklist section for new items, CLI output, help text, Desk UI, T3 extension UI, and repository docs, while `atelier-core` and `atelier-desk` permanently read legacy `## Done when` records and preserve `ItemPage.done_when` on the JSON wire for seamless extension compatibility.
- A clean rollout path into `atelier 0.12.0` (`atelier-zc46`) gates the host upgrade (`atelier-en75`) before migrating this repository's currently open items (`atelier-jz1b`) and switching the live symlinked `skills/agent-factory/` (`atelier-pm0z`), so neither the host's installed `atelier 0.10.0` binary nor agents across all seven repositories on this host are broken mid-rollout.

## Success criteria

- **set-on-any-branch (`atelier-ga71`):** Deterministic Rust integration tests prove `atelier set` succeeds on backlog, non-dropped mission, and started item branches for: (a) the branch's own started item across `building`, `in_review`, `changes_requested`, and `approved` (preserving dirty body edits and existing approvals), (b) another open item including one just filed on the branch (proving a branch-filed & `needs-human`-labelled item is visible in a second clone after push and fetch via `atelier list --needs-human --proposed` and plain `atelier list`, staying identified as proposed and ineligible to start), and (c) another started item's open base copy (printing the owner/visibility/conflict warning and never copying a `STARTED` status); refuses `start --new` branch-only foreign targets, terminal items, unrecognized non-Atelier branches (directing callers to `atelier start --backlog`), dropped mission branches, base checkouts, detached HEADs, and item-branch moves into/out of proposed missions; prints `atelier publish set ...` only when the target exists on base; and `merge` refuses an approved item whose merged-tree requirements changed on base since approval, refuses `merge --trivial` when base adds an unticked box in the merged tree, and refuses a stale foreign edit to an item already terminal on base.
- **checklist-core-reader (`atelier-hv2c`):** Deterministic Rust tests in `atelier-core` and `atelier-desk` prove one fence-aware checklist resolver parses both `## Ready for review` and legacy `## Done when`; `validate_item` accepts either heading alone and refuses neither (naming `## Ready for review`), both together, or duplicate checklist headings; an unticked box under either heading blocks `submit`, `merge`, and `merge --trivial`, while a changed, fully ticked checklist section invalidates a prior approval at `merge` and still permits `submit` for a fresh review (and a pure heading rename with identical normalized content keeps approval); and `atelier-desk`'s `ItemPage` serializes both headings identically into `done_when`.
- **remaining-branch-ops (`atelier-djql`):** Deterministic Rust integration tests prove `drop` (open items, started items, `carry_drop`, deferred findings), `close` (open items), and `new --from` work on any merging branch, print `atelier publish ...` only for one-shot commands supported on a base-existing target, and refuse dropped mission branches with recovery guidance (`atelier-5q9j` criterion 1); dropping a proposed mission names each non-plan item, modified existing item, and settled finding left behind on its branch with safe recovery guidance (`atelier-5q9j` criterion 2); `merge` refuses a stale foreign `close` on an item that has since started or finished on base; `cleanup::dropped_here` closes a dropped started item's PR when dropped via an item or mission branch; and `plan::added_there` warns about modified existing items and settled findings on a dropped item branch with safe non-clobbering recovery commands.
- **ready-for-review-delivery (`atelier-eegm`):** `atelier new` / `start --new` / `new --from` write `## Ready for review`; `review` briefs render the canonical heading; CLI output, help, Desk UI, T3 extension UI, `AGENTS.md`, `docs/product.md`, and `docs/design.md` use `Ready for review`; `skills/agent-factory/` is left untouched until `atelier-pm0z` (after `0.12.0` is installed on the host); historical replay evals keep passing as legacy-read regression coverage alongside new deterministic eval coverage; and `cargo fmt -- --check`, `cargo clippy --all-targets -- -D warnings`, `cargo nextest run --workspace`, `target/debug/atelier check`, `evals/agent-factory/test.sh target/debug/atelier`, `desk` (`pnpm typecheck && pnpm test && pnpm build && pnpm e2e`), and `t3-extension` (`pnpm typecheck && pnpm build && node t3-extension/run-tests.mjs`) all pass.
- **release-prep (`atelier-zc46`):** `Cargo.toml` and `Cargo.lock` declare `0.12.0` (`atelier-core` and `atelier-cli`), `CHANGELOG.md` carries the `[0.12.0]` entry warning that `0.12.0` writes `## Ready for review` which older binaries (`0.10.0`/`0.11.0`) refuse and listing the exact upgrade order (including `atelier-pv58`, `atelier-en75`, `atelier-jz1b`, and `atelier-pm0z`), and before closing `atelier-kdnh`, the lead closes `atelier-5q9j` (once both criteria are proven by `atelier-ga71` and `atelier-djql`) while leaving `atelier-fuzq` open (or narrowed) for plain `list --needs-human` proposed-item visibility.
- **Explicitly not yet run or proven at mission close:** Installing `atelier 0.12.0`, rebuilding Desk, updating external CI pins (`atelier-pv58`), and releasing the updated T3 extension bundle on home/work hosts (human-gated in `atelier-en75`, blocked on `atelier-zc46`); migrating this repository's currently open items from `## Done when` to `## Ready for review` (`atelier-jz1b`, blocked on `atelier-en75`); and switching the live symlinked `skills/agent-factory/` wording (`atelier-pm0z`, blocked on `atelier-en75`).

## Scope

Items, in dependency order (see `decisions.md` and `architecture.md`):

1. **Walking Skeleton — `atelier-ga71` (high):** Unify merging-branch placement (`Belongs::ItemUpdate`, refusing unrecognized custom branches and dropped mission branches), allow `atelier set` on any merging branch for open items, own started items, and other started items' open base copies, and add the merged-tree requirement (approved and trivial) and stale-foreign-edit merge guards.
2. **Enabler (parallel with `atelier-ga71`) — `atelier-hv2c` (high):** Add the unified `## Ready for review` / legacy `## Done when` checklist resolver, strict single-heading validation, semantic `actions::requirements` diffing (preserving `submit` eligibility for changed-but-ticked checklists), and Desk `ItemPage.done_when` parity tests (keeping the writer on `## Done when` until `atelier-eegm`).
3. **Delivery — `atelier-djql` (high, blocked by `atelier-ga71`):** Move `drop` (items and findings), `close` (open items), `carry_drop`, and `new --from` onto the merging-branch placement predicate, add the stale foreign `close` merge guard, widen PR cleanup (`cleanup::dropped_here`) to all merging branches, and extend drop-recovery warnings to both dropped started items and dropped proposed missions (covering newly filed non-plan items, modified existing items, and settled findings — completing both criteria of `atelier-5q9j`).
4. **Delivery — `atelier-eegm` (high, blocked by `atelier-hv2c`, `atelier-djql`):** Switch `ITEM_BODY` and all CLI output/briefs/publish checks, Desk UI, T3 extension UI, repository docs, and deterministic evals from `Done when` to `Ready for review`, keeping `ItemPage.done_when` on the JSON wire, historical replay fixtures intact, and `skills/agent-factory/` untouched until `atelier-pm0z`.
5. **Release Prep — `atelier-zc46` (high, blocked by `atelier-eegm`):** Bump workspace version to `0.12.0` (`Cargo.toml`, `Cargo.lock`) and write the `CHANGELOG.md` `[0.12.0]` entry with the incompatibility warning and host rollout order, without tagging or installing binaries.

Post-rollout follow-ups tracked outside the mission (so `atelier-kdnh` can close once `0.12.0` lands on `master`):
- **`atelier-en75` (`needs-human`, high, blocked by `atelier-zc46`):** Human installs `atelier 0.12.0` CLI, rebuilds Desk, updates CI pins (`atelier-pv58`), and releases the updated T3 extension bundle.
- **`atelier-jz1b` (medium, blocked by `atelier-en75`):** Migrate currently open (`open`/`ready`/`draft`, skipping any with an unmerged branch) items in this repository from `## Done when` to `## Ready for review` (heading line only).
- **`atelier-pm0z` (medium, blocked by `atelier-en75`):** Swap `Done when` → `Ready for review` in the live symlinked `skills/agent-factory/` once `0.12.0` is installed on the host, respecting `docs/product/agent-factory.md`.

**Out of scope:**
- Renaming `ItemPage.done_when` on the Desk JSON wire API.
- Changing `atelier list --needs-human` or `atelier status` proposed-item filtering (handled separately if desired; `atelier-fuzq` stays open rather than being silently closed).
- Allowing mission plan edits (`mission.md` plan sections, `design.md`) on item branches, or allowing a branch to land another item in a `STARTED` status.
- Auto-rewriting `## Done when` to `## Ready for review` on save, or migrating historical `done`/`dropped` items or frozen replay eval fixtures.
- Adding `atelier new --labels` sugar (may be filed separately later if wanted).
- Installing host binaries, pushing release tags, or editing external repositories under this mission.

## Authority

- **Human-only limits:** Do not rename `ItemPage.done_when` on the Desk JSON wire; do not run the open-item heading migration (`atelier-jz1b`) or switch the live symlinked `skills/agent-factory/` (`atelier-pm0z`) before `atelier-en75` confirms `0.12.0` is installed on the host; do not install host binaries, push release tags, or edit unrelated repositories; do not add unproved review-guidance passages to `skills/agent-factory/roles/reviewer.md` (`docs/product/agent-factory.md`).
- **Lead authority:** May refine later items' checklists as earlier items land (`roles/lead.md`), settle review disputes within `decisions.md` and `architecture.md`, close `atelier-5q9j` once both of its criteria are proven by `atelier-ga71` and `atelier-djql`, update `atelier-fuzq` to reflect what remains (if anything), and file follow-up items for discoveries outside scope. Any reversal of the human's decisions in `decisions.md` returns to the human.

## Plan responses

- 1-gr9p.1: fixed in 23954885a0e82a3e206f37927ae217bfa284c008
- 1-gr9p.2: fixed in 23954885a0e82a3e206f37927ae217bfa284c008
- 1-gr9p.3: fixed in 23954885a0e82a3e206f37927ae217bfa284c008
- 1-gr9p.4: fixed in 23954885a0e82a3e206f37927ae217bfa284c008
- 1-gr9p.5: fixed in 23954885a0e82a3e206f37927ae217bfa284c008
- 1-urnq.1: fixed in 23954885a0e82a3e206f37927ae217bfa284c008
- 1-urnq.2: fixed in 23954885a0e82a3e206f37927ae217bfa284c008
- 1-urnq.3: fixed in 23954885a0e82a3e206f37927ae217bfa284c008

## Result

All five mission items landed on `master` through independent review and CI, culminating at `3066eb0ba` (`atelier 0.12.0`):

- **`atelier-hv2c` (PR #356, 1 round, 0 findings):** Unified fence-aware checklist resolver in `atelier-core` recognizing `## Ready for review` and legacy `## Done when` permanently, strict single-heading validation, semantic `actions::requirements` diffing, and Desk `ItemPage.done_when` wire parity tests.
- **`atelier-ga71` (PR #357, 1 round, 0 findings):** Unified `Belongs::ItemUpdate` merging-branch placement predicate; `atelier set` enabled on backlog, started item, and non-dropped mission branches for open items, own started items across all started statuses, and other started items' open base copies (with holder/visibility/conflict warnings and early refusal of foreign `start --new` items); merged-tree requirement and trivial-merge checklist guards plus stale-foreign-edit refusal.
- **`atelier-djql` (PR #358, 3 rounds, 2 findings fixed):** Moved `drop` (items and findings), `close` (open items), `carry_drop`, and `new --from` onto `Belongs::ItemUpdate`; hardened stale foreign `close` guard (including local merge lock on `start` and re-fetch before landing); widened `cleanup::dropped_here` PR closure to all merging branches; and generalized drop-recovery warnings to both dropped started items and dropped proposed missions (covering newly added items, modified existing items, and settled findings safely).
- **`atelier-eegm` (PR #360, 1 round, 0 findings):** Switched `ITEM_BODY`, `review::brief()`, `actions::ChangedRequirements`, `plan::dropped_copy()`, `publish::unfinished_item()`, CLI output/help, Desk web UI, T3 extension UI, `AGENTS.md`, `docs/product.md`, and `docs/design.md` to `Ready for review` while keeping `ItemPage.done_when` unchanged on the JSON wire, keeping `skills/agent-factory/` untouched until `atelier-pm0z`, preserving historical replay evals, and adding deterministic eval coverage.
- **`atelier-zc46` (PR #361, 1 round, 0 findings):** Bumped `atelier-core` and `atelier-cli` to `0.12.0` (`atelier-desk` stays `0.0.0`) and documented the `0.10.0`/`0.11.0` incompatibility warning and rollout order in `CHANGELOG.md`, with no release tag pushed and no host binary installed.

### End-to-end verification at `HEAD` (`3066eb0ba`)

Verified by a fresh read-only thread against assembled `HEAD` (`3066eb0ba`):

- `cargo fmt -- --check`: passed (exit 0).
- `cargo clippy --all-targets -- -D warnings`: passed (exit 0).
- `cargo nextest run --workspace`: 691 passed across 48 binaries (1 host-timing benchmark skipped by default).
- `cargo build -p atelier-cli -p atelier-desk` & `target/debug/atelier --version`: `atelier 0.12.0`.
- `target/debug/atelier check`: passed (327 items, 22 missions, `config.toml`, and 6 component descriptors valid; 3 pre-existing empty-`Why` warnings).
- `evals/agent-factory/test.sh target/debug/atelier`: passed (605 Python tests passed, 4 control-case tests skipped, plus branch-update shell test).
- `desk`: `pnpm typecheck && pnpm test && pnpm build && pnpm e2e` passed (71 unit tests in 11 files; 70 desktop + 70 phone Playwright e2e tests).
- `t3-extension`: `pnpm typecheck && pnpm build && node t3-extension/run-tests.mjs` passed (all 7 suites against `atelier-desk` and Desk app built from `HEAD`).
- Scratch-repository cross-item check with `target/debug/atelier` (`0.12.0`): verified `## Ready for review` creation alongside legacy `## Done when` validation, `new` + `set --labels needs-human` and `set --priority low` on a started item's branch preserving `building`, and canonical `## Ready for review` rendering in review briefs for both formats without mutating legacy files.
- Authority & rollout invariants confirmed: `git diff 1fad69555..HEAD` is empty for both `skills/agent-factory/` and `desk/src/api/ItemPage.ts`; host `atelier --version` remains `0.10.0`; no `0.12.0` / `v0.12.0` tag exists; `atelier-5q9j` is closed (`done`, PR #359); `atelier-fuzq` remains open (narrowed to `new --labels` sugar and plain `list --needs-human` proposed visibility); `atelier-pv58` updated to require `>= 3066eb0ba` (`0.12.0`); and `atelier-en75` is unblocked.

### Review pace and residual observations

- **Review pace:** 7 rounds for 5 items (1.4 rounds/item); 2m median / 9m max per review round; 3m median / 12m max between verdicts; 1 new finding after round 1 (1 fix-now).
- **Explicitly deferred post-rollout items (outside mission):** `atelier-en75` (`needs-human`, unblocked — host `0.12.0` install, Desk rebuild, CI pins including `atelier-pv58`, T3 extension release), `atelier-jz1b` (blocked on `atelier-en75` — open-item heading migration), and `atelier-pm0z` (blocked on `atelier-en75` — live symlinked `skills/agent-factory/` terminology swap).
- **Minor non-blocking observations:** `crates/atelier-cli/src/main.rs:246` (`atelier merge --help`) still mentions PR closure for items dropped by "a backlog branch" (though runtime behavior works for backlog, item, and mission branches — verified directly against the test forge during end-to-end verification, where the committed suite directly asserts backlog and item branches).
