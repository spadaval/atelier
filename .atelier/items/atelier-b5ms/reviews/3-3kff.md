---
schema: atelier.review
schema_version: 3
round: 3
commit: 864e83e7044ed004edd3cc3fe5dd21780df3055a
reviewers:
- thread:delegated-task:command%3Amcp%3A81591645-c9b2-456c-ab97-d5ea7d747107%3Adelegate-task%3A94779c7e-c2ff-4fde-9678-3a41627c2510
model: gpt-6.1-sol
verdict: changes
created_at: 2026-12-12T17:15:32.986776025Z
---

## Summary

Checked the commits from af1f27c9234cbdbdac6d1337095d388a332c8adf through 864e83e7044ed004edd3cc3fe5dd21780df3055a and both open round-2 findings. Read the TOML source scanner and the validation snapshot path against the Rust loader and validator. Ran `bun test packages/core/test/reader.test.ts` (39 pass) and `bun test packages/cli/test/hooks.test.ts` (5 pass), separately from `ts/`, with temporary files on disk. An additional 225-case parsing matrix covered bare, quoted and escaped keys, comments, escaped quotes, multiline strings, arrays, inline tables, integers and float/exponent spellings; all passed.

Compared disposable-repository probes against the Bun hook and installed Rust 0.10.0 hook, including the original conditional-review cases with and without a skip reason. Finding 1 is fixed. The original reproducers for Finding 2 are fixed, but the same whole-group snapshot failure remains when an unchanged sibling review cannot parse. Did not run builds, Cargo tests, the full Bun suite, mutation controls or live evals. Could not inspect CI through the PR reader because it could not resolve this thread's project remote. Unchanged checklist lines and Report claims remain as judged in earlier rounds.

## Finding 1: Important: quoted TOML keys bypass the schema-version type check
Recommendation: fix now
Was: 2-dtnf.2
Response: fixed in 22fe4401a71bf9e090fa2d9dbfce3715cd1c0e3f
Now: fixed

`topLevelSource` now skips comments and TOML values before decoding each key with Bun's TOML parser. Escaped schema-version keys and triple quotes in comments no longer let floats through, while quoted integers and assignments inside multiline strings retain their expected behavior. The regression tests and additional parsing matrix passed.

## Finding 2: Important: snapshot errors let invalid staged plan records pass the hook
Recommendation: fix now
Was: 2-dtnf.5
Response: fixed in 22fe4401a71bf9e090fa2d9dbfce3715cd1c0e3f
Now: kept

The conditional-review special case is fixed, but the underlying loss of readable records is not. `ts/packages/core/src/repository.ts:104` still calls the group-based `assemble`: parsing any review at line 66 can throw into the group-level catch at line 84 before its mission and other readable reviews are retained. `ts/packages/cli/src/hooks.ts:119` then validates the incomplete maps and still ignores the snapshot problems.

Reproduced with a valid committed mission and an unchanged committed review whose front matter has `schema_version: bad`. On a non-base branch, stage only the mission with its Outcome removed: Bun returns 0, while the installed Rust hook returns 1 and names the staged mission's missing Outcome. With an unchanged malformed sibling review, staging a conditional plan review also returns 0 from Bun; Rust returns 1 and names that staged review's invalid verdict. A skip reason passes these validity errors in Rust, as expected, but Bun currently passes them without one.

Make the validation reader retain each independently readable mission, item and review when another file cannot parse, and report only changed records' problems with the existing skip semantics. Add coverage for both probes with the malformed sibling left unstaged. Keep the ordinary strict `readAt` behavior intact. This is the same snapshot-loss cause as the carried finding, rather than a second finding for it.
