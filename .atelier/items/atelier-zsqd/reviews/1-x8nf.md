---
schema: atelier.review
schema_version: 3
round: 1
commit: 169b02d1a1ab0032cf6be6b6388bd68c112a79e4
reviewers:
- thread:delegated-task:command%3Amcp%3Adff309b4-c045-4eaf-a362-2dee102c70b5%3Adelegate-task%3A78308322-b9a0-4859-806d-5b584e967733
model: gpt-6.1-sol
verdict: conditional
created_at: 2026-12-12T19:47:47.001399002Z
---

## Summary

Reviewed `master...169b02d1a1ab0032cf6be6b6388bd68c112a79e4` against the Goal, each Done when line, Scope and Report. Checked the workspace deletion, all remaining workflows, CI routing, component descriptors, the ported dogfood test, parity recording and replay, retired comparisons, and documentation. The diff changes no TypeScript production behavior. Git history confirms 694df136d is the last workspace change on master.

Local checks passed, one command at a time:

- `scripts/ci-jobs.test.sh`: 45 cases.
- From `ts/`, `bun test packages/cli/test/dogfood.test.ts`: 6 tests.
- From `ts/`, `bun test packages/core/test/baseline.test.ts`: 3 tests, comparing 18 items and 3 statuses against the record. The same file passed against the installed `atelier 0.10.0` through `ATELIER_BASELINE`.
- Temporary copies of the parity record with a changed status and a missing answer each failed the baseline test with the expected diagnostic.
- From `ts/`, `bun run typecheck`, `bun install --frozen-lockfile`, and `bun packages/cli/src/main.ts check --repo .. --at HEAD`; the latter validated all four component descriptors.
- The installed `atelier 0.10.0` passed `atelier check`, and `git diff --check` passed.

The recorded evidence remains readable and the retired comparisons are listed. The cutover kit's dependency on a historical checkout is explicitly documented. The two documentation omissions below remain within this item's removal scope. Both have a specified text-only outcome verifiable from the follow-up diff, so the verdict is conditional.

The full suites, release builds, extension bundle test, and actual merge were not rerun on this memory-limited host. The PR tool returned “This thread's project has no recognised remote. Pass host or url.”, so I could not independently verify the Report's GitHub run results. The Report's CI results are not presented here as locally reproduced evidence.

## Finding 1: The product spec still directs readers to deleted components
Recommendation: fix now

`docs/product.md:1127` describes this checkout as six parts including `crates/atelier-core`, `crates/atelier-cli` and `crates/atelier-desk`. At line 1133 it points to `crates/atelier-cli/tests/dogfood_components.rs` as the test proving the descriptors. This change deletes all four paths. Unlike the Cargo examples for other projects, this paragraph describes Atelier itself and has no historical qualifier. Readers following the product spec therefore get a component map and verification path that no longer exist.

Accepted outcome, verifiable from the diff alone: update this paragraph to list the four remaining directories (`ts`, `desk`, `t3-extension`, `evals/agent-factory`) and name `ts/packages/cli/test/dogfood.test.ts` as the descriptor/CI comparison test, preserving the explanation that `components = true` has not yet been enabled.

## Finding 2: The TypeScript README still says CI runs Cargo
Recommendation: fix now

`ts/README.md:230` still describes atelier-zsqd as a future workspace removal; lines 233–234 say “Until then CI's Rust job runs `cargo fmt -- --check`.” This branch removes that job and its toolchain. The passage contradicts the new CI description immediately above it and leaves the old Cargo guidance in the documentation this item is meant to update.

Accepted outcome, verifiable from the diff alone: describe atelier-nuag's merge-check removal and atelier-zsqd's workspace removal as completed history, and remove the claim that the current CI runs a Rust job or `cargo fmt -- --check`. The existing description of the two Bun merge checks should remain.
