---
schema: atelier.item
schema_version: 3
id: atelier-t7ry
title: Surface non-blocking post-approval branch changes in core and CLI
status: in_review
mission: atelier-m17y
labels: []
priority: medium
blocked_by:
- atelier-8y7q
implementers:
- thread:delegated-task:command%3Amcp%3Abdecbf5f-00c8-4e0c-a13d-f00d41a033be%3Adelegate-task%3A576e7502-35a6-4b92-a523-04f9faff64d3
ready: null
trivial: null
caused_by: null
created_at: 2026-12-03T22:47:30.779923168Z
---

## Goal

Preserve Atelier's "clipboard" accountability after removing item code staleness by computing and surfacing non-blocking post-approval branch changes (conditional fixes, conflict edits, CI tweaks) in `atelier-core`, `atelier merge` output, and `atelier show`, without false positives from clean base merges. See `.atelier/missions/atelier-m17y/architecture.md` for the virtual-merge comparison seam.

## Done when

- [x] `atelier-core` computes non-blocking post-approval branch changes relative to the approving review's `review.commit` (virtually merging the incorporated base commit into `review.commit`, filtering `.atelier/items/<id>/`, handling landed items via merge parents, and reporting conflicts or missing history explicitly).
- [x] Clean `git merge origin/master` commits — including a clean base edit to a different hunk of a file the item also touched, and landed items where the base gained an unrelated file after the item's last sync — report zero post-approval changes.
- [x] `atelier merge` output and `atelier show` surface the non-blocking post-approval change summary when present, and `atelier-core` exposes the view data cleanly for `atelier-desk` (`atelier-nct8`).
- [x] Deterministic Rust tests cover clean base merges (including same-file disjoint hunks), post-approval conditional/CI edits, landed items, and conflict/missing-history reporting; `cargo test --workspace`, `atelier check`, and local `./evals/agent-factory/test.sh` pass against the built binary.

## Scope

In: `atelier-core` post-approval diff computation and view data, `atelier-cli` (`merge` output and `show`), and deterministic tests.
Out: Desk and T3 extension UI rendering (`atelier-nct8`), any blocking merge gate on post-approval code diffs.

## Report

`atelier show <item>` and `atelier merge` list paths whose committed content changed since the approving review. A clean base sync prints nothing. When the virtual merge conflicts, both commands identify the conflicting paths and still list independent edits. The summary adds no merge condition.

`ItemView::post_approval` gives the Desk the changed and conflicted paths, or the reason history is unavailable. The baseline is the review's recorded commit merged with the base revision the branch incorporated. For landed items, core follows the base's first parents to the original addition of the approving review file and compares the two parents of that landing. A later base commit, branch deletion, or restoration of the review file leaves the comparison anchored there.

At `2916ed464`, `cargo test --workspace` passed 501 tests with one existing timing test ignored. Coverage includes disjoint edits to one file, an unsynced base file at landing, a conflict resolution alongside a CI edit, a conditional fix, an edit between the review anchor and verdict, a locally edited review record, and unavailable history. The built CLI passed `atelier check`, with the existing three empty mission Why notices. Formatting and Clippy passed. The local `./evals/agent-factory/test.sh` run passed all fixtures and harness tests against the built CLI during implementation.
