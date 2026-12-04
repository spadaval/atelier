# Mission `atelier-wrwr` Architecture

Living technical contract for mission `atelier-wrwr`. All paths and symbols below are verified against `master` at `45774b3a2`. Update on a backlog branch if implementation reveals a better seam.

## Walking Skeleton

**Item 1 (`atelier-7xbs`)** establishes the shared Markdown body whitespace normalization primitive in `atelier-core::records` and threads it through write boundaries (`render_*`, `submit`, `verdict`), preserving `Store::write_item` idempotence and legacy post-approval requirements comparison. Every later item builds on clean, normalized record writes.

## Module & Type Contracts

### 1. Whitespace Normalization (`atelier-7xbs`)

- **Core primitive (`crates/atelier-core/src/records/document.rs`, `store.rs`):**
  - Keep `document::split` and `document::join` lossless so existing tests and raw readers remain byte-preserving.
  - Add `normalize_markdown(text: &str) -> String`: trims trailing horizontal whitespace (`' '`, `'\t'`) on every line, strips trailing blank lines at EOF, and ensures non-empty output ends in a single `'\n'` (empty/whitespace-only stays empty).
  - Apply normalization in `render_item`, `render_mission`, and `render_review` (so all Atelier writes emit clean Markdown), while keeping `Store::write_item`'s semantic no-op guard (`read.as_ref() == Some(item)`) before rendering so untouched legacy files are never dirtied.
  - Expose a helper to normalize branch-changed `.atelier/**/*.md` files (excluding `config.toml`) in the checkout, invoked before committing/pushing in `commands::submit`, `review::verdict`, and later `publish::publish` (`atelier-gwq5`).
- **Requirements-guard compatibility (`crates/atelier-core/src/actions.rs`):**
  - `changed_requirements()` compares `Goal`, `Done when`, and `Scope` between the approving commit and `HEAD` after trimming trailing horizontal whitespace per line and trailing blank lines, so normalizing a legacy approved item's file during a post-approval edit never triggers a spurious `ChangedRequirements` refusal.

### 2. CI Reuse & Fast Record-Only Merges (`atelier-s2ho`)

- **Item-branch CI reuse (`crates/atelier-cli/src/merge.rs::counts`):**
  - Extend `counts(root, own, head, commit, known)` so an ancestor `commit` counts for `head` on an item branch when every path in `git::changed(root, commit, head)` is under `.atelier/items/` or `.atelier/missions/` (never `.atelier/config.toml`, never paths outside `.atelier/`).
  - Recheck under the merge lock (`merge()` already calls `ci()` again inside `_lock` against fresh `base_tip`) and keep `checked_merge()`'s `records_at(root, &commit)` mandatory on the merged tree.
- **Record-only merges (`crates/atelier-cli/src/merge.rs::before_lock`, `merge`):**
  - When `judged.records == true`, skip waiting on `forge.ci_workflow` (both before and under the lock). Local `records_at()` (`atelier check` on the merged tree) remains mandatory, and `forge_refused()` continues returning exit 3 (`Outcome::NotYet`) if GitHub branch protection returns `BLOCKED` / `BEHIND`.

### 3. Structured YAML Front Matter & Dual-Read (`atelier-isfl`, `atelier-s3s8`)

- **Config opt-in (`crates/atelier-core/src/model/config.rs`):**
  ```rust
  #[serde(default, skip_serializing_if = "is_false")]
  pub structured_front_matter: bool,
  ```
  `SchemaVersion` stays `3` on `Config`, `Item`, `Mission`, and `Review`. Because `Config` uses `#[serde(deny_unknown_fields)]` and `.atelier/config.toml` is treated as code by `scripts/ci-jobs.sh` and `merge.rs`, flipping `structured_front_matter = true` in any repo immediately tests that repo's CI binary pin.
- **Wire shapes (`crates/atelier-core/src/model/{item,mission,review}.rs`):**
  - `Item`:
    - `responses: Option<Vec<ResponseEntry>>` (omitted when `None`; explicit `[]` preserved as `Some(vec![])`; explicit `null` rejected with field diagnostic).
    - `dropped_reason: Option<String>` (omitted when `None`).
  - `Mission`:
    - `dropped_reason: Option<String>` (omitted when `None`).
    - `responses: Option<Vec<PlanResponseEntry>>` (omitted when `None`; supports `fixed { finding, commit }` and `declined { finding, reason }` for round-1 plan findings in `atelier-wurt`).
  - `Review`:
    - `findings: Option<Vec<FindingEntry>>` (omitted when `None`; explicit `[]` means zero findings).
    - `FindingEntry`:
      ```yaml
      - number: 1
        title: "Important: missing lock"
        recommendation: fix_now   # fix_now | defer | no_action
        was: 1-abcd.1             # optional FindingName
        now: kept                 # optional: fixed | withdrawn | kept
        decided: defer            # optional legacy Outcome (read-only)
        lowered_reason: "..."     # required when now == kept && recommendation != fix_now on new entries
        settlement:               # optional tagged enum
          kind: taken             # taken { item, by } | dropped { by, reason }
          item: atelier-xxxx
          by: <thread>
      ```
  - Tagged `ResponseEntry`:
    ```yaml
    - finding: 2-m2bn.1
      kind: fixed                 # fixed | rebutted | not_built | declined (plans)
      commit: 0123abc             # for kind: fixed
      # or fact: "..."            # for kind: rebutted
      # or reason: "..."          # for kind: not_built | declined
    ```
