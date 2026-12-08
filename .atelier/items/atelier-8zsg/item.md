---
schema: atelier.item
schema_version: 3
id: atelier-8zsg
title: Dogfood component descriptors in atelier, update docs and Agent Factory skill, and add eval coverage
status: open
mission: atelier-8sic
labels: []
priority: medium
blocked_by:
- atelier-wtdg
- atelier-s74c
- atelier-nxxq
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-08T22:11:25.691790231Z
---

## Goal

Dogfood in-tree `atelier-component.toml` descriptors across `atelier`'s own subsystems, bring all product/design docs and `skills/agent-factory/` into sync with the shipped component feature, and add deterministic eval harness coverage—while keeping `components = true` off in `atelier/.atelier/config.toml` until host binaries and CI pins are upgraded.

## Done when

- [ ] `atelier` carries valid `atelier-component.toml` descriptors for its own subsystems (`crates/atelier-core`, `crates/atelier-cli`, `crates/atelier-desk`, `desk`, `t3-extension`, `evals/agent-factory`), encoding their real `watch` edges (such as `desk/src/api/**` and `Cargo.lock`), scoped `merge_check`s, and concise review guidance/doc pointers—passing `target/debug/atelier check` cleanly while leaving `components = true` unset in `atelier/.atelier/config.toml` so older installed host binaries stay unbroken until rollout.
- [ ] `docs/product.md`, `docs/design.md` (including `## Decisions`), `AGENTS.md`, `README.md`, and `skills/agent-factory/` (`roles/reviewer.md`, `roles/implementer.md`, `roles/planner.md` as appropriate, keeping wording compatible with repos that have not opted into `components = true`) accurately document `atelier-component.toml`, `components = true`, diff-scoped merge checks, `.git/` cache behavior, review guidance injection, and `atelier affected` / `log --component`.
- [ ] `evals/agent-factory/` includes deterministic fixture-tested coverage verifying that component review guidance appears in the brief and component-scoped merge checks run/skip truthfully without breaking existing scenarios.
- [ ] `cargo fmt -- --check`, `cargo clippy --all-targets -- -D warnings`, `cargo nextest run --workspace`, `target/debug/atelier check`, `git diff --check`, and `./evals/agent-factory/test.sh target/debug/atelier` all pass.

## Scope

In: `atelier-component.toml` files in `atelier`'s subsystems, `docs/product.md`, `docs/design.md`, `AGENTS.md`, `README.md`, `skills/agent-factory/`, and `evals/agent-factory/`.
Out: Setting `components = true` in `atelier/.atelier/config.toml`, editing `.github/workflows/ci.yml` or deleting `scripts/ci-jobs.sh`, installing host binaries, updating `astromech`'s `ATELIER_REV` pin, or bumping workspace version (handled in the closing rollout item).
