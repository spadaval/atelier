# Mission `atelier-wrwr` Architecture

Living technical contract for mission `atelier-wrwr`. All paths and symbols below are verified against `master` at `45774b3a2`. Update on a backlog branch if implementation reveals a better seam.

## Walking Skeleton

**Item 1 (`atelier-7xbs`)** establishes the shared Markdown body whitespace normalization primitive in `atelier-core::records` and threads it through write boundaries (`render_*`, `submit`, `verdict`), preserving `Store::write_item` idempotence and legacy post-approval requirements comparison. Every later item builds on clean, normalized record writes.

## Module & Type Contracts

### 1. Whitespace Normalization (`atelier-7xbs`)

- **Core primitive (`crates/atelier-core/src/records/document.rs`, `store.rs`):**
  - Keep `document::split` and `document::join` lossless so existing tests and raw readers remain byte-preserving.
  - Add `normalize_markdown(text: &str) -> String`: trims trailing horizontal whitespace (`' '`, `'\t'`) on every line, strips trailing blank lines at EOF, and ensures non-empty output ends in a single `'\n'` (empty/whitespace-only stays empty).
  - Apply normalization in `render_item`, `render_mission`, and `render_review`, while keeping `Store::write_item`'s semantic no-op guard (`read.as_ref() == Some(item)`) before rendering so untouched legacy files are never dirtied.
  - Expose a checkout helper to normalize branch-changed `.atelier/**/*.md` files (excluding `config.toml`), invoked before commit/push in `commands::submit` and later `publish::publish` (`atelier-gwq5`). `review::verdict` trims only the review file (and item file, on item verdicts) it writes — never touching unrelated files in the reviewer's checkout.
- **Requirements-guard compatibility (`crates/atelier-core/src/actions.rs`):**
  - `changed_requirements()` compares `Goal`, `Done when`, and `Scope` between the approving commit and `HEAD` after trimming trailing horizontal whitespace per line and trailing blank lines, so normalizing a legacy approved item during a post-approval edit never triggers a spurious `ChangedRequirements` refusal.

### 2. CI Reuse & Fast Record-Only Merges (`atelier-s2ho`)

- **Item-branch CI reuse (`crates/atelier-cli/src/merge.rs::counts`):**
  - Extend `counts(root, own, head, commit, known)` so an ancestor `commit` counts for `head` on an item branch when every path in `git::changed(root, commit, head)` is under `.atelier/items/` or `.atelier/missions/` (never `.atelier/config.toml`, never paths outside `.atelier/`).
  - Recheck under the merge lock (`merge()` already calls `ci()` again inside `_lock` against fresh `base_tip`) and keep `checked_merge()`'s `records_at(root, &commit)` mandatory on the merged tree.
- **Record-only merges (`crates/atelier-cli/src/merge.rs::before_lock`, `merge`):**
  - When `judged.records == true`, skip waiting on `forge.ci_workflow` (both before and under the lock). Local `records_at()` (`atelier check` on the merged tree) remains mandatory, and `forge_refused()` continues returning exit 3 (`Outcome::NotYet`) if GitHub branch protection returns `BLOCKED` / `BEHIND`.

### 3. `atelier respond` for Item & Plan Findings (`atelier-s3s8`)

