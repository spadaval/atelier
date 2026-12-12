---
schema: atelier.review
schema_version: 3
round: 1
commit: 23d5c129945422600e3976ea2c0f7531fad276fe
reviewers:
- thread:delegated-task:command%3Amcp%3Aa5b912f4-66c3-46ef-84d4-d208baaa7a92%3Adelegate-task%3A7e06a837-646a-4a58-af86-ea985400de67
model: gpt-6.1-sol
verdict: changes
created_at: 2026-12-12T10:36:47.170846062Z
---

## Summary

The base-tip policy, kept versus added/moved/renamed components, merged-tree validation, setup execution, gone-component reporting and override identities follow the Rust implementation. I compared the new sources with `components/mod.rs`, `paths.rs`, `select.rs` and the check runner in `crates/atelier-cli/src/merge.rs`, and checked the ported tests against the Rust tests.

`bun run typecheck` passes. With `ATELIER_BASELINE=/home/supadava/projects/atelier/target/debug/atelier`, the full `bun test` run passes all 374 tests, with no skips or failures, including both new parity tests. That existing binary reports version 0.11.0; I did not rebuild it at the submitted commit. An additional disposable-repository comparison of 38 glob patterns against 28 valid file names, including nested alternates, recursive stars, POSIX classes, Unicode classes and newlines, found no matching differences. `atelier check` exits 0.

The two findings below were reproduced separately in disposable Git repositories against that Rust binary. I could not inspect PR #397's CI: T3's `pull_request_read` returned “This thread's project has no recognised remote. Pass host or url.” even with the repository supplied. I did not rerun the Report's 33-guard mutation experiment; its script is not part of this change.

## Finding 1: Reject floating-point schema versions as Rust does
Recommendation: fix now

`ts/packages/delivery/src/components.ts:132` checks `Number.isInteger` after `Bun.TOML.parse` has erased the distinction between TOML integers and integral floating-point values. Consequently, both `schema_version = 3.0` and `schema_version = 3e0`, followed by `name = "ui"`, return a valid descriptor from `parseDescriptor`. `catalogAt` accepts them as well. The Rust tool refuses the same committed files with `invalid type: floating point 3.0, expected u32`.

This drops a descriptor-validation refusal on every merge, including merges with components off, rather than merely changing its wording. It contradicts the requirement to preserve the Rust descriptor rules and is not an intended difference in the README. Preserve the TOML value's integer type when validating the schema version. Add a regression control that refuses both floating-point spellings while continuing to accept the integer `3`, and exercise the refusal through descriptor scanning or selection.

## Finding 2: Preserve a leading U+FEFF in component paths
Recommendation: fix now

`ts/packages/delivery/src/components.ts:396` decodes every Git tree path through `pathNames`. Its shared decoder at `ts/packages/core/src/git.ts:25` uses the default BOM handling, which strips an initial UTF-8 U+FEFF. In a file name those bytes belong to the name, rather than being a text-file encoding marker. The new catalog reader therefore records a descriptor at `\uFEFFui/atelier-component.toml` as if its directory were `ui`.

I committed a valid component named `ui` in a directory whose name was U+FEFF followed by `ui`, with a check named `t` running `true`, then changed a file in that directory. Rust selects `ui:t` with the original directory. The TypeScript catalog and selection lose U+FEFF; `runSelection` returns a failed `ui:t` with `its directory ui is not in the merged tree`. A valid UTF-8 component consequently cannot merge through its passing check.

Preserve all valid UTF-8 name characters in the shared path decoder, so `changedPaths` and `catalogAt` agree with the actual Git paths. Add a disposable-repository regression showing that this directory survives catalog reading and selection unchanged and that its selected `true` check passes. Keep the existing invalid-UTF-8 refusal and escaping controls.
