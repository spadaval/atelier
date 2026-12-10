# Decisions — Mission `atelier-kdnh`

Human direction (2026-12-10, thread `4fa73c59-d37a-457c-a899-33ec49e284d7`):

1. Allow pretty much all item updates on any merging branch, because updating items mid-implementation was essentially impossible.
   - Human decision: allow `atelier set` on any merging branch for open items, for the current branch's own started item, and for another started item's base copy (when it exists on the base).
2. Rename `Done when` → `Ready for review` across the CLI, Desk, T3 extension, docs, skills, and evals, because `Done` was frequently misinterpreted as "the task is complete" and led agents to add review/merge steps into the checklist (creating a catch-22 at `submit`).
   - Human decision: write `## Ready for review` on new items, keep reading legacy `## Done when`, keep the Desk/extension JSON API compatible for older extension builds, and migrate `## Done when` → `## Ready for review` on currently open items in this repository.

Contributors consulted (2026-12-10, DACI Explore pass):
- **Product/UX & Rollout lens** (Claude Fable 5.2): audited `publish`, CLI messages, UI label collisions, git merge conflicts on front-matter fields, eval replay fixtures, and `0.10.0` rollout constraints.
- **Architecture & Invariants lens** (GPT-6.2 Astra): audited `misplaced()`, lookup precedence (`locate` / `locate_planned` / `find`), merge-order races, checklist parsing/validation, and item seam decomposition.

---

## Fork 1 — Branch, status, and merge rules for item updates

### Options & tradeoffs explored
- **Branch placement:**
  - *Option A:* Keep `Belongs::Backlog`, `Belongs::New`, and `Belongs::Settle` separate and patch `set` alone. Leaves `drop`, `close`, and finding settlement inconsistent, and leaves `atelier-5q9j` (dropped mission branch accepting `new`) unfixed.
  - *Option B (chosen):* Unify all item-writing commands (`new`, `new --from`, `set` on an item, `drop` on an item or finding, `carry_drop`, `close` on an open item) onto one merging-branch predicate (`Belongs::ItemUpdate`). Allow `backlog/<slug>`, active started item branches, and non-dropped mission branches; refuse base checkout, detached HEAD (except `review`/`verdict`), done/dropped item branches, and dropped mission branches. Keep mission-level commands (`lead`, `set`/`drop`/`close` on a mission, plan `respond`) on `Belongs::Backlog`.
