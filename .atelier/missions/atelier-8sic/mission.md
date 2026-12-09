---
schema: atelier.mission
schema_version: 3
id: atelier-8sic
title: 'In-tree components: per-component review standards and diff-scoped merge checks'
status: done
labels: []
lead: mcp:3b27853b-d5ef-4ebd-b05c-49b72cc8a870
planners:
- 8ffe54c6-1487-4e27-9df7-31590b225c83
created_at: 2026-12-08T22:11:14.508547018Z
---

## Why

Sumeet directed this on 2026-12-08 in thread `8ffe54c6-1487-4e27-9df7-31590b225c83` after a `/shape` pass (`atelier-components` fulcrum board, `shaping-brief.md`) identified why Atelier struggles on large and multi-component repositories:

- All 6 active v3 repositories on this host are already multi-component, yet `.atelier/config.toml` only supports a flat global list of `[[merge_check]]` commands with no path filter or working directory. Repos either omit test merge checks (`astromech`, `cosplay-studio`, `life-on-rails`), run full suites on unrelated doc edits (`demiurge`, `buildbook`), or duplicate path routing in bespoke CI scripts (`atelier`'s `scripts/ci-jobs.sh`).
- `atelier review` emits the exact same generic brief regardless of which subsystem changed, giving reviewers no component-specific review rubrics, threat models, or lifecycle calibration (e.g. strict security invariants on production auth vs. relaxing hardening findings on an internal experimental prototype).
- There is no lightweight, Git-native component map for diff-derived inspection (`affected`, `show`, `log --component`) without adding manual component tagging ceremony to every item and mission.

## Outcome

- Repositories can opt in (`components = true` in `.atelier/config.toml`) to **in-tree `atelier-component.toml` descriptors** at the root of each component directory, keeping component config in TOML beside the code and prose (rubrics, threat models, verification guides) in ordinary Markdown files.
- `atelier merge` and `atelier status` scope root and component merge checks via fail-closed `git diff --no-renames` (supporting component `setup`, `cwd`, `watch` globs, and qualified `ATELIER_SKIP` check IDs), skip creating a `MergedCheckout` when zero checks apply, and report ran vs. skipped checks truthfully in CLI output and merge commit messages.
- `atelier review` injects diff-derived component standards, lifecycle hints, inline guidance, and doc pointers into the review brief (with zero mechanical per-component review gates), and `merge`/`show` highlight non-blocking post-approval entries into previously untouched components.
- Component discovery uses a lightweight, untracked `.git/` JSON cache keyed by commit tree OID for fast repeated diff evaluation with zero merge conflicts or staleness, and `atelier check` / `pre-commit` validate all descriptors.
- `atelier affected`, `atelier show`, and `atelier log --component <name>` expose diff-derived component footprints without changing `item.md` or `mission.md` schemas.
- `atelier` dogfoods `atelier-component.toml` descriptors across its own subsystems, with updated docs, Agent Factory skill, deterministic eval coverage, and a safe rollout plan for flipping `components = true`.

## Success criteria

- **component-model-and-cache (`atelier-g0o7`):** Deterministic Rust tests prove `atelier-component.toml` parsing (`deny_unknown_fields`), `globset`-based implicit directory + `watch`/negation glob matching (including overlapping nested components), `base_tip` discovery with `.git/` `(cache_version, tree_oid)` JSON cache hit/miss/version-mismatch/corrupt-fallback behavior, `atelier check` / `pre-commit` validation (unique component names, slug-validated check names with reserved `setup` forbidden, valid globs/cwds, existing `review.docs`, rejection of root-level `atelier-component.toml`), and a fail-closed `merge` refusal whenever `base_tip` sets `components = true` or any root check sets `cwd`/`paths` until `atelier-wtdg` lands. Existing repos without `components = true` behave identically.
- **scoped-merge-checks (`atelier-wtdg`):** Deterministic integration tests prove root `[[merge_check]]` extensions (`name`, `cwd`, `paths`) and component execution (`components = true`) activate independently (a named/scoped root check never activates component descriptors while `components = false`); `atelier merge` validates the merged tree's combined component catalog (catching duplicate component names across concurrent branches even when zero checks apply), computes changed paths via `git diff --no-renames --name-only <base_tip> <merged_commit>` (failing closed on diff errors, handling deletions/renames/moved components, `watch` globs, `.atelier/config.toml` full-run trigger, and newly added components), runs component `setup` once before selected checks in `cwd`, skips `MergedCheckout` creation when zero checks apply, prevents any single `ATELIER_SKIP` reason from excusing two checks (including root/component prefix overlap like `desk` vs `desk:tests` and reserved `setup`), and reports passed vs. skipped vs. failed checks accurately in `status`, `merge` stdout, and merge commit messages.
- **review-guidance (`atelier-s74c`):** Deterministic integration tests prove `atelier review` injects touched components' `lifecycle`, `review.guidance`, and `review.docs` paths from the reviewed diff (using `merge-base..commit` so unrelated base commits do not pollute the brief), identifies the revision holding each rubric and flags edits to `atelier-component.toml`, `config.toml`, or referenced `review.docs`, enforces zero mechanical per-component gates, and extends `post_approval` output in `merge`/`show` to call out newly entered components after approval.
- **diff-derived-views (`atelier-nxxq`):** Deterministic integration tests prove `atelier affected [<base> [<head>]]` uses line-oriented plain output (no `--json`, keeping ADR 0022), matches `merge` and `status` on a diverged cleanly mergeable branch when invoked with default arguments (distinct from explicit `<base> <head>` two-revision comparison), `atelier show` displays touched components on started/merged items, and `atelier log --component <name>` filters item history by diff-derived component footprint without any new `item.md` or `mission.md` field.
- **dogfood-docs-evals (`atelier-8zsg`):** `atelier` contains validated `atelier-component.toml` descriptors for its own subsystems (`crates/atelier-core`, `crates/atelier-cli`, `crates/atelier-desk`, `desk`, `t3-extension`, `evals/agent-factory`) carrying fast local checks matching current `config.toml` (not cold full Rust test builds), a deterministic test enables `components = true` in a scratch copy of this tree and proves selection and review-brief injection match the scenarios in `scripts/ci-jobs.test.sh`, `docs/product.md`, `docs/design.md`, `AGENTS.md`, `README.md`, and `skills/agent-factory/` match the binary (while keeping symlinked skill wording compatible with installed 0.10.0 binaries), and `cargo fmt -- --check`, `cargo clippy --all-targets -- -D warnings`, `cargo nextest run --workspace`, `target/debug/atelier check`, and `./evals/agent-factory/test.sh target/debug/atelier` all pass.
- **rollout-plan:** The mission `Result` documents the version bump/changelog status and the exact binary-first upgrade sequence leading into follow-up item `atelier-oz72` (`needs-human`, blocked by `atelier-8zsg`) to flip `components = true` in `atelier/.atelier/config.toml`.
- **Explicitly not yet run or proven at mission close:** Enabling `components = true` on `atelier`'s own `master` branch (tracked in `atelier-oz72`, held until host binaries and pinned CI revisions are upgraded so old binaries are not broken mid-rollout), replacing `scripts/ci-jobs.sh` with `atelier affected` in `.github/workflows/ci.yml` (follow-up once the released binary is in CI), and live measurements on the work host's unseen large repository.

## Scope

Items, in dependency order (see `shaping-brief.md`, `decisions.md`, and `architecture.md`):

1. **Walking Skeleton — `atelier-g0o7` (high):** Add `components = true` opt-in and extended `MergeCheck` fields in `Config`, in-tree `atelier-component.toml` model with `globset` matcher, `base_tip` discovery with untracked `.git/` versioned tree-OID JSON cache, `atelier check` / `pre-commit` validation, and a fail-closed `merge` guard until `atelier-wtdg` implements execution.
2. **Delivery — `atelier-wtdg` (high, blocked by `atelier-g0o7`):** Diff-scoped merge check selection for components (strictly gated on `components = true`) and root `config.toml` (independent), merged-tree catalog validation, component `setup`/`cwd`, unambiguous qualified `ATELIER_SKIP`, skipped `MergedCheckout` when zero checks apply, and truthful ran/skipped reporting in `status` and `merge`.
3. **Delivery — `atelier-s74c` (high, blocked by `atelier-g0o7`):** Diff-derived component review guidance injection (`lifecycle`, `review.guidance`, `review.docs` with revision/edit notice, policy-edit notice) in `atelier review`, plus non-blocking post-approval new-component notice in `merge`/`show`.
4. **Delivery — `atelier-nxxq` (medium, blocked by `atelier-g0o7`, `atelier-wtdg`):** Add `atelier affected [<base> [<head>]]` (plain line-oriented output, no `--json`, branch-forecast parity with `merge` and `status` on diverged branches) and diff-derived component views in `atelier show` and `atelier log --component <name>`.
5. **Delivery — `atelier-8zsg` (medium, blocked by `atelier-wtdg`, `atelier-s74c`, `atelier-nxxq`):** Dogfood `atelier-component.toml` descriptors across `atelier`'s subsystems with a scratch-repo verification test against `scripts/ci-jobs.test.sh` cases, update docs and `skills/agent-factory/`, and add deterministic eval harness coverage.

Once `atelier-g0o7` through `atelier-8zsg` merge, the lead files and merges a closing version-bump and `CHANGELOG.md` rollout item before closing the mission, without pushing a release tag or installing binaries under an active mission. Flipping `components = true` in `atelier/.atelier/config.toml` after host rollout is tracked outside the mission in `atelier-oz72` (`needs-human`, blocked by `atelier-8zsg`).

**Out of scope:**
- Mechanical per-component review gates (`reviewers = 2`, banning `merge --trivial` or `verdict conditional`).
- Build or compile artifact caching across `MergedCheckout` worktrees.
- Explicit `components:` frontmatter fields on `item.md` or `mission.md`.
- `--json` CLI output flags (preserves ADR 0022 in `docs/design.md`).
- Cross-repository catalogs, typed API provider/consumer catalogs, Backstage `catalog-info.yaml` compatibility, or Desk UI component pages.
- Flipping `components = true` in `atelier/.atelier/config.toml` (`atelier-oz72`), installing host binaries, updating other repositories' CI pins, or pushing release tags.

## Authority

- **Human-only limits:** Respect every explicit no-go in `shaping-brief.md` (no mechanical per-component review gates, no build/compile caching, no `components:` field on `item.md`/`mission.md`, no committed JSON index, no Backstage schema compatibility); do not flip `components = true` in `atelier/.atelier/config.toml` before host binary rollout; do not install host binaries, push release tags, or edit unrelated repositories.
- **Lead authority:** May refine later items' `Done when` checklists as earlier items land (`roles/lead.md`), settle review disputes within `decisions.md`, and file follow-up items for discoveries outside scope (such as Desk component views or switching `.github/workflows/ci.yml` to `atelier affected` post-release). Any reversal of a human decision in `shaping-brief.md` or `decisions.md` returns to the human.

## Plan responses

- 1-3889.1: fixed in b7c42ad70cdb06a26473f2192c6a2ed9daa1a424
- 1-3889.2: fixed in b7c42ad70cdb06a26473f2192c6a2ed9daa1a424
- 1-3889.3: fixed in b7c42ad70cdb06a26473f2192c6a2ed9daa1a424
- 1-3889.4: fixed in b7c42ad70cdb06a26473f2192c6a2ed9daa1a424
- 1-846q.1: declined: Human explicitly chose the simple untracked .git/ JSON component index cache in thread 8ffe54c6-1487-4e27-9df7-31590b225c83 (decisions.md Fork 5); fixed the format-mismatch safety risk in this commit by keying on (cache_version, tree_oid) and will surface the 20ms t3code measurement to the human.
- 1-846q.2: fixed in b7c42ad70cdb06a26473f2192c6a2ed9daa1a424
- 1-846q.3: fixed in b7c42ad70cdb06a26473f2192c6a2ed9daa1a424

## Result

Atelier 0.11.0 is on `master` (2be2edb0d) with in-tree components: a repository that sets `components = true` gives each part its own merge checks and review standards in an `atelier-component.toml`, `merge` runs only the checks a change selects, and `affected`, `show` and `log --component` report what a change touches. All six items merged. Nothing is tagged or installed, and this repository has not opted in; both are the human's, in the order under "Rollout" below.

### Three things for the human

1. **A branch can drop a component's merge checks by deleting, moving or renaming it**, which the shaping brief said it could not ("work branches cannot weaken or delete existing checks"). An edit in place cannot loosen them. The agreed architecture allowed the delete and move, I extended it to a rename, and the drop is reported in `status`, `merge`, the merge commit and the review brief. Whether a visible notice is enough is his call: `atelier-w3cd` (`needs-human`) has the three options and my recommendation.
2. **0.11.0 refuses two configs 0.10.0 accepted**, against the criterion that a repository which has not opted in behaves identically: a root `[[merge_check]]` with an empty `run`, and two unnamed root checks whose `run` differ only in whitespace. `status` and `list` exit 2. No repository under `~/projects` on this host has one; the work host is unchecked. The changelog's first upgrade step says to look before installing. Also changed for everyone: `ATELIER_SKIP` names a check only where its identity is followed by a colon and a space or the end, so `true:flaky` no longer names `true`.
3. **The `.git/` component cache saves about 20 ms.** A plan reviewer measured discovery without it on `t3code`, the largest repository here (33,534 files): 0.02 s to list and 0.01 s to read 30 descriptors. The cache was kept as chosen in `decisions.md` Fork 5, keyed by cache version and tree so a new binary never reads an old entry. Removing it would delete code and three tests; it is his to reverse.

### What landed

| Item | Pull request | Review rounds |
| --- | --- | --- |
| `atelier-g0o7`, descriptors, discovery, cache, validation | #341 | 2 |
| `atelier-s74c`, component standards in the review brief | #343 | 3 |
| `atelier-wtdg`, diff-scoped merge checks | #344 | 3, conditional |
| `atelier-nxxq`, `affected`, `show`, `log --component` | #348 | 2 |
| `atelier-8zsg`, this repository's descriptors, docs, skill, evals | #349 | 4 |
| `atelier-w9aa`, version 0.11.0 and `CHANGELOG.md` | #352 | 1, conditional |

Review pace, as `status` prints it: 15 rounds for 6 items (2 merged on a conditional approval, with no further round), 2.5 each; a reviewer took 8m a round at the median, 10m at most; from one verdict to the next took 20m at the median, 31m at most; later rounds found 7 new findings, 6 to fix now. The extra rounds came from two contracts the plan left unstated (what makes a component the same component across revisions; how a skip reason names a check) and from short summaries in the docs that restated rules the feature changed. `notes.md` has each ruling.

### Evidence against the success criteria

A verifier that wrote and reviewed none of it built `master` at 2dd00e903 (every feature item merged; `atelier-w9aa` then changed only the version and `CHANGELOG.md`) and checked each criterion clause against a named test and against one scratch repository walked through an item's whole life with two threads and a bare origin. It found no defect. Its suites: `cargo fmt -- --check` and `cargo clippy --all-targets -- -D warnings` clean; `cargo nextest run --workspace` 666 passed, 1 ignored (a host-timing test); `target/debug/atelier check` valid with 6 descriptors; `./evals/agent-factory/test.sh target/debug/atelier` 609 tests passed. At 2be2edb0d, `target/debug/atelier --version` says 0.11.0, `atelier check` passes, and CI passed on #352.

- **component-model-and-cache: met, with a recorded difference.** 30 core tests and the hook tests pass. In the scratch repository `check` refused an unknown descriptor field, and a cache overwritten with malformed JSON was rebuilt. The difference: the temporary merge refusal was deleted when `atelier-wtdg` replaced it with execution, as planned. A second difference is item 2 above.
- **scoped-merge-checks: met, with a recorded difference.** 25 integration tests pass. Observed: root check first, `setup` once in the component's directory, checks in their `cwd`; "Ran 3 merge checks on the merged tree; each passed: `desk`, `api:tests`, `desk:tests`" with the skipped one named in stdout and the commit; "0 merge checks ran (4 skipped: no matching files changed)" from a merge that succeeded while `.git/worktrees` was blocked, so no checkout was made; `ATELIER_SKIP="desk:tests: ..."` refused to excuse a failing root check `desk`. The difference: the diff adds `--ignore-submodules=none`.
- **review-guidance: met, with a recorded difference.** 15 integration tests pass. The brief showed the component's lifecycle, its guidance, `git show <base>:api/REVIEW.md` and a policy-edit line; a commit after approval into a second component was named in `show` and `merge` with "This does not stop the merge". The difference: rulings A to C in `architecture.md` define identity across revisions where the criterion's wording was short.
- **diff-derived-views: met, with a recorded difference.** 11 integration tests pass. On a diverged branch, `affected`, `status` and `merge` selected only `api`, and `affected main HEAD` selected `api` and `desk`. `show` printed `Components:` for a started and a merged item, and `log --component` filtered. The binary refuses `--json` on all three; no test pins that. The difference: an item merged before the `Atelier-Merge:` trailer (2026-11-11) has no footprint, 194 of 316 items here.
- **dogfood-docs-evals: met, with recorded differences.** 7 dogfood tests pass, the six descriptors validate, and five sentences sampled from `docs/product.md` matched real output. The differences: only the three crates carry merge checks; the descriptors do not copy CI's run-on-anything `rust` rule; `agent-factory-evals` does not watch `crates/**`; `roles/reviewer.md` is unchanged, because `docs/product/agent-factory.md` forbids review guidance without eval evidence and the brief carries it.
- **rollout-plan: met** by the section below.
- **Not run or proven, as the criteria say:** `components = true` on this repository's `master` (`atelier-oz72`), CI choosing its jobs with `atelier affected` (`atelier-qnjx`), and measurements on the work host's large repository.

### Rollout: version, changelog and the order into `atelier-oz72`

`Cargo.toml` and `Cargo.lock` say 0.11.0 for `atelier-core` and `atelier-cli` (`atelier-desk` stays 0.0.0). `CHANGELOG.md` has the `[0.11.0]` entry, reviewed against both binaries, with "Updating a host" as its reference. No `v0.11.0` tag exists and no binary, Desk or extension was installed. The installed 0.10.0 refuses `components = true` ("unknown field `components`") and a root `name`, `cwd` or `paths` ("unknown field `name`, expected `run`"), so every reader is upgraded before a repository uses either. In order:

1. In each repository, look in `.atelier/config.toml` for a root check with an empty `run`, or two unnamed root checks whose `run` differ only in whitespace, and fix it. 0.11.0 refuses such a config.
2. Tag the release on `master` (the human's; `v0.11.0`).
3. On each host, pull `master` into the checkout that supplies the symlinked `skills/agent-factory/` and, in the same step, `cargo install --path crates/atelier-cli --locked`; `atelier --version` says 0.11.0. Records and hooks stay as they are. On this host the skill is already live from `master`; its two new sentences were written and reviewed to hold on a 0.10.0 binary.
4. Rebuild the Desk server with `desk/service/install.sh` before any repository it serves opts in. Nothing it shows changed. The T3 Code extension needs no reinstall.
5. Move each repository's CI pin to the tagged commit before that repository opts in. astromech's `ATELIER_REV` is `atelier-pv58`.
6. Only then `atelier-oz72`, as an ordinary item in this repository: set `components = true`, delete both root `[[merge_check]]` entries in the same commit (each crate's descriptor runs the same two commands), update the two `AGENTS.md` sentences that describe today's state, and verify with `atelier check`, `atelier affected` and a live merge. The item carries this recommendation and the alternative.

### Not done, and filed

- `atelier-oz72` (`needs-human`): opt this repository in, after the rollout.
- `atelier-w3cd` (`needs-human`): whether a branch may drop a component's checks by deleting, moving or renaming it.
- `atelier-qnjx`: choose CI's jobs with `atelier affected` and delete `scripts/ci-jobs.sh`; blocked by `atelier-oz72`.
- `atelier-4gdy`: `docs/product.md` does not state the two rules in item 2's first sentence or that diffs count hidden submodule pointers; `CHANGELOG.md` and `docs/design.md` do.
- `atelier-cpfn`: `atelier merge` fails with a bare "invalid utf-8 sequence" on a branch holding a file name that is not UTF-8. It predates the mission and was found by a test for it.
- Declined on purpose: changed paths are decoded lossily before glob matching, so a `?` over a non-UTF-8 byte can miss; the component's directory still matches.
- Not attempted, as planned: Desk pages for components, a `components:` field on records, per-component review gates, build caching, `--json`.
