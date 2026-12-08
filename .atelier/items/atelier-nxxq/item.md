---
schema: atelier.item
schema_version: 3
id: atelier-nxxq
title: Add atelier affected and diff-derived component views in show and log
status: open
mission: atelier-8sic
labels: []
priority: medium
blocked_by:
- atelier-g0o7
- atelier-wtdg
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-08T22:11:25.609937489Z
---

## Goal

Expose diff-derived component footprints across CLI inspection commands—adding `atelier affected [<base> [<head>]] [--json]` for CI/tooling reuse and surfacing touched components in `atelier show` and `atelier log --component <name>`—with zero new fields on `item.md` or `mission.md`.

## Done when

- [ ] `atelier affected [<base> [<head>]] [--json]` evaluates the same component and check selection logic as `atelier merge` (defaulting `<base>` to `base_tip` and `<head>` to `HEAD`, using `--no-renames` and failing closed on diff errors) and prints affected components, selected checks, and skipped check counts in both human-readable and `--json` forms.
- [ ] When `components = true`, `atelier show <item>` displays a diff-derived `Components:` line (sorted touched component names) for started and merged items without modifying item record schemas.
- [ ] `atelier log --component <name>` filters item history to items whose merge diff (or active branch diff) touched component `<name>` (matched against `base_tip` descriptors), refusing clearly if `<name>` is unknown or components are not enabled.
- [ ] Deterministic integration tests cover `atelier affected` (text and `--json`, matching `merge` selection), `show` component lines on started and merged items, and `log --component` filtering; `cargo fmt -- --check`, `cargo clippy --all-targets -- -D warnings`, `cargo nextest run --workspace`, `target/debug/atelier check`, and `./evals/agent-factory/test.sh target/debug/atelier` pass.

## Scope

In: `crates/atelier-core/` (log/show diff-derived component helper), `crates/atelier-cli/src/main.rs`, `crates/atelier-cli/src/commands.rs`, `crates/atelier-cli/src/history.rs`, `crates/atelier-cli/src/view_output.rs`, and integration tests.
Out: Adding `components:` frontmatter to `item.md` or `mission.md` (no-go), Desk UI pages, and replacing `.github/workflows/ci.yml`'s `scripts/ci-jobs.sh` (deferred until post-release binary rollout).
