---
schema: atelier.item
schema_version: 3
id: atelier-szn3
title: Switch the root merge checks to Bun and route CI to the ts job before the Rust removal
status: approved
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

Cross the build boundary in order (architecture.md): land working Bun merge checks while the Cargo checks still pass and route CI to the `ts` job when what it builds changes, so the Rust workspace can be removed later without breaking the merge that removes it.

## Done when

- [x] Switch this repository's root merge checks in `.atelier/config.toml` to tested Bun equivalents that run in a clean merged tree without a developer's node_modules, while the Cargo checks still pass. Do not weaken what the installed tracker checks, and keep full CI on active Rust code.
- [x] Make the `ts` CI job run when `ts/` or the Markdown the build embeds (`skills/agent-factory/`) changes (`scripts/ci-jobs.sh`), and give `ts/` an `atelier-component.toml`, with `crates/atelier-cli/tests/dogfood_components.rs` updated to match.

## Scope

`.atelier/config.toml`'s merge checks, `scripts/ci-jobs.sh`, `.github/workflows/ci.yml`, component descriptors, and tests of the new checks in `ts/`. Component-scoped merge checks are ported by a separate item the lead files (split agreed 2026-12-12). Not the removal of the Rust workspace, which is atelier-k2if's.

## Report

A merge in this repository now also installs `ts/` from its lockfile and typechecks it on the merged tree, beside the Cargo checks, which stay. CI's `ts` job has its own route, so a change to `ts/` no longer runs the Rust job and a change to the skill or the Desk's API types now runs `ts`. The component-check port moved to atelier-wee0, as the lead agreed.

### What changed

- `.atelier/config.toml` keeps `cargo fmt -- --check` and `cargo metadata --locked ...` and adds two root checks:
  - `cd ts && test -f bun.lock && bun install --frozen-lockfile`. A frozen install with no lockfile at all exits 0 and writes none, so the check asks for the file first.
  - `cd ts && bun install --frozen-lockfile && bun run typecheck`.
  - The installed atelier 0.10.0 rejects `name`, `cwd` and `paths` on a root check (`unknown field name, expected run` from `atelier check`). So the checks change directory themselves and run on every item's merge. They take about 2 seconds with Bun's cache warm and need no network after that.
- `scripts/ci-jobs.sh` prints `ts=`. The `ts` job runs for:
  - `ts/`;
  - what `ts/` reads from outside it: `skills/agent-factory/`, `desk/src/api/` (its typecheck imports the Desk's API types) and `pi-extension/`;
  - what its parity test builds: `crates/`, `Cargo.toml`, `Cargo.lock` and `rust-toolchain.toml`;
  - `.atelier/config.toml`, the CI workflow and the script itself.
  The `rust` job no longer runs for `ts/` or `pi-extension/`, except for a component descriptor, `atelier-component.toml`, which `dogfood_components.rs` reads wherever it is. No other Rust reads those two directories (grep of `crates/`). The `rust` job still runs for every path it ran for before, and now also for the descriptors in `desk/`, `t3-extension/` and `evals/agent-factory/`, which it skipped before although that test reads them. `.github/workflows/ci.yml` gates the `ts` job on the new output.
- `ts/atelier-component.toml` (`atelier-ts`, production) watches the same paths. It has no merge checks of its own, because the root checks already cover `ts/` on every merge.
- `crates/atelier-cli/tests/dogfood_components.rs` reads five job columns and lists `atelier-ts` in every case it touches. Two new `CI_ITSELF` differences cover the `ts` job on the workflow and the script. The four `TS_RIDES_RUST` differences are gone, because CI's `rust` and the components now agree on `ts/`.
- AGENTS.md and `ts/README.md` describe the route, the checks, the seventh descriptor and the removal order.

### Evidence

- Locally in `ts/`: `bun run typecheck` passes. `bun test` gives 299 pass, 1 skip, 0 fail (without `ATELIER_BASELINE`).
- `scripts/ci-jobs.test.sh`: 50 cases ok, with new `ts-readme`, `pi-extension`, `ts-descriptor` and `desk-descriptor` cases and a `ts` column on every case. `cargo fmt -- --check` passes. `atelier check` passes.
- `dogfood_components.rs` was not run here, because this host does not build Rust. I worked out each case from the descriptors' globs, and CI on the pull request runs it.
- `ts/packages/delivery/test/repository-checks.test.ts` copies this checkout's `ts/`, `desk/src/api/` and `skills/agent-factory/` (as Git lists them, uncommitted edits included) into a scratch repository. It runs the configured Bun checks through delivery's `runChecks`, on a detached checkout with no `node_modules`:
  - both pass on the copy;
  - a manifest the lockfile does not match fails both;
  - a missing lockfile fails the lockfile check;
  - a type error in `ts/` fails the typecheck only, and so does one in `desk/src/api/`.
  It also pins the full check list, the four `run` lines, so dropping a Cargo check fails it.
- Negative controls: I removed each guard in turn and ran the test that covers it. All 23 removals were caught:
  - in the config: the lockfile's presence test, the typecheck's install, the typecheck itself, each Cargo check, and adding `paths`;
  - in `needs_ts`, each of its 13 path patterns;
  - the `rust` job's skip of `ts/` and `pi-extension/`;
  - `ts=true` when there is no base.
- I proved the switch in a disposable clone with the installed `atelier merge` (0.10.0). The clone's origin was a scratch bare repository and its forge was removed. Each branch went through start, submit, an approval by another thread, and merge:
  - This branch was judged by the base's old checks: "Ran 2 merge checks from master's config.toml on the merged tree; each passed."
  - The next branch, with a harmless `ts/` edit: "Ran 4 merge checks ... each passed", on a merged tree with no `node_modules`.
  - A branch with a type error in `ts/packages/delivery/src/push.ts` was refused: "the merge check `cd ts && bun install --frozen-lockfile && bun run typecheck` failed (exit 1) ... Nothing changed." The base stayed where it was.

### The removal merge (for atelier-k2if)

It cannot pass while the Cargo checks are in the base's `config.toml`. Both fail in a tree without `Cargo.toml`, and the base's checks judge every merge, so a branch cannot drop them for itself. I ran this order in the same disposable clone:

1. A branch that removed `crates/`, `Cargo.toml`, `Cargo.lock` and `rust-toolchain.toml` was refused by `cargo fmt -- --check`, and the base stayed where it was.
2. A branch that only deleted the two Cargo checks from `config.toml` merged. It was judged by all four checks, which passed because the workspace was still there.
3. The same removal then merged, judged by the two Bun checks alone.

So atelier-k2if drops the Cargo checks in one merge and removes the workspace in a later one. The Bun typecheck reads `desk/src/api/`, so a removal that moves or deletes those types must change `ts/packages/desk/src/api.ts` in the same merge.

### Limitations

- The Bun checks run on every item's merge, about 2 seconds, and the host that merges needs `bun` on `PATH`. Scoping them by `paths` waits for an installed atelier that reads `paths` on root checks.
- On a host whose Bun cache lacks the locked packages, the first install downloads them.
- The descriptor's `lifecycle = "production"` is my call. `ts/` is not yet what hosts run, but it replaces what they run at cutover.
- I could not check the workflow change locally. This pull request touches `ts/`, so its CI run should show the `ts` job running on the new output.

### Responses

- 1-fqw1.1: fixed in eb17cc892be43d8ebf0a6ab94d1647c03b972ec5
