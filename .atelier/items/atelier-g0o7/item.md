---
schema: atelier.item
schema_version: 3
id: atelier-g0o7
title: Add in-tree component descriptors, base-tip discovery with .git JSON cache, and atelier check validation
status: open
mission: atelier-8sic
labels: []
priority: high
blocked_by: []
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-08T22:11:25.357874234Z
---

## Goal

Deliver the standalone walking skeleton of mission `atelier-8sic`: add the `components = true` opt-in and extended optional `MergeCheck` fields (`name`, `cwd`, `paths`) to `.atelier/config.toml`, define the in-tree `atelier-component.toml` model and glob matcher, implement commit-pinned discovery with an untracked `.git/` tree-OID JSON index cache, and validate component descriptors in `atelier check` and the `pre-commit` hook. See `.atelier/missions/atelier-8sic/architecture.md` and `decisions.md`.

## Done when

- [ ] `Config` in `crates/atelier-core/src/model/config.rs` supports optional `components: bool` (default `false`, omitted when `false` on serialization) and `MergeCheck` supports optional `name`, `cwd`, and `paths` while preserving `deny_unknown_fields` and byte-identical rendering of existing configs.
- [ ] `atelier-core` parses and validates `atelier-component.toml` (`schema_version = 3`, slug `name`, optional `description`, `lifecycle` (`experimental` | `production` | `deprecated`), `watch`, `setup`, `[review]` with `guidance` and `docs`, and `[[merge_check]]` with `name`/`run`/`cwd`/`paths`, all with `deny_unknown_fields`) and rejects root-level `atelier-component.toml`.
- [ ] A deterministic path/glob matcher evaluates each component's implicit `<component-dir>/**` plus positive/negated (`!`) `watch` globs (supporting `*`, `**`, `?`, overlapping/nested components, and per-check `paths` narrowing) and resolves `review.docs` and `cwd` safely inside the repository root (rejecting `..` escapes).
- [ ] Commit-pinned discovery discovers `atelier-component.toml` via `git ls-tree` + `CommitReader` and caches parsed descriptors in an untracked `<git-common-dir>/atelier-components-cache.json` keyed by `<commit>^{tree}` OID, with atomic temp-file replacement and silent fallback on cache miss, corruption, or read-only errors.
- [ ] `atelier check` and the `pre-commit` hook validate all `atelier-component.toml` files in the checkout/index (unique names, valid slugs, valid globs/cwds, non-empty setup/run commands, unique check identifiers per component, existing `review.docs`, and valid `Config.merge_checks` `cwd`/`paths`), while leaving repositories with no components and `components = false` unchanged.
- [ ] Deterministic unit and integration tests cover parsing, glob matching, overlapping nested components, `.git/` cache hit/miss/corruption fallback, and `atelier check` / `pre-commit` refusals; `cargo fmt -- --check`, `cargo clippy --all-targets -- -D warnings`, `cargo nextest run --workspace`, `target/debug/atelier check`, and `./evals/agent-factory/test.sh target/debug/atelier` pass.

## Scope

In: `crates/atelier-core/` (config model, component model, glob matching, discovery, `.git/` JSON cache, validation) and `crates/atelier-cli/src/check.rs` + tests.
Out: Wiring scoped check execution in `merge.rs`/`status` (`atelier-wtdg`), injecting review guidance in `review.rs` (`atelier-s74c`), `atelier affected`/`show`/`log` (`atelier-nxxq`), and dogfooding/docs/evals (`atelier-8zsg`).
