# Decisions — Mission `atelier-kdnh`

Human direction (2026-12-10, thread `4fa73c59-d37a-457c-a899-33ec49e284d7`):

1. Allow pretty much all item updates on any merging branch, because updating items mid-implementation was essentially impossible.
   - Human decision: allow `atelier set` on any merging branch for open items, for the current branch's own started item, and for another started item's base copy (when it exists on the base).
2. Rename `Done when` → `Ready for review` across the CLI, Desk, T3 extension, docs, skills, and evals, because `Done` was frequently misinterpreted as "the task is complete" and led agents to add review/merge steps into the checklist (creating a catch-22 at `submit`).
   - Human decision: write `## Ready for review` on new items, keep reading legacy `## Done when`, keep the Desk/extension JSON API compatible for older extension builds, and migrate `## Done when` → `## Ready for review` on currently open items in this repository.

Contributors consulted (2026-12-10, DACI Explore pass):
- **Product/UX & Rollout lens** (Claude Fable 5.2): audited `publish`, CLI messages, UI label collisions, git merge conflicts on front-matter fields, eval replay fixtures, and `0.10.0` rollout constraints.
- **Architecture & Invariants lens** (GPT-6.2 Astra): audited `misplaced()`, lookup precedence (`locate` / `locate_planned` / `find`), merge-order races, checklist parsing/validation, and item seam decomposition.

Round-1 plan review updates (2026-12-10, `1-gr9p` & `1-urnq`):
- Tightened `Belongs::ItemUpdate` to **refuse unrecognized custom branches** (which `atelier merge` cannot land), directing callers to `atelier start --backlog <slug>`.
- Kept `atelier-fuzq` open (plain `list --needs-human` hides proposed items by design in `work.rs:161` / `views.rs:205-215`; `atelier-ga71` verifies cross-clone visibility via `list --needs-human --proposed` and plain `list`).
- Added proposed-mission drop recovery warnings to `atelier-djql` so both checkboxes of `atelier-5q9j` are genuinely delivered before closing it.
- Clarified `atelier-hv2c` and `atelier-ga71` so changed-but-ticked checklists invalidate prior approval at `merge` while remaining submittable for fresh review, and `merge --trivial` checks the merged tree for unticked boxes.
- Made `atelier publish ...` hints conditional on one-shot support and target presence on base.
- Added `atelier-zc46` (`0.12.0` release prep) as an explicit mission item blocking `atelier-en75`, and moved the live symlinked `skills/agent-factory/` swap to post-install item `atelier-pm0z` (blocked on `atelier-en75`).

---

## Fork 1 — Branch, status, and merge rules for item updates

### Options & tradeoffs explored
- **Branch placement:**
  - *Option A:* Keep `Belongs::Backlog`, `Belongs::New`, and `Belongs::Settle` separate and patch `set` alone. Leaves `drop`, `close`, and finding settlement inconsistent, and leaves `atelier-5q9j` (dropped mission branch accepting `new`) unfixed.
  - *Option B (chosen):* Unify all item-writing commands (`new`, `new --from`, `set` on an item, `drop` on an item or finding, `carry_drop`, `close` on an open item) onto one merging-branch predicate (`Belongs::ItemUpdate`). Allow only the three Atelier merging branch kinds (`backlog/<slug>`, active started `<item-id>` branches, and non-dropped `<mission-id>` branches); refuse base checkout, detached HEAD (except `review`/`verdict`), unrecognized custom branches (which `atelier merge` cannot land — pointing to `atelier start --backlog <slug>`), done/dropped item branches, and dropped mission branches. Keep mission-level commands (`lead`, `set`/`drop`/`close` on a mission, plan `respond`) on `Belongs::Backlog`.
