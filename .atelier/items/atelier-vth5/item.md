---
schema: atelier.item
schema_version: 3
id: atelier-vth5
title: Restore Agent Factory constitution in docs, add mid-run checkpoint procedure, and unpack planner.md
status: changes_requested
mission: null
labels: []
priority: medium
blocked_by: []
implementers:
- mcp:48236bd3-c844-432a-9410-3a414098d49c
ready: null
trivial: null
caused_by: null
created_at: 2026-12-03T21:41:04.171563814Z
---

## Goal

Consolidate the principles governing Agent Factory outside the installed skill hot path, add a structured mid-run mission checkpoint procedure, and unpack the over-compressed `mission.md` bullet in `roles/planner.md`:

1. Restore the Agent Factory Constitution (last intact at `7f499285e^:skills/agent-factory/constitution.md`) as `docs/product/agent-factory.md`, updated for Atelier's branch model and the skill-authoring lessons from `atelier-7h71`, `atelier-oiwy`, and `atelier-8phx`, and link it from `docs/index.md` and `AGENTS.md`.
2. Add `skills/agent-factory/procedures/checkpoint.md` for mid-run mission assessment and course correction (anti-anchoring read order, real-HEAD verification against `## Success criteria`, concrete drift signals, capped actionable output, and advisory vs. lead-refresh modes), and link it from `roles/lead.md`.
3. Unpack the crammed `mission.md` bullet and restore the rationale sentence in `skills/agent-factory/roles/planner.md` for scannability.

## Done when

- [x] `docs/product/agent-factory.md` restores the Agent Factory Constitution, updates §1 for the branch model (plans merge after two blind plan reviews rather than landing on the base first), and documents the skill-authoring guidelines in §6 (roles vs. procedures, minimal universal `SKILL.md`, decision scales vs. prescriptive checklists in `roles/reviewer.md`, clarity over length caps, evidence-earned rules, repo-agnosticism).
- [x] `docs/index.md` and `AGENTS.md` link to `docs/product/agent-factory.md`, and no file is added to `skills/agent-factory/` that is unreferenced by the skill.
- [x] `skills/agent-factory/procedures/checkpoint.md` exists with the anti-anchoring read order, drift signals, `on track` first-class verdict, capped output template, and advisory/refresh/human-invoked authority modes, and `skills/agent-factory/roles/lead.md` links to it from `## Drift Check and Lead Refresh`.
- [x] `skills/agent-factory/roles/planner.md` breaks the `mission.md` packet description into scannable sub-bullets and restores the rationale in `## The Level of a Plan`.
- [x] `SKILL.md` and `roles/reviewer.md` are untouched, all relative Markdown links and `AGENTS.md` path references resolve, and `atelier check` and `evals/agent-factory/test.sh` pass.

## Scope

`docs/product/agent-factory.md`, `docs/index.md`, `AGENTS.md`, `skills/agent-factory/procedures/checkpoint.md`, `skills/agent-factory/roles/lead.md`, and `skills/agent-factory/roles/planner.md`. No changes to `SKILL.md`, `roles/reviewer.md`, `roles/implementer.md`, or Rust code.

## Report

Restored the Agent Factory Constitution in `docs/` outside the skill hot path, added a dedicated mid-run mission checkpoint procedure, and improved readability in `roles/planner.md`:

- `docs/product/agent-factory.md`: restored the Agent Factory Constitution from `7f499285e^:skills/agent-factory/constitution.md`, placed under `docs/product/` so it is never auto-loaded as an `AGENTS.md` or mistaken for dead code inside `skills/agent-factory/`. Updated §1 for the branch model (mission plans merge after two blind reviews; living docs evolve on backlog branches) and expanded §6 with the empirical skill-authoring guidelines (`roles/` vs. `procedures/`, minimal universal `SKILL.md` per `atelier-7h71`, decision scales vs. prescriptive checklists in `roles/reviewer.md` per `atelier-oiwy`, clarity over length caps, CLI-covered behavior per `atelier-8phx`, and repository-agnosticism).
- `docs/index.md` and `AGENTS.md`: linked `docs/product/agent-factory.md`.
- `skills/agent-factory/procedures/checkpoint.md` and `skills/agent-factory/roles/lead.md`: added the mid-run mission checkpoint procedure (advisory, lead-refresh, and human-invoked modes; strict intent → measured HEAD → history read order; concrete drift signals; `on track` as a first-class verdict; max-3 next moves output template) and linked it from `roles/lead.md` `## Drift Check and Lead Refresh`.
- `skills/agent-factory/roles/planner.md`: unpacked the 97-word `mission.md` packet bullet into four scannable sub-bullets (`Why & Outcome`, `Definition of Done`, `Scope`, `Authority`) and restored the rationale sentence in `## The Level of a Plan`.
- `SKILL.md` and `roles/reviewer.md`: untouched.

### Validation

- `git status -sb` — only the 6 scoped files + `.atelier/items/atelier-vth5/item.md` modified; `SKILL.md` and `roles/reviewer.md` untouched
- Relative Markdown link check across `docs/**/*.md` and `skills/agent-factory/**/*.md` — `0 broken`
- `AGENTS.md` path check (`readiness.md` line 3 script) — `docs/product/agent-factory.md` and all new links resolve (only pre-existing `t3-extension/` relative names `src/` and `dist/custom.js` printed)
- `atelier check` — passed (`Every record is valid: 290 items, 18 missions and config.toml.`)
- `./evals/agent-factory/test.sh "$(which atelier)"` — all 102 harness tests and all 39 scenario suites passed (`All eval fixtures and harness tests pass.`)
