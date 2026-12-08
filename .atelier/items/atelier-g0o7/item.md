---
schema: atelier.item
schema_version: 3
id: atelier-g0o7
title: Add in-tree component descriptors, base-tip discovery with .git JSON cache, and atelier check validation
status: building
mission: atelier-8sic
labels: []
priority: high
blocked_by: []
implementers:
- thread:delegated-task:command%3Amcp%3Aee78f850-42e5-4108-94b8-17a635cbdb28%3Adelegate-task%3A0297458c-e552-4f3c-a626-2ca60b208d77
ready: null
trivial: null
caused_by: null
created_at: 2026-12-08T22:11:25.357874234Z
---

## Goal

Deliver the standalone walking skeleton of mission `atelier-8sic`: add the `components = true` opt-in and extended optional `MergeCheck` fields (`name`, `cwd`, `paths`) to `.atelier/config.toml`, define the in-tree `atelier-component.toml` model and `globset` matcher, implement commit-pinned discovery with an untracked `.git/` versioned tree-OID JSON index cache, validate component descriptors in `atelier check` and the `pre-commit` hook, and refuse merges that rely on unimplemented component or root `cwd`/`paths` policy until `atelier-wtdg` lands. See `.atelier/missions/atelier-8sic/architecture.md` and `decisions.md`.

## Done when

- [ ] `Config` in `crates/atelier-core/src/model/config.rs` supports optional `components: bool` (default `false`, omitted when `false` on serialization) and `MergeCheck` supports optional slug `name`, `cwd`, and `paths` while preserving `deny_unknown_fields` and byte-identical rendering of existing configs.
- [ ] `atelier-core` parses and validates `atelier-component.toml` (`schema_version = 3`, slug `name`, optional `description`, `lifecycle` (`experimental` | `production` | `deprecated`), `watch`, `setup`, `[review]` with `guidance` and component-dir-relative `docs`, and `[[merge_check]]` with slug `name` forbidding `"setup"`, `run`, `cwd`, `paths`, all with `deny_unknown_fields`) and rejects root-level `atelier-component.toml`.
- [ ] A `globset`-backed path matcher evaluates each component's implicit `<component-dir>/**` plus positive/negated (`!`) `watch` globs (including overlapping/nested components and per-check `paths` narrowing) and resolves `review.docs` and `cwd` strictly within the repository root (rejecting leading `/` and `..` escapes).
- [ ] Commit-pinned discovery discovers `atelier-component.toml` via `git ls-tree` + `CommitReader` and caches parsed descriptors in an untracked `<git-common-dir>/atelier-components-cache.json` keyed by `(cache_version, tree_oid)` (bounded to 16 entries), with atomic temp-file replacement and silent fallback on cache miss, version mismatch, corruption, or read-only errors.
- [ ] `atelier check` and the `pre-commit` hook validate all `atelier-component.toml` files present in the checkout/index (unique component names, slug-validated check names forbidding `"setup"` on component checks, valid globs/cwds, non-empty setup/run commands, unique check identities, existing `review.docs`, and valid `Config.merge_checks` `name`/`cwd`/`paths`), while leaving repositories with no components and `components = false` unchanged.
- [ ] Until `atelier-wtdg` implements execution, `atelier merge` fails closed (refuses cleanly) whenever `base_tip`'s `config.toml` sets `components = true` or any root `[[merge_check]]` sets `cwd` or `paths`, so no intermediate revision can accept new merge policy and silently omit or mis-run it.
- [ ] Deterministic unit and integration tests cover parsing, `globset` matching, overlapping nested components, `.git/` cache hit/miss/version-mismatch/corruption fallback, `atelier check` / `pre-commit` refusals, and the fail-closed `merge` guard; `cargo fmt -- --check`, `cargo clippy --all-targets -- -D warnings`, `cargo nextest run --workspace`, `target/debug/atelier check`, and `./evals/agent-factory/test.sh target/debug/atelier` pass.

## Scope

In: `Cargo.toml` (`globset` workspace dep), `crates/atelier-core/` (config model, component model, glob matching, discovery, `.git/` JSON cache, validation), `crates/atelier-cli/src/check.rs`, the temporary fail-closed guard in `crates/atelier-cli/src/merge.rs`, and tests.
Out: Wiring scoped check execution in `merge.rs`/`status` (`atelier-wtdg`), injecting review guidance in `review.rs` (`atelier-s74c`), `atelier affected`/`show`/`log` (`atelier-nxxq`), and dogfooding/docs/evals (`atelier-8zsg`).
