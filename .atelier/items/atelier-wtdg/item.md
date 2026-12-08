---
schema: atelier.item
schema_version: 3
id: atelier-wtdg
title: Scope merge checks by git diff for components and root config, with truthful ran/skipped reporting
status: open
mission: atelier-8sic
labels: []
priority: high
blocked_by:
- atelier-g0o7
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-08T22:11:25.442131139Z
---

## Goal

Use the component model from `atelier-g0o7` to scope merge checks by `git diff --no-renames` in `atelier merge` and `atelier status`, supporting component `setup` and `cwd`, skipping `MergedCheckout` creation when zero checks apply, qualifying `ATELIER_SKIP` check identities, and reporting passed, skipped, and failed checks truthfully.

## Done when

- [ ] When `components = true` at `base_tip` (or root `[[merge_check]]` defines `paths`/`cwd`/`name`), `atelier merge` loads descriptors from `base_tip` plus any newly added `atelier-component.toml` on the branch, computes changed paths via `git diff --no-renames --name-only <base_tip> <merged_commit>`, and fails closed if diff computation fails.
- [ ] Editing `.atelier/config.toml` triggers all checks; editing a component's `atelier-component.toml` triggers that component's checks and counts as code (never record-only); deletions and moves match both old and new paths.
- [ ] When zero checks are selected, `merge` skips creating `MergedCheckout` completely and reports how many checks were skipped; when checks are selected, `merge` runs root checks in config order and affected components in sorted name order, running each component's `setup` commands once in its directory before its selected `merge_check`s.
- [ ] Failures and `ATELIER_SKIP` use unambiguous check identities (root: `name` or `run`; component: `<component>:<name>` or `<component>:<run>`, and `<component>:setup` for setup failures), preserving backward compatibility with existing unscoped root `ATELIER_SKIP="<run>: <reason>"`.
- [ ] `atelier status` (on an approved item), `atelier merge` stdout, and the merge commit message distinguish ran/passed checks from skipped (unaffected) checks and failed-but-skipped (`ATELIER_SKIP`) checks—never listing a skipped check as passed.
- [ ] Deterministic integration tests cover all selection, setup, `cwd`, skipped-checkout, fail-closed, newly-added-component, base-tip tamper-resistance, and qualified-skip cases; `cargo fmt -- --check`, `cargo clippy --all-targets -- -D warnings`, `cargo nextest run --workspace`, `target/debug/atelier check`, and `./evals/agent-factory/test.sh target/debug/atelier` pass.

## Scope

In: `crates/atelier-core/` (check selection helpers), `crates/atelier-cli/src/merge.rs`, `crates/atelier-cli/src/output.rs`, `crates/atelier-cli/src/commands.rs` (`status` gates), and integration tests.
Out: Review brief injection (`atelier-s74c`), `atelier affected`/`show`/`log` (`atelier-nxxq`), build/compile artifact caching (no-go), and dogfooding/docs (`atelier-8zsg`).
