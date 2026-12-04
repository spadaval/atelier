---
schema: atelier.mission
schema_version: 3
id: atelier-wrwr
title: 'Reduce workflow friction: advisory plan re-reviews, atelier respond, auto-trim, and one-shot backlog publish'
status: done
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

Mission `atelier-wrwr` is complete. All 8 mission items (the 7 planned items plus closing version-bump item `atelier-1luf`), along with follow-up CLI help-alignment item `atelier-nk2b`, were implemented, independently cross-lab reviewed, verified end to end at `f57ccfaa0`, and merged to `master`.

### Merged Items

1. **`atelier-s2ho`** (PR #328, `d1f3535ec`, Claude impl / Codex R1 approve): Reuses passing ancestor CI runs on item branches across `.atelier/items/` and `.atelier/missions/` diffs (excluding `config.toml`) and skips Atelier's CI workflow wait on record-only merges while keeping local merged-tree `atelier check` mandatory.
2. **`atelier-7xbs`** (PR #329, `7eea7358d`, Codex impl / Claude R1 conditional): Auto-trims trailing horizontal spaces and trailing blank lines in `.atelier/` Markdown records on write and on branch-changed records at `submit`/`publish` (`verdict` trims only its own files), without dirtying untouched legacy files or tripping post-approval requirements checks.
3. **`atelier-s3s8`** (PR #331, `a373c27e8`, Claude impl / Codex R1 changes, R2 conditional): Adds `atelier respond <finding>` for item findings (`### Responses`, `--fixed` defaulting to `HEAD`, `--rebutted`, `--not-built`) and plan findings (`## Plan responses`, `--fixed`, `--declined`) with immediate validation and single-quoted CLI examples.
4. **`atelier-gwq5`** (PR #330, `e4476cfee`, Codex impl / Claude R1 changes, R2 approve): Adds one-shot `atelier publish` (`lead`, `set`, `drop`, `close <item>`) + bare `atelier publish` on backlog branches with `--resume`, targeted merge-checkout cleanup, ownership-based post-merge sweep, dry-run-by-default `atelier prune [--apply]`, and honest pile-up reporting in `status`.
5. **`atelier-wurt`** (PR #332, `0df5c9f10`, Codex impl / Claude R1 conditional): Makes round-2+ plan reviews strictly advisory, merges new missions after 2 completed distinct non-planner round-1 verdicts + answered round-1 `fix now` findings (`ATELIER_SKIP`-skippable), removes plan staleness and `two-split-rounds`, lightens post-merge plan amendments to 1 independent review + finding answers with a non-skippable `mission.md` deletion guard, and updates `status`, `show`, `merge`, and `list --disputed`.
6. **`atelier-l95v`** (PR #333, `9a7037557`, Codex impl / Claude R1 conditional): Aligns `docs/product.md`, `docs/design.md` (revising the 2026-11-13 decisions with empirical evidence from `decisions.md`), `docs/product/agent-factory.md`, `AGENTS.md`, `README.md`, `skills/agent-factory/` (keeping `roles/reviewer.md` lean), and deterministic eval scenarios in `evals/agent-factory/`.
7. **`atelier-0c7j`** (PR #334, `b97aee554`, Claude impl / Codex R1 changes, R2 changes, R3 conditional): Updates `atelier-desk`, `desk/`, `t3-extension/`, and Desk docs for advisory plan reviews, Proposed/Mission readiness, closed answered plan findings, Disputed declined plan findings, and core-aligned amendment detection.
8. **`atelier-1luf`** (PR #337, `f57ccfaa0`, Codex impl / Claude R1 approve): Bumps workspace version `0.9.0` → `0.10.0` (`atelier-desk` stays `0.0.0`) and adds the `[0.10.0]` release and rollout entry to `CHANGELOG.md`.
- **Related follow-up also merged:** **`atelier-nk2b`** (PR #335, `9cd9491eb`, Codex impl / Claude R1 conditional), filed during `atelier-l95v` review to align stale `start --help`, `submit --help`, and post-write next-step CLI guidance.

### Review Pace & Disputes

- **Review pace** (from `atelier status` at `f57ccfaa0`): **12 rounds for 8 items (5 merged on a conditional approval, with no further round), 1.5 rounds/item**; a reviewer took **4m median / 9m max** per round; verdict-to-verdict took **9m median / 17m max**; later rounds found **4 new findings, 3 to fix now**.
- **Plan round-2 split (`2-10lb` / `2-ui1r`):** Resolved in round 3 (`3-5oe7` and `3-dkfo` both approved) after refining the plan per `decisions.md`.
- **Follow-up items filed during the mission:** `atelier-gl2y` (filed in `atelier-gwq5` R2), `atelier-lmwb` (filed in `atelier-0c7j` to move `plans_changed` into `atelier-core`), and `atelier-nk2b` (already implemented and merged).

### Assembled End-to-End Verification at `f57ccfaa0`

Verified in a fresh, read-only independent Codex worktree at `f57ccfaa0` (every command exited `0`):
- `cargo fmt -- --check`, `cargo clippy --all-targets --locked -- -D warnings`, `cargo metadata --locked --format-version 1`, and `cargo build --locked --workspace`: all passed; checkout CLI reports `atelier 0.10.0`, `atelier-desk` remains `0.0.0`, and installed `~/.cargo/bin/atelier` remained untouched at `0.8.0`.
- `TMPDIR=/tmp cargo nextest run --locked --workspace`: **565 passed, 1 skipped** (opt-in 200-branch timing test), **0 failed** (including **81/81** `atelier-desk` tests).
- `desk/`: `pnpm install --frozen-lockfile`, `pnpm typecheck`, `pnpm test` (**71/71 passed** across 11 files), `pnpm build`, and `pnpm e2e` (**140/140 Playwright tests passed**).
- `t3-extension/`: `pnpm install --frozen-lockfile`, `pnpm typecheck`, `pnpm build`, and `ATELIER_DESK="$PWD/target/debug/atelier-desk" BROWSER=/usr/bin/google-chrome node t3-extension/run-tests.mjs` (**7/7 test files passed**).
- `TMPDIR=/tmp ./evals/agent-factory/test.sh target/debug/atelier`: **594 passed, 4 skipped** (controls without lean reference), **0 failed** across 47 scenarios.
- `target/debug/atelier check`: **308 items, 20 missions, and `config.toml` valid**.
- `target/debug/atelier prune` (dry-run only): cleanly listed **24 eligible worktrees and 5 landed local branches** with preservation reasons for protected/active resources.
- Authority checks: no `v0.10.0` tag locally or on `origin`, no host binaries/Desk/extension installed, no live `prune --apply` executed, clean `git status`.

### Rollout Plan (`0.9.0` → `0.10.0`)

- **Version & changelog:** Workspace is at `0.10.0` (`atelier-desk` stays `0.0.0`) with full rollout instructions in `CHANGELOG.md` (`f57ccfaa0`).
- **Backwards compatibility:** `0.10.0` adds zero record-schema breaks for `0.9.0` or `0.8.0` readers and repo CI pins (such as `astromech`) — both `0.8.0` and `0.9.0` binaries were verified reading `## Plan responses` written by `0.10.0`. Upgrading directly from `0.8.0` still inherits `0.9.0`'s reader-first requirement for `verdict: conditional`.
- **Host upgrade order (action for Sumeet on this machine):** Because `/home/supadava/projects/atelier` is already on `master` at `f57ccfaa0` and this host's symlinked `skills/agent-factory/` points into it, agents on this host already read the updated skill naming `atelier respond`, `atelier publish`, and `atelier prune` while `~/.cargo/bin/atelier` is still `0.8.0`. Recommended order now that `atelier-wrwr` is closed:
  1. Install `atelier 0.10.0`: `cargo install --path crates/atelier-cli --locked` from `/home/supadava/projects/atelier`.
  2. Reinstall the Desk (`desk/service/install.sh`) and T3 Code extension (`cd t3-extension && pnpm install --frozen-lockfile && pnpm build && python3 install.py`) together from `master` so the Desk reads `verdict: conditional` and shows the new plan readiness and closed-finding views.
  3. Optionally run `atelier prune` and then `atelier prune --apply` in `/home/supadava/projects/atelier` to clear the 24 stale clean worktrees and 5 landed local branches.
  4. When ready, cut and push the `v0.10.0` release tag and settle `atelier-pv58` / `atelier-f2ii`.

### Explicitly Unproven at Mission Close

Per `## Authority` and `## Success criteria`, the following remain outside this mission and unproven at close: installing new CLI/Desk/extension artifacts on the host, cutting or pushing a release tag, modifying external repositories (`astromech`), running `atelier prune --apply` on `/home/supadava/projects/atelier`, and running paid live LLM evals.
