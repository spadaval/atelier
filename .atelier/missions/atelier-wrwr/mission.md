---
schema: atelier.mission
schema_version: 3
id: atelier-wrwr
title: 'Reduce workflow friction: advisory plan re-reviews, structured front matter, auto-trim, and one-shot backlog publish'
status: open
labels: []
lead: null
planners:
- mcp:2f4dbf46-fddc-4eca-957f-550dbb976175
created_at: 2026-12-04T03:38:40.379721559Z
---

## Why

Sumeet directed this mission on 2026-12-03, immediately following `atelier-m17y` (closed at `45774b3a2`), to remove the four largest remaining sources of mechanical workflow friction in Atelier:

1. **Blocking round-2+ plan reviews:** Across 14 multi-round missions in `.atelier/missions/`, 14/14 returned `changes` in round 1, triggering **34 extra blocking plan-review rounds (68 reviewer runs)** even though the planner already works directly with the human in conversation.
2. **Fragile Markdown body parsing:** Machine-read state (`### Responses` / `Condition::MalformedResponse`, positional `Dropped:` lines, review finding `Recommendation:`/`Was:`/`Now:`/`Taken:`/`Dropped by`) lives in Markdown bodies, causing parse friction while hand-edited YAML would break on `Critical:`/`Important:` finding titles.
3. **Whitespace & record-only CI friction:** Open items `atelier-7xbs` (trailing blank lines failing host whitespace checks) and `atelier-s2ho` (newly filed items on an item branch invalidating passing CI, plus record-only `backlog/` merges waiting ~40–90s on GitHub Actions CI).
4. **7-command `backlog/` ceremony & branch/worktree pile-up:** Routine record changes (`lead`, `drop`, `close`, `set`, `new --from`) require 7–8 manual Git/Atelier commands, and this clone has accumulated 43 merged local branches and 45 detached worktrees with no safe cleanup command.

Sumeet settled all six product, schema, rollout, and safety forks on 2026-12-03 in `decisions.md`.

## Outcome

- **Advisory round-2+ plan reviews:** Round 1 blind cross-lab plan reviews remain required (2 distinct non-planner completed verdicts + every round-1 `fix now` finding answered via `atelier respond` as fixed or declined, skippable with `ATELIER_SKIP`). `NotCounted::Stale` and the `two-split-rounds` stop rule are removed; round 2+ is strictly advisory. Post-merge amendments to `mission.md`/`design.md` require 1 completed non-planner review (skippable when human-attended), with an explicit `mission.md` deletion guard.
- **Tool-written structured YAML front matter:** Machine-read state (`responses`, `dropped_reason`, `findings` metadata & settlements) moves into typed YAML front matter written exclusively by Atelier commands (`atelier respond`, `atelier verdict`, `atelier drop`, `atelier new --from`, Desk mission stop), while `## Done when` checkboxes and all narrative prose (`Goal`, `Report`, `Result`, `## Finding <k>` explanations) stay Markdown. Existing records across all host repositories remain readable with zero conversion (dual-read + partial readability per `atelier-zc9b`), and new YAML writing is gated per repository by `structured_front_matter = true` in `.atelier/config.toml`.
- **Invisible whitespace normalization & fast CI reuse:** Atelier auto-trims trailing spaces and blank lines in `.atelier/` Markdown records on write and before push/submit/publish without breaking untouched legacy files or post-approval requirements checks (`atelier-7xbs`). Item-branch CI reuses ancestor runs across record-only diffs under `.atelier/items/` and `.atelier/missions/`, and record-only merges skip Atelier's `ci_workflow` wait while keeping local merged-tree `atelier check` mandatory (`atelier-s2ho`).
- **One-shot `atelier publish` & safe cleanup:** `atelier publish [<planning command>]` performs one-shot backlog record publishing (private temp worktree → commit → PR → merged-tree check → merge → cleanup → clean base fast-forward) from any checkout without touching protected `master`, and resumes cleanly on exit 3/failure. Safe post-merge cleanup and `atelier prune` (dry-run by default, `--apply` to remove) clean proven landed Atelier branches and strictly clean Atelier-owned detached worktrees without ever touching active 0-commit `backlog/` branches, `t3/*`, `~/.t3/worktrees/`, or `~/.cache/`.
- **Aligned surfaces:** Desk, T3 extension, docs, Agent Factory skill, and eval harness (`facts.py` + deterministic scenarios) reflect every shipped change.

