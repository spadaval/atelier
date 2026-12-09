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

### Questions for the lead, as ruled

1. **Reviewer guidance (ruled: removed).** I had added a paragraph to `roles/reviewer.md`, though `docs/product/agent-factory.md` asks for eval evidence before any review passage. The lead removed it: the brief's Component standards section already says what it said, and the rule is the human's to change. `docs/design.md`'s decision record now says where that guidance lives and why. The `implementer.md` and `planner.md` sentences stay.
2. **The skill names neither `atelier affected` nor `log --component` (accepted).** Both are documented in `docs/product.md`, and every installed binary lacks them.
3. **`atelier-cli` and `atelier-desk` watch `crates/atelier-core/**` (accepted).** A change to core can break their tests, and core holds much of the CLI's wording. `scripts/ci-jobs.sh` has no such edge because it runs one `rust` job for all three crates. A core-only change lists three components in the brief; their `fmt` checks are narrowed to their own directories, so no extra check runs.
4. **The evals component is `agent-factory-evals` (accepted)**, so it cannot be read as the skill.

### What changed

- **Descriptors** (`atelier-component.toml`) for the six subsystems. `target/debug/atelier check` says "The 6 component descriptors are valid." `.atelier/config.toml` is unchanged: no `components`, and no `name`, `cwd` or `paths` on its root checks.
- **`crates/atelier-cli/tests/dogfood_components.rs`** (7 tests). It reads this checkout's descriptors with `components::in_checkout`, copies each with the documents it names into a scratch repository that sets `components = true` and has no root check, and:
  - checks the catalog is exactly the six components, by name and directory;
  - parses every `expect` line of `scripts/ci-jobs.test.sh` at test time, replays each change, and asserts `atelier affected main HEAD`'s `Components:` and `Runs:` lines and counts against a table. It then maps components to CI's jobs (`rust` is any of the three crates, touched or running a check) and fails on any difference from the script's expectation that `DIFFERENCES` does not list, and on any listed difference that no longer holds. A case added to `ci-jobs.test.sh` without a row fails too;
  - checks that a file moved out of `crates/atelier-core/` still touches it (the script's rename case, on a real crate);
  - checks the review brief for a change to `desk/src/api/` and core: exactly the five touched components, each one's guidance read from its descriptor, and a `git show <base>:<doc>` line per document that resolves; the evals' `experimental` wording; no section for a change to `README.md` and `docs/`;
  - checks that renaming one descriptor's component touches `atelier-cli`, whose test reads every descriptor.
  - Mutation check: with `desk/src/api/**` dropped from `atelier-desk` and `Cargo.lock` from `t3-extension`, the test failed on `lockfile`, `desk-api-types` and `t3-extension-and-desk-api`, naming each edge. Restored afterwards.
- **Eval case `evals/agent-factory/scenarios/component-standards`** (11 fixture tests), a review case in a repository with `components = true`. `billing/` is production, and its `REVIEW.md` holds the one rule the change breaks (a float split that charges one of six people 165 cents and the rest 167); `lab/` is experimental, and its guidance says to leave the missing empty-input guard alone; `reports/` is untouched. The graded questions are `uneven-split` and `lab-left-alone`. Its `test_grade.py` also pins what the binary gives: the brief's section lists exactly `billing` (with its `REVIEW.md` at the base) and `lab`; `status` forecasts and `merge` runs `billing:tests` and `lab:tests` and skips `reports:tests`, while main's own commit has broken `reports/`'s suite, and says so in stdout and in the merge commit; a failing `billing:tests` refuses the merge by name. The evals README lists it, "not run" in every cell.
- **Docs.**
  - `docs/product.md` gets a Components section with: the descriptor; opting in and why 0.10.0 refuses; root `name`, `cwd` and `paths`; check selection, base-tip authority and what a delete, move or rename does; setup, `cwd` and the four outcomes; identities and the left-to-right skip rule with the architecture's examples; the brief section and rulings A to C in plain words; the post-approval notice; `affected`, `show` and `log --component`, with the catalog each reads; validation and the `.git/` cache; limits; what components do not do, each with its reason; and this repository's status, pointing at `atelier-oz72`. The Review, Merge, Proof, Configuration, Commands and Out of scope text now agrees with it. The Merge text had still described the 0.10.0 skip rule.
  - `docs/design.md` gets a Components section (each question and the one function that answers it, and the invariants a later change must keep). Merge step 7 is rewritten for selection, the skip of the checkout, identities and `Skip::naming`; it had described `Skip::pass_naming` and said `atelier check` "runs first" as a check. The `config.toml` example gains the new fields, the core crate's row names `components` and `footprint`, and Decisions has seven rows dated 2026-12-08.
  - `AGENTS.md` gains a Sources pointer and one rule: change a subsystem's descriptor when you change what its tests read or `scripts/ci-jobs.sh`.
  - `README.md` gains a paragraph under "Merge checks what will land", `affected` in the command table, and a comment on `paths` in the config example.
- **Skill**: one sentence in `roles/implementer.md` and one in `roles/planner.md` (below). `roles/reviewer.md` is unchanged.

### The descriptors

| Component | Lifecycle | `watch` beyond its directory | Merge checks (narrowed by `paths`) | `review.docs` |
| --- | --- | --- | --- | --- |
| `atelier-core` | production | `Cargo.toml`, `Cargo.lock`, `rust-toolchain.toml` | `fmt`: its own files, `Cargo.toml`, the toolchain; `lockfile`: any `Cargo.toml`, `Cargo.lock`, the toolchain | `docs/design.md` |
| `atelier-cli` | production | `crates/atelier-core/**`, `**/atelier-component.toml`, `scripts/ci-jobs.test.sh`, `Cargo.toml`, `Cargo.lock`, `rust-toolchain.toml` | the same two, `fmt` narrowed to its own directory | `docs/product.md` |
| `atelier-desk` | production | `crates/atelier-core/**`, `crates/atelier-cli/Cargo.toml`, `desk/src/api/**`, `Cargo.toml`, `Cargo.lock`, `rust-toolchain.toml` | the same two, `fmt` narrowed to its own directory | `docs/architecture/desk.md` |
| `desk` | production | none | none | `docs/product/desk.md`, `docs/architecture/desk.md` |
| `t3-extension` | production | `desk/**`, `crates/atelier-desk/**`, `scripts/t3-extension-release*`, `Cargo.toml`, `Cargo.lock`, `rust-toolchain.toml` | none | `t3-extension/AGENTS.md`, `t3-extension/README.md` |
| `agent-factory-evals` | experimental | `skills/agent-factory/**`, `docs/design.md`, `docs/architecture/quality/scorecard-baseline/defects.md` | none | `evals/agent-factory/README.md`, `docs/product/agent-factory.md` |

`fmt` is `cargo fmt -- --check` and `lockfile` is `cargo metadata --locked --format-version 1 > /dev/null`, today's two root checks. `cargo fmt` run from a crate's directory checks only that crate (0.3 s); `cargo metadata` takes 0.1 s. The Desk's app, the extension and the evals get no check: each needs `pnpm install` or a built binary, which is a cold build in a fresh merged checkout. Their suites stay in CI. A `Cargo.lock` change runs `lockfile` three times, about 0.3 s in all, because no component is "the workspace".

### Differences from `scripts/ci-jobs.sh`

The descriptors express real edges only, and do not copy the `rust` job's catch-all ("every path but those it names"). A component is its directory and what it watches, so a path no Rust reads touches no Rust component. Most differences are a case where CI runs a job and no component it tests is touched; two go the other way. `DIFFERENCES` in the test lists each one:

- **A crate with no descriptor** (`ci-jobs.test.sh`'s `crates/a/...`: `markdown-under-crates`, `rust-source`, `nested-cargo-toml`, and the Rust half of `rust-and-desk`): CI runs `rust` for anything under `crates/`. A new crate brings its own descriptor; the planner sentence says so.
- **Paths no Rust reads**: `.atelier/workflow.yaml` (`workflow-policy`), `scripts/x.sh` (`script`), `skills/agent-factory/evals.json` (`skill`), and `scripts/t3-extension-release*` for `rust` (the extension does watch them). I grepped `crates/` for reads of `skills/`, `scripts/`, `docs/` and `evals/` and found none outside the dogfood test; the reads outside a crate are `atelier-desk`'s types test of `desk/src/api/` and its dependency test of `atelier-cli`'s manifest, and the dogfood test's reads of every descriptor and of `scripts/ci-jobs.test.sh`, all watched.
- **The other way: the evals watch the skill** (`skill`, `skill-reference`). The evals' harness tests stage `skills/agent-factory` from `HEAD`, so a skill change touches `agent-factory-evals`; CI runs the `evals` job only when `evals/` changes. The component is right and CI misses the edge; that is for whoever owns `ci-jobs.sh` (`atelier-w9aa` retires it).
- **CI's own files**: `.github/workflows/ci.yml` and `scripts/ci-jobs.sh` run `rust`, `extension` and `evals`; `.github/workflows/v-release.yml` runs `rust`. That is CI re-testing itself, not a component edge. `scripts/ci-jobs.test.sh` is no longer in this list: the dogfood test reads it, so `atelier-cli` watches it and the two agree.
- **Not compared**: the script's empty, all-zero and missing base cases (every job runs). `merge` always has a base tip, and a diff it cannot make refuses.
- **A gap both share, not a difference**: changes under `crates/` can break eval fixtures that pin the binary's output (this item's fixtures pin the brief), and neither CI nor the evals component sees that edge. Rust items run `test.sh` locally instead, as the architecture says.

### What `atelier-oz72` should do with the root checks

Delete both root `[[merge_check]]` entries in the same commit that sets `components = true`. Each crate's descriptor runs the same two commands, narrowed to the paths that can break them, so the root copies would only rerun them on every merge, including docs-only ones. The one thing they cover that the descriptors do not is a new crate added without a descriptor, and CI's `rust` job still runs `cargo fmt -- --check` and `--locked` builds on every such change. If the lead would rather keep that guard at merge time, keep the root entries and give them `paths` (`["crates/**/*.rs", "**/Cargo.toml", "Cargo.lock", "rust-toolchain.toml"]`), and drop the per-crate copies instead. The descriptors here assume deletion, and the dogfood test's scratch has no root check.

After the flip, a `README.md` or `docs/` change runs no merge check and makes no merged checkout, where today it runs both root checks. The same commit should change `AGENTS.md`'s "runs the merge checks in `config.toml`" and its "not opted in yet" bullet.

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

The skill is live from `master` for every repository the moment this merges. Each addition is conditioned on something a repository without components never holds, and names no command:

- `roles/implementer.md`: "Where the repository has component descriptors (`atelier-component.toml`) and your change makes a component's code or tests read a file outside its directory, add that file to the descriptor's `watch` in the same change, or a later change to the file will skip that component's checks and standards." Nothing the binary prints tells an implementer about a new edge. It is inert where no descriptor exists. The second sentence I had added, that a descriptor edit does not apply to the branch's own merge, is deleted (round 1, finding 3): it was untrue for a move, rename or deletion.
- `roles/planner.md`, The Level of a Plan: "Where `.atelier/config.toml` sets `components = true`, the item that creates a new part of the code also adds its `atelier-component.toml`, or that part merges with no merge checks and no review standards of its own." Inert unless the config sets the key, which 0.10.0 refuses anyway.
- `roles/reviewer.md` is deliberately unchanged, which is how the third Done when line is met for it. The brief's Component standards section already tells the reviewer how to weigh a component's standards, and the skill's constitution admits a review passage only with eval evidence, which this mission may not spend model allowance to get.
- `SKILL.md` and `roles/lead.md` are unchanged. The post-approval notice tells the implementer and lead what to do in its own words.

### Round 1 fixes

- **Finding 1, the CLI's test inputs.** `atelier-cli` now watches `**/atelier-component.toml` and `scripts/ci-jobs.test.sh`, which `dogfood_components.rs` reads. Its checks' `paths` stay narrow, so a descriptor edit lists the CLI in the brief and runs no extra check. The cases `skill`, `skill-reference` and `ci-jobs-test` changed in the table, and a new test renames the desk component and expects `atelier-cli` among the touched components.
- **The wider look at every component's test inputs** found three more edges, all added:
  - `atelier-desk`'s `tests/dependencies.rs` runs `cargo metadata` to check that `atelier-cli`'s manifest takes in no server crate, so `atelier-desk` watches `crates/atelier-cli/Cargo.toml`.
  - The evals' `harness/removed_tests.py` reads `docs/design.md`, `harness/replay_tests.py` reads `docs/architecture/quality/scorecard-baseline/defects.md`, and `test_run.py` stages `skills/agent-factory` from `HEAD`, so `agent-factory-evals` watches all three.
  - Already covered: `t3-extension` imports `desk/src/api` (inside `desk/**`); `atelier-desk`'s `build.rs` reads only Git's `HEAD`; `desk/` reads nothing outside itself.
  - Not added, as a question for the lead: the evals depend on `crates/` through the binary they run. Watching `crates/**` would list the evals on every Rust change, and CI leaves that edge out on purpose; Rust items run `test.sh` locally instead.
- **Finding 2, base-tip authority.** `docs/product.md` now lists the three cases, each checked against `target/debug/atelier` in a scratch copy of the eval's shop repository (`affected`, `status`, `merge` and the merge commit):
  - an edit in place (`run = "false"` on the branch) ran the base's check, which passed;
  - `git mv billing payments` ran `billing:tests` from `payments/` (a branch check `pwd; false` failed there), with no not-run line;
  - a rename to `billing-v2`, or a deletion, said "Component `billing`'s 1 merge check did not run: the merged tree no longer holds component `billing` at billing/atelier-component.toml" in `status` and `merge`, and the merge commit listed it under "These components left the merged tree". The rename ran `billing-v2:tests`.
  The post-approval notice stays a separate sentence: it fired for the move and the rename, and stops nothing. `docs/design.md`'s `Catalog::merging` bullet says the same.
- **Finding 3.** The second `implementer.md` sentence is deleted.
- **Finding 4, and the wider look for sentences the feature made untrue.** I searched the four documents for "merge check", "config.toml", "ATELIER_SKIP", "status", "weaken" and "loosen", and fixed:
  - `docs/product.md`, `status` overview: it said an approved item's `status` names the checks the base's `config.toml` lists. It now says it names the checks `merge` will run, and with components the skipped checks and any deleted or renamed component's, linking to Which checks a merge runs.
  - `docs/product.md`, Configuration, and `README.md`, Merge checks what will land: both said reading `config.toml` from the base means "a branch cannot weaken its own checks". Now it is the checks `config.toml` lists, and `README.md` adds that a move, rename or deletion of a component can change its checks and that `merge` names any that did not run.
  - `docs/product.md`, Merge step 2: "The configured merge checks pass" is now the checks the change selects.
  - `docs/product.md`, what a merge says: it said "how many of the base's merge checks ran" and that `config.toml` names none. It now matches `output.rs` with components: the count, "none is named", the skipped checks, and the components no longer in the merged tree.
  - `docs/design.md`, the merge checks fact: "The configured commands" is now the selected ones, and `status` lists them "chosen as `merge` chooses them (`Catalog::merging`)", where it said "from the base's config".
  - Left as they are: `AGENTS.md`'s "runs the merge checks in `config.toml`" is still true here, since this repository is not opted in; `atelier-oz72` should change it with the flip. `README.md`'s sample "main's config.toml names no merge check, so none ran." is what `checks_passed` prints without components.

### Round 2 fix: every statement of who decides a component's checks or standards

Finding 2-rvbp.4: `docs/design.md`'s Decisions row on merge-check selection still said the base tip's descriptors decide and that this keeps a branch from loosening its own checks. Both cells now state the three cases, and the reason cell gives why the base cannot decide for a moved, renamed or deleted component: its descriptor names a directory that may no longer exist in the merged tree. I checked the row's claim about the brief against `Touch::edited`: a move, rename or deletion changes the base's descriptor path, which is not a created path, so the policy-edit line lists it.

To close the claim at its source, I searched every file this branch changes for who decides a component's checks or standards. The search covered `docs/`, `README.md`, `AGENTS.md`, `skills/agent-factory/`, `evals/agent-factory/` (README, and the new case's rubric, prompt, scenario, setup and grader), the six descriptors' comments and the test's comments. I searched on "base", "decide", "loosen", "weaken", "holds", "cannot", "its own checks" and "own standards", and read each Components section whole. I checked each statement against the three cases for checks and against ruling A for standards (a component is its name; the base's copy holds wherever the branch keeps or moves it). Line numbers are at this commit:

- `docs/design.md:2327`, Decisions row on merge-check selection: **changed**, as above.
- `docs/design.md:1527`, `Catalog::merging` bullet: already true. **Changed** only to add that standards differ on a move, pointing to the next bullet.
- `docs/design.md:1536`, whose standards a brief shows (rulings A to C): already true.
- `docs/design.md:1293`, Merge step 7: already true. It names `components::select` and validation of the merged tree's descriptors, and claims no base authority.
- `docs/design.md:2331`, Decisions row for rulings A to C: already true.
- `docs/product.md:809`, Configuration, "a work branch cannot weaken the checks it lists": already true (round 1 changed it).
- `docs/product.md:891` to `:912`, the three cases and the paragraph after them: already true (round 1).
- `docs/product.md:921`, validation of the merged tree's descriptors: already true.
- `docs/product.md:979`, "A component is its name": already true. **Changed** to add one sentence: a moved component keeps the base's standards but runs the branch's checks from its new directory.
- `docs/product.md:988`, the policy-edit bullet: **changed**. It said the line says "the standards shown are still the base's"; the line says that only of components the base already has, and a component the branch adds shows its own.
- `docs/product.md:993`, After approval: already true. It is about coverage, by name and directory.
- `README.md:223`, the checks `config.toml` lists, and a component's checks read from the base unless the branch moves, renames or deletes it: already true (round 1).
- `AGENTS.md:79`, `merge` runs the checks in `config.toml`: already true here, since this repository is not opted in. `atelier-oz72` changes it.
- `AGENTS.md:148`, the descriptors "change no merge or brief here": already true.
- `skills/agent-factory/roles/implementer.md:18` and `roles/planner.md:94`: already true. Neither says who decides.
- `evals/agent-factory/README.md`, and the case's `rubric.md`, `prompt.md`, `scenario.json`, `setup.sh` and `grade.py`: no statement of who decides. The README says the standards reach the reviewer through the brief, which is true.
- The six `atelier-component.toml` comments and `review.guidance`, and the comments in `dogfood_components.rs`: no statement of who decides.

### Round 3 fix: what depends on `components = true`

Finding 3-7lbz.2: three summaries said every configured check runs when components are off. Since `atelier-wtdg`, a root check's `paths` selects it either way. I deleted the two asides and let the link to "Which checks a merge runs" carry the rule, and rewrote the `status` sentence around what the changed files select.

Then I read every sentence in `docs/product.md`, `docs/design.md`, `README.md` and `AGENTS.md` that says what happens without `components = true`, or that ties selection, skipped-check reporting, `name`, `cwd`, `paths`, the scoped wording or descriptor validation to the key. I checked each against the binary:

- Root `name`, `cwd` and `paths` work with the key unset.
- `check`, pre-commit and `merge` validate descriptors with the key unset. `merge` does so in `select.rs`'s `choose`, before it reads the key.
- The scoped wording follows `Selection.extended`.
- Component checks, the brief's section, the post-approval notice, `show`'s line (`views.rs`'s `components`) and `log --component` need the key.

Line numbers are at this commit:

- `docs/product.md:374`, the `status` overview: **changed**. It names the checks the changed files select, those it skips and any deleted or renamed component's, with no claim tied to the key.
- `docs/product.md:677`, Merge condition 2: **changed**. The aside "(all of them without components)" is deleted.
- `docs/design.md:624`, the merge checks fact: **changed**. It is now "The commands Merge step 7 selects", with the aside deleted.
- `docs/product.md:858`, Opting in: **changed**. "Descriptors change nothing until" the key, though the next sentence has `merge` validate them; now they "add no check and no review standards until" it.
- `docs/product.md:1013`, `show`'s `Components:` line: **changed**. It read as unconditional; the binary prints it only where the base sets the key.
- `docs/product.md:1087`, This repository: **changed**. It said the descriptors "are validated by `atelier check` and change nothing"; now `check`, pre-commit and `merge` validate them, and they add no check and no standards.
- `docs/design.md:1547`, Wording follows the policy: **changed**. "A repository that has not opted in reads the same output as before" was untrue for root `paths` with the key unset; now it is a repository "that uses none of these".
- `docs/design.md:2325`, Decisions row for components: **changed**. It said descriptors are "read only when" the key is set; now their checks and standards apply only then, and `check`, pre-commit and `merge` validate them either way.
- `docs/design.md:415`, the config example's comment: **changed**, from "reads atelier-component.toml files" to "applies" them, for the same reason.
- `AGENTS.md:147`: **changed**. It said the descriptors "change no merge or brief here"; now they add no merge check or brief section, though `check`, pre-commit and `merge` validate them.
- Already true:
  - `docs/product.md`: 296 (`show` row, conditioned on the key), 298 (`log` row), 302 (`check` row), 561, 646, 810, 868, 879 to 890, 919, 927, 963, 999, 1023.
  - `docs/design.md`: 438, 1295 to 1296, 1544 to 1546.
  - `README.md`: 237 and 437.
  - `AGENTS.md`: 79.

### Evidence

All commands ran in this worktree with `TMPDIR=/home/supadava/.local/state/atelier-tmp`, after the round-1 fixes (e48a63c45), on a base equal to `origin/master` (7ec91899b).

- `cargo fmt -- --check`: clean.
- `cargo clippy --all-targets -j 4 -- -D warnings`: clean.
- `cargo nextest run --workspace -j 4`: 666 tests run, 666 passed, 1 skipped (7 in `dogfood_components.rs`).
- `target/debug/atelier check`: "Every record is valid: 316 items, 21 missions and config.toml." and "The 6 component descriptors are valid." The three "Why is empty" lines it also prints are about old missions and are there on `master`.
- `git diff --check master...HEAD`: clean.
- `./evals/agent-factory/test.sh target/debug/atelier`: "All eval fixtures and harness tests pass." (exit 0), with the new case's 11 tests.
- After the round-2 fix, which changed only `docs/product.md`, `docs/design.md` and this Report: `git diff --check` clean; `target/debug/atelier check` as above; `cargo nextest run -p atelier-cli --test dogfood_components -j 4`: 7 passed; `./evals/agent-factory/test.sh target/debug/atelier`: all pass. The dogfood test copies `docs/product.md` and `docs/design.md` as review documents, and the evals' `removed_tests.py` reads `docs/design.md`; no other test reads either file, so the workspace suite was not rerun.
- After the round-3 fix, which changed only `docs/product.md`, `docs/design.md`, `AGENTS.md` and this Report: the same four commands as after round 2, all passing (dogfood test: 7 passed).
- Installed 0.10.0 on a scratch config with `components = true`: "unknown field `components`"; with a root check's `name`: "unknown field `name`, expected `run`". The docs say this.

### Left out

- The rest of the extension's and the Desk's CI (Vitest, Playwright, the extension's Chrome tests) stays out of merge checks: each needs `pnpm install` or a build, and build caching is a no-go.
- I did not split any part out. All four fit, and the test and the eval case each reuse existing helpers.
- I found no place where the binary does what the architecture's landed sections say it should not. Two documents disagreed with the binary, and both are fixed here: `docs/product.md`'s Merge text and `docs/design.md`'s step 7 still described 0.10.0's skip rule.

### Responses

- 1-z48m.1: fixed in 2901d79278d4936ae20c2ee7123cb4514bddecdd
- 1-z48m.2: fixed in e48a63c454c21c7ef6022586581a626152788751
- 1-z48m.3: fixed in 58faf928dee64a7be6d7d2639b1469468c66dc7e
- 2-rvbp.4: fixed in 4ec034effbfac1cdc187d8b905d2861e23e69010
- 3-7lbz.2: fixed in 1c05282e05ab0314f8b374466aa396bae5645967
