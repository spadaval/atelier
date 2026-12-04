---
schema: atelier.mission
schema_version: 3
id: atelier-wrwr
title: 'Reduce workflow friction: advisory plan re-reviews, atelier respond, auto-trim, and one-shot backlog publish'
status: open
labels: []
lead: mcp:2f4dbf46-fddc-4eca-957f-550dbb976175
planners:
- mcp:2f4dbf46-fddc-4eca-957f-550dbb976175
created_at: 2026-12-04T03:38:40.379721559Z
---

## Why

Sumeet directed this mission on 2026-12-03, immediately following `atelier-m17y` (closed at `45774b3a2`), to remove the four largest remaining sources of mechanical workflow friction in Atelier:

1. **Blocking round-2+ plan reviews:** Across 14 multi-round missions in `.atelier/missions/`, 14/14 returned `changes` in round 1, triggering **38 later plan-review rounds (70 review files)** even though the planner already works directly with the human in conversation.
2. **Hand-formatted finding responses:** Implementers hand-writing `### Responses` lines trip malformed-response refusals, and advisory plan reviews need a clean tool-written way to answer round-1 plan findings without breaking older host binaries.
3. **Whitespace & record-only CI friction:** Open items `atelier-7xbs` (trailing blank lines failing host whitespace checks) and `atelier-s2ho` (newly filed items on an item branch invalidating passing CI, plus record-only `backlog/` merges waiting ~40–90s on GitHub Actions CI).
4. **7-command `backlog/` ceremony & branch/worktree pile-up:** Routine record changes (`lead`, `drop`, `close`, `set`) require 7–8 manual Git/Atelier commands, and this clone has accumulated 24 clean stale local worktrees and 12+ landed Atelier branches alongside T3-owned worktrees and branches.

Sumeet settled the DACI decisions on 2026-12-03 and confirmed the round-1 plan-review refinements in `decisions.md`.

## Outcome

- **Advisory round-2+ plan reviews:** Round 1 blind cross-lab plan reviews remain required (2 distinct non-planner completed verdicts + every round-1 `fix now` finding answered via `atelier respond` as fixed or declined, skippable with `ATELIER_SKIP`). Plan staleness and the `two-split-rounds` stop rule are removed; round 2+ is strictly advisory. Post-merge amendments to `mission.md`/`design.md` require 1 completed non-planner review plus answers to any `fix now` findings it raises (skippable when human-attended), with an explicit guard against deleting `mission.md`.
- **Ergonomic `atelier respond` command:** Implementers and planners answer review findings via `atelier respond` (validating finding existence, commit reachability, and conditional verdict ordering immediately, defaulting `--fixed` to `HEAD`, and writing canonical Markdown lines without breaking any existing host binary or CI pin). Plan answers live in a dedicated `## Plan responses` section so older binaries never treat a proposed mission's `## Result` as written.
- **Invisible whitespace normalization & fast CI reuse:** Atelier auto-trims trailing spaces and trailing blank lines in `.atelier/` Markdown records on write and on branch-changed records at `submit` and `publish` (with `verdict` trimming only the file it writes) without dirtying untouched legacy files or tripping post-approval requirements checks (`atelier-7xbs`). Item-branch CI reuses passing ancestor runs across record-only diffs under `.atelier/items/` and `.atelier/missions/`, and record-only merges skip Atelier's CI workflow wait while keeping local merged-tree `atelier check` mandatory (`atelier-s2ho`).
- **One-shot `atelier publish` & safe cleanup:** `atelier publish` performs one-shot backlog record publishing (`lead`, `set`, `drop`, `close <item>`) from any checkout without touching protected `master` (and bare `atelier publish` finishes an existing `backlog/` branch for batches, `new`, `new --from`, or `close <mission>`), resuming cleanly on exit 3/failure. Ordinary merge cleanup never prunes unrelated worktree registrations; automatic post-merge cleanup removes only Atelier temp publish worktrees and positively landed Atelier local branches; and explicit `atelier prune` (dry-run by default, `--apply` to remove) cleans stale local worktrees on done/merged Atelier branches and clean detached merged worktrees (outside T3 and cache directories) plus landed Atelier branches, keeping `status`'s pile-up line honest and clearable.
- **Aligned surfaces:** Desk, T3 extension, docs, Agent Factory skill, and eval harness reflect every shipped change.

