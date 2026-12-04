# Mission `atelier-wrwr` Decisions (DACI)

**Problem & Evidence (2026-12-03):**
Following `atelier-m17y` (conditional approvals and removing item code staleness, closed at `45774b3a2`), empirical audit of `/home/supadava/projects/atelier` established four remaining workflow friction areas:

- **Plan reviews (`.atelier/missions/*/reviews/`):** Across 14 multi-round missions, 14/14 returned `changes` from at least one reviewer in round 1, triggering **34 extra blocking plan-review rounds (68 reviewer runs)** (`atelier-to83` and `atelier-osel` hit 7 rounds; `atelier-kw8u` stopped at two split rounds). Yet 70 later-round reviews still surfaced **47 new fix-now findings** (0.7/review vs. 3.2/review in round 1), so voluntary round 2+ must remain cheap to request.
- **Markdown body parsing (`crates/atelier-core/src/records/body.rs`, 678 lines) & YAML syntax hazard:** Machine-read state (`### Responses` / `Condition::MalformedResponse`, positional `Dropped:` under `## Report`/`## Result`, finding `Recommendation:`/`Was:`/`Now:`/`Taken:`/`Dropped by`) is parsed out of Markdown bodies. Auditing 820 existing finding titles showed `roles/reviewer.md` prefixes titles with `Critical:` / `Important:` / `Useful:` (203 hold `'`, 67 hold `` ` ``); hand-written unquoted `title: Important: x` in YAML would be a syntax error (exit 2, no skip).
- **Whitespace & CI reuse (657 `.atelier/**/*.md` files):** 2 end in a blank line, 24 lack a final newline, 0 rely on two-space Markdown hard breaks. `atelier-5vql` dropped `git diff --check` from `atelier`'s own CI, but other host repos still enforce whitespace checks (`atelier-7xbs` open). `atelier-s2ho` remains open because `merge.rs::counts()` excludes newly filed items, and record-only `backlog/` merges wait ~40–90s on GitHub Actions `ci_workflow` even though `docs/product.md` requires only merged-tree `atelier check`.
- **Host rollout & pile-up:** `astromech`'s CI workflow still pins `24a00e836b7bd6cedbda3d6bd1b1ab2d60650896` (`atelier-pv58`, open since 2026-11-22). This clone currently holds **43 merged local branches** (31 `t3/*`, 11 `atelier-*`, 1 `backlog/*`) and **45 detached worktrees** (20 `~/.t3/worktrees/atelier/`, 16 `/home/supadava/projects/`, 4 `/tmp/`, 3 `~/.cache/oiwy-*`, 2 `atelier-wt/`).

**Direction from human (Sumeet, 2026-12-03):**
Tackle all four areas in one mission (`atelier-wrwr`), adopting open items `atelier-7xbs` and `atelier-s2ho`, and confirmed all 6 settled product/UX/rollout decisions below on 2026-12-03.

---

## Converged Engineering Decisions (DACI Explore, 2026-12-03)

Independently converged by cross-lab Contributors (`gpt-6.2-astra` on Architecture/Schema/Invariants; `claude-fable-5-2` on Product/UX/Workflow/Skill):

1. **Plan-review round allocation & invariants:**
   - Fix `plan_round()`, `next_round()`, and `plan_delta()` so a single finished round-1 review never advances to round 2; direct the missing second blind reviewer to the original round-1 submitted SHA.
   - Apply identical independence checks (two distinct non-empty holders, reviewer history disjoint from `planners`, known ancestor commit containing the mission, rejecting `None` and `Conditional`) to both `approve` and `changes` verdicts.
   - An unfinished or completed advisory round 2+ never revokes round-1 eligibility or substitutes for a missing round-1 review; do not tell a round-2+ reviewer its round is advisory.
   - Guard against deleting `mission.md` explicitly, keep item branches refused from changing plans, and in a mixed backlog PR never let an agreed amendment waive the 2-review gate for a newly added mission.
   - Preserve `list --disputed` split-round reporting (observational) and add declined plan findings; remove `NotCounted::Stale` and `SPLITS` / `Approvals::stopped()`.
2. **Presence-aware dual-read, partial readability, and Git-history preservation:**
   - Represent structured front-matter fields as `Option<Vec<...>>` / `Option<String>` so absent (`None`) falls back to legacy `body.rs` while explicit `Some(vec![])` means an empty structured list (reject explicit `null` for list fields).
   - On the first structured write to a record, migrate valid legacy entries of that field into YAML and remove recognized legacy metadata lines while preserving prose. On conflict between YAML and legacy body, display YAML and refuse action naming both sources.
   - Preserve `atelier-zc9b` partial readability: decode structured `responses`/`findings` entries through a boundary returning valid entries plus path-qualified diagnostics (`responses[1].kind`, `findings[0].recommendation`) so `status`, `show`, and Desk stay readable while `validate`, `verdict`, and `merge` refuse.
   - Preserve all three Git-history readers across old/new format boundaries: `Repo::unfixed()` (conditional verdict commit anchoring), `git::approved_at()` + `pace::verdicts_written()` (canonical unquoted top-level `verdict:` lines), and `log.rs` (zero duplicate `Settle`/`Drop` events across format transitions).
   - Keep `## Finding <k>: <title>` prose addressable by number in Markdown (for carry-forward briefs and Desk's `finding_text(number)`).
3. **Whitespace & requirements-guard safety:**
   - Keep `document::split` and `document::join` lossless; normalize Markdown body whitespace at intentional write boundaries while preserving `Store::write_item`'s semantic no-op guard for untouched files.
   - Ensure incidental whitespace normalization never trips the post-approval `Goal`/`Done when`/`Scope` requirements guard on legacy approved items.
4. **Ownership-based cleanup & resumable publish invariants:**
   - Never treat `git branch --merged` ancestry alone as proof a local branch is landed: a newly claimed, active `backlog/<slug>` branch starts at `base_tip` and immediately appears in `--merged` before its first commit. Require positive Atelier naming + landing evidence (merged commit or done/dropped base record) + not checked out anywhere; never delete `base_branch` or `t3/*`.
   - Give publish worktrees a private namespace under `.git/atelier-publish-*` (separate from `atelier-merge-*`) with durable ownership metadata and a per-operation lock; replace `MergedCheckout::sweep()`'s clone-wide `git worktree prune` with targeted removal.
   - For any worktree removal, require a strictly clean tree (**all staged, unstaged, untracked, and ignored files** — stricter than `cleanup::unsaved()`), no unattached commits, unlocked, not main/invoking checkout, and never under `~/.t3/worktrees/` or `~/.cache/`.

---

## Settled Product, Schema & Rollout Decisions (Human, 2026-12-03)

### Decision 1: Advisory Round-2+ Plan Reviews & Finding Closure (Fork 1A)
- **Decision:** Require **2 completed round-1 blind verdicts** from distinct non-planner threads (whether `approve` or `changes`) **and** a recorded planner answer to every round-1 `fix now` finding via `atelier respond <finding> --fixed [<commit>] | --declined '<reason>'` (skippable with `ATELIER_SKIP`). Round 2+ is strictly advisory.
- **Rationale:** Removes 34+ wasted blocking re-review rounds while ensuring round-1 findings close cleanly in `show`/Desk (instead of staying open forever) and giving Sumeet an explicit fixed/declined audit summary in `merge` output and the merge commit.

### Decision 2: Post-Merge Plan Amendments (Fork 1B)
- **Decision:** Require **1 completed non-planner review** (down from 2, no staleness or round-2 gate, skippable with `ATELIER_SKIP="<ruling>"` when human-attended), with an explicit deletion guard on `mission.md`.
- **Rationale:** Halves amendment overhead while preventing an unattended mission lead from rewriting its own `mission.md`/`design.md` contract completely unread.

### Decision 3: Tool-Written YAML Front Matter & Prose Boundary (Fork 2)
- **Decision:** Keep front matter **100% tool-written** and keep `## Done when` as native Markdown checkboxes (`- [ ]`/`- [x]`, documented exception):
  - Implementers & planners answer findings via **`atelier respond <finding> --fixed [<commit>] | --rebutted '<fact>' | --not-built '<reason>' | --declined '<reason>'`** (`--fixed` defaults to `HEAD`, validates immediately, idempotent, prints single-quoted examples).
  - Drops (`atelier drop`) and settlements (`atelier new --from`, `atelier drop <finding>`, Desk mission stop) write `dropped_reason` and `findings[i].settlement` in YAML automatically.
  - Reviewers keep writing one Markdown review file (`## Summary`, `## Finding <k>: <title>`, `Recommendation:`/`Was:`/`Now:`), avoiding YAML syntax errors on `Critical:`/`Important:` titles; **`atelier verdict`** validates and compiles findings into typed YAML `findings:` in front matter so all downstream readers and settlers use YAML only.
- **Rationale:** Eliminates fragile body parsing and `MalformedResponse` pain without introducing worse exit-2 YAML authoring errors for reviewers.

### Decision 4: Per-Repository Config-Gated Rollout (Fork 3)
- **Decision:** Keep `schema_version: 3` on records with optional presence-aware keys; add optional `structured_front_matter: bool` (default `false`) to `.atelier/config.toml`. The new binary dual-reads both legacy and structured formats everywhere immediately, and writes structured YAML only in repositories whose `config.toml` sets `structured_front_matter = true`.
- **Rationale:** Prevents breaking repositories with pinned older CI binaries (such as `astromech` in `atelier-pv58`) or an un-upgraded host Desk. Flipping `structured_front_matter = true` in a repo's `config.toml` is a reviewed code PR whose own CI fails if that repo's CI pin is too old. This mission does **not** flip `structured_front_matter = true` in `atelier`'s own `config.toml` until host readers (`atelier-desk`, `t3-extension`) are upgraded.

### Decision 5: Explicit `atelier publish`, Fast Record-Only Merges, and Safe `atelier prune` (Fork 5)
- **Decision:** Revise the 2026-11-13 `docs/design.md` decisions ("Three commands act on Git" and "Tried and removed: tool-made worktree & `prune`") with the new evidence:
  - Add **`atelier publish [<planning command>]`** as the explicit 4th Git-acting command: one-shot from any checkout (`atelier publish lead|set|drop|close <item>|new --from ...`) in a private single-command `.git/atelier-publish-*` worktree reusing `merge`, plus bare `atelier publish` on an existing backlog branch (for batches, hand-written `new`, or `close <mission>`). Never implicit on `master`; base-checkout refusals print the exact `atelier publish ...` command.
  - **Skip Atelier's `ci_workflow` wait on record-only merges** (matching `docs/product.md`), while still running local merged-tree `atelier check` and honoring GitHub branch-protection `BLOCKED` if a host repo requires a status check.
  - Auto-clean at end of `merge`/`publish` only proven Atelier-owned temp worktrees and positively landed Atelier local branches not checked out anywhere, and print `git worktree remove <path>` for the detached checkout left behind. Add **`atelier prune`** (dry-run list by default, `--apply` to remove safe clean detached Atelier worktrees & landed branches, reporting why kept entries were kept) and scope `status`'s `Piled up` line to prune-eligible resources.
- **Rationale:** Replaces 7–8 backlog commands and a ~60s CI wait with a ~3s single command while preserving protected `master`, resumability on failure/exit 3, and strict safety against deleting T3 Code worktrees or active backlog branches.

### Decision 6: Silent Whitespace Auto-Trim & Record-Only CI Reuse (Fork 4)
- **Decision:** Auto-trim trailing spaces/tabs per line and trailing blank lines (single final `\n`) on all Atelier writes and on branch-changed `.atelier/**/*.md` files in `submit`/`verdict`/`publish`, with zero `pre-commit` whitespace refusals; keep untouched legacy files byte-identical. Adopt `atelier-7xbs` and `atelier-s2ho` into `atelier-wrwr`, widening `merge.rs::counts()` on item branches to reuse an ancestor CI run when diffs since that run touch only `.atelier/items/` or `.atelier/missions/` (excluding `.atelier/config.toml`), rechecked against current base under the merge lock.
- **Rationale:** Agents never trip on trailing whitespace or wait 9 minutes for CI after filing a follow-up item on an item branch, while `merge` still validates the full merged tree with `atelier check`.
