---
schema: atelier.item
schema_version: 3
id: atelier-pncb
title: 'Tighten Agent Factory skill: slim SKILL.md, strip repo hardcodes, and add mission close-out, drift, and planning rules'
status: in_review
mission: null
labels: []
priority: medium
blocked_by: []
implementers:
- mcp:48236bd3-c844-432a-9410-3a414098d49c
ready: null
trivial: null
caused_by: null
created_at: 2026-12-03T17:36:38.091700154Z
---

## Goal

Apply the P0 and P1 improvements to Agent Factory (`skills/agent-factory/`) identified by comparing it against Antigravity `/teamwork` and TACO while respecting Atelier's empirical reviewer word budget (`atelier-7h71`, `atelier-oiwy`):

1. Strip Atelier-repository-specific hardcodes from the globally installed skill (`procedures/garden.md`, `procedures/readiness.md`) and tell plan reviewers/planners to remove temporary detached plan-review worktrees once done.
2. Slim `SKILL.md` by moving human/gardener interaction details to `procedures/garden.md` and `roles/planner.md` and condensing `Independent Review` to its core invariant, reducing the framing loaded by every reviewer.
3. Add mission close-out end-to-end verification, mid-mission fresh-eyes drift check / lead refresh, a bounce breaker, and a parallelism cost check to `roles/lead.md`.
4. Add objective verification checks per `Success criteria` line, explicit non-covered surfaces, shortcut/integrity boundaries in `Authority`, and assumption tracking to `roles/planner.md` without growing its word count.

## Done when

- [x] `procedures/garden.md` and `procedures/readiness.md` contain no Atelier-repo-specific hardcodes (`atelier-j86z`, `docs/product.md`, `scorecard-baseline-2026-11.md`, `scripts/scorecard/`).
- [x] `roles/planner.md` tells planners/reviewers to clean up temporary detached plan-review worktrees, names objective checks and non-covered surfaces for `Success criteria`, records shortcut/integrity limits and default human boundaries in `Authority`, and marks unverified facts as explicit assumptions with verification points — at no more words than `master`'s 874 words.
- [x] `SKILL.md` is strictly shorter than `master`'s 521 words (with `roles/reviewer.md` unchanged), moving gardener/human interaction details into `procedures/garden.md` and keeping all role links and invariants intact.
- [x] `roles/lead.md` adds mission close-out end-to-end verification before `atelier close`, a mid-mission fresh-eyes drift check and lead-refresh trigger, a bounce breaker, and a parallelism cost heuristic.
- [x] All relative Markdown links inside `skills/agent-factory/` resolve, and `atelier check` and `evals/agent-factory/test.sh` pass.

## Scope

`skills/agent-factory/SKILL.md`, `skills/agent-factory/roles/planner.md`, `skills/agent-factory/roles/lead.md`, `skills/agent-factory/procedures/garden.md`, and `skills/agent-factory/procedures/readiness.md`. No changes to `roles/reviewer.md`, `roles/implementer.md`, `procedures/backlog.md`, or Rust code.

## Report

Tightened five files in `skills/agent-factory/` to address the P0 and P1 findings from the comparison against Antigravity `/teamwork` and TACO while keeping `SKILL.md` + `roles/reviewer.md` strictly smaller:

- `skills/agent-factory/SKILL.md` (521 → 403 words): removed `## Who Works With the Human` (moving the unattended/focus rule into `procedures/garden.md` and the conversation rule into `roles/planner.md`, leaving one sentence in `## Your Role`) and condensed `## Independent Review` to the core review and lead-skip invariant. `roles/reviewer.md` is unchanged (508 words).
- `skills/agent-factory/procedures/garden.md` (2,653 → 2,663 words) and `skills/agent-factory/procedures/readiness.md` (996 → 995 words): removed Atelier-repo-specific references (`atelier-j86z`, `docs/product.md`, `scorecard-baseline-2026-11.md`, `scripts/scorecard/`) and folded in the gardener unattended/focus sentence from `SKILL.md`.
- `skills/agent-factory/roles/planner.md` (874 → 808 words): added detached plan-review worktree removal (`git worktree remove`), required each `## Success criteria` line to name its objective check plus what will still not run or be proven at close, specified default human-only boundaries and off-limits shortcuts in `Authority`, and required unverified technical facts to be marked as explicit assumptions (`Assumption: ... verified by: ...`), while trimming duplicated phrasing across sections.
- `skills/agent-factory/roles/lead.md` (925 → 1,139 words): added a parallelism cost heuristic and a two-bounce loop breaker under `## Shaping Items as Work Lands`, added `## Drift Check and Lead Refresh` for long or drifting missions (rereading `mission.md` before `notes.md` and verifying real HEAD state), added `## Closing the Mission` requiring end-to-end verification of `## Success criteria` and cross-item integration on base before `atelier close`, and updated line 63 to stay consistent with lead refresh.

### Validation

- `grep -rn "atelier-j86z\|docs/product\.md\|scorecard-baseline-2026-11\|scripts/scorecard" skills/agent-factory/` — no matches
- Relative Markdown link check across `skills/agent-factory/**/*.md` — 0 broken links
- `wc -w` on modified files — `SKILL.md` 403 (< 521), `roles/planner.md` 808 (<= 874), `roles/reviewer.md` 508 (unchanged)
- `atelier check` — passed (`Every record is valid: 289 items, 18 missions and config.toml.`)
- `./evals/agent-factory/test.sh "$(which atelier)"` (against installed `atelier 0.8.0`) — all 102 harness tests and all scenario fixture suites passed (`All eval fixtures and harness tests pass.`)
