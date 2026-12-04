---
schema: atelier.item
schema_version: 3
id: atelier-wurt
title: Make round-2+ plan reviews advisory, require round-1 finding answers, and lighten post-merge plan amendments
status: building
mission: atelier-wrwr
labels: []
priority: high
blocked_by:
- atelier-s3s8
implementers:
- thread:delegated-task:command%3Amcp%3A5d096ad4-7f38-4d7e-ab43-e35a8e69fffc%3Adelegate-task%3Aca48e4a0-374b-4e72-9e2c-2188ea6553aa
ready: null
trivial: null
caused_by: null
created_at: 2026-12-04T04:04:35.911771357Z
---

## Goal

Make round-2+ plan reviews strictly advisory while keeping blind cross-lab round-1 review accountable and closing round-1 plan findings cleanly: a new mission merges after 2 distinct non-planner completed round-1 verdicts (`approve` or `changes`) once every round-1 `fix now` finding has an answer via `atelier respond` (skippable with `ATELIER_SKIP`), plan staleness and the `two-split-rounds` stop rule are removed, and post-merge plan amendments require 1 completed non-planner review plus answers to any `fix now` findings it raises with an explicit `mission.md` deletion guard. See `.atelier/missions/atelier-wrwr/architecture.md` and `decisions.md`.

## Done when

- [ ] Round 1 of a new mission stays open until 2 distinct non-planner reviews have verdicts, directing the missing second blind reviewer to the original round-1 submitted commit; once round 1 completes, optional round 2+ carries open findings and planner responses into the review template without telling the reviewer its round is advisory.
- [ ] A new proposed mission is eligible to merge once round 1 has 2 valid completed verdicts (`approve` or `changes`, distinct non-empty non-planner threads, known ancestor commit containing the mission, rejecting unjudged or conditional reviews) and every round-1 `fix now` finding has a recorded answer in `## Plan responses` (unanswered findings are a skippable rule). Plan edits after round 1 and split rounds no longer block `submit` or `merge`, and round 2+ never revokes round-1 eligibility, never waives a required round-1 planner answer, and never substitutes for a missing round-1 review.
- [ ] A post-merge amendment to an agreed mission's plan requires 1 valid completed non-planner review of that amendment (excluding reviews already on the base) and recorded answers to any `fix now` findings that review raises (both skippable with `ATELIER_SKIP`); deleting `mission.md` is explicitly refused; item branches remain refused from changing plans; and in a mixed backlog branch an agreed amendment never waives the 2-review gate for a newly added mission.
- [ ] `status` on a plan branch lists unanswered `fix now` findings with their single-quoted `atelier respond` commands, shows non-blocking post-round-1 plan changes, prints `Then: atelier merge` once eligible, and notes `atelier submit` as an optional second look; `merge` prints and records in the merge commit the round-1/amendment verdicts, fixed count, and each declined finding with its reason; `show` displays answered plan findings as closed/discharged; and `list --disputed` retains split plan rounds and surfaces declined plan findings.
- [ ] Core and CLI integration tests cover: missing second blind reviewer, two round-1 `changes` verdicts with answered findings merging cleanly without round 2, advisory round 2+ not blocking, revoking eligibility, or waiving a missing round-1 planner answer, 1-reviewer amendment returning `changes` requiring finding answers, `mission.md` deletion refusal, and mixed backlog branch isolation.

## Scope

Plan-review eligibility, round allocation, disputes, status, show, submit, review, and merge in `crates/atelier-core/` and `crates/atelier-cli/`, plus their tests (Desk/extension in `atelier-0c7j`, docs/skill/evals in `atelier-l95v`).
