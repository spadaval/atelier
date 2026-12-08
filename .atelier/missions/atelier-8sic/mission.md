---
schema: atelier.mission
schema_version: 3
id: atelier-8sic
title: 'In-tree components: per-component review standards and diff-scoped merge checks'
status: open
labels: []
lead: null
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

- **component-model-and-cache (`atelier-g0o7`):** Deterministic Rust tests prove `atelier-component.toml` parsing (`deny_unknown_fields`), implicit directory + `watch`/negation glob matching (including overlapping nested components), `base_tip` discovery with `.git/` tree-OID JSON cache hit/miss/corrupt-fallback behavior, and `atelier check` / `pre-commit` validation (unique names, valid globs/cwds, existing `review.docs`, rejection of root-level `atelier-component.toml`). Existing repos without `components = true` behave identically.
- **scoped-merge-checks (`atelier-wtdg`):** Deterministic integration tests prove `atelier merge` selects only matching root/component checks (via `git diff --no-renames` covering additions, deletions, renames, `watch` globs, `.atelier/config.toml` full-run trigger, and newly added components on the branch), fails closed on unreadable diffs, runs component `setup` once before selected checks in `cwd`, skips `MergedCheckout` creation when zero checks apply, enforces qualified check identities for `ATELIER_SKIP`, and reports passed vs. skipped vs. failed checks accurately in `status`, `merge` stdout, and merge commit messages.
- **review-guidance (`atelier-s74c`):** Deterministic integration tests prove `atelier review` injects touched components' `lifecycle`, `review.guidance`, and `review.docs` paths from the reviewed diff (using `merge-base..commit` so unrelated base commits do not pollute the brief), flags edits to `atelier-component.toml` / `config.toml`, enforces zero mechanical per-component gates, and extends `post_approval` output in `merge`/`show` to call out newly entered components after approval.
- **diff-derived-views (`atelier-nxxq`):** Deterministic integration tests prove `atelier affected [<base> [<head>]] [--json]` outputs matching components and checks consistently with `merge`, `atelier show` displays touched components on started/merged items, and `atelier log --component <name>` filters item history by diff-derived component footprint without any new `item.md` or `mission.md` field.
- **dogfood-docs-evals (`atelier-8zsg`):** `atelier` contains validated `atelier-component.toml` descriptors for its own subsystems (`crates/atelier-core`, `crates/atelier-cli`, `crates/atelier-desk`, `desk`, `t3-extension`, `evals/agent-factory`), `docs/product.md`, `docs/design.md`, `AGENTS.md`, `README.md`, and `skills/agent-factory/` match the binary, and `cargo fmt -- --check`, `cargo clippy --all-targets -- -D warnings`, `cargo nextest run --workspace`, `target/debug/atelier check`, and `./evals/agent-factory/test.sh target/debug/atelier` all pass.
- **rollout-plan:** The mission `Result` documents the version bump/changelog status and the exact binary-first upgrade sequence before flipping `components = true` in `atelier/.atelier/config.toml` (and in other repositories).
- **Explicitly not yet run or proven at mission close:** Enabling `components = true` on `atelier`'s own `master` branch (held until host binaries and pinned CI revisions are upgraded so old binaries are not broken mid-rollout), replacing `scripts/ci-jobs.sh` with `atelier affected` in `.github/workflows/ci.yml` (follow-up once the released binary is in CI), and live measurements on the work host's unseen large repository.

## Scope

Items, in dependency order (see `shaping-brief.md`, `decisions.md`, and `architecture.md`):

1. **Walking Skeleton — `atelier-g0o7` (high):** Add `components = true` opt-in in `Config`, in-tree `atelier-component.toml` model and glob matcher, `base_tip` discovery with untracked `.git/` tree-OID JSON cache, and `atelier check` / `pre-commit` validation.
2. **Delivery — `atelier-wtdg` (high, blocked by `atelier-g0o7`):** Diff-scoped merge check selection for components and root `config.toml` (`setup`, `cwd`, `watch`, `paths`, qualified `ATELIER_SKIP`, skipped `MergedCheckout` when zero checks apply, truthful ran/skipped reporting in `status` and `merge`).
3. **Delivery — `atelier-s74c` (high, blocked by `atelier-g0o7`):** Diff-derived component review guidance injection (`lifecycle`, `review.guidance`, `review.docs`, policy-edit notice) in `atelier review`, plus non-blocking post-approval new-component notice in `merge`/`show`.
4. **Delivery — `atelier-nxxq` (medium, blocked by `atelier-g0o7`, `atelier-wtdg`):** Add `atelier affected [<base> [<head>]] [--json]` and diff-derived component views in `atelier show` and `atelier log --component <name>`.
5. **Delivery — `atelier-8zsg` (medium, blocked by `atelier-wtdg`, `atelier-s74c`, `atelier-nxxq`):** Dogfood `atelier-component.toml` descriptors across `atelier`'s subsystems, update docs and `skills/agent-factory/`, and add deterministic eval harness coverage.

Once `atelier-g0o7` through `atelier-8zsg` merge, the lead files and merges a closing version-bump and `CHANGELOG.md` rollout item before closing the mission, without pushing a release tag or installing binaries under an active mission.

**Out of scope:**
- Mechanical per-component review gates (`reviewers = 2`, banning `merge --trivial` or `verdict conditional`).
- Build or compile artifact caching across `MergedCheckout` worktrees.
- Explicit `components:` frontmatter fields on `item.md` or `mission.md`.
- Cross-repository catalogs, typed API provider/consumer catalogs, Backstage `catalog-info.yaml` compatibility, or Desk UI component pages.
- Flipping `components = true` in `atelier/.atelier/config.toml`, installing host binaries, updating other repositories' CI pins, or pushing release tags.

## Authority

- **Human-only limits:** Respect every explicit no-go in `shaping-brief.md` (no mechanical per-component review gates, no build/compile caching, no `components:` field on `item.md`/`mission.md`, no committed JSON index, no Backstage schema compatibility); do not flip `components = true` in `atelier/.atelier/config.toml` before host binary rollout; do not install host binaries, push release tags, or edit unrelated repositories.
- **Lead authority:** May refine later items' `Done when` checklists as earlier items land (`roles/lead.md`), settle review disputes within `decisions.md`, and file follow-up items for discoveries outside scope (such as Desk component views or switching `.github/workflows/ci.yml` to `atelier affected` post-release). Any reversal of a human decision in `shaping-brief.md` or `decisions.md` returns to the human.

## Result
