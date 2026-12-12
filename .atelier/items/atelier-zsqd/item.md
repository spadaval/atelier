---
schema: atelier.item
schema_version: 3
id: atelier-zsqd
title: Remove the Rust workspace and its CI, keeping the recorded parity evidence readable
status: approved
mission: atelier-lbf7
labels: []
priority: medium
blocked_by:
- atelier-43ls
- atelier-dmqp
- atelier-b5ms
- atelier-gfm4
- atelier-nuag
implementers:
- thread:delegated-task:command%3Amcp%3Aa3fc072a-0f3f-4efe-84e2-a200a09a3c0f%3Adelegate-task%3A769b63c5-9e84-4286-86ad-0d2cb549588d
ready: null
trivial: null
caused_by: null
created_at: 2026-12-12T14:34:36.958529498Z
---

## Goal

The repository builds, tests and ships without a Rust toolchain. The Rust workspace and every job, file and check that served it are gone, while what it proved stays readable.

## Done when

- [x] `crates/`, `Cargo.toml`, `Cargo.lock`, `rust-toolchain.toml`, `dist-workspace.toml`, Cargo entries in `.github/dependabot.yml` and the Rust jobs and steps in `.github/workflows/` are removed. `scripts/ci-jobs.sh` and its test no longer name a Rust job or path.
- [x] The parity comparisons that built a Rust baseline in CI keep their recorded results in the repository, readable without a Rust build, and the tests that compared live against Rust either read that record or are listed as retired.
- [x] Component descriptors for the removed crates are deleted, and the remaining descriptors' `watch` lists name no removed path. `atelier check` passes.
- [x] Docs that tell a reader to run Cargo (`AGENTS.md`, `README.md`, `CONTRIBUTING.md`, `docs/`) point to the Bun commands, and `docs/design.md` records that the Rust implementation was retired and where its history lives.
- [x] The installed 0.10.0 tool lands this merge with every remaining check running, as the Report shows.

## Scope

Removal and the docs that name what was removed. No behaviour changes in `ts/`. Rollback is by reverting this merge.

## Report

The repository builds, tests and ships without Rust. `crates/` and every Cargo file, job and check that served it are gone (169 files, 71,000 lines), and `ts/parity/README.md` keeps what the Rust comparisons showed, readable without a Rust build. The parity test still runs on every change, against Rust's recorded answers.

First, a consequence outside this item: `scripts/cutover/` (the kit atelier-7w9s converts the work host with) and any install of the Rust 0.12.0 tool from this tree (atelier-en75) build Rust from the checkout they run in. After this merge they must run from 694df136d, the workspace's last change, or a later commit before this merge. `scripts/cutover/README.md` and `AGENTS.md` now say so; the kit itself is unchanged.

### Evidence by checklist line

