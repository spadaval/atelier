---
schema: atelier.item
schema_version: 3
id: atelier-nxxq
title: Add atelier affected and diff-derived component views in show and log
status: building
mission: atelier-8sic
labels: []
priority: medium
blocked_by:
- atelier-g0o7
- atelier-wtdg
implementers:
- thread:delegated-task:command%3Amcp%3Aa2aae27c-71fa-43fe-b823-112281f40b60%3Adelegate-task%3Aa0b1ca92-6f45-486e-827a-00c87c71e4e9
ready: null
trivial: null
caused_by: null
created_at: 2026-12-08T22:11:25.609937489Z
---

## Goal

Expose diff-derived component footprints across CLI inspection commands—adding `atelier affected [<base> [<head>]]` (plain line-oriented output, no `--json`, keeping ADR 0022) and surfacing touched components in `atelier show` and `atelier log --component <name>`—with zero new fields on `item.md` or `mission.md`.

## Done when

- [ ] `atelier affected [<base> [<head>]]` evaluates the same component and check selection logic as `atelier merge` in plain line-oriented output (no `--json` flag): when invoked with no revision arguments, it forecasts the current branch's net merge delta (virtual `git merge-tree <base_tip> HEAD` diffed against `<base_tip>`, falling back to `merge-base..HEAD` on conflict) so it matches `atelier merge` and `atelier status` on a diverged cleanly mergeable branch; when invoked with explicit `<base> [<head>]`, it diffs `<base>..<head>` directly with `--no-renames` and fails closed on diff errors.
- [ ] When `components = true`, `atelier show <item>` displays a diff-derived `Components:` line (sorted touched component names) for started and merged items without modifying item record schemas.
- [ ] `atelier log --component <name>` filters item history to items whose merge diff (or active branch diff) touched component `<name>` (matched against `base_tip` descriptors), refusing clearly if `<name>` is unknown or components are not enabled.
- [ ] Deterministic integration tests cover `atelier affected` (branch-forecast parity with `merge` on a diverged cleanly mergeable branch where base added `api/file` and branch added `ui/file`, plus explicit two-revision mode), `show` component lines on started and merged items, and `log --component` filtering; `cargo fmt -- --check`, `cargo clippy --all-targets -- -D warnings`, `cargo nextest run --workspace`, `target/debug/atelier check`, and `./evals/agent-factory/test.sh target/debug/atelier` pass.

## Scope

In: `crates/atelier-core/` (log/show diff-derived component helper), `crates/atelier-cli/src/main.rs`, `crates/atelier-cli/src/commands.rs`, `crates/atelier-cli/src/history.rs`, `crates/atelier-cli/src/view_output.rs`, and integration tests.
Out: `--json` output mode (preserves ADR 0022), adding `components:` frontmatter to `item.md` or `mission.md` (no-go), Desk UI pages, and replacing `.github/workflows/ci.yml`'s `scripts/ci-jobs.sh` (deferred until post-release binary rollout).
