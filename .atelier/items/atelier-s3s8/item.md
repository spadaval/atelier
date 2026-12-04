---
schema: atelier.item
schema_version: 3
id: atelier-s3s8
title: Add atelier respond for item and plan findings
status: building
mission: atelier-wrwr
labels: []
priority: high
blocked_by:
- atelier-7xbs
implementers:
- thread:delegated-task:command%3Amcp%3A5d096ad4-7f38-4d7e-ab43-e35a8e69fffc%3Adelegate-task%3A57116ed4-5672-4320-9849-f46c89e690f5
ready: null
trivial: null
caused_by: null
created_at: 2026-12-04T04:04:35.838331189Z
---

## Goal

Give implementers and planners a dedicated `atelier respond` command that writes canonical Markdown response lines and validates them immediately, eliminating hand-formatted malformed-response failures on items and establishing the backward-compatible `## Plan responses` section on missions needed for advisory round-2+ plan reviews. See `.atelier/missions/atelier-wrwr/architecture.md` and `decisions.md`.

## Done when

- [ ] `atelier respond <finding>` supports item findings (`--fixed [<commit>]`, `--rebutted <fact>`, `--not-built <reason>`) on item branches and mission plan findings (`--fixed [<commit>]`, `--declined <reason>`) on mission or backlog branches, refusing flags that do not apply to the target kind.
- [ ] `--fixed` defaults to the current `HEAD` commit; running `atelier respond` with an identical answer leaves the file untouched; answering a previously answered finding replaces only that finding's valid line without clobbering malformed lines for other findings.
- [ ] `atelier respond` validates immediately before writing: the finding exists and is open on the target item or mission, any `--fixed` commit resolves uniquely on the branch (and strictly follows the committed conditional verdict commit when answering a conditional approval), and `--rebutted`/`--not-built`/`--declined` text is non-empty and single-line.
- [ ] Plan answers are stored under a dedicated top-level `## Plan responses` section in `mission.md` (outside `## Result` and outside the frozen plan sections), and malformed lines there preserve partial readability in `status`/`show` while failing validation; a proposed mission with `## Plan responses` does not count as having `## Result` written on older 0.8.0/0.9.0 readers.
- [ ] CLI guidance and `status` output recommend `atelier respond` with single-quoted text examples; deterministic unit and CLI integration tests cover item responses, conditional-verdict commit checks, plan responses, idempotence, replacement beside malformed lines, and older-reader `## Result` safety.

## Scope

Core response parsing/validation in `crates/atelier-core/` and the new `respond` command and guidance text in `crates/atelier-cli/`, plus their tests.
