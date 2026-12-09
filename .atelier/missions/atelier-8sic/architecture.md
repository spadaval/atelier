# Mission `atelier-8sic` Architecture

Codebase-verified contracts, seams, and failure modes for in-tree components, diff-scoped merge checks, and component review guidance. Living document: update as items land.

## Walking Skeleton & Item Seams

1. **`atelier-g0o7` (Walking Skeleton):** Core `Component` schema (`atelier-component.toml`), `components = true` opt-in and extended `MergeCheck` fields in `Config`, `globset` matcher, `base_tip`/commit and working-tree discovery, `.git/` versioned tree-OID JSON index cache, `atelier check` + `pre-commit` validation, and a fail-closed `merge` guard refusing any `base_tip` config that sets `components = true` or root `cwd`/`paths` until `atelier-wtdg` lands.
2. **`atelier-wtdg` (Delivery, blocked by `atelier-g0o7`):** Diff-scoped `merge_check` selection in `merge.rs` and `status` (with root `MergeCheck` extensions and `components = true` activated independently), merged-tree catalog validation, component `setup` + `cwd`, skipping `MergedCheckout` when zero checks apply, unambiguous qualified check IDs for `ATELIER_SKIP`, and truthful ran/skipped reporting in CLI output and merge commit messages.
3. **`atelier-s74c` (Delivery, blocked by `atelier-g0o7`; parallel with `atelier-wtdg`):** Diff-derived component review guidance injection in `atelier review` (`review.rs`, `output.rs`) with rubric revision/edit notices, and non-blocking post-approval new-component notice via `post_approval.rs`.
4. **`atelier-nxxq` (Delivery, blocked by `atelier-g0o7`, `atelier-wtdg`):** `atelier affected [<base> [<head>]]` CLI command (plain line-oriented output, no `--json`) matching `merge` on diverged branches by default, and diff-derived component display/filtering in `atelier show` and `atelier log --component <name>`.
5. **`atelier-8zsg` (Delivery, blocked by `atelier-wtdg`, `atelier-s74c`, `atelier-nxxq`):** Dogfood `atelier-component.toml` files in `atelier` itself (with a scratch-repo verification test enabling `components = true` against `scripts/ci-jobs.test.sh` scenarios, without flipping `components = true` in `atelier/.atelier/config.toml` until rollout item `atelier-oz72`), update docs (`docs/product.md`, `docs/design.md`, `AGENTS.md`, `README.md`), update `skills/agent-factory/` (staying compatible with installed 0.10.0 binaries), and add deterministic eval harness coverage (`evals/agent-factory/`).

## Verified Contracts

### 1. Root `.atelier/config.toml` (`crates/atelier-core/src/model/config.rs:5-26`)
- Add optional `#[serde(default, skip_serializing_if = "is_false")] pub components: bool` to `Config` (serialized only when `true`, so existing configs remain byte-identical).
- Extend `MergeCheck` with optional fields (all `#[serde(default, skip_serializing_if = "...")]`, `deny_unknown_fields` preserved):
  - `pub name: Option<String>` — optional short slug (`validate_slug`: lowercase letters, digits, single inner hyphens; no spaces, no `:`).
  - `pub run: String` — shell command (required, non-empty).
  - `pub cwd: Option<String>` — optional repo-relative working directory (validated: relative, no `..` escape, no leading `/`).
  - `pub paths: Vec<String>` — optional repo-relative glob patterns; when empty, the root check runs on every code merge (100% backward compatible).
- **Root check identities:** unique within the config, with one exception kept for configs written before `name` existed: two unnamed root checks with an identical `run` are allowed. Component checks get no such exception (lead ruling, 2026-12-08).
- **Independent activation:** Root `MergeCheck` extensions (`name`, `cwd`, `paths`) apply to root checks independently and NEVER activate `atelier-component.toml` loading/execution while `config.components == false`.
- **Intermediate commit safety (`atelier-g0o7`):** Until `atelier-wtdg` implements execution, `merge.rs` must refuse any merge whose `base_tip` config has `components = true` or any root `[[merge_check]]` with `cwd.is_some()` or `!paths.is_empty()`.
- **Old-binary safety:** Because existing `Config` and `MergeCheck` use `#[serde(deny_unknown_fields)]`, any repo setting `components = true` (or using `paths`/`cwd`/`name` on root checks) causes older binaries to refuse loudly instead of silently skipping checks.

