---
schema: atelier.item
schema_version: 3
id: atelier-g0o7
title: Add in-tree component descriptors, base-tip discovery with .git JSON cache, and atelier check validation
status: in_review
mission: atelier-8sic
labels: []
priority: high
blocked_by: []
implementers:
- thread:delegated-task:command%3Amcp%3Aee78f850-42e5-4108-94b8-17a635cbdb28%3Adelegate-task%3A0297458c-e552-4f3c-a626-2ca60b208d77
ready: null
trivial: null
caused_by: null
created_at: 2026-12-08T22:11:25.357874234Z
---

## Goal

Deliver the standalone walking skeleton of mission `atelier-8sic`: add the `components = true` opt-in and extended optional `MergeCheck` fields (`name`, `cwd`, `paths`) to `.atelier/config.toml`, define the in-tree `atelier-component.toml` model and `globset` matcher, implement commit-pinned discovery with an untracked `.git/` versioned tree-OID JSON index cache, validate component descriptors in `atelier check` and the `pre-commit` hook, and refuse merges that rely on unimplemented component or root `cwd`/`paths` policy until `atelier-wtdg` lands. See `.atelier/missions/atelier-8sic/architecture.md` and `decisions.md`.

## Done when

- [x] `Config` in `crates/atelier-core/src/model/config.rs` supports optional `components: bool` (default `false`, omitted when `false` on serialization) and `MergeCheck` supports optional slug `name`, `cwd`, and `paths` while preserving `deny_unknown_fields` and byte-identical rendering of existing configs.
- [x] `atelier-core` parses and validates `atelier-component.toml` (`schema_version = 3`, slug `name`, optional `description`, `lifecycle` (`experimental` | `production` | `deprecated`), `watch`, `setup`, `[review]` with `guidance` and component-dir-relative `docs`, and `[[merge_check]]` with slug `name` forbidding `"setup"`, `run`, `cwd`, `paths`, all with `deny_unknown_fields`) and rejects root-level `atelier-component.toml`.
- [x] A `globset`-backed path matcher evaluates each component's implicit `<component-dir>/**` plus positive/negated (`!`) `watch` globs (including overlapping/nested components and per-check `paths` narrowing) and resolves `review.docs` and `cwd` strictly within the repository root (rejecting leading `/` and `..` escapes).
- [x] Commit-pinned discovery discovers `atelier-component.toml` via `git ls-tree` + `CommitReader` and caches parsed descriptors in an untracked `<git-common-dir>/atelier-components-cache.json` keyed by `(cache_version, tree_oid)` (bounded to 16 entries), with atomic temp-file replacement and silent fallback on cache miss, version mismatch, corruption, or read-only errors.
- [x] `atelier check` and the `pre-commit` hook validate all `atelier-component.toml` files present in the checkout/index (unique component names, slug-validated check names forbidding `"setup"` on component checks, valid globs/cwds, non-empty setup/run commands, unique check identities, existing `review.docs`, and valid `Config.merge_checks` `name`/`cwd`/`paths`), while leaving repositories with no components and `components = false` unchanged.
- [x] Until `atelier-wtdg` implements execution, `atelier merge` fails closed (refuses cleanly) whenever `base_tip`'s `config.toml` sets `components = true` or any root `[[merge_check]]` sets `cwd` or `paths`, so no intermediate revision can accept new merge policy and silently omit or mis-run it.
- [x] Deterministic unit and integration tests cover parsing, `globset` matching, overlapping nested components, `.git/` cache hit/miss/version-mismatch/corruption fallback, `atelier check` / `pre-commit` refusals, and the fail-closed `merge` guard; `cargo fmt -- --check`, `cargo clippy --all-targets -- -D warnings`, `cargo nextest run --workspace`, `target/debug/atelier check`, and `./evals/agent-factory/test.sh target/debug/atelier` pass.

## Scope

In: `Cargo.toml` (`globset` workspace dep), `crates/atelier-core/` (config model, component model, glob matching, discovery, `.git/` JSON cache, validation), `crates/atelier-cli/src/check.rs`, the temporary fail-closed guard in `crates/atelier-cli/src/merge.rs`, and tests.
Out: Wiring scoped check execution in `merge.rs`/`status` (`atelier-wtdg`), injecting review guidance in `review.rs` (`atelier-s74c`), `atelier affected`/`show`/`log` (`atelier-nxxq`), and dogfooding/docs/evals (`atelier-8zsg`).

## Report

### Questions for the lead

Three readings of architecture.md I had to choose; each is one line to change if the lead rules otherwise.