- **Partial readability boundary (`atelier-zc9b` invariant):**
  - Do **not** deserialize `responses` or `findings` strictly inside `Item`/`Mission`/`Review` such that one mistyped field makes `parse_item`/`parse_review` exit 2.
  - Deserialize raw `Option<Vec<serde_yaml::Value>>` (or a dedicated raw wrapper preserving original YAML values) on the struct, then decode in `ItemDir::responses()` / `ItemDir::malformed_responses()` and `ReviewFile::findings()` / `ReviewFile::malformed_findings()`, emitting path-qualified `Problem`s (`responses[1].kind`, `findings[0].recommendation`) so `status`, `show`, and Desk remain readable while `validate`, `verdict`, and `merge` refuse.
  - Keep `#[serde(deny_unknown_fields)]` on top-level records so typos in top-level keys still fail clearly.
- **Dual-read & conflict rules (`crates/atelier-core/src/records/{store,validate,body}.rs`):**
  - Absent YAML field (`None`) → read legacy Markdown (`body::responses`, `body::dropped`, `body::findings`).
  - Present YAML field (`Some(_)`) → YAML is authoritative for display; if legacy Markdown ALSO contains recognized metadata lines (e.g. `### Responses` entries, `Dropped:` line, or `Recommendation:`/`Taken:`/`Dropped by` lines whose values conflict with YAML), `validate` emits a clear `Problem` naming both sources (and `verdict`/`merge` refuse).
  - First structured write (`structured_front_matter = true`) migrates valid legacy entries of that field into YAML and strips recognized legacy metadata lines from the body while leaving all prose (and `## Finding <k>: <title>` headings + prose bodies) intact.
  - `body::written("Report"|"Result")`: moving `### Responses` or `Dropped:` out of the body must not falsely mark a substantive Report unwritten, nor treat an empty `### Responses` shell as a written Report.
- **Three Git-history readers to verify across format boundaries:**
  1. `Repo::unfixed()` (`crates/atelier-core/src/repo.rs`) & `conditional.rs`: conditions anchored at the committed conditional verdict commit; test old verdict + YAML response, YAML verdict + YAML response, and post-verdict head edits.
  2. `git::approved_at()` (`crates/atelier-core/src/git.rs:466`) & `pace::verdicts_written()` (`crates/atelier-core/src/pace.rs:146`): keep top-level canonical unquoted `verdict: approve|conditional|changes` serialization so `-G` regexes stay accurate; verify `pace.rs` later-finding counts read YAML `findings`.
  3. `log.rs`: verify blob-to-blob diffing across legacy→YAML format transitions emits no duplicate `Settle` or `Drop` events and preserves `draft`/`ready` history spelling.
