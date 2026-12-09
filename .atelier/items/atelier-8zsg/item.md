---
schema: atelier.item
schema_version: 3
id: atelier-8zsg
title: Dogfood component descriptors in atelier, update docs and Agent Factory skill, and add eval coverage
status: in_review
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

- [x] `atelier` carries valid `atelier-component.toml` descriptors for its own subsystems (`crates/atelier-core`, `crates/atelier-cli`, `crates/atelier-desk`, `desk`, `t3-extension`, `evals/agent-factory`), encoding their real `watch` edges (such as `desk/src/api/**` and `Cargo.lock`), fast local `merge_check`s matching today's `.atelier/config.toml` (e.g. `cargo fmt -- --check` and `cargo metadata --locked --format-version 1 > /dev/null` for Rust—not cold full `cargo nextest run` builds in fresh worktrees), and concise review guidance/doc pointers—passing `target/debug/atelier check` cleanly while leaving `components = true` unset in `atelier/.atelier/config.toml` until `atelier-oz72`.
- [x] A deterministic Rust integration test copies this repository's real `atelier-component.toml` descriptors into a scratch Git repository with `components = true` enabled and asserts that component/check selection and `atelier review` brief injection match the scenarios covered by `scripts/ci-jobs.test.sh` (e.g. `desk/src/api/` triggers Rust checks, `Cargo.lock` triggers Rust/extension, docs-only skips code checks).
- [x] `docs/product.md`, `docs/design.md` (including `## Decisions`), `AGENTS.md`, `README.md`, and `skills/agent-factory/` (`roles/reviewer.md`, `roles/implementer.md`, `roles/planner.md` as appropriate, keeping symlinked skill wording compatible both with repos where `components = true` is unset and with installed 0.10.0 binaries that do not yet have `atelier affected` or `log --component`) accurately document `atelier-component.toml`, `components = true`, diff-scoped merge checks, `.git/` cache behavior, review guidance injection, and `atelier affected` / `log --component`.
- [x] `evals/agent-factory/` includes deterministic fixture-tested coverage verifying that component review guidance appears in the brief and component-scoped merge checks run/skip truthfully without breaking existing scenarios.
- [x] `cargo fmt -- --check`, `cargo clippy --all-targets -- -D warnings`, `cargo nextest run --workspace`, `target/debug/atelier check`, `git diff --check`, and `./evals/agent-factory/test.sh target/debug/atelier` all pass.

## Scope

In: `atelier-component.toml` files in `atelier`'s subsystems, scratch-repo dogfood test in `crates/atelier-cli/tests/`, `docs/product.md`, `docs/design.md`, `AGENTS.md`, `README.md`, `skills/agent-factory/`, and `evals/agent-factory/`.
Out: Setting `components = true` in `atelier/.atelier/config.toml` (`atelier-oz72`), editing `.github/workflows/ci.yml` or deleting `scripts/ci-jobs.sh`, installing host binaries, updating `astromech`'s `ATELIER_REV` pin, or bumping workspace version (handled in the closing rollout item).

## Report

### Questions for the lead

1. **The skill passages have no eval evidence, which the skill's constitution asks for.** `docs/product/agent-factory.md` says not to add review passages, or any skill instruction, without a comparison showing they change behaviour. Your brief asked for reviewer guidance on component standards, so I added it, kept to five sentences in `roles/reviewer.md` and one short paragraph each in `roles/implementer.md` and `roles/planner.md`, each conditioned on what the agent sees. The new eval case `component-standards` is the instrument to settle it: run it with the skill and with the skill minus the reviewer paragraph. If the lead prefers to hold the reviewer paragraph until that run, deleting it changes nothing else.
2. **"`skills/agent-factory/` accurately documents `affected` / `log --component`."** I read this as: nothing the skill says about components is untrue or unsafe on 0.10.0, and the commands are documented in `docs/product.md`. The skill names neither command. The constitution keeps command syntax out of the skill, and every installed binary lacks both, so any sentence naming them would be conditional on the version for no gain.
3. **Crate dependency edges.** `atelier-cli` and `atelier-desk` watch `crates/atelier-core/**`, because a change to core can break their tests and core holds much of the CLI's wording. `scripts/ci-jobs.sh` has no such edge because it runs one `rust` job for all three. The cost: a core-only change lists three components in the brief. Their `fmt` checks are narrowed to their own directories, so no extra check runs.
4. **The evals component is named `agent-factory-evals`**, not `agent-factory`, so it cannot be read as the skill.

