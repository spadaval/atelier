# Mission `atelier-8sic` Architecture

Codebase-verified contracts, seams, and failure modes for in-tree components, diff-scoped merge checks, and component review guidance. Living document: update as items land.

## Walking Skeleton & Item Seams

1. **`atelier-g0o7` (Walking Skeleton):** Core `Component` schema (`atelier-component.toml`), `components = true` opt-in in `Config`, glob/path matcher, `base_tip`/commit and working-tree discovery, `.git/` tree-OID-keyed JSON index cache, and `atelier check` + `pre-commit` validation. Standalone, zero behavior change for repos without `components = true`.
2. **`atelier-wtdg` (Delivery, blocked by `atelier-g0o7`):** Diff-scoped `merge_check` selection in `merge.rs` and `status`, component `setup` + `cwd`, skipping `MergedCheckout` when zero checks apply, qualified check IDs for `ATELIER_SKIP`, and truthful ran/skipped reporting in CLI output and merge commit messages.
3. **`atelier-s74c` (Delivery, blocked by `atelier-g0o7`; parallel with `atelier-wtdg`):** Diff-derived component review guidance injection in `atelier review` (`review.rs`, `output.rs`) and non-blocking post-approval new-component notice via `post_approval.rs`.
4. **`atelier-nxxq` (Delivery, blocked by `atelier-g0o7`, `atelier-wtdg`):** `atelier affected [<base> [<head>]]` CLI command (plain + `--json`) and diff-derived component display/filtering in `atelier show` and `atelier log --component <name>`.
5. **`atelier-8zsg` (Delivery, blocked by `atelier-wtdg`, `atelier-s74c`, `atelier-nxxq`):** Dogfood `atelier-component.toml` files in `atelier` itself (without flipping `components = true` in `.atelier/config.toml` until rollout—see Rollout below), update docs (`docs/product.md`, `docs/design.md`, `AGENTS.md`, `README.md`), update `skills/agent-factory/`, and add deterministic eval harness coverage (`evals/agent-factory/`).

## Verified Contracts

### 1. Root `.atelier/config.toml` (`crates/atelier-core/src/model/config.rs:5-26`)
- Add optional `#[serde(default, skip_serializing_if = "is_false")] pub components: bool` to `Config` (serialized only when `true`, so existing configs remain byte-identical).
- Extend `MergeCheck` with optional fields (all `#[serde(default, skip_serializing_if = "...")]`, `deny_unknown_fields` preserved):
  - `pub name: Option<String>` — short display & `ATELIER_SKIP` label.
  - `pub run: String` — shell command (required, non-empty).
  - `pub cwd: Option<String>` — optional repo-relative working directory (validated: relative, no `..`, exists at checked tree).
  - `pub paths: Vec<String>` — optional repo-relative glob patterns; when empty, the root check runs on every code merge (100% backward compatible).
- **Old-binary safety:** Because existing `Config` and `MergeCheck` use `#[serde(deny_unknown_fields)]`, any repo setting `components = true` (or using `paths`/`cwd`/`name` on root checks) causes older binaries to refuse loudly instead of silently skipping checks.

### 2. In-Tree Component Descriptor (`atelier-component.toml`)
Lives at `<component-dir>/atelier-component.toml` (root-level `atelier-component.toml` is disallowed to avoid ambiguity with `.atelier/config.toml`; every component lives in a subdirectory `<dir>/`). Parsed with `toml` (already in `crates/atelier-core/Cargo.toml`) and `#[serde(deny_unknown_fields)]`:

```toml
schema_version = 3
name = "desk"
description = "The Desk web application"       # optional
lifecycle = "production"                        # optional: experimental | production | deprecated
watch = ["Cargo.lock", "!desk/src/api/**"]      # optional extra repo-relative globs/exclusions

setup = ["pnpm install --frozen-lockfile"]      # optional ordered setup run once when >=1 check applies

[review]                                        # optional
guidance = "Internal tool UI; prioritize broken flows over hardening."  # optional short inline rubric
docs = ["REVIEW.md", "THREAT_MODEL.md"]         # optional paths relative to component dir (or repo-root if prefixed with `//` or validated clearly—prefer component-dir-relative, with `../` disallowed or normalized within repo root)