- **CLI helpers (`atelier-s3s8`, `crates/atelier-cli/src/`):**
  - New `atelier respond <finding> [--fixed [<commit>]] [--rebutted <fact>] [--not-built <reason>] [--declined <reason>]`:
    - Works on an item branch (for item findings: `--fixed`, `--rebutted`, `--not-built`) and on a mission/backlog branch (for plan findings: `--fixed`, `--declined`).
    - `--fixed` defaults to current `HEAD` commit hash; idempotent (identical answer leaves file untouched); answering again replaces the previous answer for that finding without clobbering malformed entries for other findings.
    - Validates immediately: finding exists and is open, `--fixed` commit resolves on the branch (and for a conditional approval is strictly after the committed conditional verdict commit), text is single-line non-empty; prints single-quoted examples in CLI guidance.
    - Writes YAML `responses:` when `config.structured_front_matter` is `true`, else updates `### Responses` (item) — note: on a mission plan when `structured_front_matter` is `false`, `atelier respond` writes YAML `responses:` only when opted in, OR wait: **check this contract!** If `atelier-wrwr` makes plan finding responses required in `atelier-wurt` *before* `structured_front_matter = true` is flipped on `atelier`, how are plan responses stored when `structured_front_matter == false`?
      - **Important seam resolution:** When `structured_front_matter == false`, `atelier respond` on a **plan** writes a `### Responses` subsection under `## Result` (or `## Plan responses`) in `mission.md` (parsed by the same dual-read fallback as `item.md`'s `### Responses`, ignoring it in `result_written()`!), OR uses YAML `responses:` once `structured_front_matter = true`! That way `atelier-wurt` works end-to-end on `atelier` immediately EVEN BEFORE flipping `structured_front_matter = true` in `.atelier/config.toml`!
  - `atelier verdict` (`crates/atelier-cli/src/review.rs`): validates reviewer's Markdown draft; when `config.structured_front_matter == true`, compiles all findings into `review.findings = Some(...)` in YAML front matter and removes the recognized metadata lines (`Recommendation:`, `Was:`, `Now:`, `Response:`, HTML comment prompt) from the body while preserving `## Summary` and `## Finding <k>: <title>` prose.
  - `atelier drop`, `atelier new --from`, `atelier drop <finding>`, and `atelier-desk` mission stop route through shared config-gated writers in `atelier-core`.

### 4. Advisory Round-2+ Plan Reviews & Light Amendments (`atelier-wurt`)

- **Shared eligibility policy (`crates/atelier-core/src/plan.rs`):**
  - Replace `NotCounted::Stale` and `SPLITS` / `Approvals::stopped()` with a shared `PlanReviewState` / updated `Approvals`:
    - **New mission (`!on_base`):** Eligible when round 1 has **2 valid completed reviews** from distinct non-empty non-planner threads (`verdict: approve` or `changes`; reject `None`, `Conditional`, `Planner`, `SameReviewer`, `Unknown` or non-ancestor commit not containing the mission) **AND** every round-1 `fix now` finding has an answer (`fixed` or `declined`) in the mission's responses (missing answers are a skippable rule via `ATELIER_SKIP`). Round 2+ reviews never revoke round-1 eligibility or substitute for a missing round-1 review.
    - **Agreed mission amendment (`on_base`):** Eligible when the amendment has **1 valid completed review** of this amendment (excluding review files already present on `base_tip`) from a non-planner thread (no staleness or round-2 gate; skippable with `ATELIER_SKIP`).
    - **Deletion guard:** Removing `mission.md` is explicitly refused (never waived by amendment rules).
    - **Mixed backlog PR:** Evaluate each mission in `plans_changed()` independently so an agreed amendment never waives the 2-review gate for a newly added mission.
- **Round allocation fix (`crates/atelier-core/src/actions.rs::plan_round`, `commands.rs::next_round`, `plan.rs::plan_delta`):**
  - Round 1 of a new mission is not complete until 2 distinct non-planner reviews have verdicts. When only 1 round-1 verdict has landed, `plan_round()` keeps round = 1 and `status`/`submit` direct the missing second blind reviewer to the original round-1 submitted SHA.
  - Once round 1 completes (2 verdicts), `submit` opens optional advisory round 2+ (`plan_delta()` + carried findings including planner responses); never tell the round-2+ reviewer its round is advisory.
- **Surfaces (`status`, `merge`, `show`, `list --disputed`, Desk):**
  - `status` on plan branch: show unanswered round-1 `fix now` findings with their exact `atelier respond` command, show non-blocking `plan_diff` since round 1, print `Then: atelier merge` once eligible, and mention `atelier submit` as optional second look.
  - `merge`: print round-1 verdicts, count fixed, and each declined finding with its reason; embed the same summary in the merge commit body.
  - `show` & Desk: treat answered round-1 plan findings (and merged plans) as closed/discharged (not permanently red/open); expose `answered`/`declined`/eligibility in Desk `ProposedPlan` (`atelier-0c7j`).
  - `list --disputed` (`crates/atelier-core/src/disputed.rs`): keep split plan rounds + add declined plan findings.

### 5. One-Shot `atelier publish` & Safe Cleanup (`atelier-gwq5`)

- **Command surface (`crates/atelier-cli/src/main.rs`, new `publish.rs`, `prune.rs`):**
  - `atelier publish [COMMAND]`:
    - With a planning subcommand (`lead`, `set`, `drop`, `close`, `new --from`): works from any checkout (including `master`). Fetches base, creates a unique `backlog/publish-<slug>-<rand>` branch at `base_tip` in a private worktree `.git/atelier-publish-<id>` with durable ownership JSON/TOML metadata and an exclusive per-operation lock file (held across the unlocked wait), runs the planning mutation + validation + whitespace trim, commits exactly the reported `Done.paths`, calls the existing `merge::merge()` pipeline (PR, local `records_at`, forge merge, fast-forward clean base catch-up), then removes the private worktree and branch.
    - Bare `atelier publish` on an existing `backlog/` branch: validates/trims changed `.atelier/**/*.md`, commits staged or explicit record changes (refusing unrelated dirty files), and runs `merge::merge()`.
    - On exit 3 (`Outcome::NotYet`) or failure: preserves the pushed branch/PR and ownership metadata, prints exact resume command (`atelier publish --resume <branch>` or `git -C ... && atelier merge`) without duplicating items or opening a second PR.
    - Base-checkout refusals in `say.rs` / `output.rs` suggest the exact `atelier publish ...` command instead of `start --backlog`.
- **Safe cleanup (`crates/atelier-cli/src/cleanup.rs`, `merge.rs`, `prune.rs`, `commands.rs`):**
  - Replace `MergedCheckout::sweep()`'s clone-wide `git worktree prune` with targeted removal of stale `atelier-merge-*` directories under the merge lock.
  - **Automatic post-merge/post-publish sweep:**
    - Delete only local branches matching `config.named(branch)` (excluding `base_branch`, `t3/*`, non-Atelier branches) that are NOT checked out anywhere AND have **positive landing evidence**: either (a) the branch just merged, (b) an item/mission branch whose record on `base_tip` is `done` or `dropped` and tip is ancestor of `base_tip`, or (c) a `backlog/*` branch whose tip is strictly older than `base_tip` AND appears as a second parent of a merge commit on `base_tip`'s first-parent line (never a 0-commit freshly created `backlog/` branch at `base_tip`!).
    - Remove only Atelier-owned `.git/atelier-publish-*` worktrees whose operation lock is released, landing is confirmed, HEAD matches expected tip and is ancestor of `base_tip`, and working tree is strictly clean (`git status --porcelain --ignored=matching --untracked-files=all` empty, no unattached commits, not locked, not main/invoking checkout).
    - Print `git worktree remove <path>` for the caller's own detached checkout after `merge`.
  - **`atelier prune [--apply]`:**
    - Lists candidates by default (dry-run); `--apply` removes only safe candidates using non-forced `git worktree remove` / `git update-ref -d`.
    - Eligible detached worktrees: clean (including all untracked & ignored files), unlocked, not main/invoking checkout, not under `~/.t3/worktrees/` or `~/.cache/` or external paths, HEAD in `base_tip` history, zero unattached commits, and either Atelier-owned (`.git/atelier-publish-*`) or sibling `worktree_path` matching `<repo>-<atelier-branch>`. Reports explicitly why every kept detached worktree/branch was kept.
    - Scope `commands::piled_up()` in `status` to count only `prune`-eligible branches and worktrees.

## Shared Hotspot Files & Serialization

- `crates/atelier-cli/src/output.rs` and `crates/atelier-cli/src/main.rs` are touched by `atelier-s3s8`, `atelier-wurt`, and `atelier-gwq5`. Keep `atelier-gwq5`'s new modules (`publish.rs`, `prune.rs`) isolated so conflicts in `main.rs`/`output.rs` are purely additive.
- `crates/atelier-core/src/records/store.rs` and `body.rs` are touched sequentially (`atelier-7xbs` → `atelier-isfl` → `atelier-s3s8` → `atelier-wurt`).
- `crates/atelier-desk/src/read.rs` and `desk/src/api/` are owned by `atelier-0c7j` (after `atelier-s3s8` and `atelier-wurt` stabilize core types).

## Required End-to-End Verification Fixtures

1. **Missing second blind plan reviewer:** Round 1 has 1 completed verdict (`approve` or `changes`); verify `plan_round()` stays on round 1, directs reviewer #2 to the original round-1 SHA, and `merge` refuses naming 1 missing review.
2. **Legacy conditional verdict + YAML response:** Conditional verdict committed in legacy Markdown format, implementer answers via `atelier respond --fixed` in YAML (with `structured_front_matter = true`), `Repo::unfixed()` verifies commit strictly after verdict commit and merges cleanly.
3. **Format conversion across Git history (`log` & `pace`):** Legacy drop and deferred finding settlement followed by structured front-matter conversion commit; verify `log` emits exactly 1 original event with unchanged attribution/reason, 0 passed-over blobs, and `pace` / `approved_at` timestamps remain unchanged.
4. **Legacy approved item with trailing whitespace:** Approved item whose `Goal`/`Scope` has trailing spaces/blank lines receives a post-approval edit and auto-trim; verify `ChangedRequirements` does not falsely fire.
5. **Active 0-commit `backlog/` branch safety:** Newly created `backlog/<slug>` branch sitting at `base_tip` with 0 commits; verify post-merge sweep and `atelier prune --apply` never delete it, and never touch mock `~/.t3/worktrees/` or dirty/ignored-file worktrees.
6. **Interrupted `atelier publish` during concurrent merge:** Publish hits exit 3 (forge `BLOCKED` / pending) while another merge runs; verify branch/PR/ownership metadata survive, lock releases cleanly, and resume lands without duplicating items or opening a second PR.
