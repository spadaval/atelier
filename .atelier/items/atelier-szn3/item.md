---
schema: atelier.item
schema_version: 3
id: atelier-szn3
title: Switch the root merge checks to Bun and port component-scoped checks before the Rust removal
status: building
mission: atelier-lbf7
labels: []
priority: medium
blocked_by:
- atelier-2463
implementers:
- thread:delegated-task:command%3Amcp%3A631779df-f873-40c3-bce2-bea7b8419eb5%3Adelegate-task%3Abcd4b6f3-8caa-47b4-850c-aa3d1f46d7fb
ready: null
trivial: null
caused_by: null
created_at: 2026-12-12T07:09:19.407456463Z
---

## Goal

Cross the build boundary in order (architecture.md): land working Bun merge checks while the Cargo checks still pass, route CI to the `ts` job when what it builds changes, and port component-scoped checks, so the Rust workspace can be removed later without breaking the merge that removes it.

## Done when

- [ ] Switch this repository's root merge checks in `.atelier/config.toml` to tested Bun equivalents that run in a clean merged tree without a developer's node_modules, while the Cargo checks still pass. Do not weaken what the installed tracker checks, and keep full CI on active Rust code.
- [ ] Make the `ts` CI job run when `ts/` or the Markdown the build embeds (`skills/agent-factory/`) changes (`scripts/ci-jobs.sh`), and give `ts/` an `atelier-component.toml`, with `crates/atelier-cli/tests/dogfood_components.rs` updated to match.
- [ ] Port component-scoped merge checks (`atelier-component.toml`, diff-scoped selection, the merged tree's descriptors validated on every merge, setup per component) as the Rust tool behaves now, with its tests. Do not decide atelier-w3cd: a component the branch moves, renames or deletes behaves as it does today and is reported.

## Scope

`.atelier/config.toml`'s merge checks, `scripts/ci-jobs.sh`, `.github/workflows/ci.yml`, component descriptors, and `ts/packages/delivery`'s check selection. Not the removal of the Rust workspace, which is atelier-k2if's.