- **`set` on started items and other branches:**
  - *Own started item (`building`, `in_review`, `changes_requested`, `approved`):* Patch the checkout's working copy directly, preserving dirty body edits, status, implementers, reviews, and unspecified fields. Refuse when the effective base already holds a terminal status or the remote owner branch is ahead. Front matter is outside the approved sections, so approvals stay intact.
  - *Another open item (on base or newly filed on this branch):* Patch its local checkout working copy. Refuse if the effective base holds a terminal status or if the base item is missing from a stale checkout (direct caller to sync). Mention `atelier publish set ...` when landing immediately is preferred.
  - *Another started item with an `open` base copy:* Patch the local checkout's `open` working copy (never copying the live branch's `STARTED` status, which `on_base()` would misread as `done` if landed). Print a warning naming who holds the target branch, noting `show`/`list` read the owner branch until it merges/syncs (and `needs-human` on a started item is not listed as waiting), and flagging that `--title`, `--mission`, and `--blocked-by` can conflict on merge while `--labels`, `--priority`, and `--caused-by` typically merge cleanly.
  - *Another `start --new` item (branch-only, no base copy):* Refuse early, naming its owner branch. Prevents copying a started record onto a foreign branch that `merge::started()` would reject late.
  - *Terminal items (`done`/`dropped`):* Keep refused (skippable via `ATELIER_SKIP`).
  - *Proposed mission membership (`set --mission`):* Moving an item into or out of a proposed mission from an item branch is refused (proposed items belong to the mission's plan branch); moving into or out of an agreed mission is allowed.
- **Merge-order races & drop recovery:**
  - *Race 1 (approved item edited on base before merge):* If branch `A` edits item `B`'s `Goal`, `Ready for review`, or `Scope` and lands on base after `B` was approved, `merge` reading only `B`'s branch head would miss the new requirement. **Decision:** Validate `B`'s approved requirements against the **merged tree's** copy of `B/item.md` (not only `B`'s branch head), so changed base requirements send `B` back to `submit` after syncing.
  - *Race 2 (stale foreign update after target started/finished):* Keep `merge::started()` refusing any foreign item in a `STARTED` status, AND refuse at `merge` when a branch's foreign `close` targets an item that is no longer `open` (started or terminal) on the current base, or when a foreign open-item update targets an item that is already terminal (`done`/`dropped`) on the current base.
  - *PR cleanup & drop recovery:* Widen `cleanup::dropped_here()` to all merging branches so an item or mission branch dropping a started item closes its PR on merge. Extend `plan::added_there()` to report modified existing items and settled findings alongside newly added items, printing safe commit-based recovery guidance (cherry-pick/diff) instead of `git checkout <ref> -- <dir>` (which would overwrite newer base edits on existing items).
- **`atelier-fuzq`:**
  - `atelier-fuzq` ("Label an item as it is filed...") was filed specifically because `set` was refused on an item's branch. Allowing `set` on any merging branch solves the problem directly (`atelier new` + `atelier set --labels ...`). We carry its verification test (`list --needs-human` from another clone) into `atelier-ga71`, and the lead closes `atelier-fuzq` (and `atelier-5q9j`) with the merged result; `new --labels` remains optional future sugar if ever wanted.

### Decision
Adopt **Option B** with all target rules, merge-order race checks, widened PR cleanup, and safe drop-recovery guidance above.

---

## Fork 2 — `Done when` → `Ready for review`: core resolver, approval diffing, UI, and wire contract

### Options & tradeoffs explored
- **Core parsing & validation:**
  - *Option A:* Keep separate `"Done when"` string lookups in `body.rs`, `validate.rs`, `actions.rs`, `review.rs`, `plan.rs`, and `publish.rs` and update each ad hoc. High risk of leaving a hole in `actions::requirements()` (where a legacy item would read `None == None` and silently bypass post-approval checklist edits!).
  - *Option B (chosen):* Introduce one fence-aware checklist resolver in `atelier-core` that recognizes level-2 `## Ready for review` and legacy `## Done when` permanently (required forever because `evals/agent-factory/harness/replay.py` rebuilds items from historic commits, and historical done items in every repo keep `## Done when`).
    - `validate_item()`: require `## Goal` and **exactly one** checklist heading (`## Ready for review` or `## Done when`). Refuse neither (asking for `## Ready for review`), refuse both in one file (naming `## Ready for review` to keep), and refuse duplicate checklist headings. Verified on local `master`: 0 existing items in `.atelier/items/` have != 1 checklist heading.
    - Never auto-rewrite `## Done when` to `## Ready for review` on save (preserves historical bytes and existing eval graders like `done-when-conflict/grade.py`).
    - `actions::requirements()`: compare canonical checklist section contents (normalized Markdown) across `(reviewed, head)` regardless of which of the two headings each commit used. A pure heading rename with identical content preserves approval; any bullet/prose edit or unticked checkbox under either heading is caught at `submit`, `merge`, and `merge --trivial`.
    - `review::brief`: render the checklist section under the canonical heading `## Ready for review` so brief prose and heading match even on legacy items without mutating disk files.
- **Label wording ("Ready" status collision):**
  - Because the Desk has a "ready to merge" tag and legacy records have `status: ready`, bare `"Ready for review 1/3"` next to a status badge can read like a status.
  - **Decision:** Use explicit checklist phrasing where needed: `Not ticked under Ready for review: <line>` in `say.rs`, `Ready for review: <ticked> of <total> ticked` (or `Ready for review: <ticked>/<total>`) in Desk and T3 extension UI, and replace `"completion checks"` in `t3-extension/src/references/HoverCard.tsx` with `"ready for review"`.
- **Desk API JSON wire contract (`ItemPage.done_when`):**
  - *Option A (chosen):* Keep `ItemPage.done_when: Vec<DoneWhen>` permanently as the JSON wire field in `crates/atelier-desk/src/api.rs` and `desk/src/api/ItemPage.ts`, renaming only user-facing UI labels and adding a test proving `## Ready for review` and `## Done when` serialize identically.
  - *Option B:* Dual-emit `ready_for_review` + `done_when` with a later removal trigger. Adds temporary compatibility machinery for an internal JSON key no user sees (`docs/product/agent-factory.md` §3 Simplicity argues against shims that add no capability).
  - *Option C:* Rename wire key outright. Breaks already-installed T3 extension builds (`page.done_when.filter(...)`) until rebuilt.
- **Skills & evals:**
  - `skills/agent-factory/` is symlinked live from `master` to `/home/supadava/.agents/skills/agent-factory`. Under `docs/product/agent-factory.md`, do not add unproved review-guidance passages to `roles/reviewer.md` — perform a clean terminology swap (`Done when` → `Ready for review`) and add a brief legacy-heading gloss in `roles/implementer.md` / `roles/planner.md` so agents running on `0.10.0` before host upgrade (or editing older items) keep working seamlessly.
  - Leave historical replay fixtures in `evals/agent-factory/` intact as permanent legacy-read regression coverage; add deterministic coverage for `## Ready for review` and branch-agnostic item updates.

### Decision
Adopt **Option B** for the unified core checklist resolver and **Option A** for keeping `ItemPage.done_when` as the stable JSON wire field.

---

## Fork 3 — Rollout & open-item migration under installed `atelier 0.10.0`

### Constraints verified
- Host `atelier --version` is `0.10.0`, whose `validate_item()` strictly requires `## Done when` in pre-commit and `merge`.
- Workspace `Cargo.toml` is already `0.11.0`; CI builds `target/debug/atelier` from HEAD.
- Local `master` currently holds 63 open-equivalent items (`21 open`, `5 ready`, `37 draft`), all with `## Done when`, none started; 61 have no mission and 2 sit in agreed missions (`atelier-osel`, `atelier-to83`), so migrating their heading triggers no plan review.
- `CHANGELOG.md` for `0.12.0` must warn that `0.12.0` writes `## Ready for review`, which older binaries (`0.10.0`/`0.11.0`) refuse — and note `atelier-pv58` (astromech's pinned CI revision must update before astromech files new items on `0.12.0`).

### Decision
Mirror `atelier-8sic` + `atelier-oz72`:
1. Land all four implementation items (`atelier-ga71`, `atelier-hv2c`, `atelier-djql`, `atelier-eegm`) while keeping all mission planning records on `## Done when` so the host `0.10.0` binary validates every commit and merge cleanly.
2. Lead lands a closing `0.12.0` version-bump + `CHANGELOG.md` item (documenting the upgrade order and warning about `## Ready for review` incompatibility with older binaries) before closing `atelier-kdnh`.
3. Track host rollout and repo migration outside the mission (so `atelier-kdnh` can close once `0.12.0` is on `master`) via two chained follow-up items filed on this branch:
   - `atelier-en75` (`needs-human`, blocked by `atelier-eegm`): human installs `atelier 0.12.0` CLI, rebuilds Desk, updates CI pins (`atelier-pv58`), and releases the updated T3 extension bundle.
   - `atelier-jz1b` (blocked by `atelier-en75`): mechanically migrates all open (`open`/`ready`/`draft`, skipping any with an unmerged branch) `.atelier/items/*/item.md` files in this repository from `## Done when` → `## Ready for review` (heading line only, preserving all other bytes) and verifies `atelier check` passes with zero remaining open `## Done when` items.
