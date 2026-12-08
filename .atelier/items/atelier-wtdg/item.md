---
schema: atelier.item
schema_version: 3
id: atelier-wtdg
title: Scope merge checks by git diff for components and root config, with truthful ran/skipped reporting
status: building
mission: atelier-8sic
labels: []
priority: high
blocked_by:
- atelier-g0o7
implementers:
- thread:delegated-task:command%3Amcp%3Acd8001c6-b152-4627-b4b9-2b0887d0990d%3Adelegate-task%3A5fb71103-5387-4208-864c-d34fb28d0f33
ready: null
trivial: null
caused_by: null
created_at: 2026-12-08T22:11:25.442131139Z
---

## Goal

Use the component model from `atelier-g0o7` to replace the temporary fail-closed guard with real diff-scoped merge checks in `atelier merge` and `atelier status`, validating the merged component catalog, supporting component `setup` and `cwd`, skipping `MergedCheckout` creation when zero checks apply, ensuring unambiguous `ATELIER_SKIP` check identities, and reporting passed, skipped, and failed checks truthfully.

## Done when

- [ ] Root `[[merge_check]]` extensions (`name`, `cwd`, `paths`) and component loading/execution (`components = true`) activate independently: a repository with a named or path-scoped root check, present `atelier-component.toml` files, and `components = false` runs only its root checks and never activates component setup or checks.
- [ ] `atelier merge` validates the merged tree's combined component catalog (even when zero configured checks apply), refusing concurrent branches that independently add duplicate component `name`s under different directories.
- [ ] When `components = true` at `base_tip`, `atelier merge` loads descriptors from `base_tip` (skipping a base-tip component removed/moved on the branch whose descriptor no longer exists at that path in the merged tree) plus newly added/moved descriptors from the merged tree, computes changed paths via `git diff --no-renames --name-only <base_tip> <merged_commit>`, and fails closed if diff computation fails.
- [ ] Editing `.atelier/config.toml` triggers all checks; editing a component's `atelier-component.toml` triggers that component's checks and counts as code (never record-only); deletions and moves match both old and new paths.
- [ ] When zero checks are selected, `merge` skips creating `MergedCheckout` completely and reports how many checks were skipped; when checks are selected, `merge` runs root checks in config order and affected components in sorted name order, running each component's `setup` commands once in its directory before its selected `merge_check`s.
- [ ] Failures and `ATELIER_SKIP` use unambiguous check identities (root: slug `name` or `run`; component: `<component>:<name>` or `<component>:<run>`, and `<component>:setup` for setup failures), and `Skip::pass_naming` guarantees a reason naming one check (including root/component prefix overlaps such as `desk` vs `desk:tests`, or reserved `setup`) can never pass another check, while preserving existing unscoped root `ATELIER_SKIP="<run>: <reason>"`.
- [ ] `atelier status` (on an approved item, forecasting via virtual `merge-tree` against `base_tip` with `merge-base..HEAD` fallback so it agrees with `merge` on a diverged branch), `atelier merge` stdout, and the merge commit message distinguish ran/passed checks from skipped (unaffected) checks and failed-but-skipped (`ATELIER_SKIP`) checks—never listing a skipped check as passed.
- [ ] Deterministic integration tests cover independent root vs. component activation, merged-tree duplicate-name refusal, moved/deleted components, `setup`/`cwd`, skipped-checkout, fail-closed diff, base-tip tamper-resistance, `status` parity on diverged branches, and unambiguous `ATELIER_SKIP` prefix-overlap cases; `cargo fmt -- --check`, `cargo clippy --all-targets -- -D warnings`, `cargo nextest run --workspace`, `target/debug/atelier check`, and `./evals/agent-factory/test.sh target/debug/atelier` pass.

## Scope

In: `crates/atelier-core/` (check selection helpers, `skip.rs` unambiguous matching), `crates/atelier-cli/src/merge.rs`, `crates/atelier-cli/src/output.rs`, `crates/atelier-cli/src/commands.rs` (`status` gates), and integration tests.
Out: Review brief injection (`atelier-s74c`), `atelier affected`/`show`/`log` (`atelier-nxxq`), build/compile artifact caching (no-go), and dogfooding/docs (`atelier-8zsg`).