### 2. In-Tree Component Descriptor (`atelier-component.toml`)
Lives at `<component-dir>/atelier-component.toml` (root-level `atelier-component.toml` is refused to avoid ambiguity with `.atelier/config.toml`). Parsed with `toml` (already in `crates/atelier-core/Cargo.toml`) and `#[serde(deny_unknown_fields)]`:

```toml
schema_version = 3
name = "desk"
description = "The Desk web application"       # optional
lifecycle = "production"                        # optional: experimental | production | deprecated
watch = ["Cargo.lock", "!desk/src/api/**"]      # optional extra repo-relative globs/exclusions

setup = ["pnpm install --frozen-lockfile"]      # optional ordered setup run once when >=1 check applies

[review]                                        # optional
guidance = "Internal tool UI; prioritize broken flows over hardening."  # optional short inline rubric
docs = ["REVIEW.md", "THREAT_MODEL.md"]         # optional paths strictly relative to component dir

[[merge_check]]                                 # optional, zero or more
name = "tests"                                  # optional slug (cannot be "setup"); defaults to `run`
run = "pnpm test"
cwd = "."                                       # optional; relative to component dir (default `.`)
paths = []                                      # optional repo-relative globs narrowing when this check runs
```

- **Strict single-rule path semantics (`crates/atelier-core/src/components.rs`):**
  - **Glob engine:** Use the `globset` crate in workspace `Cargo.toml` (deterministic, tested segment matching supporting `*`, `**`, `?`).
  - **Component match rule:** A path matches a component iff it matches `<component-dir>/**` OR any positive glob in `watch`, AND does NOT match any `!`-prefixed exclusion glob in `watch`. Overlapping/nested components are allowed.
  - **Per-check `paths` rule:** When a component `[[merge_check]]` has `paths = []` (empty), it runs whenever any changed path matches the component. When `paths` is non-empty it is a true narrowing: the check runs only when one changed path both matches the component and matches the check's own `paths` globs (positive globs minus `!` exclusions)—or when `.atelier/config.toml` or the component's own `atelier-component.toml` changed. A path that matches `paths` but lies outside the component does not run the check; add it to the component's `watch` to make it count (lead ruling, 2026-12-08, as `atelier-g0o7` landed).
  - **`review.docs` path rule:** Strictly relative to `<component-dir>` (leading `/` rejected; `..` may not escape the repository root; normalized path must exist in the validated checkout/commit).
  - **`cwd` path rule:** On a component check, relative to `<component-dir>` (default `.`); on a root check, relative to repo root (default `.`). Leading `/` and `..` escaping repo root are rejected.
  - **Special policy-file triggers:**
    - Editing `.atelier/config.toml` runs all checks (root + all enabled components) and requires fresh CI.
    - Editing `<dir>/atelier-component.toml` counts as touching that component (triggers all its checks) and counts as code (never record-only).
    - Path diffing always uses `git diff --no-renames --name-only` so deletions and moved files match both old and new paths. Any diff failure fails closed (refuses rather than skipping).

### 3. Discovery, `.git/` JSON Cache & Validation (`crates/atelier-core/src/components.rs`, `crates/atelier-cli/src/check.rs`)
- **Commit-pinned discovery (`base_tip` or any commit):**
  - Resolve the commit's root tree OID (`git rev-parse <commit>^{tree}`).
  - Cache file at `<git-common-dir>/atelier-components-cache.json` with one concrete bounded format:
    ```json
    {
      "cache_version": 1,
      "entries": [
        { "tree": "<tree-oid>", "components": [ ... ] }
      ]
    }
    ```
    (Keep at most 16 most-recent entries.)
  - Cache hit requires BOTH `cache_version == CURRENT_CACHE_VERSION` AND matching `tree == <tree-oid>`. Any version mismatch, JSON parse error, or missing entry discards/ignores the cache and rebuilds via `git ls-tree -r --name-only <commit>` + `CommitReader` (`crates/atelier-core/src/records/at_commit.rs`), writing back atomically via temp file + rename (ignoring non-fatal write errors on read-only dirs).
- **Working-tree & index discovery (used by `atelier check` and `pre-commit`):**
  - Never uses the commit cache. Uses `git ls-files` + `git ls-files --others --exclude-standard` in `atelier check`, and staged index entries in `pre-commit`.
