# Settled Shaping Brief: In-Tree Components for Review Standards & Diff-Scoped Merge Checks

**Date:** 2026-12-08
**Thread:** `8ffe54c6-1487-4e27-9df7-31590b225c83`
**Fulcrum board:** `atelier-components` (`http://127.0.0.1:7531/board/atelier-components`)
**Advisors:** Claude Fable 5.2 (`high`), GPT 6.2 Astra (`high`)

---

## Chosen Direction & Rationale

Split the problem cleanly along its two independent jobs—**components as a standards container** and **diff-scoped merge checks**—anchored by one simple in-tree file at the root of each component:

1. **In-tree TOML descriptor per component (`atelier-component.toml`):**
   - Lives directly at the root of each component directory alongside the code (no massive Markdown frontmatter; TOML matches `.atelier/config.toml` with zero new parser dependency).
   - Implicitly covers its own directory subtree, with optional `watch = [...]` globs for cross-cutting or root files (e.g. `Cargo.lock`, `desk/src/api/**`). Overlapping boundaries (such as nested or cross-cutting components) are allowed and natural.
   - Opt-in flag `components = true` in root `.atelier/config.toml` ensures older Atelier binaries fail loudly via `#[serde(deny_unknown_fields)]` instead of silently ignoring in-tree component merge checks across unsynchronized hosts or pinned CI jobs.
   - Base-tip policy preserved: `merge` reads component descriptors from `base_tip` (plus newly added components on the branch) so work branches cannot weaken or delete existing checks.

2. **Lightweight `.git/` JSON component index cache:**
   - Untracked cache stored in the Git common directory keyed by the evaluated commit's tree OID.
   - Accelerates diff-to-component matching across repeated commands while guaranteeing zero merge conflicts and zero staleness (a different tree OID simply rebuilds via `git ls-tree` + `CommitReader`).

3. **Diff-scoped merge checks (simple, fail-closed `git diff`):**
   - Component-scoped `[[merge_check]]` (with optional component `setup`, `cwd` defaulting to the component dir, and check `name`) live inside each component's `atelier-component.toml`; root `.atelier/config.toml` keeps global checks (and also gains optional `paths`, `cwd`, and `name`).
   - Selection uses `git diff --no-renames --name-only` between the merge's base parent and candidate head, failing closed on any diff error.
   - Skips creating `MergedCheckout` completely when zero checks apply; reports ran vs. skipped checks truthfully in `status`, `merge` output, and the merge commit message; uses qualified check identities so `ATELIER_SKIP` is unambiguous when two components run the same command.

4. **Per-component review standards via brief injection (zero mechanical gates):**
   - `atelier review` resolves touched components from the reviewed diff and injects each component's `lifecycle`, inline `review.guidance`, and relative paths to `review.docs` (rubrics, threat models, verification guides) straight into the brief—supporting both dialing *up* scrutiny (security/data-loss threat models) and dialing *down* ("internal experimental prototype: skip security/scale hardening findings").
   - `post_approval` output highlights (non-blocking) if post-approval edits enter a component not touched at `review.commit`.

5. **Diff-derived component attribution (no item/mission schema changes):**
   - `atelier affected`, `atelier show`, and `atelier log --component <name>` derive component footprints from git diffs without adding a `components:` field to `item.md` or `mission.md`.

---

## Explicit No-Gos

Each no-go states its reason and the condition under which it would stop holding:

1. **No mechanical per-component review gates (`reviewers = 2`, banning `merge --trivial` or `verdict conditional` per component).**
   - *Reason:* Across 992 items in 6 repos, review caught ~300 defects while `merge --trivial` was used twice and `conditional` caused zero traced escapes; adding per-component gates adds a multi-reviewer item state machine and reopens `atelier-ds10` staleness churn for minimal payoff.
   - *Revisit if:* Post-merge defect audits (`caused_by`) show repeated escapes caused specifically by unreviewed `--trivial`/`conditional` merges or single-reviewer misses on high-risk components despite brief-injected rubrics and threat models.

2. **No build/compile caching inside Atelier (no persistent/warm `MergedCheckout` or Bazel-like build artifact cache).**
   - *Reason:* Managing build/install cache invalidation across lockfiles, generated files, and toolchains turns Atelier into a fragile build tool ("that way lies madness"), and fresh JS installs on this host measured 0.19s–1.9s via external package-manager caches.
   - *Revisit if:* Measurements on a target large compiled repo prove `MergedCheckout` compile time dominates merges AND external toolchain caches (`CARGO_TARGET_DIR`, `sccache`, Bazel remote cache) cannot solve it outside Atelier.

3. **No explicit `components:` frontmatter field on `item.md` or `mission.md` in this pass.**
   - *Reason:* 59%–87% of merged items across tracked repos touch multiple top-level areas, existing labels track product themes rather than directories, and git diffs already provide ground-truth attribution without filing ceremony or schema churn.
   - *Revisit if:* A large monorepo backlog grows past ~100+ open items and planning/filtering unstarted items by component (before code exists) becomes a recurring bottleneck that labels and `## Scope` cannot answer.

4. **No typed API provider/consumer catalog or cross-repo catalog in this pass.**
   - *Reason:* User scoped this pass to a single repository and confirmed contract tests can stay owned by the toolchain that fails them (triggered via `watch` globs, as `atelier-desk/tests/types.rs` already does).
   - *Revisit if:* Multi-repo dependency tracking on the Desk or "list all consumers before deprecating API X" queries become a real recurring need.

5. **No Backstage `catalog-info.yaml` compatibility and no giant YAML frontmatter in Markdown files.**
   - *Reason:* Explicit human constraints from shaping; Backstage compatibility adds Kubernetes-envelope boilerplate (`apiVersion`, `kind`, `namespace`, `Group`/`User`) for zero local benefit, and TOML + linked Markdown docs keeps config separate from prose.
   - *Revisit if:* Adoption in a corporate monorepo requires ingesting existing `catalog-info.yaml` files without maintaining duplicate descriptors.

6. **No committed generated JSON component index in `.atelier/`.**
   - *Reason:* A committed index creates merge conflicts whenever two branches add components and can drift from in-tree descriptors. Caching belongs in an untracked `.git/` file keyed by commit tree OID.
   - *Revisit if:* An external tool outside Git needs a static committed manifest at rest without running `atelier`.

7. **No Desk UI component pages in this mission.**
   - *Reason:* Deliberately outside this pass's boundary so core/CLI semantics stabilize first; Desk can consume the core API in a follow-up mission once component descriptors are live.
   - *Revisit if:* Core component discovery and `log --component` prove useful in daily use and the human wants a Desk component view.