## Success criteria

- **whitespace-and-ci (`atelier-7xbs`, `atelier-s2ho`):** Deterministic workspace tests prove any record Atelier writes, and any `.atelier/` Markdown record changed on the branch at `submit` or `publish`, has no trailing horizontal spaces and ends in a single newline; `verdict` trims only the files it writes; untouched legacy records remain byte-identical; a legacy approved item with trailing whitespace in `Goal`, `Done when`, or `Scope` merges cleanly after post-approval normalization; a passing ancestor CI run on an item branch counts when commits since changed only files under `.atelier/items/` or `.atelier/missions/` (never `config.toml` or code, rechecked under the merge lock); and record-only merges succeed without polling CI workflows while still validating the merged tree and returning exit 3 if the forge reports the PR blocked.
- **respond-command (`atelier-s3s8`):** Deterministic workspace tests prove `atelier respond` handles item findings (`--fixed` defaulting to `HEAD`, `--rebutted`, `--not-built`) and plan findings (`--fixed`, `--declined`), validates finding status, commit reachability, and post-conditional-verdict ordering immediately, is idempotent, replaces an existing answer without clobbering malformed lines for other findings, prints single-quoted CLI examples, and stores plan answers under `## Plan responses` without making older binaries treat a proposed mission's `## Result` as written.
- **advisory-plan-reviews (`atelier-wurt`):** Deterministic tests prove round 1 stays open until 2 distinct non-planner verdicts land at the round-1 snapshot; a new mission merges after 2 completed round-1 verdicts (`approve` or `changes`) once all round-1 `fix now` findings are answered (or skipped); plan edits after round 1 and split rounds no longer block `submit` or `merge`; optional round 2+ carries planner answers without telling reviewers the round is advisory and never revokes eligibility or substitutes for a missing round-1 review; post-merge amendments require 1 completed non-planner review and answers to its `fix now` findings (skippable), refuse `mission.md` deletion, and never waive a new mission's 2-review gate in a mixed backlog PR; and `merge` prints and records the round-1 verdicts, fixed count, and declined findings with reasons.
- **publish-and-prune (`atelier-gwq5`):** Deterministic CLI tests prove one-shot `atelier publish` (`lead`, `set`, `drop`, `close <item>`) from `master` and bare `atelier publish` on a backlog branch land via the merge/forge path, fast-forward clean `master`, delete the private temp worktree, and resume after exit 3 during a concurrent merge without duplicating items or PRs; prove ordinary merges with merge checks preserve unrelated unavailable worktree registrations; prove post-merge auto-cleanup removes only Atelier temp worktrees and positively landed Atelier local branches while never deleting active 0-commit `backlog/` branches, `t3/*`, or user checkouts; and prove `atelier prune --apply` on a clone-shaped fixture removes done/merged-Atelier-branch worktrees and clean detached merged worktrees (including ones containing only recognized disposable build/dependency output such as `target/` or `node_modules/`) plus landed Atelier branches, preserves worktrees holding unrecognized ignored local files (such as `.env`) as well as T3/cache/dirty/unmerged/active-backlog resources with skip explanations in dry-run, and clears `status`'s pile-up count.
- **desk-and-extension (`atelier-0c7j`):** `cargo test -p atelier-desk`, `desk/` unit & Playwright e2e tests, and `t3-extension` tests pass, rendering answered/declined plan findings as closed (never permanently open on agreed missions), showing plan merge readiness and answered/declined counts in Proposed views, keeping amendment detection aligned with core, and syncing Desk API types and docs.
- **docs-skill-evals (`atelier-l95v`):** `cargo fmt -- --check`, `cargo clippy --all-targets -- -D warnings`, `target/debug/atelier check`, and `./evals/agent-factory/test.sh target/debug/atelier` pass with updated `docs/`, `AGENTS.md`, `README.md`, `skills/agent-factory/`, and deterministic eval scenarios covering `atelier respond`, advisory round-2 plan review, and `atelier publish`/`atelier prune`.
- **rollout-plan:** The mission `Result` names the version bump (`0.9.0` → `0.10.0`) and `CHANGELOG.md` status, confirms zero record-schema breaks for older host binaries and repo CI pins (`astromech`), and notes the host upgrade order for this machine's symlinked `skills/agent-factory/` (installing the `0.10.0` binary so agents can run the newly documented `respond`/`publish`/`prune` commands).
- **Explicitly not yet proven at mission close:** Installing new binaries/Desk/extension on the host, cutting a release tag, modifying external repositories, running `atelier prune --apply` on the live `/home/supadava/projects/atelier` clone, and running paid live LLM evals remain outside this mission and unproven at close.

