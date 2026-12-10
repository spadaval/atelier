# Architecture — Mission `atelier-kdnh`

This document records the codebase-verified contracts, seam ownership, and failure modes for mission `atelier-kdnh`. Living document; update on backlog branches if implementation reveals new facts.

---

## 1. Item Updates on Any Merging Branch (`atelier-ga71`, `atelier-djql`)

### Unified placement predicate (`crates/atelier-core/src/plan.rs`)
Current `Belongs` has five variants (`Backlog`, `New`, `Settle`, `Item(&str)`, `Review`), and `misplaced()` checks only `repo.current()?`, which returns `None` for both unrecognized custom branches (that `atelier merge` cannot land) and dropped proposed mission branches (`atelier-5q9j`).

Contract:
- Replace item-level placement checks with one merging-branch predicate (`Belongs::ItemUpdate`, covering `new`, `new --from`, `set` on an item, `drop` on an open/started item or finding, `carry_drop`, and `close` on an open item):
  - **Refuse** on base checkout (`repo.branch == Some(base)`).
  - **Refuse** on detached HEAD (`repo.branch.is_none()`).
  - **Refuse** on unrecognized/non-Atelier branches (where `repo.named()` is `None`, since `atelier merge` refuses them; direct caller to `atelier start --backlog <slug>`, skippable via `ATELIER_SKIP`).
  - **Refuse** on an item branch whose item is not in `STARTED` (i.e. `done` or `dropped`, which will not merge).
  - **Refuse** on a mission branch whose mission is `MissionStatus::Dropped` (the proposed plan will not merge; print recovery guidance matching `atelier-5q9j`).
  - **Allow** strictly on the three merging Atelier branch kinds: `backlog/<slug>`, active `STARTED` `<item-id>` branches, and non-dropped `<mission-id>` branches.
- Keep `Belongs::Backlog` for mission-level commands (`lead`, `set`/`drop`/`close` on a mission, plan `respond`), also refusing unrecognized branches and dropped mission branches where appropriate.
- Keep `Belongs::Item(&str)` for own-branch drop of a started item, and `Belongs::Review` for `review`/`verdict` in detached checkouts.

### Writable-copy selection in `atelier set` (`crates/atelier-cli/src/plan.rs`)
Keep read precedence (`locate` / `locate_planned` / `find`) strictly separate from write selection (`crates/atelier-core/src/repo.rs:257-297`):

| Case | Condition | Read/Write source | Behavior |
|---|---|---|---|
| **Own started item** | `repo.on_unmerged_branch_of(id)?` and checkout status ∈ `STARTED` | Checkout `item.md` (`store().item(id)`) | Refuse if effective base (`repo.locate(id)?.base`) is terminal (`done`/`dropped`) or if remote owner branch is ahead. Patch only requested front-matter fields, preserving dirty body edits, status, implementers, reviews, and other fields. |
| **Another open item** | Not own unmerged branch; checkout has `id` with `status == Open` (normalized or raw), and no unmerged owner branch exists | Checkout `item.md` | Refuse if effective base is terminal (`done`/`dropped`). If `id` exists on effective base (`locate`) as `Open` but is missing in checkout (stale branch), refuse and direct caller to merge base. Patch checkout copy; print guidance noting it lands with this branch's merge, and print `atelier publish set ...` **only** when `id` already exists on the base (not for branch-only items just filed here). |
| **Another started item on base** | Not own unmerged branch; target has an unmerged owner branch in `STARTED`; **both** effective base (`locate`) and checkout hold an `Open` record | Checkout `item.md` (`status: open`) | Patch the local `open` checkout copy only — NEVER copy the owner branch's `STARTED` status. Print warning naming: holder thread/branch, that `show`/`list` read the owner branch until it merges/syncs (and `needs-human` on a started item is not listed as waiting), and that `--title`, `--mission`, `--blocked-by` can conflict with the owner branch while `--labels`, `--priority`, `--caused-by` typically merge cleanly. |
| **Another `start --new` item (branch-only)** | Target has an unmerged owner branch in `STARTED`, and effective base has **no** record for `id` | None (refuse) | Refuse early, naming its owner branch `<branch>` and explaining that `id` exists only on that branch. Prevents copying a `STARTED` record onto a foreign branch that `merge::started()` would refuse late. |
| **Done or dropped item** | Effective base or own record is `Done` or `Dropped` | None (refuse) | Refuse as a rule (skippable via `ATELIER_SKIP`), same as today. |