1. Removed. `crates/`, `Cargo.toml`, `Cargo.lock` (with `[profile.dist]`), `rust-toolchain.toml` and `.github/dependabot.yml`, whose only entry was Cargo's. `dist-workspace.toml` went with atelier-43ls. `.gitignore` loses `/target/` and cargo-dist's `/dist-manifest.json`. In `.github/workflows/ci.yml` the `test` (Rust) job, the `rust` output, `RUST_BACKTRACE`, and the `ts` job's toolchain, `cargo build`, `atelier-baseline` upload and `ATELIER_BASELINE` are gone. `scripts/ci-jobs.sh` and `scripts/ci-jobs.test.sh` print and test four jobs, and name no Rust job or path; `scripts/ci-jobs.test.sh` passes its 45 cases. As the lead asked, a change under `ts/` now runs `evals`. A change to any `atelier-component.toml` or to `scripts/ci-jobs.test.sh` now runs `ts`, which runs `atelier check` and the ported dogfood test; the Rust job used to cover them. `scripts/t3-extension-release.test.sh` swaps its two `crates/` cases for one on `ts/packages/cli/src/main.ts`.
2. Parity. CI run 49015537588, on this branch's first commit (a temporary recording step, removed in the next commit), ran the whole Bun suite against Rust 0.12.0 built from the tree and recorded each call through `ts/scripts/rust-baseline.ts`: 626 tests, 0 failures, 179 Rust calls. `packages/core/test/baseline.test.ts` now replays Rust's 7 recorded answers on its fixture (`ts/parity/fixture-baseline.json`, temporary paths written `<fixture>`): 18 items, 0 differences, the one intended difference (t-drafty). Two controls run by hand: a record with t-open's status changed fails with `t-open status: next "open", baseline "done"`, and one missing an answer fails naming the missing call. `ATELIER_BASELINE` still overrides the record with a live binary. The other comparisons are retired from CI, listed with reasons and their last results in `ts/parity/README.md`, "The rest of the suite against Rust". Real repositories: `bun scripts/compare.ts` against the installed 0.10.0 on this repository at ed1dbde97 gives 370 items, 6 thread statuses, 373 next actions and 0 differences (`ts/parity/real-repositories.json`, with the earlier six-repository runs from atelier-9i5w, atelier-lg09 and atelier-vl73). `scripts/replay.ts` and `scripts/history.ts` never needed Rust. The evals' replay fixtures still get the full history: the `evals` job keeps `fetch-depth: 0`.
3. Components. The three crates' descriptors are deleted. `ts/atelier-component.toml` drops `crates/**` and the Cargo files from `watch` and adds `**/atelier-component.toml` and `scripts/ci-jobs.test.sh`, which its new test reads. `evals/agent-factory/atelier-component.toml` watches `ts/**`, matching the new routing. `crates/atelier-cli/tests/dogfood_components.rs` is ported to `ts/packages/cli/test/dogfood.test.ts`: four subsystems; each of the 40 `expect` cases' touched components against CI's jobs, with the remaining 8 listed differences; a descriptor edit touches `atelier-ts`; and the three brief tests. A control run by hand (dropping `scripts/ci-jobs.test.sh` from the `ts` watch and one listed difference) fails it with three named lines. The crate-move test is dropped, since `rename-out-of-ts` in `scripts/ci-jobs.test.sh` covers moves. `atelier check` (installed 0.10.0) passes on the branch, as does the Bun build's: "Every component descriptor in the checkout validates (4 components)."
4. Docs. `AGENTS.md` (command references only: install, local checks, CI jobs, subsystem count, the dogfood test's path, the cutover kit), `README.md`, `CONTRIBUTING.md`, `docs/architecture/quality/standards.md` (its Rust section becomes TypeScript), `docs/architecture/desk.md`, `ts/README.md` and `scripts/cutover/README.md` give Bun commands or say where history keeps the Rust tool. `docs/design.md` marks "Workspace and crates" retired, names 694df136d and `ts/parity/README.md`, says Testing's Rust paths are history, and adds a decision row. `docs/product.md`'s Cargo examples configure other projects and stay, as do `CHANGELOG.md`'s entries and the Agent Factory skill (atelier-zmho).
5. Landing with 0.10.0. The branch changes `.github/workflows/ci.yml` and `scripts/ci-jobs.sh`, so CI runs every job those route for it: run 49017121291 on a9e60b07c passed `changes`, `ts` (632 tests: 627 pass, 5 skipped, among them `baseline.test.ts` printing `{"baseline":"atelier 0.12.0","items":18,"statuses":3}` from the record), `controls`, `evals` (now on `ts/` too), `extension`; `desk` was skipped because nothing under `desk/` changed. The `v-release` and T3 extension release workflows passed on the same commit. Merge checks: `.atelier/config.toml` keeps its two `bun` checks, both of which pass on this tree (frozen install, `bun run typecheck`); no component check runs, since this repository has not set `components = true`. The installed 0.10.0's `atelier check` and its pre-commit hook accepted every commit here. Nothing is skipped with `ATELIER_SKIP`. The lead runs `atelier merge` with the installed 0.10.0.

### Tests retired from CI

All still run against a live Rust tool when `ATELIER_BASELINE` names one; CI sets none. Rust `check` on branches the Bun tool wrote (amendment, answer, deferred, override, planning, lifecycle, next, Desk act, workflow, moments: 191 tests passed in the recording run), `log --all` in `override.test.ts`, `select` against Rust's `affected` in `delivery/test/components.test.ts` and `setup` byte for byte in `delivery/test/setup.test.ts`. Their answers hold write times or commit IDs, or the test compares files on disk, so a record cannot replay them. `ts/parity/README.md` gives the per-file results.

### Limitations

- The fixture record was made by Rust 0.12.0, not the hosts' 0.10.0. Earlier Reports found 0 differences with both on this fixture, and today's real-history run used 0.10.0.
- Paths no job tests (other workflows, `scripts/` outside the routed ones, `.atelier/workflow.yaml`) now run no job beyond `changes`. Before, the Rust job ran for them, but it tested none of them.
- The `skill` and `skill-reference` cases still do not run `evals`, as before; the dogfood test lists that difference.

### For atelier-k2if

- Rollback: `git revert` of this merge restores the workspace. To check that records the Bun tool writes still read in 0.10.0, run the retired tests with `ATELIER_BASELINE="$(command -v atelier)"` on a host that still has it (`ts/parity/README.md`).
- The cutover kit and any Rust install from source must run from 694df136d (above). The installed 0.10.0 can still merge: it reads only `run` merge checks, and none needs Cargo.
- Upgrade notes: the repository no longer holds the Rust source, and CI no longer uploads an `atelier-baseline` artifact.

### Responses

- 1-x8nf.1: fixed in 435519c7e2f9c3240fa548e6aa7ec2a793d9c06c
- 1-x8nf.2: fixed in 435519c7e2f9c3240fa548e6aa7ec2a793d9c06c
