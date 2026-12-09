---
schema: atelier.item
schema_version: 3
id: atelier-8zsg
title: Dogfood component descriptors in atelier, update docs and Agent Factory skill, and add eval coverage
status: building
mission: atelier-8sic
labels: []
priority: medium
blocked_by:
- atelier-wtdg
- atelier-s74c
- atelier-nxxq
implementers:
- thread:delegated-task:command%3Amcp%3A3f31b81b-14b2-46b8-97a7-4246fc74a7f5%3Adelegate-task%3Ad1187707-3825-4f6a-8f14-197e089c6b6c
ready: null
trivial: null
caused_by: null
created_at: 2026-12-08T22:11:25.691790231Z
---

## Goal

Dogfood in-tree `atelier-component.toml` descriptors across `atelier`'s own subsystems (with an automated scratch-repo test proving selection and review guidance work against the real descriptors), bring all product/design docs and `skills/agent-factory/` into sync with the shipped component feature, and add deterministic eval harness coverage—while keeping `components = true` off in `atelier/.atelier/config.toml` until rollout item `atelier-oz72`.

## Done when

- [ ] `atelier` carries valid `atelier-component.toml` descriptors for its own subsystems (`crates/atelier-core`, `crates/atelier-cli`, `crates/atelier-desk`, `desk`, `t3-extension`, `evals/agent-factory`), encoding their real `watch` edges (such as `desk/src/api/**` and `Cargo.lock`), fast local `merge_check`s matching today's `.atelier/config.toml` (e.g. `cargo fmt -- --check` and `cargo metadata --locked --format-version 1 > /dev/null` for Rust—not cold full `cargo nextest run` builds in fresh worktrees), and concise review guidance/doc pointers—passing `target/debug/atelier check` cleanly while leaving `components = true` unset in `atelier/.atelier/config.toml` until `atelier-oz72`.
- [ ] A deterministic Rust integration test copies this repository's real `atelier-component.toml` descriptors into a scratch Git repository with `components = true` enabled and asserts that component/check selection and `atelier review` brief injection match the scenarios covered by `scripts/ci-jobs.test.sh` (e.g. `desk/src/api/` triggers Rust checks, `Cargo.lock` triggers Rust/extension, docs-only skips code checks).
- [ ] `docs/product.md`, `docs/design.md` (including `## Decisions`), `AGENTS.md`, `README.md`, and `skills/agent-factory/` (`roles/reviewer.md`, `roles/implementer.md`, `roles/planner.md` as appropriate, keeping symlinked skill wording compatible both with repos where `components = true` is unset and with installed 0.10.0 binaries that do not yet have `atelier affected` or `log --component`) accurately document `atelier-component.toml`, `components = true`, diff-scoped merge checks, `.git/` cache behavior, review guidance injection, and `atelier affected` / `log --component`.
- [ ] `evals/agent-factory/` includes deterministic fixture-tested coverage verifying that component review guidance appears in the brief and component-scoped merge checks run/skip truthfully without breaking existing scenarios.
- [ ] `cargo fmt -- --check`, `cargo clippy --all-targets -- -D warnings`, `cargo nextest run --workspace`, `target/debug/atelier check`, `git diff --check`, and `./evals/agent-factory/test.sh target/debug/atelier` all pass.

## Scope

In: `atelier-component.toml` files in `atelier`'s subsystems, scratch-repo dogfood test in `crates/atelier-cli/tests/`, `docs/product.md`, `docs/design.md`, `AGENTS.md`, `README.md`, `skills/agent-factory/`, and `evals/agent-factory/`.
Out: Setting `components = true` in `atelier/.atelier/config.toml` (`atelier-oz72`), editing `.github/workflows/ci.yml` or deleting `scripts/ci-jobs.sh`, installing host binaries, updating `astromech`'s `ATELIER_REV` pin, or bumping workspace version (handled in the closing rollout item).
