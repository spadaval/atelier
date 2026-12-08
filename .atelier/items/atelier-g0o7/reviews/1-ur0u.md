---
schema: atelier.review
schema_version: 3
round: 1
commit: 7aa15f4b59ff955c717e48d17d12fa954420b74a
reviewers:
- thread:delegated-task:command%3Amcp%3A2f9ac8e3-7654-4f13-8be7-4797b5aa2453%3Adelegate-task%3Afc5d2d80-7701-4460-a7d3-9edb2ee89abd
model: gpt-6.1-sol
verdict: changes
created_at: 2026-12-08T22:43:05.389230163Z
---

## Summary

I reviewed `master...7aa15f4b59ff955c717e48d17d12fa954420b74a` against every Done when line, architecture.md sections 1-3 and the later API consumers in sections 4-6. I read the settled decisions and shaping brief and accepted the lead's three rulings on per-check narrowing, duplicate legacy root commands and the temporary merge guard. The matcher and guard follow those rulings. Existing configuration serialization is covered by a byte comparison.

- Complexity: high. This adds a shared descriptor model, discovery and cache subsystem, and a public selection API on which four later items depend.
- Value: high. These contracts are required for component review guidance and scoped merge checks.
- Risk of merging it: high. Incorrect discovery or cache contents can silently omit checks.

The value warrants the subsystem, but the cache and compatibility defects below need fixes before it lands.

Validation in this checkout, with `TMPDIR=/home/supadava/.local/state/atelier-tmp` and one cargo command at a time:

- `cargo fmt -- --check`: passed.
- `cargo clippy -j 4 --all-targets -- -D warnings`: passed.
- `cargo nextest run --workspace -j 4`: 593 passed, 1 skipped. This includes descriptor parsing, glob matching, checkout/index validation, cache fallback and the fail-closed item and records merge tests.
- `target/debug/atelier check`: passed; it reports the uncommitted review and the existing empty mission Why sections.
- `git diff --check master...HEAD`: passed.
- `./evals/agent-factory/test.sh target/debug/atelier`: passed; all eval fixtures and harness tests pass.

I also compiled small Rust probes outside the checkout against this worktree's `atelier_core` library. They reproduced findings 1 and 2. Twenty-four concurrent cache calls using two immutable commit IDs returned the correct catalogs and left parseable cache JSON. Separate scratch repositories compared installed 0.10.0 with this worktree's `target/debug/atelier` for finding 3 and reproduced the index file-mode mismatch in finding 4. I changed no implementation or test files. PR #341's checks on the reviewed code have completed with no failures. I did not run the application UI or the later items' execution and review behavior, which this item does not implement.

## Finding 1: Critical: Pin the revision before deriving the cache key and reading descriptors
Recommendation: fix now

The commit-pinned discovery promise in Done when line 4 does not hold for a mutable revision such as `HEAD`. `crates/atelier-core/src/components/cache.rs:46` resolves its tree, but lines 56 and 59 independently reuse the original revision for `ls-tree` and every descriptor read. A concurrent commit or ref update can therefore make the cache key name tree A while the stored descriptors came from tree B. This poisons later reads even when those callers use A's immutable commit ID.

I reproduced this deterministically with two commits containing the same descriptor path but names `first` and `second`. A Git shim advanced `HEAD` from A to B immediately before `ls-tree`. `at_commit(..., "HEAD")` returned `second` and stored it under A's tree; a subsequent `at_commit(..., <A's full SHA>)` also returned `second`. Deleting the cache made the same A lookup return `first`. Resolve an immutable commit ID once and use that pinned ID for both the tree key and all discovery reads, or explicitly reject mutable inputs before using them. Add a regression test that moves the ref between resolution and discovery and proves the immutable A lookup stays correct.

## Finding 2: Critical: Reject invalid cached component directories and descriptor semantics
Recommendation: fix now

The path confinement and corruption fallback promises in Done when lines 3 and 4 do not hold for a structurally parseable but invalid cache entry. `crates/atelier-core/src/components/cache.rs:90` accepts `Catalog::new(entry.components)`, but `crates/atelier-core/src/components/mod.rs:145` validates only explicit cwd/doc paths and globs. It never validates `Component.dir` itself; a descriptor with neither explicit cwd nor docs avoids path resolution entirely. It also does not recheck descriptor names, empty commands or duplicate component/check identities.

Starting from a normally generated cache for a valid component with a check, I changed only its cached `dir` to `../../outside`. The next lookup returned that corrupt catalog, `check_cwd()` returned `../../outside`, and changing the real component's `desk/file.rs` selected zero checks. Changing the cached descriptor name to `Not a slug` and its `run` to an empty string was also accepted. Revalidate the cached component directories and descriptor/catalog invariants before accepting a hit, falling back to commit discovery for an invalid entry. Include the component's default cwd in that validation and add cache corruption regressions for an escaping directory and invalid descriptor/identity fields.

## Finding 3: Critical: Preserve no-component repositories with unrelated non-UTF-8 filenames
Recommendation: fix now

Done when line 5 promises unchanged behavior for repositories with no descriptors and `components = false`. The new whole-repository listings at `crates/atelier-core/src/components/worktree.rs:16` and line 53 use `git::listing`, which decodes the entire NUL-delimited output as UTF-8 before filtering for descriptors. Any unrelated filename containing a non-UTF-8 byte now aborts validation with exit 2 and an unqualified `invalid utf-8 sequence` error, even though there is no component to validate. This also blocks ordinary commits through the pre-commit hook when such a filename is in the index.

In a scratch repository containing only a valid `.atelier/config.toml`, installed 0.10.0's `atelier check` succeeded before and after creating an untracked filename ending in byte `0xff`; the new binary succeeded before and exited 2 after. In a second no-component repository on a non-base branch, staging an unrelated filename with that byte left the old pre-commit hook successful and made the new hook exit 2. Preserve Git filenames as bytes while discovering candidates, or otherwise exclude unrelated names before decoding them. Add regressions for both the untracked checkout case and the staged index case while retaining validation of actual component descriptors.

## Finding 4: Useful: Check descriptor file modes during index discovery
Recommendation: defer

`crates/atelier-core/src/components/worktree.rs:55` reads staged descriptor blob bytes without checking the index mode. In contrast, checkout discovery rejects symlinks with `symlink_metadata`, and commit discovery rejects them through `CommitReader::bytes`. A crafted symlink whose target string is itself valid descriptor TOML therefore passes `check --hook pre-commit`, although `check` and commit discovery reject that same descriptor as a non-regular file.

I staged a symlink named `component/atelier-component.toml` with target bytes `schema_version = 3\nname = "linked"\n`. The hook exited 0 while `check` exited 1 with `the descriptor is not a regular file`. Inspect index modes before passing descriptor bytes to `scan`, and cover a symlink payload that parses successfully so a syntax error cannot accidentally stand in for the mode check. This is deferred because the reproducer needs a specially constructed symlink and the checkout/commit validators already refuse it.