- **Markdown storage contract (zero compatibility break with 0.8.0 / 0.9.0 / `astromech`):**
  - **Items (`item.md`):** Existing `### Responses` subsection under `## Report`, with canonical list lines:
    - `- <finding>: fixed in <commit>`
    - `- <finding>: rebutted: <fact>`
    - `- <finding>: not built: <reason>`
  - **Missions (`mission.md`):** Dedicated top-level `## Plan responses` section (NEVER under `## Result`, so older 0.8.0/0.9.0 binaries never treat `## Result` as written by `body::written("Result")` and never alter `log.rs`'s new-plan check; older binaries ignore unknown `##` sections in `mission.md` completely). Canonical list lines:
    - `- <finding>: fixed in <commit>`
    - `- <finding>: declined: <reason>`
  - Add `PlanResponse` enum (`Fixed { finding, commit }`, `Declined { finding, reason }`) in `crates/atelier-core/src/model/mission.rs`, plus `MissionDir::responses()` and `MissionDir::malformed_responses()` in `crates/atelier-core/src/records/{body,store,validate}.rs` (with the same `atelier-zc9b` partial-readability boundary as item responses).
  - Keep `## Plan responses` outside `PLAN_SECTIONS` (`plan.rs:438`) so recording a planner answer never alters the frozen plan contract sections.
- **CLI command (`crates/atelier-cli/src/{main,respond,output}.rs`):**
  - `atelier respond <finding> [--fixed [<commit>]] [--rebutted <fact>] [--not-built <reason>] [--declined <reason>]`:
    - On an item branch: accepts `--fixed [<commit>]`, `--rebutted <fact>`, `--not-built <reason>` (refuses `--declined`).
    - On a mission branch or a backlog branch that proposes/amends a mission: accepts `--fixed [<commit>]`, `--declined <reason>` (refuses `--rebutted`, `--not-built`). If a backlog branch touches multiple missions, infer the mission owning `<finding>` or accept `--mission <id>`.
    - `--fixed` defaults to current `HEAD` abbreviated/full commit hash.
    - Idempotent: writing an identical answer leaves the file untouched.
    - Replacement: answering an already-answered finding replaces that finding's valid line cleanly while preserving any malformed lines for other findings.
    - Immediate validation: finding exists and is open on the item/mission; `--fixed` commit resolves uniquely on the branch (and for a conditional approval condition, strictly descends from the committed conditional verdict commit); text is single-line non-empty; CLI guidance prints single-quoted examples (preventing shell backtick execution).
    - Commits nothing (follows the writing-command rule; `submit` commits `item.md` automatically, and the printed `Then:` line commits `mission.md` or `item.md` for conditional fixes).

### 4. Advisory Round-2+ Plan Reviews & Light Amendments (`atelier-wurt`)

- **Shared eligibility policy (`crates/atelier-core/src/plan.rs`):**
  - Remove `NotCounted::Stale` and `SPLITS` / `Approvals::stopped()`.
  - **New proposed mission (`!on_base`):** Eligible to merge once:
    1. Round 1 has **2 valid completed reviews** from distinct non-empty non-planner threads (`verdict: approve` or `changes`; reject `None`, `Conditional`, `Planner`, `SameReviewer`, `Unknown` or non-ancestor commit not containing the mission), **AND**
    2. Every round-1 `fix now` finding has a recorded answer (`fixed` or `declined`) in `mission.md`'s `## Plan responses` (unanswered findings are a skippable rule via `ATELIER_SKIP`).
    - Round 2+ reviews remain optional and advisory: an unfinished or completed round 2+ never revokes round-1 eligibility, never waives a required round-1 planner answer, and never substitutes for a missing round-1 review.
  - **Agreed mission amendment (`on_base`):** Eligible to merge once:
    1. This amendment has **1 valid completed non-planner review** (matching only review files added on this branch and absent from `base_tip`; skippable with `ATELIER_SKIP`), **AND**
    2. Every `fix now` finding raised by that amendment's review has a recorded answer in `## Plan responses` (skippable with `ATELIER_SKIP`).
  - **Deletion guard & isolation:** Removing `mission.md` is explicitly refused (never waived by amendment rules); item branches remain refused from changing plans; in a mixed backlog PR, each mission in `plans_changed()` is evaluated independently so an agreed amendment never waives the 2-review gate for a newly added mission.
- **Round allocation fix (`crates/atelier-core/src/actions.rs::plan_round`, `commands.rs::next_round`, `plan.rs::plan_delta`):**
  - For a new mission, round 1 stays open until 2 distinct non-planner reviews have verdicts. When only 1 round-1 verdict has landed, `plan_round()` keeps round = 1 and `status`/`submit` direct the missing second blind reviewer to the original round-1 submitted SHA.
  - Once round 1 completes (2 verdicts), `submit` opens optional advisory round 2+ using `plan_delta()` and carries open findings together with planner responses into the review template — never telling the reviewer its round is advisory.
- **Surfaces (`status`, `merge`, `show`, `list --disputed`):**
  - `status` on a plan branch: lists unanswered round-1/amendment `fix now` findings with their exact single-quoted `atelier respond` commands, shows non-blocking post-round-1 `plan_diff`, prints `Then: atelier merge` once eligible, and mentions `atelier submit` as an optional second look.
  - `merge`: prints round-1/amendment verdicts, count fixed, and each declined finding with its reason, and embeds the same summary in the merge commit body.
  - `show` (`crates/atelier-core/src/show.rs`): treats answered plan findings on merged/open missions as closed/discharged (showing `fixed in <commit>` or `declined: <reason>`) rather than open forever.
  - `list --disputed` (`crates/atelier-core/src/disputed.rs`): retains split plan rounds and adds declined plan findings.

### 5. One-Shot `atelier publish` & Safe Cleanup (`atelier-gwq5`)

- **Command surface (`crates/atelier-cli/src/main.rs`, new `publish.rs`, `prune.rs`):**
  - `atelier publish [COMMAND]`:
    - **One-shot subcommands** (`lead`, `set`, `drop`, `close <item> <result>`): work from any checkout (including `master`). Fetch base, allocate a unique `backlog/publish-<slug>-<rand>` branch at `base_tip` in a private worktree `.git/atelier-publish-<id>` with durable ownership metadata and an exclusive per-operation lock file (held across unlocked waits), execute the planning mutation + validation + whitespace trim, commit exactly the reported `Done.paths`, invoke the existing `merge::merge()` pipeline (PR, local merged-tree `atelier check`, forge merge, clean base fast-forward), and remove the private worktree + branch on success.
    - **Bare `atelier publish`** on an existing `backlog/` branch: normalizes changed `.atelier/**/*.md`, commits explicit/staged record changes (refusing unrelated dirty files), and runs `merge::merge()` + cleanup. This covers batches, hand-written `new`, `new --from` (whose `Done when`/`Scope` must be authored first), and `close <mission>` (whose `## Result` must be written first).
    - **Interruption / exit 3 recovery:** On exit 3 (`Outcome::NotYet`) or failure, preserves the pushed branch, PR, and ownership metadata, releases the lock, and prints the exact resume command (`atelier publish --resume <branch>`) so retrying lands the existing branch/PR without duplicating records or opening a second PR.
    - **Base-checkout refusals:** Update `say.rs` / `output.rs` so single-command operations refused on the base checkout print the exact `atelier publish ...` line instead of `start --backlog`.
- **Safe cleanup (`crates/atelier-cli/src/cleanup.rs`, `merge.rs`, `prune.rs`, `commands.rs`):**
  - Replace clone-wide `git worktree prune` in BOTH `MergedCheckout::sweep()` AND `MergedCheckout::drop()` (`merge.rs:1275-1295`) with targeted removal of the specific `atelier-merge-*` registration/directory (preserving unrelated unavailable worktree registrations).
  - **Automatic post-merge/post-publish sweep:**
    - Delete only local branches matching `config.named(branch)` (never `base_branch`, `t3/*`, or non-Atelier branches) that are NOT checked out anywhere AND have **positive landing evidence**: (a) the branch just merged, (b) an item/mission branch whose record on `base_tip` is `done` or `dropped` and tip is ancestor of `base_tip`, or (c) a `backlog/*` branch whose tip is an ancestor of `base_tip` AND appears as a second parent of a merge commit on `base_tip`'s first-parent line (never a 0-commit freshly created `backlog/` branch sitting at `base_tip`).
    - Remove only Atelier-owned `.git/atelier-publish-*` worktrees whose operation lock is released, landing is confirmed, HEAD matches expected tip and is ancestor of `base_tip`, and working tree is clean (no staged, unstaged, untracked, or ignored files, no unattached commits, unlocked, not main/invoking checkout).
    - Print `git worktree remove <path>` for the caller's own detached checkout after `merge`.
  - **`atelier prune [--apply]`:**
    - Lists candidates by default (dry-run); `--apply` removes only eligible worktrees and branches using non-forced `git worktree remove` and `git update-ref -d`.
    - **Eligible worktrees** (always excluding main checkout, invoking checkout, locked worktrees, `~/.t3/worktrees/`, `~/.cache/`, and any worktree with modified tracked files, untracked non-ignored files, unattached commits, or unrecognized git-ignored files):
      1. *Category 1 (branch-mapped):* clean worktrees checked out on an Atelier-convention branch whose item/mission is `done`/`dropped` on `base_tip` or whose `backlog/*` branch has positive landing evidence.
      2. *Category 2 (detached merged):* clean detached worktrees whose `HEAD` is in `base_tip`'s history.
      3. Abandoned `.git/atelier-publish-*` worktrees with released lock and confirmed landing.
      - **Ignored-file guard:** Inspect `git status --porcelain --ignored=matching --untracked-files=all`; allow only recognized disposable build/dependency output directories (`target/`, `node_modules/`, `dist/`, `.vite/`, `playwright-report/`, `test-results/`, `__pycache__/`, `.pytest_cache/`, including nested `*/node_modules/` or `*/dist/`), and refuse any worktree holding any other ignored file (such as `.env` or `.atelier/hook-config.local.json`), naming that ignored file in the dry-run skip reason.
    - **Eligible branches:** positively landed Atelier-convention local branches not checked out anywhere (including branches freed after removing Category 1 worktrees).
    - Explicitly prints why every skipped worktree/branch was kept.
    - Scope `commands::piled_up()` in `status` to count only `prune`-eligible worktrees and branches.

## Shared Hotspot Files & Serialization

- `crates/atelier-cli/src/output.rs` and `crates/atelier-cli/src/main.rs` are touched by `atelier-s3s8`, `atelier-wurt`, and `atelier-gwq5`. Keep `atelier-s3s8`'s `respond.rs` and `atelier-gwq5`'s `publish.rs`/`prune.rs` isolated in dedicated modules so edits in `main.rs`/`output.rs` are minimal and additive.
- `crates/atelier-core/src/records/body.rs` and `store.rs` are touched sequentially (`atelier-7xbs` → `atelier-s3s8` → `atelier-wurt`).
- `crates/atelier-desk/src/read.rs` and `desk/src/api/` are owned by `atelier-0c7j` (after `atelier-s3s8` and `atelier-wurt` land).

## Required End-to-End Verification Fixtures

1. **Missing second blind plan reviewer:** Round 1 has 1 completed verdict (`approve` or `changes`); verify round stays 1, directs reviewer #2 to the original round-1 SHA, and `merge` refuses naming 1 missing review.
2. **Legacy 0.9.0 compatibility of `## Plan responses`:** Mission with `## Plan responses` written by `atelier respond` is parsed with `body::written("Result") == false` (older binaries never see `Result` as written).
3. **Amendment reviewed with `changes`:** 1-reviewer amendment returns `changes` with a `fix now` finding; verify `merge` blocks until answered via `atelier respond` (or skipped), and `mission.md` deletion is refused.
4. **Legacy approved item with trailing whitespace:** Approved item whose `Goal`/`Scope` has trailing spaces/blank lines receives a post-approval edit and auto-trim; verify `ChangedRequirements` does not falsely fire.
5. **Clone-shaped `atelier prune` fixture:** Fixture containing Category 1 done-branch worktrees (with ignored `target/` files), Category 2 clean detached merged review worktrees (with ignored `target/` output), a detached merged worktree containing an ignored local config file (`.env`), an active 0-commit `backlog/` branch at `base_tip`, a `t3/*` branch, a simulated `~/.t3/worktrees/` checkout, a dirty detached checkout, an unmerged `spike/*` checkout, and an unrelated unavailable worktree registration; verify `atelier prune --apply` removes only Category 1, Category 2 (with disposable build output), and landed Atelier branches while retaining the `.env` worktree (with the ignored-file reason shown in dry-run) and all other excluded resources, and ordinary `merge` with a merge check preserves the unrelated unavailable registration.
6. **Interrupted `atelier publish` during concurrent merge:** Publish hits exit 3 (forge `BLOCKED` / pending) while another merge runs; verify branch/PR/ownership metadata survive, lock releases cleanly, and resume lands without duplicating records or opening a second PR.
