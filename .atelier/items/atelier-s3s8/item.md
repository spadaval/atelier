---
schema: atelier.item
schema_version: 3
id: atelier-s3s8
title: Add atelier respond, compile review findings to YAML on verdict, and route drops/settlements through structured writers
status: open
mission: atelier-wrwr
labels: []
priority: high
blocked_by:
- atelier-isfl
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-04T04:04:35.838331189Z
---

## Goal

Give agents and humans 100% tool-written structured front matter by adding `atelier respond`, compiling reviewer-written Markdown findings into typed YAML `findings:` inside `atelier verdict`, and routing all drop and deferred-finding settlement writes through the config-gated structured writers from `atelier-isfl`.

## Done when

- [ ] `atelier respond <finding> [--fixed [<commit>]] [--rebutted <fact>] [--not-built <reason>] [--declined <reason>]` works on item branches (`--fixed`, `--rebutted`, `--not-built`) and mission/backlog plan branches (`--fixed`, `--declined`), defaults `--fixed` to `HEAD`, is idempotent, replaces an existing response for that finding without clobbering malformed entries for other findings, validates immediately (finding exists & open, commit resolves on branch and strictly follows conditional verdict commit when answering a condition, single-line non-empty text), writes through the config-gated writer, and prints single-quoted CLI examples in guidance/status output.
- [ ] `atelier verdict` (item and plan reviews) validates the reviewer's Markdown draft and, when `structured_front_matter = true`, compiles findings into typed YAML `findings:` in front matter while removing recognized legacy metadata lines and keeping `## Summary` and `## Finding <k>: <title>` prose intact — ensuring reviewers never hand-edit YAML or trip on `Critical:`/`Important:` titles.
- [ ] `atelier drop` (items, missions, findings) and `atelier new --from` route through the config-gated structured writers, preserving `new --from`'s atomic paired write/rollback.
- [ ] CLI integration tests cover `atelier respond` (item & plan, `--fixed` default `HEAD`, idempotence, conditional verdict anchor check, replacement, both `structured_front_matter = false` and `true`), `atelier verdict` YAML compilation with `Critical:`/`Important:`/apostrophe/backtick titles, and structured `drop` / `new --from`.

## Scope

`crates/atelier-cli/src/{main,plan,review,commands,output}.rs`, any shared helpers in `crates/atelier-core/`, and `crates/atelier-cli/tests/`.