- **`set` on started items and other branches:**
  - *Own started item (`building`, `in_review`, `changes_requested`, `approved`):* Patch the checkout's working copy directly, preserving dirty body edits, status, implementers, reviews, and unspecified fields. Refuse when the effective base already holds a terminal status or the remote owner branch is ahead. Front matter is outside the approved sections, so approvals stay intact.
  - *Another open item (on base or newly filed on this branch):* Patch its local checkout working copy. Refuse if the effective base holds a terminal status or if the base item is missing from a stale checkout (direct caller to sync). Mention `atelier publish set ...` only when the target already exists on the base (not for branch-only items that `publish`'s fresh base checkout would not see).
  - *Another started item with an `open` base copy:* Patch the local checkout's `open` working copy (never copying the live branch's `STARTED` status, which `on_base()` would misread as `done` if landed). Print a warning naming who holds the target branch, noting `show`/`list` read the owner branch until it merges/syncs (and `needs-human` on a started item is not listed as waiting), and flagging that `--title`, `--mission`, and `--blocked-by` can conflict on merge while `--labels`, `--priority`, and `--caused-by` typically merge cleanly.
  - *Another `start --new` item (branch-only, no base copy):* Refuse early, naming its owner branch. Prevents copying a started record onto a foreign branch that `merge::started()` would reject late.
  - *Terminal items (`done`/`dropped`):* Keep refused (skippable via `ATELIER_SKIP`).
  - *Proposed mission membership (`set --mission`):* Moving an item into or out of a proposed mission from an item branch is refused (proposed items belong to the mission's plan branch); moving into or out of an agreed mission is allowed.
- **Merge-order races & drop recovery:**
  - *Race 1 (approved or trivial item edited on base before merge):* If branch `A` edits item `B`'s `Goal`, `Ready for review`, or `Scope` and lands on base after `B` was approved (or after a trivial branch forked), `merge` reading only `B`'s branch head would miss the new requirement or unticked box. **Decision:** Validate `B`'s approved requirements (and `merge --trivial`'s ticked checklist) against the **merged tree's** copy of `B/item.md` (not only `B`'s branch head), so changed base requirements send `B` back to `submit` after syncing and unticked merged boxes block `merge --trivial`.
  - *Race 2 (stale foreign update after target started/finished):* Keep `merge::started()` refusing any foreign item in a `STARTED` status, AND refuse at `merge` when a branch's foreign `close` targets an item that is no longer `open` (started or terminal) on the current base, or when a foreign open-item update targets an item that is already terminal (`done`/`dropped`) on the current base.
  - *PR cleanup & drop recovery:* Widen `cleanup::dropped_here()` to all merging branches so an item or mission branch dropping a started item closes its PR on merge. Extend drop-recovery warnings (`added_there()` and `drop_mission()` for proposed plans) to report newly filed non-plan items, modified existing items, and settled findings left behind on a dropped item branch or dropped proposed-mission branch, printing safe commit-based recovery guidance (diff / cherry-pick) for existing items instead of `git checkout <ref> -- <dir>`.
- **`atelier-fuzq` and `atelier-5q9j`:**
  - `atelier-5q9j` is fully satisfied by `atelier-ga71` (refusing writes on dropped mission branches) and `atelier-djql` (warning about non-plan items/edits left behind when dropping a proposed mission) and is closed by the lead once both land.
  - `atelier-fuzq` asks for plain `list --needs-human` to show proposed items on unmerged branches, whereas `list --needs-human` hides proposed items by design (`work.rs:161`, `views.rs:205-215`). `atelier-ga71` proves cross-clone visibility via `atelier list --needs-human --proposed` and plain `atelier list`, and leaves `atelier-fuzq` open (not silently closed) for the view-layer question if still wanted.

### Decision
Adopt **Option B** with all target rules, merge-order race checks, widened PR cleanup, and item+mission drop-recovery guidance above.

---

## Fork 2 — `Done when` → `Ready for review`: core resolver, approval diffing, UI, and wire contract

### Options & tradeoffs explored
- **Core parsing & validation:**
  - *Option A:* Keep separate `"Done when"` string lookups in `body.rs`, `validate.rs`, `actions.rs`, `review.rs`, `plan.rs`, and `publish.rs` and update each ad hoc. High risk of leaving a hole in `actions::requirements()` (where a legacy item would read `None == None` and silently bypass post-approval checklist edits!).
  - *Option B (chosen):* Introduce one fence-aware checklist resolver in `atelier-core` that recognizes level-2 `## Ready for review` and legacy `## Done when` permanently (required forever because `evals/agent-factory/harness/replay.py` rebuilds items from historic commits, and historical done items in every repo keep `## Done when`).
    - `validate_item()`: require `## Goal` and **exactly one** checklist heading (`## Ready for review` or `## Done when`). Refuse neither (asking for `## Ready for review`), refuse both in one file (naming `## Ready for review` to keep), and refuse duplicate checklist headings. Verified across all 7 repositories under `~/projects`: all 1,109 items have exactly 1 checklist heading.
    - Never auto-rewrite `## Done when` to `## Ready for review` on save (preserves historical bytes and existing eval graders like `done-when-conflict/grade.py`).
    - `actions::requirements()` & checklist gates: keep the two observable effects distinct:
      - An **unticked** checkbox under either heading blocks `submit`, `merge`, and `merge --trivial` (including one merged from base in the merged tree).
      - A **changed, fully ticked** checklist section (edited bullet or added prose under either heading) invalidates a prior approval at `merge` (sending `status`/`next` to `submit`) and **still permits `submit`** for a fresh review. A pure heading rename with identical normalized content keeps approval. `merge --trivial` has no reviewed commit to compare against and checks only that every box is ticked.
    - `review::brief`: render the checklist section under the canonical heading `## Ready for review` so brief prose and heading match even on legacy items without mutating disk files.
