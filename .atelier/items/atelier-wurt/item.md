---
schema: atelier.item
schema_version: 3
id: atelier-wurt
title: Make round-2+ plan reviews advisory, require round-1 finding answers, and lighten post-merge plan amendments
status: open
mission: atelier-wrwr
labels: []
priority: high
blocked_by:
- atelier-s3s8
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-04T04:04:35.911771357Z
---

## Goal

Make round-2+ plan reviews strictly advisory while keeping blind cross-lab round-1 review accountable and closing round-1 plan findings cleanly: a new mission merges after 2 completed distinct non-planner round-1 verdicts (`approve` or `changes`) once every round-1 `fix now` finding has an answer via `atelier respond` (skippable with `ATELIER_SKIP`), `NotCounted::Stale` and the `two-split-rounds` stop rule are removed, and post-merge plan amendments require 1 completed non-planner review with an explicit `mission.md` deletion guard. See `.atelier/missions/atelier-wrwr/architecture.md` and `decisions.md`.

## Done when

- [ ] `plan_round()`, `next_round()`, and `plan_delta()` keep round 1 open until 2 distinct non-planner reviews have verdicts, directing the missing second blind reviewer to the original round-1 submitted SHA; once round 1 completes, optional round 2+ uses `plan_delta()` and carries planner responses into the review template without telling the reviewer its round is advisory.
- [ ] Shared plan eligibility in `crates/atelier-core/src/plan.rs` removes `NotCounted::Stale` and `SPLITS` / `Approvals::stopped()`:
  - A new proposed mission is eligible once round 1 has 2 valid completed verdicts (`approve` or `changes`, distinct non-empty holders disjoint from `planners`, known ancestor commit containing the mission, rejecting `None`/`Conditional`) AND every round-1 `fix now` finding has an answer (`fixed` or `declined`) in mission responses (unanswered findings are a skippable rule). Round 2+ never revokes eligibility or substitutes for a missing round-1 review.
  - An agreed mission's amendment (`mission.md` plan sections or `design.md`/plan files) requires 1 valid completed non-planner review of this amendment (excluding base review names, skippable with `ATELIER_SKIP`), explicitly refuses deleting `mission.md`, keeps item branches refused from changing plans, and never lets an agreed amendment waive the 2-review gate for a newly added mission in a mixed backlog PR.
- [ ] `status` on a plan branch lists unanswered round-1 `fix now` findings with their `atelier respond` commands, shows non-blocking post-round-1 `plan_diff`, prints `Then: atelier merge` once eligible, and mentions `atelier submit` as an optional second look; `merge` prints round-1 verdicts, fixed count, and each declined finding with its reason, and includes that summary in the merge commit; `show` closes answered round-1 plan findings cleanly; `list --disputed` retains split plan rounds and surfaces declined plan findings.
- [ ] Core and CLI integration tests cover missing second blind reviewer, two round-1 `changes` verdicts with answered findings merging cleanly without round 2, advisory round 2+ not blocking or revoking eligibility, 1-reviewer amendment + `mission.md` deletion refusal, and mixed backlog PR isolation.

## Scope

`crates/atelier-core/src/{plan,actions,review,disputed,show,say}.rs`, `crates/atelier-cli/src/{commands,merge,review,output,view_output}.rs`, and their tests (Desk/extension in `atelier-0c7j`, docs/skill/evals in `atelier-l95v`).
