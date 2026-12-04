---
schema: atelier.item
schema_version: 3
id: atelier-7xbs
title: Auto-trim trailing whitespace and blank lines in .atelier/ records
status: open
mission: atelier-wrwr
labels: []
priority: high
blocked_by: []
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-11-19T04:10:35.902977411Z
---

## Goal

Eliminate trailing whitespace and trailing blank lines in `.atelier/` Markdown records automatically on write and before push/submit/verdict, so records never fail host `git diff --check` checks (`atelier-ogpg`, `atelier-knx8`, `atelier-9f7b`, `atelier-s63j`, `atelier-wlyn`, `atelier-b9o6`) while keeping untouched legacy records byte-identical and preserving post-approval requirements checks. This is the Walking Skeleton for mission `atelier-wrwr`.

## Done when

- [ ] `crates/atelier-core/src/records/document.rs` keeps `split` and `join` lossless and adds a body whitespace normalization helper (`normalize_markdown`) that trims trailing horizontal spaces/tabs per line, removes trailing blank lines at EOF, and ensures non-empty text ends in a single `\n`.
- [ ] `render_item`, `render_mission`, and `render_review` normalize their Markdown bodies while `Store::write_item` preserves its semantic no-op guard so untouched legacy files are not rewritten.
- [ ] A shared checkout helper normalizes branch-changed `.atelier/**/*.md` files (excluding `config.toml`) and is invoked before commit/push in `commands::submit` (item, mission, and backlog branches) and `review::verdict` (item and plan reviews); `check` and the `pre-commit` hook do not refuse on whitespace.
- [ ] Post-approval requirements comparison (`Goal`, `Done when`, `Scope` in `crates/atelier-core/src/actions.rs`) ignores trailing horizontal whitespace per line and trailing blank lines, so normalizing a legacy approved item during a post-approval edit does not falsely trigger `ChangedRequirements`.
- [ ] Unit and CLI integration tests cover: a `Report` written with a trailing blank line, trailing spaces inside and outside fences, an untouched legacy record remaining byte-identical on no-op write, and a legacy approved item with trailing whitespace in `Goal`/`Scope` merging cleanly after post-approval normalization.

## Scope

`crates/atelier-core/src/records/{document,store,mod}.rs`, `crates/atelier-core/src/actions.rs`, `crates/atelier-cli/src/{commands,review}.rs`, and their tests.