- **Label wording ("Ready" status collision):**
  - Because the Desk has a "ready to merge" tag and legacy records have `status: ready`, bare `"Ready for review 1/3"` next to a status badge can read like a status.
  - **Decision:** Use explicit checklist phrasing where needed: `Not ticked under Ready for review: <line>` in `say.rs`, `Ready for review: <ticked> of <total> ticked` (or `Ready for review: <ticked>/<total>`) in Desk and T3 extension UI, and replace `"completion checks"` in `t3-extension/src/references/HoverCard.tsx` with `"ready for review"`.
- **Desk API JSON wire contract (`ItemPage.done_when`):**
  - *Option A (chosen):* Keep `ItemPage.done_when: Vec<DoneWhen>` permanently as the JSON wire field in `crates/atelier-desk/src/api.rs` and `desk/src/api/ItemPage.ts`, renaming only user-facing UI labels and adding a test proving `## Ready for review` and `## Done when` serialize identically.
  - *Option B:* Dual-emit `ready_for_review` + `done_when` with a later removal trigger. Adds temporary compatibility machinery for an internal JSON key no user sees (`docs/product/agent-factory.md` §3 Simplicity argues against shims that add no capability).
  - *Option C:* Rename wire key outright. Breaks already-installed T3 extension builds (`page.done_when.filter(...)`) until rebuilt.
- **Skills & evals:**
  - `skills/agent-factory/` is symlinked live from `master` to `/home/supadava/.agents/skills/agent-factory` and `~/.claude/skills/agent-factory` across all seven repositories on this host. Switching it before the host upgrades from `0.10.0` to `0.12.0` would put `roles/reviewer.md` and `roles/lead.md` out of sync with the `0.10.0` CLI briefs and `## Done when` records for days.
  - **Decision:** Keep `skills/agent-factory/` untouched in `atelier-eegm` and perform the clean terminology swap (`Done when` → `Ready for review`, adding no unproved review-guidance passages to `roles/reviewer.md`) in post-install item `atelier-pm0z` (blocked on `atelier-en75`), so the live skill and installed binary switch terms together.
  - Leave historical replay fixtures in `evals/agent-factory/` intact as permanent legacy-read regression coverage; add deterministic coverage for `## Ready for review` and branch-agnostic item updates.

### Decision
Adopt **Option B** for the unified core checklist resolver, **Option A** for keeping `ItemPage.done_when` as the stable JSON wire field, and post-install sequencing (`atelier-pm0z`) for the live symlinked skill.

---

## Fork 3 — Rollout, release prep, and open-item migration under installed `atelier 0.10.0`

### Constraints verified
- Host `atelier --version` is `0.10.0`, whose `validate_item()` strictly requires `## Done when` in pre-commit and `merge`.
- Workspace `Cargo.toml` is already `0.11.0`; CI builds `target/debug/atelier` from HEAD.
- Local `master` currently holds 63 open-equivalent items (`21 open`, `5 ready`, `37 draft`), all with `## Done when`, none started; 61 have no mission and 2 sit in agreed missions (`atelier-osel`, `atelier-to83`), so migrating their heading triggers no plan review.
- `CHANGELOG.md` for `0.12.0` must warn that `0.12.0` writes `## Ready for review`, which older binaries (`0.10.0`/`0.11.0`) refuse — and note `atelier-pv58` (astromech's pinned CI revision must update before astromech files new items on `0.12.0`).

### Decision
Mirror `atelier-8sic` + `atelier-oz72`, with explicit blocker wiring so `atelier-en75` only becomes eligible once `0.12.0` actually exists on `master`:
1. Land the four implementation items (`atelier-ga71`, `atelier-hv2c`, `atelier-djql`, `atelier-eegm`) while keeping all mission planning records on `## Done when` so the host `0.10.0` binary validates every commit and merge cleanly.
2. Land `atelier-zc46` (`0.12.0` version bump in `Cargo.toml`/`Cargo.lock` + `CHANGELOG.md` rollout notes, blocked on `atelier-eegm`), then close `atelier-kdnh`.
3. Track host rollout, open-item migration, and live skill swap outside the mission via three follow-up items filed on this branch:
   - `atelier-en75` (`needs-human`, blocked by `atelier-zc46`): human installs `atelier 0.12.0` CLI, rebuilds Desk, updates CI pins (`atelier-pv58`), and releases the updated T3 extension bundle.
   - `atelier-jz1b` (blocked by `atelier-en75`): mechanically migrates all open (`open`/`ready`/`draft`, skipping any with an unmerged branch) `.atelier/items/*/item.md` files in this repository from `## Done when` → `## Ready for review` (heading line only, preserving all other bytes) and verifies `atelier check` passes with zero remaining open `## Done when` items.
   - `atelier-pm0z` (blocked by `atelier-en75`): swaps `Done when` → `Ready for review` in the live symlinked `skills/agent-factory/` (with no unproved review-guidance passages added to `roles/reviewer.md`).
