---
schema: atelier.review
schema_version: 3
round: 1
commit: 0b0d7fcb3dd63341b43670b3f36f387f11da0595
reviewers:
- thread:delegated-task:command%3Amcp%3A368aee9b-ab89-43b2-8711-230a37848598%3Adelegate-task%3Aa3690d44-0f57-4e72-9795-904bfe55685c
model: gpt-6.1-sol
verdict: changes
created_at: 2026-12-12T07:29:30.617718145Z
---

## Summary

Reviewed the diff through 0b0d7fcb3dd63341b43670b3f36f387f11da0595 against every Done when line, including the shared action guards, mission agreement, needs-human recommendations, exported predicates, branch lookup, drop lists, history attribution and CLI rendering. The action changes and their negative cases hold in the supplied tests. The ending attribution has the two reproducible failures below.

Ran `bun run typecheck`, `bun run build` and `bun test` in `ts/`: typecheck and build pass; the suite has 226 passes, one baseline-dependent skip and no failures. Reran `baseline.test.ts` and `next.test.ts` with `ATELIER_BASELINE=/home/supadava/projects/atelier/target/debug/atelier` (Rust 0.11.0): all 18 tests pass, including the baseline case. The read-only comparison of this repository at base 46e27ccada326255868ed820bd917b0bf080f61b checks 347 items and 349 next actions, with no differences or intended differences. Used additional disposable Git histories to reproduce both findings without modifying project code.

Did not rerun the other five repository comparisons, the 21 guard-removal controls or the Rust build and full suite. Could not inspect PR CI: T3's PR reader refuses because this review thread's project has no recognised remote, including when given the repository explicitly.

## Finding 1: Atelier's item merge trailer loses the configured branch prefix
Recommendation: fix now

`ts/packages/core/src/endings.ts:86` takes the trailer as a branch name, then lines 120 and 128 compare it with the prefixed `recordBranch(config, id)`. The actual item merge writer stores the record ID in the trailer: `crates/atelier-cli/src/output.rs:2300` writes `Atelier-Merge: {id}`, and `crates/atelier-cli/src/merge.rs:191` supplies the ID separately from the branch. With `branch_prefix = "x/"`, merging `x/t-a` with `Atelier-Merge: t-a` therefore reports `{ how: "carried", branch: "t-a" }` instead of `{ how: "merged", branch: "x/t-a" }`. This falsely says the item's own delivery came from another branch. The new prefix test misses this because it uses a merge without Atelier's trailer.

Interpret an item-ID trailer using its actual format and the configured branch prefix, while retaining branch-name trailers for record branches and the subject fallback. Add a prefixed-history regression using the real item merge message, and check both the item's own ending and the branch reported for another item carried by that merge.

## Finding 2: A valid YAML status comment changes which branch supposedly ended an item
Recommendation: fix now

`ts/packages/core/src/endings.ts:31` recognises only a restricted spelling of the status line. The record reader accepts YAML, including `status: approved # status comment`, but `storedStatus` returns undefined for that valid line. Lines 125 and 126 consequently mistake a formatting change for a lifecycle transition.

Reproduced with the existing Fixture: merge `t-a` with an approved record and observe `ended.how === "merged"`; add only an inline comment to its status on the base and observe `"unknown"`; then remove only that comment on `backlog/tidy` and merge it. The result is `{ how: "carried", branch: "backlog/tidy", commit: <tidy merge> }`, although the item's actual ending remains its original own merge. Every version of the record parses successfully.

Read the stored status with the YAML semantics the record format permits, without requiring the rest of an old record to satisfy today's schema. Add a history regression proving that adding and removing an inline status comment preserves the original ending's kind, branch and commit, including when the removal arrives through another branch's merge.
