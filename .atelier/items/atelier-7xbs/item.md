---
schema: atelier.item
schema_version: 3
id: atelier-7xbs
title: Auto-trim trailing whitespace and blank lines in .atelier/ records
status: approved
mission: atelier-wrwr
labels: []
priority: high
blocked_by: []
implementers:
- thread:delegated-task:command%3Amcp%3A5d096ad4-7f38-4d7e-ab43-e35a8e69fffc%3Adelegate-task%3A58033602-df96-4e5e-a88c-2a63edfb5894
ready: null
trivial: null
caused_by: null
created_at: 2026-11-19T04:10:35.902977411Z
---

## Goal

Eliminate trailing horizontal whitespace and trailing blank lines in `.atelier/` Markdown records automatically on write and before push at `submit` (and later `publish`), so records never fail host `git diff --check` checks (`atelier-ogpg`, `atelier-knx8`, `atelier-9f7b`, `atelier-s63j`, `atelier-wlyn`, `atelier-b9o6`) while keeping untouched legacy records byte-identical and preserving post-approval requirements checks. This is the Walking Skeleton for mission `atelier-wrwr`.

## Done when

- [x] Front-matter splitting and joining remain lossless, while every item, mission, and review record that Atelier writes has no trailing spaces or tabs on any line, no trailing blank lines at EOF, and ends in a single newline when non-empty.
- [x] A no-op write of an unchanged record leaves the existing file on disk byte-identical.
- [x] Running `atelier submit` (on an item, mission, or backlog branch) silently normalizes any `.atelier/` Markdown file changed on the branch before committing/pushing, while `atelier verdict` trims only the files it writes (never leaving unrelated modified files in a reviewer's checkout), and neither `atelier check` nor the `pre-commit` hook refuses on whitespace.
- [x] Post-approval requirements comparison (`Goal`, `Done when`, and `Scope`) ignores trailing horizontal whitespace per line and trailing blank lines, so normalizing a legacy approved item during a post-approval edit does not block `atelier merge`.
- [x] Unit and CLI integration tests prove: a `Report` written with a trailing blank line is trimmed; trailing spaces inside and outside fenced code blocks are trimmed; an untouched legacy record stays byte-identical on no-op write; `verdict` leaves unrelated files untouched; and a legacy approved item with trailing whitespace in `Goal` or `Scope` merges cleanly after post-approval normalization.

## Scope

Record rendering, storage, requirements comparison, `submit`, `verdict`, and their tests across `crates/atelier-core/` and `crates/atelier-cli/` (see `.atelier/missions/atelier-wrwr/architecture.md`).

## Report

Item, mission, and review writes trim trailing spaces and tabs, including
inside fenced examples, and end nonempty records with one newline. A no-op
store write preserves the original bytes. The approval check applies the
same whitespace rules to Goal, Done when, and Scope.

Item, mission, and backlog submissions include whitespace fixes for Markdown
changed since the branch forked. Item submissions also trim new and edited
Markdown in the item's directory. The mission lead confirmed that if a
committed file outside that directory needs trimming and also has local
edits, submit must name the path and stop before writing. Tests cover both
staged and unstaged edits. Verdict writes and normalizes only its own records.

Formatting, Clippy, and `atelier check` passed. All 515 enabled Rust
workspace tests passed. Coverage includes the three submission paths, a
clean merge after normalizing legacy approved requirements, and acceptance
of legacy whitespace by both `atelier check` and the pre-commit hook.
The existing 200-branch timing test is ignored by default.

### Responses

- 1-ylv5.1: fixed in 65f3b317e
