---
schema: atelier.item
schema_version: 3
id: atelier-ds10
title: Remove item code staleness and keep narrow post-approval requirements guard
status: in_review
mission: atelier-m17y
labels: []
priority: high
blocked_by: []
implementers:
- thread:delegated-task:command%3Amcp%3Ab418fb1c-6e79-4f8d-a43e-62726a5143e1%3Adelegate-task%3A43b0f765-4914-4984-a0c5-a6e8704b36dc
ready: null
trivial: null
caused_by: null
created_at: 2026-12-03T22:57:51.709579689Z
---

## Goal

Deliver the standalone first slice of mission `atelier-m17y`: remove item code/file staleness (`Condition::Stale` on non-item files) so approved items can merge `base` (`git merge origin/master`) or land post-approval CI/whitespace fixes without a redundant review round, while keeping a narrow post-approval guard on this item's acceptance contract (`Goal`, `Done when`, `Scope` + unticked `Done when` boxes) and keeping `merge.rs::counts()` CI enforcement and plan-review staleness intact. See `.atelier/missions/atelier-m17y/architecture.md` and `decisions.md`.

## Done when

- [x] Item code/file staleness (`Condition::Stale`, `SinceApproval`, `stale()`, `Repo::since_approval()`, `Repo::filed()`, and unused `git::added()`) is removed from `atelier-core` and `atelier-cli`, while checkout dirt detection (`Repo::uncommitted()`, including untracked newly filed item records) and plan-review staleness (`NotCounted::Stale`) remain intact.
- [x] A narrow post-approval requirements guard blocks item `merge` (and directs the holder to `atelier submit` via `status`/`next()`) if `Goal`, `Done when`, or `Scope` changed since `review.commit`, or if any `Done when` box is unticked at `HEAD`.
- [x] `merge.rs::counts()` and its under-lock recheck still require qualifying green CI on the final merge `HEAD` (so a green pre-edit CI run cannot merge newer code, and qualifying green CI on a post-approval edit or base merge succeeds without another review).
- [x] Stale-specific CLI output, hints, and `approved_needs()` / lead-status summaries are updated to reflect the narrow requirements guard rather than file staleness.
- [x] Deterministic Rust tests replace item code-staleness refusals (`crates/atelier-cli/tests/merge.rs`) with coverage of post-approval `git merge origin/master`, post-approval code/whitespace edits, CI race rechecks, and requirements-guard refusals; `cargo test --workspace`, `atelier check`, and local `./evals/agent-factory/test.sh` pass against the built binary.

## Scope

In: `crates/atelier-core/`, `crates/atelier-cli/`, and Rust integration tests.
Out: `Verdict::Conditional` (`atelier-8y7q`), non-blocking post-approval branch-diff display (`atelier-t7ry`), Desk/T3 extension UI (`atelier-nct8`), skill/doc updates (`atelier-7mw8`), and eval harness changes (`atelier-ck4r`).

## Report

An item keeps its approval across code edits and base merges. At merge, Atelier compares the committed Goal, Done when and Scope with the approving round's commit and checks every Done when box at HEAD. A changed section or an unchecked box sends the holder to `atelier submit`. The mission lead sees when the requirements need review.

A skip used to submit unfinished work applies only to that invocation. An unchecked box still holds the merge, even when the reviewer saw the same unchecked box. An explicit skip at merge records the rule and reason in the merge commit.

The CI race test changes code while merge waits. Green CI on the earlier head leaves the base untouched, and green CI on the edited head lets the same approved item merge. Other tests cover a base sync, a whitespace fix, edits to each requirement, and a working-tree edit that restores an earlier Goal while HEAD still differs.

At code commit `783873807`, the workspace suite passed 484 tests with one existing test ignored. Formatting, Clippy with warnings denied, and the built CLI's `atelier check` passed. The Agent Factory harness and all 39 scenario fixture suites passed against that binary.
