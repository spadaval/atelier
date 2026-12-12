---
schema: atelier.review
schema_version: 3
round: 2
commit: 7e49928e351f5528b901d29a198d936069afba3a
reviewers:
- thread:delegated-task:command%3Amcp%3A24c06c0b-1e8f-461f-b1ea-ba17f3be1e41%3Adelegate-task%3A6c1ba681-7fe6-4045-a69f-d655fcd4f58e
model: gpt-6.1-sol
verdict: changes
created_at: 2026-12-12T10:46:24.621598716Z
---

## Summary

I checked the changes from `23d5c129945422600e3976ea2c0f7531fad276fe` to `7e49928e351f5528b901d29a198d936069afba3a`, including both earlier findings, the new descriptor scanner, the path decoder and their regression tests. Finding 2 is fixed. Finding 1 still stands: the added line scanner does not identify the actual TOML value reliably.

`bun run typecheck` and `atelier check` pass. With `ATELIER_BASELINE=/home/supadava/projects/atelier/target/debug/atelier`, the full `bun test` run passes all 377 tests with no skips or failures, including both Rust parity tests and the U+FEFF merge regression. I also compared descriptor scanning and merged-tree selection in a disposable Git repository with that binary's `check`. The existing Rust binary reports version 0.11.0; I did not rebuild it at the submitted commit.

I could not inspect PR #397's CI: T3's `pull_request_read` returned “This thread's project has no recognised remote. Pass host or url.” with the repository and PR number supplied. I did not rerun the Report's 35-guard mutation experiment; its script is not part of this change. This round leaves the earlier review's judgments of the unchanged code and requirements in place.

## Finding 1: Reject floating-point schema versions as Rust does
Recommendation: fix now
Was: 1-hxre.1
Response: fixed in 44b722fec25e92f1d90ef07240c1f5b08deaf59b
Now: kept

The new guard refuses the plain `3.0` and `3e0` cases, but `schemaVersionText` at `ts/packages/delivery/src/components.ts:123` searches raw lines rather than TOML tokens. A valid escaped key, `"\u0073chema_version" = 3.0`, followed by `name = "ui"`, returns no spelling and falls through the guard at line 146. `parseDescriptor`, `scan` and `catalogAt` all accept it, and `select` returns a valid selection even with components off. The Rust binary refuses the same file with `invalid type: floating point 3.0, expected u32`.

Multiline strings cause the same scanner to read a different value from the actual field. This valid descriptor is refused by the new CLI's merged-tree selection, while Rust accepts it:

```toml
description = """
schema_version = 3.0
"""
schema_version = 3
name = "ui"
```

Swapping `3.0` and `3` in those two lines makes the actual schema version a float; the new CLI accepts it, while Rust refuses it. Both directions were reproduced through `catalogAt` and `select` on Git trees, and compared with Rust's `check` on the same files.

Preserve the actual TOML value's integer type, accounting for escaped quoted keys and multiline strings. Add regression controls for these cases through descriptor scanning or selection, preserving valid integer versions under escaped keys. Treating an unrecognized spelling as invalid would reject valid descriptors too.

## Finding 2: Preserve a leading U+FEFF in component paths
Recommendation: fix now
Was: 1-hxre.2
Response: fixed in 44b722fec25e92f1d90ef07240c1f5b08deaf59b
Now: fixed

`ts/packages/core/src/git.ts:26` now constructs the strict UTF-8 decoder with `ignoreBOM: true`, preserving a leading U+FEFF as part of the file name. The new disposable-repository tests check that catalog reading and selection retain the directory and that its selected check passes during a merge. The existing invalid-UTF-8 refusal and escaping tests are retained.