[[merge_check]]                                 # optional, zero or more
name = "tests"                                  # optional; defaults to `run`
run = "pnpm test"
cwd = "."                                       # optional; relative to component dir (default `.`)
paths = []                                      # optional narrower sub-filter relative to repo root
```

- **Path matching & glob rules (`crates/atelier-core/src/components.rs`):**
  - Every component implicitly matches `<component-dir>/**` (all files under its directory).
  - Positive globs in `watch` add extra repo-relative paths (e.g. `Cargo.lock`, `desk/src/api/**`). Negation globs starting with `!` exclude matching paths from that component (e.g. `!desk/src/api/**` or `!**/*.md`). Evaluation order: implicit `<component-dir>/**` plus positive `watch` globs, then `!` exclusions applied; if a `[[merge_check]]` specifies non-empty `paths`, it narrows/overrides which changed paths trigger that individual check.
  - Overlapping/nested components are **allowed** (e.g. `services/auth/` and `services/auth/migrations/` both match `services/auth/migrations/001.sql`).
  - Glob syntax: deterministic, self-contained matcher (or `globset` if warranted—prefer zero new dependencies if a clean ~80-line segment glob matcher covering `*`, `**`, `?` passes thorough unit tests, or add `globset` in workspace `Cargo.toml` if cleaner; implementer's call as long as `cargo metadata --locked` passes).
  - **Special policy-file triggers:**
    - Editing `.atelier/config.toml` runs all checks (root + all components) and requires fresh CI (already true for CI in `merge.rs`).
    - Editing `<dir>/atelier-component.toml` counts as touching that component (triggers its checks) and counts as code (never record-only).
    - Path diffing always uses `git diff --no-renames --name-only` between base parent and candidate head so deletions and moved files match both old and new paths. Any diff failure fails closed (refuses rather than skipping).

### 3. Discovery & `.git/` JSON Index Cache (`crates/atelier-core/src/components.rs`)
- **Commit-pinned discovery (`base_tip` or any commit):**
  - Resolve the commit's root tree OID (`git rev-parse <commit>^{tree}`).
  - Check `<git-common-dir>/atelier-components-cache.json`:
    - Format: JSON map (bounded LRU/recent entries, e.g. max 16 tree OIDs, or single-entry `{ "tree": "<oid>", "components": [...] }`) storing parsed `ComponentRecord`s (`dir`, `path`, parsed descriptor) keyed by `<tree-oid>`.
    - Cache hit: deserialize JSON directly (<1ms) and return.
    - Cache miss or corrupt/unreadable cache: enumerate `atelier-component.toml` files via `git ls-tree -r --name-only <commit>` filtered for basename `atelier-component.toml`, read blobs through `CommitReader` (`crates/atelier-core/src/records/at_commit.rs`), parse, write cache atomically (temp file in common dir + rename; ignore non-fatal cache write errors on read-only dirs).
- **Working-tree discovery (used by `atelier check` and `pre-commit`):**
  - Never uses the commit cache. Uses `git ls-files` + `git ls-files --others --exclude-standard` (or staged index in `pre-commit` via `CommitReader::staged`) to find all `atelier-component.toml` files in the checkout/index.
- **Validation (`crates/atelier-cli/src/check.rs` & `crates/atelier-core/src/components.rs`):**
  - When `config.components == true`: validate every discovered `atelier-component.toml` (valid TOML, `schema_version = 3`, unique slug `name` across repo, not at repo root, valid `cwd` staying inside repo, valid glob patterns, non-empty `setup`/`run` commands, unique check identifiers within each component, every `review.docs` path resolves within repo and exists at the validated tree/checkout).
  - Also validate that when `config.components == false` no invalid `atelier-component.toml` breaks existing repos—wait: if `atelier-component.toml` files exist while `components = false` (as during staged dogfooding rollout in `atelier-8zsg`), `atelier check` can still validate any present `atelier-component.toml` files (or expose them cleanly without activating check skipping until `components = true`)—specify clearly in `atelier-g0o7`: **validate any `atelier-component.toml` files present in the tree during `atelier check` and `pre-commit` even before `components = true` is flipped, while `merge` and `review` only activate component behavior when `components = true` (or `review`/`affected` can read descriptors once present, while `merge` check-skipping strictly gates on `components = true`)**. Wait—keeping ALL component behavior gated cleanly on `components = true` except `atelier check` validating syntax of any present `atelier-component.toml` files avoids any surprise before rollout while ensuring dogfooded files in `atelier-8zsg` are continuously validated by CI!

### 4. Scoped Merge Checks (`crates/atelier-cli/src/merge.rs`, `crates/atelier-cli/src/output.rs`)
- **Base-tip authority (`merge.rs:259-308`):**
  - Read `Config` and existing component descriptors from `base_tip` (so a branch cannot delete or weaken checks of existing components).
  - Also discover any **newly added** `atelier-component.toml` on the branch (`head` not present at `base_tip`) and include its checks for the merge!
  - Compute changed paths between `base_tip` and the merged tree (`git diff --no-renames --name-only <base_tip> <commit>` — matching what actually lands on base).
- **Selection & Execution:**
  - Select matching root `[[merge_check]]` entries (in config order), then matching components (sorted by `name`).
  - If **zero** checks are selected (and `!records`), **skip creating `MergedCheckout` entirely** and report `0 merge checks ran (N skipped: no matching files changed)`.
  - If ≥1 checks are selected, create `MergedCheckout` once, run selected root checks (each in its `cwd`, default repo root), then for each affected component with ≥1 selected check, run its `setup` commands in order in the component's directory (if any setup fails, treat as a check failure for that component with qualified ID `<component>:setup`), then run its selected `merge_check`s in order.
- **Qualified Check Identity & `ATELIER_SKIP` (`output.rs:1915-2015`, `skip.rs`):**
  - Root check ID: `check.name` if set, else `check.run` (100% backward compatible with existing `ATELIER_SKIP="<run>: <reason>"`!).
  - Component check ID: `<component>:<name>` when `name` is set, else `<component>:<run>` (and `<component>:setup` for a failing setup command).
  - `Skip::pass_naming` matches that qualified ID, and `output::check_unnamed` prints the exact `ATELIER_SKIP='<id>: <why>'` line.
- **Truthful Reporting (`output.rs:148-170`, `1915-1943`, `2147`):**
  - `atelier status` (on an approved item): computes changed paths against `base_tip` and lists which checks will run vs. how many are skipped for this branch's current diff.
  - `atelier merge` output & merge commit message: separately list **passed** checks, **skipped (unaffected)** checks, and **failed (passed via `ATELIER_SKIP`)** checks—never claiming a skipped check passed.

### 5. Review Brief Injection & Post-Approval Visibility (`crates/atelier-cli/src/review.rs`, `crates/atelier-cli/src/output.rs`, `crates/atelier-core/src/post_approval.rs`)
- **Review brief (`review.rs:434-485`, `output.rs:1310-1384`):**
  - When `components = true`, compute touched components from the reviewed branch diff (`git diff --no-renames --name-only <merge-base> <commit>`), reading descriptors from `base_tip` plus any newly added components at `commit`.
  - If ≥1 components are touched, print a **Component standards** section in the review brief (before the diff command) listing each touched component's:
    - `name`, directory, and `lifecycle` (if set; e.g. call out `experimental` or `deprecated` clearly)
    - inline `review.guidance` (if set)
    - repo-relative paths to each doc in `review.docs` (e.g. `services/auth/THREAT_MODEL.md`) with a short instruction to read them before forming findings and risk sizing.
  - If a branch modifies an existing `atelier-component.toml` (or `.atelier/config.toml`), add a one-line notice in the brief that component policy/checks changed on this branch.
  - **No mechanical per-component gates:** `verdict`, `actions.rs`, `merge --trivial`, and `verdict conditional` stay uniform.
- **Post-approval boundary notice (`post_approval.rs`, `view_output.rs`, `merge.rs:175-178`):**
  - When `components = true` and `PostApproval::Compared { changed, .. }` is non-empty, compare the components matched by `changed` against the components touched at `review.commit`.
  - If post-approval edits entered any component **not** touched at `review.commit`, include a clear non-blocking line in `atelier merge` and `atelier show` naming the newly entered component(s) and their review docs.

### 6. `atelier affected`, `show`, and `log --component` (`crates/atelier-cli/src/main.rs`, `commands.rs`, `history.rs`)
- `atelier affected [<base> [<head>]] [--json]`:
  - Defaults `<base>` to `base_tip` and `<head>` to `HEAD`.
  - Prints affected components (sorted by name) and selected checks (plus skipped count), with `--json` for CI scripts like `.github/workflows/ci.yml`.
- `atelier show <item>`: for started or merged items when `components = true`, displays the diff-derived `Components:` line (sorted touched component names).
- `atelier log [--component <name>]`: when `--component <name>` is passed, filters item merge/action history to items whose merge diff touched component `<name>` (matching against descriptors at `base_tip`, reporting clearly if `<name>` is unknown).

## Known Rabbit Holes & Rollout Ordering

- **Host & CI binary upgrade ordering (`atelier-8zsg`):** Because older `atelier` binaries refuse unknown keys in `.atelier/config.toml` (`components = true`), `atelier-8zsg` must **add** the `atelier-component.toml` files to `atelier` (validated by `atelier check`), update docs/skills/evals, and document the exact rollout sequence in `Result`—**without** flipping `components = true` in `atelier`'s own `.atelier/config.toml` until the new binary is installed on hosts and pinned CI revisions (e.g. `astromech`) are updated.
- **CI `evals` job (`scripts/ci-jobs.sh:49-52`):** Runs only when `evals/` changes, so Rust-only items (`atelier-g0o7`, `atelier-wtdg`, `atelier-s74c`, `atelier-nxxq`) should run `./evals/agent-factory/test.sh target/debug/atelier` locally as part of verification to catch brief/output regressions early.
- **Clean base-merge noise in `review`:** Compute touched components in `atelier review` from `git merge-base <base_tip> <commit>..<commit>` (two-dot from merge-base), NOT raw `base_tip..commit`, so unrelated base commits never pollute the reviewer's component list.
- **Symlinked skills on this host:** Remember `~/.claude/skills/agent-factory` and `~/.agents/skills/agent-factory` symlink to `master`, so keep skill wording compatible with repos that have not yet enabled `components = true`.