- **Validation contract (`atelier check`, `pre-commit`, and merged-tree check in `merge`):**
  - `atelier check` and `pre-commit` validate every `atelier-component.toml` present in the checkout/index regardless of whether `components = true` is flipped yet (so dogfooded descriptors are validated continuously before rollout).
  - Validation checks: valid TOML (`deny_unknown_fields`), `schema_version == 3`, non-root path, unique slug `name` across the entire repo, valid slug `check.name` (no spaces, no `:`, and not `"setup"` on component checks), unique check identities within each component and within root config, valid `globset` patterns in `watch`/`paths`, valid in-repo `cwd`, non-empty `setup`/`run` strings, and existing `review.docs` paths.
  - Runtime behavior in `merge`, `status`, `review`, `show`, `log`, and `affected` reads component descriptors strictly when `config.components == true` at `base_tip`.

### 4. Scoped Merge Checks & Merged-Tree Catalog Validation (`crates/atelier-cli/src/merge.rs`, `crates/atelier-cli/src/output.rs`, `crates/atelier-core/src/skip.rs`)
- **Merged-tree catalog validation (`merge.rs:274`):**
  - Always validate the merged commit's combined component descriptors (analogous to `records_at`), even when zero configured merge checks apply, so two concurrent branches that each validly add the same component `name` under different directories are refused at merge instead of corrupting `base`.
- **Base-tip authority & moved/deleted components (`merge.rs:259-308`):**
  - When `config.components == true` at `base_tip`: load existing descriptors from `base_tip` and newly added descriptors from the merged tree.
  - If a branch deletes or moves a component that existed at `base_tip` (its `<dir>/atelier-component.toml` no longer exists at that path in the merged tree), skip that removed base-tip descriptor's checks (since its directory/cwd may be gone) while running any newly added/moved component's checks at its new path; if a component's descriptor still exists in the merged tree but its `cwd` is missing, fail the check cleanly.
  - Compute changed paths via `git diff --no-renames --name-only <base_tip> <merged_commit>`.
- **Branch-forecast parity (`status` and default `affected`):**
  - `status` (on an approved item) and `atelier affected` (with no explicit revision args) forecast the same net branch delta `merge` will test: attempt a virtual `git merge-tree <base_tip> HEAD` and diff `<base_tip>` against that merged tree (falling back to `git merge-base <base_tip> HEAD..HEAD` if the virtual merge conflicts). On a diverged, cleanly mergeable branch where base added `api/file` and the branch added `ui/file`, `status`, default `affected`, and `merge` all see only `ui/file`.
  - Explicit `atelier affected <base> <head>` compares `<base>..<head>` directly with `--no-renames`.
