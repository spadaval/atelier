---
schema: atelier.item
schema_version: 3
id: atelier-l95v
title: Update docs, Agent Factory skill, and eval harness for advisory plan reviews, atelier respond, and publish/prune
status: approved
mission: atelier-wrwr
labels: []
priority: high
blocked_by:
- atelier-wurt
- atelier-gwq5
implementers:
- thread:delegated-task:command%3Amcp%3A5d096ad4-7f38-4d7e-ab43-e35a8e69fffc%3Adelegate-task%3A1cf5e32f-5be1-432b-9618-fc28ab1160bc
ready: null
trivial: null
caused_by: null
created_at: 2026-12-04T04:04:36.139300715Z
---

## Goal

Bring Atelier's product specification, design record, Agent Factory skill, `AGENTS.md`, `README.md`, and eval harness (`evals/agent-factory/`) into full alignment with every behavior shipped in `atelier-wrwr`, including revising the 2026-11-13 design decisions for `atelier publish` and `atelier prune` with the empirical evidence from `decisions.md`, and adding deterministic eval scenarios for the new workflows.

## Done when

- [x] `docs/product.md`, `docs/design.md`, `docs/product/agent-factory.md`, `AGENTS.md`, and `README.md` match the shipped binary: advisory round-2+ plan reviews, 1-reviewer amendments with finding answers, `atelier respond` (including `## Plan responses`), auto-trimmed Markdown writes, expanded CI reuse & record-only CI skip, and the 4th Git-acting command `atelier publish` + `atelier prune` (revising the 2026-11-13 "Three commands act on Git" and "Tried and removed" entries with the new evidence).
- [x] `skills/agent-factory/` (`roles/planner.md`, `roles/implementer.md`, `roles/lead.md`, `procedures/backlog.md`, `procedures/garden.md`, `SKILL.md`) reflects `atelier respond`, advisory round-2+ plan review, `atelier publish`, and `atelier prune`, while keeping `roles/reviewer.md` lean.
- [x] Deterministic fixture-tested scenarios in `evals/agent-factory/` cover `atelier respond`, advisory round-2 plan review, and `atelier publish`/`atelier prune`, and `./evals/agent-factory/test.sh target/debug/atelier` plus `target/debug/atelier check` pass.

## Scope

`docs/{product,design}.md`, `docs/product/agent-factory.md`, `AGENTS.md`, `README.md`, `skills/agent-factory/`, and `evals/agent-factory/`.

## Report

The docs and role guidance now describe what lets a new plan or an
amendment merge, where a response is recorded, and when another review
is worth requesting. The design record revises the 2026-11-13 decisions
using the audit of 70 later plan reviews, 88 worktrees and 45 merged
branches. It documents the CI reuse boundary and the checks that still
run on record-only merges.

The advisory-plan fixture starts with both blind verdicts and a dissenting
second round. Merge refuses until the planner answers the outstanding
round-1 finding, then lands the proposal with both original answers. The
publish-prune fixture checks the landed priority, the preview before
removal, and preservation of a local draft and an unused backlog claim.
It also exercises bare publish with a new authored item. Existing item
fixtures now drive the fixed, rebutted and not-built answers through the CLI.

### Validation

- `cargo build --locked -p atelier-cli`, `cargo fmt -- --check` and
  `cargo clippy --all-targets -- -D warnings` each exited 0.
- `./evals/agent-factory/test.sh target/debug/atelier` exited 0. The harness
  and 47 scenarios ran 598 tests, with 594 passes and four existing skips
  for controls with no lean reference. The final versions of both new
  graders also passed their four fixture tests. No model was called.
- `target/debug/atelier check` exited 0 and validated 305 items, 20 missions
  and config.toml. It reported the existing empty Why sections of
  atelier-4pzj, atelier-icv4 and atelier-uf97.
- `git diff --check` passed. Markdownlint CLI2 0.24.2 found zero issues on
  changed documentation and skill lines with line length exempted for
  tables and code blocks. The 64 diagnostics on untouched lines compare
  with 66 before the change. Both heading-free eval prompts passed with
  the first-heading rule disabled.

### Follow-up for the mission lead

The built CLI still describes two superseded rules in its help.
`atelier submit --help` says two split rounds prevent submission, and
`atelier start --help` calls start the only branch creator. The fixtures
exercise the current behavior. Both help strings are in the CLI source,
outside this item's documentation and eval scope.

### Responses

- 1-aa8u.1: fixed in 6722f8782
- 1-aa8u.2: fixed in 6722f8782
