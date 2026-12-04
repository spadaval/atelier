# Mission `atelier-wrwr` Decisions (DACI)

**Problem & Evidence (2026-12-03):**
Following `atelier-m17y` (conditional approvals and removing item code staleness, closed at `45774b3a2`), empirical audit of `/home/supadava/projects/atelier` established four remaining workflow friction areas:

- **Plan reviews (`.atelier/missions/*/reviews/`):** Across 14 multi-round missions, 14/14 returned `changes` from at least one reviewer in round 1, triggering **38 later plan-review rounds (70 review files)** (`atelier-to83` and `atelier-osel` hit 7 rounds; `atelier-kw8u` stopped at two split rounds). Yet those 70 later reviews still surfaced **47 new fix-now findings** (0.7/review vs. 3.2/review in round 1), so voluntary round 2+ must remain cheap to request.
- **Malformed response lines & YAML tradeoffs:** Agents hand-formatting `### Responses` lines trip `Condition::MalformedResponse`. Auditing 820 existing finding titles showed `roles/reviewer.md` prefixes titles with `Critical:` / `Important:` / `Useful:` (203 hold `'`, 67 hold `` ` ``). During round-1 plan review (`1-87lm.2`), Sumeet agreed that moving machine state into YAML front matter would add a second parser without retiring `body.rs` (since historical records stay unconverted and reviewers still write Markdown) — if structured files are ever needed later, standalone YAML files are cleaner than cramming structured state into Markdown front matter. Shipping `atelier respond` eliminates malformed-response friction immediately with zero host rollout risk.
- **Whitespace & CI reuse (657 `.atelier/**/*.md` files):** 2 end in a blank line, 24 lack a final newline, 0 rely on two-space Markdown hard breaks. `atelier-5vql` dropped `git diff --check` from `atelier`'s own CI, but other host repos still enforce whitespace checks (`atelier-7xbs` open). `atelier-s2ho` remains open because item-branch CI reuse excludes newly filed items, and record-only `backlog/` merges wait ~40–90s on GitHub Actions CI even though `docs/product.md` requires only merged-tree `atelier check`.
- **Backlog ceremony & worktree/branch pile-up (live audit of `/home/supadava/projects/atelier`):** Routine record changes (`lead`, `drop`, `close`, `set`) require 7–8 manual commands. This clone holds **88 worktrees** (6 clean worktrees still attached to done/merged Atelier branches, 18 clean detached sibling/post-merge/review checkouts at merged commits, 52 T3-owned worktrees under `~/.t3/worktrees/`, 3 eval caches under `~/.cache/oiwy-*`, 4 dirty `/tmp/` checkouts, 3 unmerged `spike/*` checkouts, `atelier-wrwr`, and main) and **45 merged local branches** (33 `t3/*`, 11 `atelier-*`, 1 `backlog/*`).

**Direction from human (Sumeet, 2026-12-03):**
Tackle all four areas in mission `atelier-wrwr`, adopting open items `atelier-7xbs` and `atelier-s2ho`. Settled initial DACI forks on 2026-12-03 and updated Decisions 3, 4, and 5 after round-1 blind plan review (`1-j9ew.md`, `1-87lm.md`).

---

## Converged Engineering Decisions (DACI Explore & Plan Review R1, 2026-12-03)

1. **Plan-review round allocation & invariants:**
   - Fix round allocation so a single finished round-1 review never advances to round 2; direct the missing second blind reviewer to the original round-1 submitted SHA.
   - Apply identical independence checks (two distinct non-empty holders, reviewer history disjoint from `planners`, known ancestor commit containing the mission, rejecting `None` and `Conditional`) to both `approve` and `changes` verdicts.
   - An unfinished or completed advisory round 2+ never revokes round-1 eligibility or substitutes for a missing round-1 review; do not tell a round-2+ reviewer its round is advisory.
   - Guard against deleting `mission.md` explicitly, keep item branches refused from changing plans, and in a mixed backlog PR never let an agreed amendment waive the 2-review gate for a newly added mission.
   - Preserve `list --disputed` split-round reporting (observational) and add declined plan findings; remove plan staleness and two-split-rounds as merge/submit blockers.
2. **Plan-response Markdown contract (`## Plan responses`):**
   - Store planner answers to plan-review findings under a dedicated top-level `## Plan responses` section in `mission.md` (NEVER under `## Result`). Older 0.8.0/0.9.0 binaries ignore unknown `##` sections in `mission.md`, so `## Result` is never falsely treated as written on a proposed mission.
3. **Whitespace & requirements-guard safety:**
   - Keep front-matter splitting/joining lossless; normalize Markdown body whitespace at intentional write boundaries while preserving no-op writes for untouched files.
   - `verdict` trims only the review file it writes (never unrelated files in the reviewer's checkout).
   - Ensure incidental whitespace normalization never trips the post-approval `Goal`/`Done when`/`Scope` requirements comparison on legacy approved items.
4. **Ownership-based cleanup & resumable publish invariants:**
   - Never treat `git branch --merged` ancestry alone as proof a local branch is landed: a newly claimed, active `backlog/<slug>` branch starts at `base_tip` and immediately appears in `--merged` before its first commit. Require positive Atelier naming + landing evidence (merged commit or done/dropped base record) + not checked out anywhere; never delete `base_branch` or `t3/*`.
   - Give publish worktrees a private namespace under `.git/atelier-publish-*` (separate from `atelier-merge-*`) with durable ownership metadata and a per-operation lock.
   - Remove clone-wide `git worktree prune` from BOTH `MergedCheckout::sweep()` and `MergedCheckout::drop()`, using targeted registration cleanup so unrelated unavailable checkouts stay registered after an ordinary merge.
   - Keep `new`, `new --from`, and `close <mission>` on the `start --backlog` → author prose → bare `atelier publish` flow (never publishing items with empty `Done when` / `Scope`).

---

## Settled Product, Schema & Rollout Decisions (Human, 2026-12-03)

### Decision 1: Advisory Round-2+ Plan Reviews & Finding Closure (Fork 1A)
- **Decision:** Require **2 completed round-1 blind verdicts** from distinct non-planner threads (whether `approve` or `changes`) **and** a recorded planner answer to every round-1 `fix now` finding via `atelier respond <finding> --fixed [<commit>] | --declined '<reason>'` (skippable with `ATELIER_SKIP`). Round 2+ is strictly advisory.
- **Rationale:** Removes 38+ wasted blocking re-review rounds while closing round-1 findings cleanly in `show`/Desk and putting the fixed/declined audit summary in `merge` output and the merge commit.

### Decision 2: Post-Merge Plan Amendments (Fork 1B)
- **Decision:** Require **1 completed non-planner review** of the amendment **and** a recorded answer to any `fix now` finding that review raises (down from 2 reviewers, no staleness or round-2 gate, skippable with `ATELIER_SKIP="<ruling>"` when human-attended), with an explicit deletion guard on `mission.md`.
- **Rationale:** Halves amendment overhead while ensuring an unattended mission lead cannot rewrite `mission.md`/`design.md` unread or ignore a `Reject:` finding without reply.

### Decision 3: `atelier respond` Over Markdown — Drop YAML Front-Matter Migration (Fork 2 & 3, updated after R1)
- **Decision:** Shrink Area 2 to **`atelier respond`** writing canonical Markdown lines (`### Responses` under `## Report` on items; dedicated `## Plan responses` section in `mission.md` on missions). Drop structured YAML front-matter fields (`responses:`, `dropped_reason:`, `findings:`) and the `structured_front_matter` config flag from this mission.
- **Rationale:** `atelier respond` eliminates hand-formatted `MalformedResponse` errors directly, keeps full compatibility with all existing host binaries/Desk/CI pins (zero rollout risk for `astromech` or this host), and unblocks advisory plan reviews immediately. If machine-parsed Markdown ever proves limiting again, standalone YAML files (not mixed Markdown front matter) should be evaluated in a dedicated mission.

### Decision 4: Explicit `atelier publish`, Fast Record-Only Merges, and Safe `atelier prune` (Fork 5, updated after R1)
- **Decision:** Revise the 2026-11-13 `docs/design.md` decisions ("Three commands act on Git" and "Tried and removed: tool-made worktree & `prune`") with the new evidence:
  - Add **`atelier publish [<planning command>]`** as the explicit 4th Git-acting command: one-shot from any checkout (`atelier publish lead|set|drop|close <item>`) in a private single-command `.git/atelier-publish-*` worktree reusing `merge`, plus bare `atelier publish` on an existing backlog branch (for batches, hand-written `new`, `new --from`, or `close <mission>`). Never implicit on `master`; base-checkout refusals print the exact `atelier publish ...` command.
  - **Skip Atelier's `ci_workflow` wait on record-only merges** (matching `docs/product.md`), while still running local merged-tree `atelier check` and honoring GitHub branch-protection `BLOCKED` if a host repo requires a status check.
  - **Automatic cleanup (end of `merge`/`publish`):** Only remove `.git/atelier-publish-*` temp worktrees (proven ownership, released lock, confirmed landing, clean) and positively landed Atelier local branches not checked out anywhere (never active 0-commit `backlog/` branches, never `t3/*`, never user checkouts). Print `git worktree remove <path>` for the caller's detached checkout.
  - **Explicit `atelier prune` (dry-run list by default; `--apply` to remove):**
    - Category 1: clean worktrees (outside `~/.t3/worktrees/` and `~/.cache/`, not main/current, unlocked) still checked out on a `done`/`dropped` Atelier item/mission branch or positively merged `backlog/*` branch.
    - Category 2: clean detached worktrees (outside `~/.t3/worktrees/` and `~/.cache/`, not main/current, unlocked, `HEAD` merged into base, zero unattached commits), allowing only recognized disposable build/dependency output directories (`target/`, `node_modules/`, etc.) among git-ignored files while refusing any worktree holding modified tracked files, untracked non-ignored files, or unrecognized ignored local config files (such as `.env` or `.atelier/hook-config.local.json`).
    - Positively landed Atelier local branches not checked out anywhere (including branches freed by Category 1 removal).
    - Explicitly reports why each skipped worktree/branch was kept, and scopes `status`'s `Piled up` line to `prune`-eligible resources so it clears cleanly after `atelier prune --apply` (clearing 24/24 stale local worktrees + all landed Atelier branches on this clone while sparing T3 worktrees, caches, spikes, and dirty checkouts).

### Decision 5: Silent Whitespace Auto-Trim & Record-Only CI Reuse (Fork 4)
- **Decision:** Auto-trim trailing spaces/tabs per line and trailing blank lines (single final `\n`) on all Atelier writes and on branch-changed `.atelier/**/*.md` files in `submit` and `publish` (with `verdict` trimming only the review file it writes), with zero `pre-commit` whitespace refusals; keep untouched legacy files byte-identical. Adopt `atelier-7xbs` and `atelier-s2ho` into `atelier-wrwr`, widening item-branch CI reuse to ancestor runs when diffs since that run touch only `.atelier/items/` or `.atelier/missions/` (excluding `.atelier/config.toml`), rechecked against current base under the merge lock.