- **Selection, Setup & Skipped Checkout:**
  - Select matching root `[[merge_check]]` entries (in config order), then matching components (sorted by `name`).
  - If zero checks are selected (and `!records`), skip creating `MergedCheckout` completely and report `0 merge checks ran (N skipped: no matching files changed)`.
  - If ≥1 checks are selected, create `MergedCheckout` once, run selected root checks in their `cwd`, then for each affected component with ≥1 selected check run its `setup` commands in order in `<component-dir>` (failing setup stops that component's checks with ID `<component>:setup`), then run its selected `merge_check`s in order.
- **Unambiguous Check Identity & `ATELIER_SKIP` (`skip.rs:227`, `output.rs:1915-2015`):**
  - Root check ID: `check.name` (a slug, no `:`) if set, else `check.run`.
  - Component check ID: `<component>:<name>` when `name` is set, else `<component>:<run>`; setup failure ID: `<component>:setup`.
  - **One identity set per merge.** Every root check id, every component check id and every `<component>:setup` id in the effective catalog, selected or not. Identities are compared in one-line form (whitespace collapsed). Validation refuses two identities equal in that form, except two unnamed root checks whose `run` is byte-identical; an unnamed component check with `run = "setup"`; and an unnamed root check whose `run` equals any component identity. All are refused before any check runs.
  - **How a reason names checks (lead ruling, 2026-12-08, replacing the per-identity substring search after two review rounds found bypasses in it).** The reason is read once, left to right, like a lexer, in one-line form. A position is a boundary when it is the reason's start or follows a space, a quote or a backtick. At a boundary, among the identities written there and followed by `:` and then a space or the reason's end, the longest is named, and reading resumes after its colon. Otherwise reading moves on one character. Nothing else names a check. What a reason names is resolved once per merge, before checks run, against the whole identity set, and each failure asks that answer.
    - So text inside a named identity, or straddling it and its explanation, names nothing: `desk:printf x; false: flaky` names only `desk:printf x; false`; `make desk: flaky` names only `make desk`; `false tail: flaky: expected` names only `false tail`, not `tail: flaky`.
    - Every identity has a usable form, the one the tool's hints print: `<id>: <why>` at the start of the reason or of a later clause. With identities `false` and `false:`, `false: why` names the first and `false:: why` the second.
    - A reason that writes two identities, each at a boundary with its own colon, names both: `failed: flaky; api:setup: registry down`.
    - The colon must be followed by a space or the end, so `true:flaky`, which named `true` in 0.10.0, names nothing. The changelog records this.
- **Truthful Reporting:**
  - `atelier status`, `atelier merge` stdout, and the merge commit message separately report passed checks, skipped (unaffected) checks, and failed checks passed by `ATELIER_SKIP`—never listing a skipped check as passed. Checks that did not run because their component's `setup` failed are a fourth outcome, never filed under failed. Stdout and the commit message are rendered from one list of outcomes.
  - The unchanged 0.10.0 wording is used only when the policy has no extension at all: `components` unset and no root check with `name`, `cwd` or `paths`. It is chosen from the policy, never from what one merge happened to select or skip.

### 5. Review Brief Injection & Post-Approval Visibility (`crates/atelier-cli/src/review.rs`, `crates/atelier-cli/src/output.rs`, `crates/atelier-core/src/post_approval.rs`)
- **Review brief (`review.rs:434-485`, `output.rs:1310-1384`):**
  - When `components = true` at `base_tip`, compute touched components from `git diff --no-renames --name-only <merge-base> <commit>` (so unrelated base commits never pollute the brief), reading descriptors from `base_tip` plus newly added descriptors at `commit`.
  - If ≥1 components are touched, print a **Component standards** section before the diff command listing each touched component (sorted by `name`), its directory, `lifecycle` (`experimental` / `production` / `deprecated`), inline `review.guidance`, and each `review.docs` path together with which revision holds the authoritative copy (`base_tip` vs. branch `HEAD` for newly added components, e.g. `git show <base_tip>:<path>` when the checkout may lag an advanced base).
  - If the branch modifies an existing `atelier-component.toml`, `.atelier/config.toml`, or any referenced `review.docs` file, print a clear one-line notice calling out those policy/rubric edits for the reviewer.
  - Zero mechanical per-component gates.
- **Post-approval boundary notice (`post_approval.rs`, `view_output.rs`, `merge.rs:175-178`):**
  - When `components = true` and `PostApproval::Compared { changed, .. }` is non-empty, compare components matched by `changed` against components touched at `review.commit`; if any new component was entered after approval, print a clear non-blocking notice in `atelier merge` and `atelier show` naming the newly entered component(s) and their `review.docs`.

### 6. `atelier affected`, `show`, and `log --component` (`crates/atelier-cli/src/main.rs`, `commands.rs`, `history.rs`)
- `atelier affected [<base> [<head>]]`: plain line-oriented output (no `--json`, matching ADR 0022 in `docs/design.md:2181`): prints affected components, selected check IDs, and skipped count. Defaults to branch-forecast mode (virtual merge against `base_tip`, matching `merge` and `status`); explicit `<base> <head>` diffs `<base>..<head>` directly.
- `atelier show <item>`: when `components = true`, displays diff-derived `Components:` line (sorted touched component names) for started and merged items.
- `atelier log --component <name>`: filters item history to items whose merge diff (or active branch diff) touched component `<name>` against `base_tip` descriptors, refusing clearly if `<name>` is unknown or `components` is not enabled.

## Component identity across revisions (lead rulings A to C, 2026-12-08, landed with `atelier-s74c`)

These supersede section 5 where they differ. They are implemented in `atelier_core::components::touch` (`Touch::read`, `Touch::touched`, `standards`, `entered`); `atelier-nxxq` calls `Touch::touched` for `show` and `log`.

- **A. Whose standards: a component is its name.** If the base tip has a component with that name, the base's copy holds, read at the base tip in the base's directory, wherever the branch keeps its copy: unchanged, edited, moved on the branch, or left at an old path because the base moved it. Only a name the base tip lacks is added by the branch, read at the commit under review.
  - **Touched** is the union, by name, of the base's components and the head's components that the fork-point diff touches. Each name appears once. A rename in place shows the old name with the base's standards and the new name as added.
  - **Policy edits** are the fork-point diff's paths that existed at the fork and are `.atelier/config.toml`, a descriptor, or a document named by a descriptor at the base tip or at the head.
- **B. What an approval covered: a component is its name and its directory.** A change since approval enters a component unless a component with the same name in the same directory was covered. A move, a rename, or a reused name in a new directory after approval counts as entered.
- **C. Coverage is what the reviewed commit could have been reviewed against:** the base's descriptors at the reviewed commit's fork point from the base tip, plus the reviewed commit's own, over its diff since that fork point. Nothing the base gained later adds coverage. If `components` was not `true` at that fork point, the approval covered nothing. This errs toward an extra notice, which never stops a merge.
- A component with no `lifecycle` prints no lifecycle word: unset means unspecified, not `production`.
- A descriptor may not live under `.atelier/` (validation refuses it), so a descriptor can never merge as a record.
- `watch` and `paths` globs starting with `./` or `/`, or ending in `/`, are refused at validation: Git reports root-relative file names, so they would match nothing.

## Landed: `atelier-nxxq` (2026-12-08)

This supersedes section 6 where they differ. Samples of every line are in the Report of `.atelier/items/atelier-nxxq/item.md`.

- **`atelier affected`** with no revision calls `components::forecast`, the call `status` makes, so it names what `merge` would run now. With `<base> [<head>]` it calls `components::select` with `<base>`'s config and components plus those `<head>` adds. Output is one fact per line: `Changed paths:`, `Components:`, `Runs:`, `Skips:`, `Not run:` and a `Merge checks:` count. Every `Runs:` and `Skips:` value is the identity `ATELIER_SKIP` takes. A revision that names no commit, a missing config and an invalid catalog are refusals (exit 1); a Git failure is an error (exit 2); neither prints an empty answer. On a backlog or mission branch, or a head already in the base, it says there is nothing to forecast and exits 0.
- **A branch is a records branch by `commands::records_branch`**, the one function `merge`, `submit` and `affected` ask.
- **An item's change in Git is `atelier_core::footprint`.** `Merges::read` finds each merge on the base's first-parent line by its `Atelier-Merge:` trailer. `Work::of` takes an item's merge, else its unmerged branch's tip, else nothing. `Work::paths` is the merge against its first parent, or the branch since it forked. An item merged before the trailer existed has no footprint.
- **`atelier show <item>`** prints `Components:` after `Blocked by:` when the base tip sets `components = true` and the item has a footprint: a started item's fork-point diff against the base tip's components and its branch tip's (ruling A), a merged item's merge diff against the base tip's components alone.
- **`atelier log --component <name>`** keeps the actions of items whose footprint touches `<name>` in the base tip's catalog alone. History is read against today's components: a change to a directory before it joined the component counts, and one to a component's old directory before a move does not. It refuses an unknown name (listing the names) and a base without `components = true`, and conflicts with `--summary`.
- **`Selection.touched`** holds the touched components' names, computed from the same catalogs the selection uses.
- **Cost.** `log --all --component` on this repository adds about 1.1 s to `log --all` (one diff per item, no cache).

## Landed: `atelier-wtdg` (2026-12-08)

The list of what it added is "What changed" and "For the later items" in `.atelier/items/atelier-wtdg/item.md`. What later items must know:

- **One place answers "what runs".** `atelier_core::components::select(root, reader, config, base_tip, merged)` diffs the two with `--no-renames --ignore-submodules=none`, validates the merged tree's catalog, and returns a `Selection`: `root` checks, `components` (each with `setup` and checks, each check an `id`, `run` and `cwd`), `skipped` identities, `gone` components, `changed` paths, `identities` and `extended`. `forecast(root, reader, config, base_tip, head)` gives the same for a branch: a virtual `merge-tree` against the base tip, or `merge-base..HEAD` when that conflicts. `merge` and `status` call these; `affected` must too. An invalid catalog is `Invalid::Merged` or `Invalid::Base`; any Git failure is an `Err`, never an empty selection.
- **`Selection.components` holds only components with a selected check.** A component footprint needs `Catalog::touched` or `Touch::touched` as well.
- **Which descriptor a merge runs (`Catalog::merging`).** The base tip's, for each component the merged tree still holds by the same name in the same directory, so an edit in place cannot loosen an existing component's checks. The merged tree's, for a new, moved or renamed component. A base component no longer at its path under its name is `gone`: its checks do not run, and `status`, `merge` and the merge commit message say so ("the merged tree no longer holds component `<name>` at <descriptor>"). Deleting, moving or renaming a component is therefore how a branch can drop that component's checks for its own merge; it is reported, and the review brief's policy-edit notice shows the descriptor edit to the reviewer.
- **Four outcomes, one list.** Passed; skipped because no watched file changed; failed and passed by `ATELIER_SKIP`; did not run because the component's `setup` failed. Stdout and the merge commit message are both rendered from it.
- **A check's directory must resolve inside the merged checkout.** A `cwd` or setup directory missing from the merged tree, or leading out of it through a symbolic link, fails that check by name.
- **Known limit, declined on purpose.** Changed paths are decoded lossily before glob matching, so a `?` pattern over a non-UTF-8 byte can miss. The component's directory still matches.
- **Wording.** The 0.10.0 output is unchanged for a policy with no extension. `status` prints each check's identity, which for an unnamed root check is its `run`.

## Landed: `atelier-g0o7` (2026-12-08)

The core API later items call is `atelier_core::components`; its list, with one line per type and function, is the "Core API for later items" section of `.atelier/items/atelier-g0o7/item.md`. What later items must know:

- **One validated `Catalog`.** A `Catalog` comes only from discovery (`at_commit`, `in_checkout`, `in_index`, `scan`), each returning `Result<Result<Catalog, Vec<Problem>>>`: the outer error is Git failing, the inner one is an invalid descriptor set. `Catalog::new` is private so no caller holds an unvalidated catalog. Do not add a second construction path.
- **Selection is already written.** `Catalog::touched(changed)` answers the review brief, `show`, `log` and `affected`. `Catalog::selected(changed)` and `selected_root_checks(config, changed)` answer `merge`, `status` and `affected`, including the `.atelier/config.toml` and own-descriptor triggers. `Component::check_id`, `check_cwd`, `review_docs` and `root_check_cwd` give identities, working directories and document paths. Later items call these rather than matching globs again.
- **`at_commit` pins and caches.** It resolves its revision to a commit OID once, reads only that commit, and caches a valid catalog by tree in `<git-common-dir>/atelier-components-cache.json`. A cache hit passes the same validation as a fresh read.
- **Paths are bytes until they are descriptors.** Git listings are read as bytes and only descriptor candidates are decoded, so an unrelated non-UTF-8 filename never breaks a command. Any new listing a later item adds (for example the changed-path diff) must keep that property or fail closed with a message that names the path.
- **The temporary guard** `unrunnable_policy` is gone: `atelier-wtdg` replaced it with real execution.
- **Validation is whole-index.** The pre-commit hook validates every descriptor in the index, not only staged ones, because staging a deletion of a review document breaks a descriptor that was not staged.

## Known Rabbit Holes & Rollout Ordering

- **Dogfooding verification without premature flag flip (`atelier-8zsg` → `atelier-oz72`):** Because older host binaries and `astromech`'s CI pin refuse `components = true` in `.atelier/config.toml`, `atelier-8zsg` keeps `components = true` unset in `atelier/.atelier/config.toml` and verifies the dogfooded `atelier-component.toml` files (carrying only fast local checks matching today's `config.toml`: `cargo fmt -- --check`, `cargo metadata --locked`, etc.—not cold `cargo nextest run`) via a deterministic test that flips `components = true` in a scratch copy of the tree and asserts selection & review-brief output against `scripts/ci-jobs.test.sh` cases. Flipping `components = true` on `master` is tracked in `atelier-oz72` (`needs-human`, blocked by `atelier-8zsg`).
- **Symlinked skills on this host:** `~/.claude/skills/agent-factory` and `~/.agents/skills/agent-factory` symlink directly to `master`. Skill edits in `atelier-8zsg` must stay safe and accurate while installed host binaries are still on `0.10.0` (e.g., do not tell agents to run `atelier affected` unconditionally without noting it applies when available/opted in).
- **CI `evals` job (`scripts/ci-jobs.sh:49-52`):** Runs only when `evals/` changes, so Rust items (`atelier-g0o7` through `atelier-nxxq`) run `./evals/agent-factory/test.sh target/debug/atelier` locally as part of proof.