## Scope

Items, in dependency order (see `architecture.md` for verified seams and `decisions.md` for settled DACI decisions):

1. **Walking Skeleton & Enabler — `atelier-7xbs` (high, adopted):** Auto-trim trailing whitespace and blank lines in `.atelier/` Markdown records on write and on branch-changed records at `submit`/`publish`, preserving untouched legacy files and requirements comparisons.
2. **Enabler — `atelier-s2ho` (high, adopted):** Reuse passing ancestor CI runs for record-only diffs on item branches and skip Atelier's CI workflow wait on record-only merges.
3. **Delivery — `atelier-s3s8` (high, blocked by `atelier-7xbs`):** Add `atelier respond` for item and plan findings (`## Plan responses` on missions; `### Responses` on items) with immediate validation and single-quoted CLI guidance.
4. **Delivery — `atelier-wurt` (high, blocked by `atelier-s3s8`):** Advisory round-2+ plan reviews (2 completed round-1 verdicts + answered round-1 `fix now` findings), round-1 allocation fix, 1-reviewer post-merge amendments (requiring answers to `fix now` findings + `mission.md` deletion guard), and updated `status`/`merge`/`show`/`list --disputed`.
5. **Delivery — `atelier-gwq5` (high, blocked by `atelier-7xbs`, `atelier-s2ho`):** One-shot `atelier publish` (`lead`, `set`, `drop`, `close <item>`) + bare `atelier publish` on backlog branches, targeted merge-checkout cleanup, safe post-merge branch/temp-worktree sweep, `atelier prune [--apply]`, and scoped pile-up counts.
6. **Delivery — `atelier-0c7j` (high, blocked by `atelier-s3s8`, `atelier-wurt`):** Update `atelier-desk`, `desk/`, `t3-extension/`, and Desk docs for advisory plan reviews, answered/declined plan findings, and Proposed merge readiness.
7. **Delivery — `atelier-l95v` (high, blocked by `atelier-wurt`, `atelier-gwq5`):** Update `docs/` (including `design.md`'s revised 2026-11-13 decisions), `AGENTS.md`, `README.md`, `skills/agent-factory/`, and `evals/agent-factory/` deterministic scenarios.

Once all 7 items merge, the lead files and merges a closing version-bump (`0.9.0` → `0.10.0`) and `CHANGELOG.md` rollout item before closing the mission, without pushing a release tag or installing binaries over an active mission.

**Out of scope:**
- Moving machine-read state into YAML front matter or standalone YAML files (dropped per Sumeet's round-1 ruling; `atelier respond` over Markdown covers the friction for now).
- Migrating/rewriting historical `.atelier/` records in place across repositories.
- One-shot `atelier publish` for commands requiring prose authoring (`new`, `new --from`, `close <mission>`) or adding `--body-file` / `--result-file` flags.
- Deleting non-Atelier branches (`t3/*`) or external worktrees (`~/.t3/worktrees/`, `~/.cache/`), running `atelier prune --apply` on the live clone during the mission, installing host binaries/Desk/extension, pushing release tags, or running paid live LLM evals.

## Authority

- **Human-only limits:** Do not introduce a new YAML record schema or config flag in this mission; do not let auto-cleanup or `atelier prune` touch non-Atelier branches (`t3/*`) or external worktrees (`~/.t3/worktrees/`, `~/.cache/`); do not run `atelier prune --apply` against the live `/home/supadava/projects/atelier` clone inside this mission; do not push release tags, install host binaries/Desk/extension during the mission, modify unrelated repositories, or run paid live LLM evals.
- **Lead authority:** May refine later items' `Done when` checklists as earlier items land (`roles/lead.md`), settle review disputes within `decisions.md`, and file follow-up items for discoveries outside scope. Any reversal of a human decision in `decisions.md` returns to Sumeet.

## Result