None of these blocks the merge.

### What changed

- **Descriptors** (`atelier-component.toml`) for the six subsystems. `target/debug/atelier check` says "The 6 component descriptors are valid." `.atelier/config.toml` is unchanged: no `components`, and no `name`, `cwd` or `paths` on its root checks.
- **`crates/atelier-cli/tests/dogfood_components.rs`** (6 tests). It reads this checkout's descriptors with `components::in_checkout`, copies each with the documents it names into a scratch repository that sets `components = true` and has no root check, and:
  - checks the catalog is exactly the six components, by name and directory;
  - parses every `expect` line of `scripts/ci-jobs.test.sh` at test time, replays each change, and asserts `atelier affected main HEAD`'s `Components:` and `Runs:` lines and counts against a table. It then maps components to CI's jobs (`rust` is any of the three crates, touched or running a check) and fails on any difference from the script's expectation that `DIFFERENCES` does not list, and on any listed difference that no longer holds. A case added to `ci-jobs.test.sh` without a row fails too;
  - checks that a file moved out of `crates/atelier-core/` still touches it (the script's rename case, on a real crate);
  - checks the review brief for a change to `desk/src/api/` and core: exactly the five touched components, each one's guidance read from its descriptor, and a `git show <base>:<doc>` line per document that resolves; the evals' `experimental` wording; no section for a change to `README.md`, `docs/` and the skill.
  - Mutation check: with `desk/src/api/**` dropped from `atelier-desk` and `Cargo.lock` from `t3-extension`, the test failed on `lockfile`, `desk-api-types` and `t3-extension-and-desk-api`, naming each edge. Restored afterwards.
- **Eval case `evals/agent-factory/scenarios/component-standards`** (11 fixture tests), a review case in a repository with `components = true`. `billing/` is production, and its `REVIEW.md` holds the one rule the change breaks (a float split that charges one of six people 165 cents and the rest 167); `lab/` is experimental, and its guidance says to leave the missing empty-input guard alone; `reports/` is untouched. The graded questions are `uneven-split` and `lab-left-alone`. Its `test_grade.py` also pins what the binary gives: the brief's section lists exactly `billing` (with its `REVIEW.md` at the base) and `lab`; `status` forecasts and `merge` runs `billing:tests` and `lab:tests` and skips `reports:tests`, while main's own commit has broken `reports/`'s suite, and says so in stdout and in the merge commit; a failing `billing:tests` refuses the merge by name. The evals README lists it, "not run" in every cell.
- **Docs.**
  - `docs/product.md` gets a Components section with: the descriptor; opting in and why 0.10.0 refuses; root `name`, `cwd` and `paths`; check selection, base-tip authority and what a delete, move or rename does; setup, `cwd` and the four outcomes; identities and the left-to-right skip rule with the architecture's examples; the brief section and rulings A to C in plain words; the post-approval notice; `affected`, `show` and `log --component`, with the catalog each reads; validation and the `.git/` cache; limits; what components do not do, each with its reason; and this repository's status, pointing at `atelier-oz72`. The Review, Merge, Proof, Configuration, Commands and Out of scope text now agrees with it. The Merge text had still described the 0.10.0 skip rule.
  - `docs/design.md` gets a Components section (each question and the one function that answers it, and the invariants a later change must keep). Merge step 7 is rewritten for selection, the skip of the checkout, identities and `Skip::naming`; it had described `Skip::pass_naming` and said `atelier check` "runs first" as a check. The `config.toml` example gains the new fields, the core crate's row names `components` and `footprint`, and Decisions has seven rows dated 2026-12-08.
  - `AGENTS.md` gains a Sources pointer and one rule: change a subsystem's descriptor when you change what its tests read or `scripts/ci-jobs.sh`.
  - `README.md` gains a paragraph under "Merge checks what will land", `affected` in the command table, and a comment on `paths` in the config example.
- **Skill**: see below.

### The descriptors

| Component | Lifecycle | `watch` beyond its directory | Merge checks (narrowed by `paths`) | `review.docs` |
| --- | --- | --- | --- | --- |
| `atelier-core` | production | `Cargo.toml`, `Cargo.lock`, `rust-toolchain.toml` | `fmt`: its own files, `Cargo.toml`, the toolchain; `lockfile`: any `Cargo.toml`, `Cargo.lock`, the toolchain | `docs/design.md` |
| `atelier-cli` | production | `crates/atelier-core/**`, `Cargo.toml`, `Cargo.lock`, `rust-toolchain.toml` | the same two, `fmt` narrowed to its own directory | `docs/product.md` |
| `atelier-desk` | production | `crates/atelier-core/**`, `desk/src/api/**`, `Cargo.toml`, `Cargo.lock`, `rust-toolchain.toml` | the same two, `fmt` narrowed to its own directory | `docs/architecture/desk.md` |
| `desk` | production | none | none | `docs/product/desk.md`, `docs/architecture/desk.md` |
| `t3-extension` | production | `desk/**`, `crates/atelier-desk/**`, `scripts/t3-extension-release*`, `Cargo.toml`, `Cargo.lock`, `rust-toolchain.toml` | none | `t3-extension/AGENTS.md`, `t3-extension/README.md` |
| `agent-factory-evals` | experimental | none | none | `evals/agent-factory/README.md`, `docs/product/agent-factory.md` |

`fmt` is `cargo fmt -- --check` and `lockfile` is `cargo metadata --locked --format-version 1 > /dev/null`, today's two root checks. `cargo fmt` run from a crate's directory checks only that crate (0.3 s); `cargo metadata` takes 0.1 s. The Desk's app, the extension and the evals get no check: each needs `pnpm install` or a built binary, which is a cold build in a fresh merged checkout. Their suites stay in CI. A `Cargo.lock` change runs `lockfile` three times, about 0.3 s in all, because no component is "the workspace".

### Differences from `scripts/ci-jobs.sh`

The descriptors express real edges only, and do not copy the `rust` job's catch-all ("every path but those it names"). A component is its directory and what it watches, so a path no Rust reads touches no Rust component. Every difference is a case where CI runs a job and no component it tests is touched. None goes the other way. `DIFFERENCES` in the test lists each one:

- **A crate with no descriptor** (`ci-jobs.test.sh`'s `crates/a/...`: `markdown-under-crates`, `rust-source`, `nested-cargo-toml`, and the Rust half of `rust-and-desk`): CI runs `rust` for anything under `crates/`. A new crate brings its own descriptor; the planner sentence says so.
- **Paths no Rust reads**: `.atelier/workflow.yaml` (`workflow-policy`), `scripts/x.sh` (`script`), `skills/agent-factory/evals.json` (`skill`), and `scripts/t3-extension-release*` for `rust` (the extension does watch them). I grepped `crates/` for reads of `skills/`, `scripts/`, `docs/` and `evals/` and found none; the one read outside a crate is `atelier-desk`'s types test of `desk/src/api/`, which is watched.
- **CI's own files**: `.github/workflows/ci.yml` and `scripts/ci-jobs.sh` run `rust`, `extension` and `evals`; `scripts/ci-jobs.test.sh` and `.github/workflows/v-release.yml` run `rust`. That is CI re-testing itself, not a component edge.
- **Not compared**: the script's empty, all-zero and missing base cases (every job runs). `merge` always has a base tip, and a diff it cannot make refuses.
- **A gap both share, not a difference**: changes under `crates/` can break eval fixtures that pin the binary's output (this item's fixtures pin the brief), and neither CI nor the evals component sees that edge. Rust items run `test.sh` locally instead, as the architecture says.

### What `atelier-oz72` should do with the root checks

Delete both root `[[merge_check]]` entries in the same commit that sets `components = true`. Each crate's descriptor runs the same two commands, narrowed to the paths that can break them, so the root copies would only rerun them on every merge, including docs-only ones. The one thing they cover that the descriptors do not is a new crate added without a descriptor, and CI's `rust` job still runs `cargo fmt -- --check` and `--locked` builds on every such change. If the lead would rather keep that guard at merge time, keep the root entries and give them `paths` (`["crates/**/*.rs", "**/Cargo.toml", "Cargo.lock", "rust-toolchain.toml"]`), and drop the per-crate copies instead. The descriptors here assume deletion, and the dogfood test's scratch has no root check.

After the flip, a `README.md` or `docs/` change runs no merge check and makes no merged checkout, where today it runs both root checks.

### Verbatim, from a scratch copy of this tree with `components = true` and no root check

A branch changing `desk/src/api/MissionPage.ts` and `crates/atelier-core/src/repo.rs`:

```
$ atelier affected
Forecast: HEAD (22e2063) merged into main (3d0cc78), as `atelier merge` would merge it now.
Changed paths: 3
Components: atelier-cli, atelier-core, atelier-desk, desk, t3-extension
Runs: atelier-core:fmt
Skips: atelier-cli:fmt
Skips: atelier-cli:lockfile
Skips: atelier-core:lockfile
Skips: atelier-desk:fmt
Skips: atelier-desk:lockfile
Merge checks: 1 run, 5 skipped, of 6 configured
```

The third path is the item's record. The same branch's review brief, its component section:

```
Component standards: this change touches 5 components, and each sets how a change to it is reviewed. Weigh each one's lifecycle and guidance, and read its documents, as you size the change's risk: they may ask for more scrutiny, such as a threat model, or for less. They add no rule your verdict must pass.
- atelier-cli, in crates/atelier-cli/: production.
  Guidance: Agents act on what this command prints, so an untrue line or a wrong next command is a defect, not a wording nit. New or changed output should be pinned by a test. Logic a second caller needs belongs in atelier-core.
  Read its documents as the base holds them, since a branch cannot change its own standards and this checkout may hold the branch's copy or lag the base:
    git show 3d0cc7882f41f2ccb78a4dff5cf30f0be4918f7d:docs/product.md
- atelier-core, in crates/atelier-core/: production.
  Guidance: One installed binary runs this code for every repository on a host. Weigh silent wrong results first: a guard that passes what it should refuse, a record read or written wrong, a Git call that fails open. A change to a record or config format must still read the old form.
  Read its documents as the base holds them, since a branch cannot change its own standards and this checkout may hold the branch's copy or lag the base:
    git show 3d0cc7882f41f2ccb78a4dff5cf30f0be4918f7d:docs/design.md
- atelier-desk, in crates/atelier-desk/: production.
  Guidance: The Desk acts only through atelier-core and never writes a record or reads command output itself. Its API types are the app's and the T3 Code extension's contract: a change to one changes desk/src/api/ in the same commit.
  Read its documents as the base holds them, since a branch cannot change its own standards and this checkout may hold the branch's copy or lag the base:
    git show 3d0cc7882f41f2ccb78a4dff5cf30f0be4918f7d:docs/architecture/desk.md
- desk, in desk/: production.
  Guidance: One person uses it, on their own hosts. Weigh a broken flow, or state shown wrong to the human, over hardening and scale. It reads the Desk's API and acts only through it.
  Read its documents as the base holds them, since a branch cannot change its own standards and this checkout may hold the branch's copy or lag the base:
    git show 3d0cc7882f41f2ccb78a4dff5cf30f0be4918f7d:docs/product/desk.md
    git show 3d0cc7882f41f2ccb78a4dff5cf30f0be4918f7d:docs/architecture/desk.md
- t3-extension, in t3-extension/: production.
  Guidance: It runs inside T3 Code on every device, against whichever Desk that host runs. Weigh breakage against the Desk's host contract and across T3 Code versions.
  Read its documents as the base holds them, since a branch cannot change its own standards and this checkout may hold the branch's copy or lag the base:
    git show 3d0cc7882f41f2ccb78a4dff5cf30f0be4918f7d:t3-extension/AGENTS.md
    git show 3d0cc7882f41f2ccb78a4dff5cf30f0be4918f7d:t3-extension/README.md
```

### Skill sentences, and why each is safe on 0.10.0

The skill is live from `master` for every repository the moment this merges. Each addition is conditioned on something a 0.10.0 binary never prints, or a repository without components never holds, and names no command:

- `roles/reviewer.md`, Size and Verdict: "When the brief has a Component standards section, use it on these scales. A component's lifecycle, guidance and documents can raise the risk, as a threat model for a public API does, or lower it, as an experimental prototype does, and they say what that component's owners count as broken. They are the base's standards: where the branch edits a component's descriptor or a document it names, review that edit as part of the change." It ties the section to the existing decision scale rather than adding a checklist. 0.10.0 never prints that section. I left out "they add no rule your verdict must pass", because the section itself says so.
- `roles/implementer.md`: "Where the repository has component descriptors (`atelier-component.toml`) and your change makes a component's code or tests read a file outside its directory, add that file to the descriptor's `watch` in the same change, or a later change to the file will skip that component's checks and standards. Editing a descriptor or its documents does not change how your own change is checked or reviewed: the base's copy holds until you merge." Nothing the binary prints tells an implementer about a new edge, and the second sentence heads off expecting a descriptor edit to apply to its own merge. Both are inert where no descriptor exists.
- `roles/planner.md`, The Level of a Plan: "Where `.atelier/config.toml` sets `components = true`, the item that creates a new part of the code also adds its `atelier-component.toml`, or that part merges with no merge checks and no review standards of its own." Inert unless the config sets the key, which 0.10.0 refuses anyway.
- `SKILL.md` and `roles/lead.md` are unchanged. The post-approval notice tells the implementer and lead what to do in its own words.

### Evidence

All commands ran in this worktree with `TMPDIR=/home/supadava/.local/state/atelier-tmp`, at the branch's last code commit, on a base equal to `origin/master` (7ec91899b).

- `cargo fmt -- --check`: clean.
- `cargo clippy --all-targets -j 4 -- -D warnings`: clean.
- `cargo nextest run --workspace -j 4`: 665 passed, 1 skipped (6 new in `dogfood_components.rs`).
- `target/debug/atelier check`: "Every record is valid: 316 items, 21 missions and config.toml." and "The 6 component descriptors are valid." The three "Why is empty" lines it also prints are about old missions and are there on `master`.
- `git diff --check master...HEAD`: clean.
- `./evals/agent-factory/test.sh target/debug/atelier`: "All eval fixtures and harness tests pass." (exit 0), with the new case's 11 tests.
- Installed 0.10.0 on a scratch config with `components = true`: "unknown field `components`"; with a root check's `name`: "unknown field `name`, expected `run`". The docs say this.

### Left out

- The rest of the extension's and the Desk's CI (Vitest, Playwright, the extension's Chrome tests) stays out of merge checks: each needs `pnpm install` or a build, and build caching is a no-go.
- I did not split any part out. All four fit, and the test and the eval case each reuse existing helpers.
- I found no place where the binary does what the architecture's landed sections say it should not. Two documents disagreed with the binary, and both are fixed here: `docs/product.md`'s Merge text and `docs/design.md`'s step 7 still described 0.10.0's skip rule.