## Success criteria

- **whitespace-and-ci (`atelier-7xbs`, `atelier-s2ho`):** Deterministic Rust tests prove `.atelier/` Markdown writes and branch-changed `.atelier/**/*.md` files normalize trailing spaces/blank lines to a single trailing `\n` without dirtying untouched legacy files or tripping `ChangedRequirements` on legacy approved items; item-branch `merge` reuses passing ancestor CI across `.atelier/items/` & `.atelier/missions/` diffs (excluding `config.toml`, rechecked under the merge lock); and record-only merges skip `ci_workflow` wait while enforcing local `records_at` and honoring forge `BLOCKED`.
- **structured-front-matter (`atelier-isfl`, `atelier-s3s8`):** Deterministic workspace tests (`cargo nextest run --workspace`) prove dual-read of legacy Markdown and typed YAML (`responses`, `dropped_reason`, `findings`), presence-aware `Option<Vec<...>>` semantics, partial readability on malformed YAML entries (keeping `status`/`show`/Desk readable while `validate`/`verdict`/`merge` refuse), conflict rejection when YAML and legacy body disagree, config-gated writing (`structured_front_matter = true` vs `false`), `atelier respond` (idempotent, `--fixed` default `HEAD`, single-quoted guidance), `atelier verdict` compiling Markdown findings into YAML without requiring reviewers to hand-edit YAML, and historical integrity across `Repo::unfixed()`, `git::approved_at()`, `pace.rs`, and `log.rs`.
- **advisory-plan-reviews (`atelier-wurt`):** Deterministic tests prove round-1 allocation stays on round 1 until 2 distinct non-planner verdicts land, `merge` accepts 2 completed round-1 verdicts (`approve` or `changes`) once all round-1 `fix now` findings are answered (or skipped), round 2+ never revokes eligibility or tells reviewers it is advisory, `NotCounted::Stale` and `two-split-rounds` no longer block, amendments require 1 completed review (and `mission.md` deletion is refused), mixed backlog PRs do not waive a new mission's 2-review gate, and `merge` prints/commits the fixed & declined summary.
- **publish-and-prune (`atelier-gwq5`):** Deterministic CLI tests prove one-shot `atelier publish lead|set|drop|close|new --from` from `master` and bare `atelier publish` on a backlog branch land through the forge/merge path, fast-forward clean `master`, remove the private temp worktree, and resume safely after exit 3 without duplicating items or PRs; prove post-merge sweep and `atelier prune --apply` delete only positively landed Atelier branches and strictly clean Atelier-owned detached worktrees while preserving active 0-commit `backlog/` branches, `t3/*`, external worktrees (`~/.t3/worktrees/`, `~/.cache/`), locked worktrees, and worktrees with untracked/ignored files or unattached commits; and prove `status`'s `Piled up` counts only prune-eligible resources.
- **desk-and-extension (`atelier-0c7j`):** `cargo test -p atelier-desk`, `desk/` unit & Playwright e2e tests, and `t3-extension` tests pass, rendering answered/declined round-1 plan findings as closed (not permanently open), showing plan merge eligibility in Proposed views, syncing `desk/src/api/`, and routing Desk mission stops through the config-gated structured writer.
- **docs-skill-evals (`atelier-l95v`):** `cargo fmt -- --check`, `cargo clippy --all-targets -- -D warnings`, `target/debug/atelier check`, and `./evals/agent-factory/test.sh target/debug/atelier` pass with updated `docs/`, `AGENTS.md`, `README.md`, `skills/agent-factory/`, dual-reading `evals/agent-factory/harness/facts.py`, and deterministic scenarios for `atelier respond`, advisory plan review, and `atelier publish`/`prune`.
- **rollout-plan:** The mission `Result` names the version bump (`0.9.0` → `0.10.0`) and `CHANGELOG.md` status, confirms `structured_front_matter` remains `false` (unset) in `atelier/.atelier/config.toml` until host readers (`atelier-desk`, `t3-extension`, repo CI pins) are upgraded, and documents the exact per-repo opt-in sequence.
- **Explicitly not yet proven at mission close:** Enabling `structured_front_matter = true` in `atelier` or external repositories (e.g. `astromech`), installing new binaries/Desk/extension on the host, cutting a release tag, and running paid live LLM evals remain outside this mission and unproven at close.

