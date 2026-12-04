---
schema: atelier.item
schema_version: 3
id: atelier-7mw8
title: Update item review brief, Agent Factory skill, and docs for conditional approvals
status: in_review
mission: atelier-m17y
labels: []
priority: high
blocked_by:
- atelier-8y7q
- atelier-t7ry
implementers:
- thread:delegated-task:command%3Amcp%3Abdecbf5f-00c8-4e0c-a13d-f00d41a033be%3Adelegate-task%3Ab33a07e2-f62c-450e-8723-c3d3bb9a95f8
ready: null
trivial: null
caused_by: null
created_at: 2026-12-03T22:47:30.961595113Z
---

## Goal

Give item reviewers a crisp, calibrated verdict choice in the CLI brief without bloating `roles/reviewer.md`, steer implementers cleanly through conditional fixes vs. rebuttals, and update Atelier's skill and documentation to match the new conditional-approval and post-approval-staleness behavior.

## Done when

- [x] The item review brief in `crates/atelier-cli/src/output.rs` (kept separate from the plan review brief) presents `atelier verdict conditional` with the checkability criterion (*use `conditional` only when every remaining fix has one specified outcome you would accept without reading, verified by the diff alone or a named check `merge` runs; default `Critical:` and any finding requiring edits to `Goal`, `Done when`, or `Scope` to `changes`*) and `verdict_recorded` prints accurate next steps for `conditional`.
- [x] `skills/agent-factory/roles/implementer.md` guides implementers through conditional findings (`fixed in <commit>` then `atelier merge` directly, not `atelier submit`; `rebutted:` → `submit`; `not built:` → lead), while `skills/agent-factory/SKILL.md` and `docs/product/agent-factory.md` accurately account for reviewer-authorized conditional discharge without adding unverified review checklists to `roles/reviewer.md`.
- [x] `AGENTS.md`, `README.md`, `docs/product.md`, and `docs/design.md` match the shipped binary for `verdict conditional`, the narrow post-approval requirements guard, `atelier-t7ry`'s clipboard post-approval visibility, and the removal of item code staleness (recorded in `## Decisions` and `## Tried and removed`), and remaining stale-approval wording in CLI output/hints is cleaned up.
- [x] `cargo test --workspace`, `atelier check`, local `./evals/agent-factory/test.sh` against the built binary, relative doc/skill link checks, and `git diff --check` pass.

## Scope

In: `crates/atelier-cli/src/output.rs` (brief/verdict text), `skills/agent-factory/`, `AGENTS.md`, `README.md`, `docs/product.md`, `docs/design.md`, `docs/product/agent-factory.md`.
Out: live LLM evaluation runs (`atelier-f2ii`), Desk docs (`atelier-nct8`), and version bump / `CHANGELOG.md` (handled in closing mission item once all delivery items merge).

## Report

An item reviewer now sees `atelier verdict conditional` in the brief, with the test for when to use it, and the implementer's skill says how to finish a conditional approval. The docs describe conditional approval and say that code edits and base merges no longer make an item's approval stale.

CLI text:
- The item review brief lists `changes`, `conditional` and `approve` (`ITEM_VERDICTS` in `crates/atelier-cli/src/output.rs`). Below the list it gives the checkability test. Use `conditional` only when every open fix-now finding has one specified outcome you would accept without reading it, shown by the diff alone or by a check `merge` runs that the finding names. A `Critical:` finding, or one whose fix edits the Goal, Done when or Scope, takes `changes`. The plan brief keeps its two verdicts (`PLAN_VERDICTS`), and `tests/planning.rs` asserts that it never says "conditional".
- After a conditional verdict, `verdict_recorded` now says that the implementer runs `atelier merge` with no second round, and that a rebutted finding goes back through `atelier submit` to a fresh reviewer.
- Two small edits outside the listed Scope, both to remove inaccurate hints. First, once a reviewer's file holds a fix-now finding, `status` now ends `Then: atelier verdict changes (or `atelier verdict conditional`, ...)` (`crates/atelier-core/src/say.rs`). Item reviewers only; a refused `verdict changes` still shows no hint. Second, a lead's mission line used to say "requirements need review" for every item that must be submitted again. That wording was wrong for a rebutted condition, so it now says "to be submitted again" (`crates/atelier-cli/src/view_output.rs`). No other stale-approval wording was left in CLI output or help.

Skill:
- `roles/implementer.md` has a new "Conditional Approval" section. To fix a condition, commit the fix after the verdict, answer `fixed in <commit>`, and run `atelier merge`, not `submit`. Answer `rebutted:` and run `submit`, or answer `not built` for the lead. Base merges and CI fixes need no new round. A requirements edit or an unticked box sends the item back to `submit`.
- `SKILL.md` gains one sentence under Independent Review. `roles/lead.md` says a lead merges only once the conditions are fixed. `roles/reviewer.md` is unchanged; the test lives in the brief.
- `docs/product/agent-factory.md` explains why discharging a condition is not self-review. It also says the test lives in the brief, not in `roles/reviewer.md`, and that `atelier-f2ii` measures its calibration.

Docs: `AGENTS.md`, `README.md`, `docs/product.md` and `docs/design.md` now cover:
- the conditional verdict in the glossary, the lifecycle, the verdict command row and the Review section;
- the merge rule: requirements and conditions hold the merge, code and base changes do not;
- the post-approval change list in `merge`, `show` and the Desk;
- the action table, `actions::next`, the record format and the log line.

`docs/design.md` also adds a `## Decisions` row for the mission and a `## Tried and removed` row for `Condition::Stale`, with the audit numbers.

For the lead, on rollout: this host's installed `atelier` (0.8.0 on PATH) does not yet accept `verdict conditional`; its `verdict --help` lists only approve and changes. The mission notes say the skill on this host links to `master`, so once this merges, `SKILL.md` and `roles/implementer.md` will name a verdict the installed binary refuses until the post-mission install.

Evidence, at f1cceafe2, with `TMPDIR` under `~/.cache`:
- `cargo test --workspace`: 501 passed, 0 failed, 1 ignored (the existing ignored test).
- `cargo fmt -- --check`, `cargo clippy --all-targets -- -D warnings` and `git diff --check`: clean.
- `atelier check` with the built binary: every record is valid. It printed the three existing notices about empty mission Why sections.
- A relative link and anchor check on `AGENTS.md`, `README.md`, `docs/product.md`, `docs/design.md`, `docs/product/agent-factory.md` and every file under `skills/agent-factory/` found no broken links.
- `./evals/agent-factory/test.sh` against a copy of the built binary: "All eval fixtures and harness tests pass."