Mission membership moves (`set --mission`):
- If moving an item into or out of a **proposed** mission (not agreed at the branch's fork from base) from an item branch, refuse clearly at write time and direct caller to the mission's branch (consistent with `merge::plans_changed` at `crates/atelier-cli/src/merge.rs:975-1024`).
- Moving an item into or out of an **agreed** mission on an item branch is allowed.

### Remaining item commands (`atelier-djql`)
- **`drop <item> --reason`:**
  - Open item: uses `Belongs::ItemUpdate`. Prints `atelier publish drop ...` only when the item exists on base.
  - Started item: on its own branch → `drop_started` (unchanged); on any other merging branch (`backlog/<slug>`, another started item branch, or non-dropped mission branch) → `drop_on_carrier` (generalization of `drop_on_backlog`, writing `dropped_copy()` to the checkout's base copy).
  - `carry_drop`: uses `Belongs::ItemUpdate`.
- **`close <item> '<result>'`:**
  - Open item with no branch: uses `Belongs::ItemUpdate`. Prints `atelier publish close ...` only when the item exists on base.
- **`new --from <finding>` and `drop <item>/<finding>`:**
  - Uses `Belongs::ItemUpdate` (unifies with `new` and `set`; any thread on a merging branch can settle a deferred finding of a done item; both the review settlement and the new item are validated and written together). Does not suggest one-shot `atelier publish` (which supports only `set`, `drop <item>`, `close <item>`, and `lead`).

### Merge-order invariants & guards (`crates/atelier-cli/src/merge.rs`, `cleanup.rs`, `plan.rs`)
1. **Existing guard retained:** `merge::started()` (`merge.rs:815, 892, 945`) continues refusing any branch that brings a *foreign* item to base in a `STARTED` status (because `repo::on_base()` interprets any `STARTED` status on base as `Status::Done`).
2. **Race 1 — Approved or trivial item vs. merged-tree checklist/requirements (`atelier-ga71`):**
   - Scenario A (approved): Item `B` is approved on branch `B`. Branch `A` edits `B`'s `Goal`, `Ready for review`, or `Scope` and merges to base. Branch `B` then runs `atelier merge` without syncing.
   - Scenario B (trivial): Item `B` is `building` with all boxes ticked on branch `B`. Branch `A` adds an unticked box to `B`'s checklist and merges to base. Branch `B` runs `atelier merge --trivial` without syncing.
   - Guard: Under the merge lock after constructing `merged_tree` (`merge.rs:149`), read `B`'s `ItemDir` from the **merged tree**:
     - For normal `merge`, run `atelier_core::actions::requirements(&merged_item, approval_review, reviewed_item.as_ref())`. If requirements changed or any box is unticked in the merged tree, refuse the merge and direct `B` to merge the base and re-`submit`!
     - For `merge --trivial`, verify every checklist box in `merged_item` is ticked; if base introduced an unticked box, refuse and direct `B` to merge the base and tick/satisfy it.
     - Both remain skippable rules via `ATELIER_SKIP`, matching normal requirement checks.
3. **Race 2 — Stale foreign updates vs. newer base state (`atelier-ga71` & `atelier-djql`):**
   - Scenario A (`atelier-ga71`): Branch `A` edits open item `B`; meanwhile `B` merges to base (`Done`) or is dropped (`Dropped`); then `A` runs `atelier merge`.
   - Scenario B (`atelier-djql`): Branch `A` closes open item `B` (`status: done`); meanwhile `B` is started on branch `B` (or already `Done`/`Dropped` on base); then `A` runs `atelier merge`.
   - Guard: At `merge` (for both item branches and records branches), for every foreign item path changed against `fork` (excluding `own` and excluding `drop` of a started item, which intentionally drops it):
     - If the current base holds the foreign item in a terminal status (`Done` or `Dropped`) and this branch modifies its `item.md` (other than settling a deferred finding in `reviews/`), refuse as a stale foreign edit (skippable via `ATELIER_SKIP`).
     - If this branch transitions a foreign item to `Done` (`close`) and an unmerged owner branch for that item now exists (`located.branch` active in `STARTED`), refuse so a stale `close` cannot silently override live work (skippable via `ATELIER_SKIP`).
4. **PR cleanup (`crates/atelier-cli/src/cleanup.rs:14-37`, `atelier-djql`):**
   - Remove the `Named::Backlog(_)`-only gate in `cleanup::dropped_here()`. Inspect any merging branch (excluding `own` on an item branch) for items transitioned to `Status::Dropped` against `base_tip`, and close their open PRs after the merge lands.
5. **Drop recovery warnings for started items AND proposed missions (`crates/atelier-cli/src/plan.rs:382-454`, `crates/atelier-core/src/plan.rs:136-161`, `output.rs:2026-2056`, `atelier-djql`):**
   - Generalize `added_there()` so it runs both when dropping a started item AND when dropping a proposed mission (for a proposed mission, excluding items whose `mission == Some(dropped_mission_id)` — i.e., warning about every unrelated/non-plan item filed, modified, or settled on the dropped plan's branch, fulfilling `atelier-5q9j`'s second criterion).
   - Detect three kinds of work left behind (committed or uncommitted, local or fetched):
     - **Newly added items** (`base_tip` lacks `other`): print `git checkout <ref> -- <dir>` (safe because base has no directory for it).
     - **Modified existing items** (`base_tip` holds `other` and `other/item.md` changed): never print `git checkout <ref> -- <dir>` (which would clobber newer base commits); print safe `git diff <base>..<ref> -- <path>` / `git cherry-pick` of the path-scoped record commit(s) touching that item.
     - **Settled review findings** (changes to `.atelier/items/<other>/reviews/*.md` where `other != id`, plus any linked new item from `new --from`): name both files with safe commit-based recovery guidance.

---

## 2. `Done when` → `Ready for review` (`atelier-hv2c`, `atelier-eegm`)

### Unified core checklist resolver (`crates/atelier-core/src/records/`)
Constants:
- `CHECKLIST_HEADING = "Ready for review"`
- `LEGACY_CHECKLIST_HEADING = "Done when"`

Contracts in `body.rs` & `store.rs`:
- `checklist_headings(body) -> Vec<(&str, &str)>`: scans unfenced level-2 sections (`sections(body, 2)`) returning all sections whose heading is `"Ready for review"` or `"Done when"`.
- `checklist_section(body) -> Option<(&str, &str)>`: returns the single checklist section (preferring `"Ready for review"` if present, else `"Done when"`).
- `done_when(body)` (or `checklist(body)` with `done_when` delegating/aliased so callers migrate cleanly across Items 2 and 4): parses `[ ]`/`[x]`/`[X]` checkboxes from `checklist_section(body)` using the existing wrapped-line, fence-aware parser.
- Never rewrite `## Done when` to `## Ready for review` on save (preserves historical records and eval graders).

Validation in `validate.rs::validate_item`:
- Require `## Goal` as today.
- Inspect `checklist_headings(&item.body)`:
  - `0` matches → Problem on `"Ready for review"`: `"the item has no \`## Ready for review\` section"`.
  - `> 1` matches:
    - If both `"Ready for review"` and `"Done when"` appear → Problem on `"Ready for review"`: `"the item has both \`## Ready for review\` and \`## Done when\` sections; keep only \`## Ready for review\`"`.
    - If one heading is repeated → Problem naming the duplicate heading.
  - `1` match (either heading) → valid!
  - *(Verified across all 7 repositories under `~/projects`: 0 of 1,109 items fail this check.)*

Approval requirement comparison in `actions.rs::requirements`:
- Replace literal `"Done when"` lookup in `REQUIREMENTS` with semantic slot comparison:
  1. `"Goal"` (`item.section("Goal")`)
  2. Checklist slot (`item.checklist_section().map(|(_, text)| text)`), reported in `Condition::ChangedRequirements` as `"Ready for review"`
  3. `"Scope"` (`item.section("Scope")`)
- Apply `normalize_markdown` to each side before comparing.
- Distinct observable outcomes:
  - **Unticked checkbox** (under either heading) blocks `submit`, `merge`, and `merge --trivial`.
  - **Changed, fully ticked checklist** (edited bullet or added prose under either heading) invalidates a prior approval at `merge` (`actions::next` returns `Some(Action::Submit)`) and **permits `submit`** for a fresh review.
  - **Pure heading rename** (`## Done when` → `## Ready for review`) with identical normalized body preserves approval.
  - **`merge --trivial`** has no reviewed commit to compare and checks only that every box is ticked (including in the merged tree).

### CLI, Desk, T3 Extension, Docs, Evals (`atelier-eegm`), and Live Skill (`atelier-pm0z`)
- **CLI (`crates/atelier-cli/`):**
  - `plan.rs::ITEM_BODY` → `"\n## Goal\n\n## Ready for review\n\n## Scope\n"`.
  - `review.rs::brief()` → reads checklist via `item.checklist_section()` and renders it under canonical heading `"Ready for review"` (so brief prose and heading always agree even on legacy items).
  - `plan.rs::dropped_copy()` → preserves the item's checklist section via `checklist_section()`.
  - `publish.rs::unfinished_item()` → checks `checklist_section()` (error message names `Ready for review`) and `Scope`.
  - `say.rs::Condition::Unticked(line)` → `format!("Not ticked under Ready for review: {line}")`.
  - `output.rs`, `view_output.rs`, `main.rs` help text → update all `"Done when"` wording to `"Ready for review"`. Verify `crates/atelier-cli/tests/status_size.rs` stays under its 2 KB lead-status budget.
- **Desk API & Web App (`crates/atelier-desk/`, `desk/`):**
  - Keep `ItemPage.done_when: Vec<DoneWhen>` unchanged on the JSON wire (`crates/atelier-desk/src/api.rs:423`, `desk/src/api/ItemPage.ts:17`).
  - `read.rs` reads from `record.done_when()` (backed by the unified resolver), so both `## Ready for review` and `## Done when` serialize identically.
  - Update user-facing labels in `desk/src/pages/Item.tsx`, `MissionControl.tsx`, `ThisThread.tsx`, and e2e specs (`desk/e2e/{pages,views}.spec.ts`) to `Ready for review` (using unambiguous tally formatting such as `Ready for review: 1 of 3 ticked` / `Ready for review: 1/3`).
- **T3 Extension (`t3-extension/`):**
  - Keep reading `page.done_when` on the wire (100% compatible with older and newer `atelier-desk` builds).
  - Update visible labels in `t3-extension/src/thread/ThisThread.tsx` (`Ready for review`), `t3-extension/src/references/HoverCard.tsx` (`ready for review` instead of `completion checks`), `fixture-desk.mjs`, and `test-thread.mjs`.
- **Docs & Evals (`atelier-eegm`):**
  - Update `AGENTS.md`, `docs/product.md`, `docs/design.md` (adding a Decisions row recording both changes).
  - Keep historical replay fixtures and legacy graders (`evals/agent-factory/scenarios/done-when-conflict/grade.py`, `harness/replay.py`) intact as permanent legacy-read regression coverage; add deterministic tests in `evals/agent-factory/` verifying `## Ready for review` and branch-agnostic item updates.
- **Live Symlinked Skill (`atelier-pm0z`, post-`atelier-en75`):**
  - Leave `skills/agent-factory/` untouched in `atelier-eegm` so agents on `0.10.0` across all seven repositories on this host keep matching terminology until `atelier-en75` installs `0.12.0`.
  - After `atelier-en75` closes, `atelier-pm0z` swaps `Done when` → `Ready for review` across `skills/agent-factory/` (`roles/{planner,implementer,reviewer,lead}.md`, `procedures/{backlog,garden}.md`), with no unproved review-guidance passages added to `roles/reviewer.md` (`docs/product/agent-factory.md:246-257`).

---

## 3. Seam Ownership & Hotspot Files

| Item | Primary files owned | Depends on |
|---|---|---|
| `atelier-ga71` (Walking Skeleton) | `crates/atelier-core/src/{plan.rs,say.rs,repo.rs}`, `crates/atelier-cli/src/{plan.rs (set),merge.rs,output.rs}`, `crates/atelier-cli/tests/{branches.rs,planning.rs,merge.rs,filing.rs}` | None |
| `atelier-hv2c` (Parallel Enabler) | `crates/atelier-core/src/{records/{body.rs,store.rs,validate.rs},actions.rs}`, `crates/atelier-desk/tests/desk.rs`, `crates/atelier-core/tests/{records.rs,actions.rs}` | None (disjoint files from `atelier-ga71`!) |
| `atelier-djql` (Delivery) | `crates/atelier-cli/src/{plan.rs (drop/close/settle/added_there),cleanup.rs,merge.rs (foreign close guard),output.rs}`, `crates/atelier-core/src/{plan.rs (drop_mission recovery),say.rs}`, `crates/atelier-cli/tests/{planning.rs,merge.rs,deferred.rs,branches.rs}` | `atelier-ga71` |
| `atelier-eegm` (Delivery) | `crates/atelier-cli/src/{plan.rs (ITEM_BODY/dropped_copy),review.rs,publish.rs,output.rs,view_output.rs,main.rs}`, `crates/atelier-core/src/say.rs`, `crates/atelier-cli/tests/*`, `desk/**`, `t3-extension/**`, `AGENTS.md`, `docs/**`, `evals/agent-factory/**` | `atelier-hv2c`, `atelier-djql` |
| `atelier-zc46` (Release Prep) | `Cargo.toml`, `Cargo.lock`, `CHANGELOG.md` (`0.12.0`) | `atelier-eegm` |
| `atelier-en75` (`needs-human`, outside mission) | Host CLI/Desk install, CI pins (`atelier-pv58`), T3 extension release | `atelier-zc46` |
| `atelier-jz1b` (outside mission) | Open `.atelier/items/*/item.md` heading migration | `atelier-en75` |
| `atelier-pm0z` (outside mission) | `skills/agent-factory/**` terminology swap | `atelier-en75` |

### Known Rabbit Holes
- **Do not run open-item migration (`atelier-jz1b`) or switch `skills/agent-factory/` (`atelier-pm0z`) before `0.12.0` is installed on the host (`atelier-en75`).** Installed `atelier 0.10.0` runs the pre-commit hook and `atelier merge` on this machine and will reject any record lacking `## Done when`, and `skills/agent-factory/` is symlinked live to all seven repositories on this host.
- **Do not touch `ItemPage.done_when` on the JSON wire** or run `ts-rs` regeneration that renames it; `t3-extension` ships independently and expects `page.done_when`.
- **Do not edit historical replay scenarios in `evals/agent-factory/`**; they reconstruct items from pinned historic git commits and double as our permanent `## Done when` backward-compatibility test suite.
- **Check `crates/atelier-cli/tests/dogfood_components.rs`** if any test-watched file path changes (none expected, as all changes stay inside existing component directories).