## Scope

Items, in dependency order (see `architecture.md` for verified seams and `decisions.md` for settled DACI decisions):

1. **Walking Skeleton & Enabler — `atelier-7xbs` (high, adopted):** Auto-trim trailing whitespace and blank lines in `.atelier/` records on write and before push/submit/verdict, preserving untouched files and legacy requirements comparison.
2. **Enabler — `atelier-s2ho` (high, adopted):** Reuse ancestor CI runs for record-only diffs on item branches (rechecked under merge lock) and skip `ci_workflow` wait on record-only merges.
3. **Delivery — `atelier-isfl` (high, blocked by `atelier-7xbs`):** Core dual-read structured YAML front matter (`responses`, `dropped_reason`, `findings`), presence-aware decoding, partial readability, `structured_front_matter` config gate, and Git-history reader compatibility (`unfixed`, `approved_at`, `pace`, `log`).
4. **Delivery — `atelier-s3s8` (high, blocked by `atelier-isfl`):** Add `atelier respond`, compile validated review findings to YAML in `atelier verdict`, and route `drop` and finding settlements through config-gated structured writers.
5. **Delivery — `atelier-wurt` (high, blocked by `atelier-s3s8`):** Advisory round-2+ plan reviews (2 completed round-1 verdicts + answered round-1 `fix now` findings), round-1 allocation fix, 1-reviewer post-merge amendments with `mission.md` deletion guard, and updated `status`/`merge`/`show`/`list --disputed`.
6. **Delivery — `atelier-gwq5` (high, blocked by `atelier-7xbs`, `atelier-s2ho`):** One-shot `atelier publish [<planning command>]` + bare `atelier publish` on backlog branches, targeted merge-checkout cleanup, safe post-merge branch/worktree sweep, `atelier prune [--apply]`, and scoped `Piled up` counts.
7. **Delivery — `atelier-0c7j` (high, blocked by `atelier-s3s8`, `atelier-wurt`):** Update `atelier-desk`, `desk/`, `t3-extension/`, and Desk docs for advisory plan reviews, answered/declined plan findings, and structured front matter.
8. **Delivery — `atelier-l95v` (high, blocked by `atelier-wurt`, `atelier-gwq5`):** Update `docs/` (including `design.md`'s revised 2026-11-13 decisions), `AGENTS.md`, `README.md`, `skills/agent-factory/`, and `evals/agent-factory/` (`facts.py` dual-read + deterministic scenarios).

Once all 8 items merge, the lead files and merges a closing version-bump (`0.9.0` → `0.10.0`) and `CHANGELOG.md` rollout item before closing the mission, without pushing a release tag or installing binaries over an active mission.

**Out of scope:**
- Enabling `structured_front_matter = true` in `atelier/.atelier/config.toml` or modifying external repositories (`astromech` / `atelier-pv58`).
- Migrating/rewriting historical `.atelier/` records in place across repositories.
- Moving `## Done when` checkboxes out of Markdown or adding a reviewer `atelier finding` CLI command.
- Adding `--body-file` / `--result-file` flags to `atelier publish new` or `atelier publish close <mission>`.
- Deleting non-Atelier branches (`t3/*`) or external worktrees (`~/.t3/worktrees/`, `~/.cache/`), or running paid live LLM evals.

## Authority

- **Human-only limits:** Do not flip `structured_front_matter = true` in `atelier/.atelier/config.toml`; do not move `## Done when` out of Markdown; do not let auto-cleanup or `atelier prune` touch non-Atelier branches (`t3/*`) or external worktrees (`~/.t3/worktrees/`, `~/.cache/`); do not push release tags, install host binaries/Desk/extension during the mission, modify unrelated repositories, or run paid live LLM evals.
- **Lead authority:** May refine later items' `Done when` checklists as earlier items land (`roles/lead.md`), settle review disputes within `decisions.md`, and file follow-up items for discoveries outside scope. Any reversal of a human decision in `decisions.md` returns to Sumeet.

## Result
