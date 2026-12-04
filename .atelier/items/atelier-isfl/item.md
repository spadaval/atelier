---
schema: atelier.item
schema_version: 3
id: atelier-isfl
title: Dual-read structured YAML front matter with config-gated writers and partial readability
status: open
mission: atelier-wrwr
labels: []
priority: high
blocked_by:
- atelier-7xbs
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-04T04:04:35.748981482Z
---

## Goal

Add the core schema, dual-read decoders, validation, and config-gated structured YAML front-matter writers in `atelier-core` so machine-read state (`responses`, `dropped_reason`, `findings` metadata & settlements) can live in typed YAML front matter while keeping every existing host record readable with zero conversion and preserving partial readability (`atelier-zc9b`) and Git-history integrity. See `.atelier/missions/atelier-wrwr/architecture.md` and `decisions.md`.

## Done when

- [ ] `Config` (`crates/atelier-core/src/model/config.rs`) gains optional `structured_front_matter: bool` (`#[serde(default, skip_serializing_if = "is_false")]`), keeping `SchemaVersion` at `3` and preserving `#[serde(deny_unknown_fields)]`.
- [ ] `Item`, `Mission`, and `Review` gain presence-aware optional front-matter fields (`Item::responses`, `Item::dropped_reason`, `Mission::dropped_reason`, `Mission::responses`, `Review::findings`) omitted on write when `None`, preserving explicit `[]` as `Some(vec![])` and rejecting explicit `null` for list fields.
- [ ] Dual-read decoders in `ItemDir`, `MissionDir`, and `ReviewFile` read structured YAML when `Some(_)` and fall back to legacy `body.rs` when `None`; malformed entries inside YAML `responses`/`findings` preserve partial readability with path-qualified `Problem` diagnostics (so `status`/`show`/Desk remain readable while `validate`/`verdict`/`merge` refuse); conflicts where both YAML and legacy Markdown carry differing entries are refused naming both sources.
- [ ] Config-gated writer helpers in `atelier-core` emit typed YAML (migrating valid legacy entries of that field and removing recognized legacy metadata lines while preserving Markdown prose and `## Finding <k>: <title>` headings) when `structured_front_matter = true`, and emit legacy format when `false` (including a dual-read fallback for mission plan responses so `atelier-wurt` works before `structured_front_matter = true` is flipped on `atelier`). `body::written("Report"|"Result")` handles records whose responses or drop reason moved to front matter accurately.
- [ ] Deterministic unit and Git-history tests verify: (a) conditional verdict commit anchoring (`Repo::unfixed`) across legacy verdict + YAML response and YAML verdict + YAML response; (b) `git::approved_at` and `pace.rs` across YAML findings and canonical `verdict:` lines; (c) `log.rs` across legacy→YAML format transitions with zero duplicate `Settle`/`Drop` events and zero passed-over blobs.

## Scope

`crates/atelier-core/` (`model/`, `records/`, `actions.rs`, `conditional.rs`, `review.rs`, `disputed.rs`, `log.rs`, `pace.rs`, `repo.rs`, `plan.rs`, `show.rs`, `say.rs`) and its tests.
