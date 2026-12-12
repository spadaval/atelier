---
schema: atelier.review
schema_version: 3
round: 2
commit: af1f27c9234cbdbdac6d1337095d388a332c8adf
reviewers:
- thread:delegated-task:command%3Amcp%3A0c1b7f11-4c19-4e70-b2d0-a29d2c2f2b06%3Adelegate-task%3A2b7bf459-c9b6-4014-b23b-06d92ddaefe7
model: gpt-6.1-sol
verdict: changes
created_at: 2026-12-12T17:03:10.738048256Z
---

## Summary

Checked the commits from e762105e18fe91b919e10c1ebf8d1ae1db8b5e44 through af1f27c9234cbdbdac6d1337095d388a332c8adf and all four earlier findings. Compared the new validator with Rust's `records/validate.rs`, inspected the component brief and dependency fixes, and ran the three affected test files separately with temporary files on disk: `packages/core/test/reader.test.ts` (39 pass), `packages/cli/test/hooks.test.ts` (5 pass), and `packages/cli/test/components.test.ts` (22 pass), from `ts/`.

Reproduced the remaining failures in disposable repositories against both the Bun source and the installed Rust 0.10.0 hook. This round did not rerun builds, Cargo tests, the full Bun suite, mutation controls, CI, or evals. Findings 1, 3 and 4 are fixed. Finding 2 remains open, and Finding 5 covers a separate failure in the new snapshot validation path.

## Finding 1: Critical: the pre-commit record-validity rule is still missing
Recommendation: fix now
Was: 1-e7uf.1
Response: fixed in a30cdde7773df7ea43f271bfe4c99ded3032e173
Now: fixed

The hook now validates staged records against the index. The targeted tests prove that a missing Goal and a nonexistent blocker are refused, a blocker added in the same commit counts, and an untouched invalid record does not refuse the commit. The validator also checks required checklist sections and finding references. Finding 5 describes a separate case where the new snapshot path loses records before these checks run.

## Finding 2: Important: quoted TOML keys bypass the schema-version type check
Recommendation: fix now
Was: 1-e7uf.2
Response: fixed in a30cdde7773df7ea43f271bfe4c99ded3032e173
Now: kept

Plain double-quoted and single-quoted keys are fixed, but `ts/packages/core/src/records.ts:312` still matches the spelling of the key rather than its decoded TOML name. A staged configuration containing `"\u0073chema_version" = 3.0`, `slug = "t"` and `base_branch = "master"` passes both Bun's reader and pre-commit hook; the installed Rust hook refuses it with `invalid type: floating point 3.0, expected u32`.

The string tracking at `records.ts:320` also treats triple quotes in comments as string delimiters. Put a comment containing `"""` before the ordinary `schema_version = 3.0` assignment, and Bun's reader and hook again accept what Rust refuses. These are valid TOML spellings of the same top-level key. Read its source value with TOML-aware handling of comments, quoted keys and string escapes, and add regression coverage for both cases while retaining the existing multiline-string and quoted-integer cases.

## Finding 3: Important: reopening a review loses its component standards
Recommendation: fix now
Was: 1-e7uf.3
Response: fixed in a30cdde7773df7ea43f271bfe4c99ded3032e173
Now: fixed

Standards are now rendered by `brief` itself, using the caller's open review commit when present. The component tests pass for the first review, the repeated review and the standalone brief, and still verify the base's standards and documents.

## Finding 4: Important: the eval split no longer blocks Rust removal
Recommendation: fix now
Was: 1-e7uf.4
Response: fixed in a30cdde7773df7ea43f271bfe4c99ded3032e173
Now: fixed

`.atelier/items/atelier-zsqd/item.md` now lists atelier-gfm4 as a blocker. The eval port still depends on atelier-b5ms, so splitting it no longer releases Rust removal before the eval harness has been ported.

## Finding 5: Important: snapshot errors let invalid staged plan records pass the hook
Recommendation: fix now

`ts/packages/cli/src/hooks.ts:119` uses only `snap.items` and `snap.missions`, discarding `snap.problems`. The snapshot reader excludes a whole mission when one of its reviews has verdict `conditional` (`ts/packages/core/src/repository.ts:77`), so the new validator never sees that mission or its reviews. Staging a conditional plan review of an otherwise valid mission returns code 0 from the Bun hook, although `readAt` reports the invalid verdict; the installed Rust hook returns code 1 and names the review.

Filtering snapshot problems to staged files alone is insufficient. In a second probe, an already committed conditional plan review was left untouched and only its mission's Outcome section was removed and staged. Bun again returned code 0 because the mission disappeared from the snapshot; Rust returned code 1 for the staged mission's missing Outcome. Preserve the records needed for validity checks when another record has a validity error, and report the changed records' snapshot and validation problems with Rust's skip semantics. Cover both the staged conditional review and the staged mission with an unchanged conditional review.