1. **Per-check `paths` narrowing.** Section 2 says a check with `paths` runs "only when a changed path matches the check's own `paths`". I read "narrowing" as an intersection: the check runs when one changed path both touches the component and matches the check's `paths`. A path that matches `paths` but lies outside the component does not run it. Changes to `.atelier/config.toml` and to the component's own descriptor still select every check.
2. **Unique root check identities.** Two unnamed root checks with the same `run` are allowed, because a config written before `name` existed may hold them. Any other shared identity is refused, including a `name` that equals another check's `run`. Refusing the legacy case would break repositories that never opted in. Component checks get no such exception.
3. **Merge guard scope and bypass.** The guard refuses every merge (item and records branches, so `publish` too) while the base tip's config sets `components = true` or a root check sets `cwd` or `paths`. Records merges run no merge checks, but the Done when says "whenever", and this matches how an older binary refuses such a config outright. `ATELIER_SKIP` passes the guard (rule: `<base>'s merge policy runs as its config says`), so a lead can merge the revert of a premature opt-in. Past the guard, this release runs every root check from the repository root and no component check, and the refusal says so.

### What changed

- `Config` gains `components: bool` (serde default `false`, written only when `true`). `MergeCheck` gains optional `name`, `cwd` and `paths`, plus `MergeCheck::id()` (its name, else its `run`). Both keep `deny_unknown_fields`. A test pins that an existing config renders to the same bytes as before.
- `parse_config` now validates root checks: `name` must be a slug, `cwd` must stay in the repository, `paths` globs must compile, `run` must be non-empty, and identities must be unique. So `check`, the pre-commit hook and `merge`'s base-config read all refuse a bad root check.
- New module `atelier_core::components` (`mod.rs`, `paths.rs`, `cache.rs`, `worktree.rs`) holds the descriptor model, the `globset` matcher, validation, commit discovery with the `.git/` cache, and checkout and index discovery.
- `CommitReader::bytes` returns raw file bytes. `text` now calls it, so a non-UTF-8 descriptor is reported as a problem on that file.
- `atelier check` validates every descriptor in the checkout (tracked and still present, plus untracked files Git does not ignore). The pre-commit hook validates every descriptor in the index. Both do this whether or not `components = true`. Problems print under "Rule: every component descriptor (atelier-component.toml) is valid", and `ATELIER_SKIP` can pass them. With valid descriptors, `check` adds one line, "The N component descriptors are valid."; a repository with none prints exactly what it printed before.
- The pre-commit hook judges component descriptors across the whole index, not only the staged files, because staging a change to one file can break another descriptor. For example, `git rm desk/REVIEW.md` breaks `desk/atelier-component.toml`.
- `merge.rs`: `unrunnable_policy` is the temporary fail-closed guard, called from `read` (item merges that have not merged yet) and `read_records`. `atelier-wtdg` deletes it.

### Core API for later items

- `components::DESCRIPTOR`: the descriptor file name, `"atelier-component.toml"`.
- `Descriptor`, `ReviewStandards`, `Lifecycle` (`name()`): the file as written. Component checks reuse `model::MergeCheck`.
- `Component { dir, descriptor }`: one component found in a tree.
  - `name()`, `descriptor_path()`.
  - `check_id(check)` returns `<component>:<name|run>`.
  - `check_cwd(check)` returns the check's working directory from the repository root, defaulting to the component directory.
  - `review_docs()` returns the review documents' paths from the repository root.
- `Catalog`: every component of one tree, sorted by name, with globs compiled.
  - `components()`, `get(name)`, `is_empty()`.
  - `touched(changed)` returns the components the changed paths touch. Use it for the review brief, `show`, `log` and `affected`.
  - `selected(changed)` returns each component that has selected checks, with those checks in descriptor order, including the config and own-descriptor triggers. Use it for `merge`, `status` and `affected`.
  - A `Catalog` is only made by discovery (`scan`, `at_commit`, `in_checkout`, `in_index`), so every catalog has passed validation. Round 2 made `Catalog::new` private for this reason.
- `selected_root_checks(config, changed)`: the root checks selected, in config order.
- `root_check_cwd(check)`: a root check's working directory.
- `root_check_problems(checks)`: the root-check rules that `parse_config` applies.
- `at_commit(root, reader, commit)` returns `Result<Result<Catalog, Vec<Problem>>>`. It resolves `commit` to a commit OID once and reads only that commit. A valid catalog is cached by tree. A cache hit goes through the same validation as a fresh read, and an entry that fails is read again from the commit. Use it for the base tip and the merged tree.
- `in_checkout(root)` and `in_index(root, reader)`: uncached checkout and index discovery.
- `scan(files, read)`: validates the descriptors of any file set. `is_descriptor(path)`, `parse_descriptor(path, text)`.
- `Globs` (`new`, `matches`, `includes`, `excludes`) and `resolve(dir, path)`: the path rules.
- `CACHE_FILE`, `CACHE_VERSION`.

Problems name files by their path from the repository root. Callers reading at a commit add the revision when they print.

### Round 2

- **1-ur0u.1:** `at_commit` now resolves `<rev>^{commit}` to an OID first. The tree key, `ls-tree` and every descriptor read use that OID.
- **1-ur0u.2:** cache hits and fresh reads now share one private `validate`. It checks that the directory is a normalized path below the root that holds a descriptor, which also covers the default cwd. It also checks name, globs, commands, docs (which must resolve and exist in the commit) and check rules, plus duplicate names across the catalog. A cached entry that fails is read again from the commit.
- **1-ur0u.3:** checkout, index and `ls-tree` listings are now read as bytes. Paths that are not UTF-8 are passed over without decoding, because no descriptor or document can name them. The `ls-tree` path in `at_commit` had the same bug and is fixed the same way.
- **Descriptor paths that are not UTF-8:** a descriptor whose own path is not UTF-8 is refused by its path, shown lossily: "the descriptor's path is not UTF-8, so no component can be read from it: rename its directory". The checkout, the index and a commit all refuse it the same way.
- **1-ur0u.4 (deferred by the reviewer, fixed here):** `in_index` reads modes from `ls-files --stage` and refuses a staged descriptor that is not a regular file. The regression stages a symbolic link whose target is itself a valid descriptor.

### Evidence

All commands ran in this worktree with `TMPDIR=/home/supadava/.local/state/atelier-tmp`.

- `cargo fmt -- --check`: clean.
- `cargo clippy --all-targets -- -D warnings` (`-j 4`): clean.
- `cargo nextest run --workspace -j 4`: 598 passed, 1 skipped (round 2). After a test-only clippy fix, `cargo nextest run -p atelier-core --test components` gave 13 passed.
  - Unit tests in `crates/atelier-core/src/components/tests.rs` (15): parsing, unknown fields and schema version, the root-level descriptor refused, every field's validation, duplicate names, non-UTF-8 and non-regular files, overlapping and nested matching with exclusions and `*` versus `**`, per-check `paths` narrowing, config and descriptor triggers, root `paths` selection and cwd, root-check rules in `parse_config`, byte-identical config rendering, `resolve`, and the JSON round trip.
  - Integration tests in `crates/atelier-core/tests/components.rs` (13). Round 2 added: an annotated tag resolved to its commit (the round-1 code failed here, because it read through the tag's name); seven kinds of corrupt cache entry read again (an escaping, un-normalized, root or descriptor-less `dir`, a name that is no slug, an empty `run`, a missing document); paths that are not UTF-8 in the checkout, index and commit; and a symbolic-link descriptor staged in the index. Round 1's tests cover: cache miss writes then hit reads, rebuild on version mismatch and on corruption, the 16-tree bound and its eviction order, a read-only `.git`, invalid commits not cached, a hand-edited cache entry with an escaping path read again, linked worktrees sharing the common-dir cache, checkout versus index discovery (ignored, deleted, staged), and symbolic-link descriptors.
  - CLI tests in `crates/atelier-cli/tests/hooks.rs` (3). Round 2 added: with no components, an untracked non-UTF-8 file name leaves `check` printing exactly what it did before, and a staged one passes the pre-commit hook. Round 1's tests cover: `check` reports, skips and accepts descriptors and root-check fields; the pre-commit hook refuses an index that breaks a descriptor through a deleted review document, and one that does not parse, and a skip passes it.
  - CLI tests in `crates/atelier-cli/tests/merge.rs` (2): the guard refuses with nothing changed for `components = true`, root `paths` and root `cwd`; `ATELIER_SKIP` passes it and records it in the merge message; a records merge is refused too.
- `target/debug/atelier check`: "Every record is valid: 314 items, 21 missions and config.toml." (exit 0).
- `./evals/agent-factory/test.sh target/debug/atelier`: "All eval fixtures and harness tests pass."

### Left out

- The merged-tree catalog validation in `merge`, scoped execution, `setup`, and ran/skipped reporting are `atelier-wtdg`'s work. `status` still lists every root check as one `merge` will run.
- `cwd` existence is not checked at validation. Architecture.md has a missing `cwd` fail the check when it runs (`atelier-wtdg`), so `check` validates `cwd` lexically only.
- A review document must be a file in the tree. A directory named in `docs` is refused.

### Responses

- 1-ur0u.1: fixed in 54602ef6f0f2be7800b6bfbe9f4ff58f48293f1c
- 1-ur0u.2: fixed in 54602ef6f0f2be7800b6bfbe9f4ff58f48293f1c
- 1-ur0u.3: fixed in 54602ef6f0f2be7800b6bfbe9f4ff58f48293f1c
