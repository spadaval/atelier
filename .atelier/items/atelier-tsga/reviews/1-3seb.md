---
schema: atelier.review
schema_version: 3
round: 1
commit: f461e8fee339276f0ebcd3235e0d0ab2ba4f837d
reviewers:
- thread:delegated-task:command%3Amcp%3A6cbf74f5-5c1b-42a9-b9c8-a1bc717aec44%3Adelegate-task%3A9b7ac9b7-5e7c-4beb-8b52-e466b962ab64
model: gpt-6.1-sol
verdict: conditional
created_at: 2026-12-17T01:25:07.288Z
---

## Summary

Reviewed `master...f461e8fee339276f0ebcd3235e0d0ab2ba4f837d`, including all four workflow definitions, exported schemas and helpers, the consumer example and documentation, and the unit and CLI tests. Checked the new link predicates and snapshot helper against the existing store's schema matching, extension ownership, candidate validation, and related-item pruning rules.

- Complexity: high. This adds four state machines and a public helper contract that consumers will retain in their persisted records and `atelier.ts` files.
- Value: high. Reusable workflows and a persisted resume view are directly required by the requested multi-session exploration outcome.
- Risk of merging it: high. The resume helper currently returns silently incomplete results when related records become invalid, as reproduced below.

The scope is worth its cost: the requested workflows reuse the existing engine, and the diff changes neither v3 mission behavior nor host installations. There is no additional subsystem to shrink out of this implementation.

Verification completed in this checkout:

- `cd ts && bun run typecheck`: passed.
- `cd ts && bun test packages/workflows/test/ packages/cli/test/eval-program.test.ts packages/cli/test/eval.test.ts packages/cli/test/dogfood.test.ts`: 65 passed, 0 failed, 1008 assertions across 8 files. This includes real CLI processes creating, pausing, resuming and concluding persisted programs, and confirming ordinary v3 commands still work.
- `atelier check`: passed, including all four component descriptors.
- `git diff --check master...f461e8fee339276f0ebcd3235e0d0ab2ba4f837d`: passed.
- Ran an additional Bun script against a temporary store to reproduce snapshot behavior after a valid linked-record edit and after an invalid persisted outcome. The script cleaned up its temporary directory. Left untracked `target/` untouched; no build or installation was run.

## Finding 1: Important: resume snapshots silently omit invalid linked records

Recommendation: fix now

In `ts/packages/workflows/src/program.ts:782-798`, converting a `ProjectStore` into `source.view()` discards invalid records before the helper assembles its result. The new resume API then presents empty arrays as though those linked records did not exist. An invalid parent similarly returns `undefined`, conflating a broken program with an absent one. Ordinary `store.get` and `store.read` distinguish these cases by throwing `WorkflowRefusalError`.

Reproduced without corrupting any file: create programs `prog-a` and `prog-b`, question `q-a` in A, experiment `exp-a` in A linked to `q-a`, and decision `dec-a` in A linked to that question and experiment. Complete the experiment and record the decision. Then run `store.update("q-a", { programId: "prog-b" })`, which the existing store allows. `store.problems()` now reports `exp-a` and `dec-a`, and `store.get("exp-a")` refuses. However, `programSnapshot(store, "prog-a")` succeeds with `questions: []`, `experiments: []`, and `decisions: []`. The experiment and decision still belong to A on disk. Independently, replacing a completed experiment's outcome with `null` produces the same silent omission; making the parent's title invalid makes the helper return `undefined`.

The store's existing single-target mutation and validity rules are documented and need not change here. Fix the new store-backed snapshot path so it surfaces an invalid parent or invalid records belonging to the requested program, either through a refusal with diagnostics or an explicit incomplete/problems result. A caller resuming exploration must be able to distinguish an empty inquiry from work that needs repair. Keep unrelated programs' problems from blocking a healthy snapshot, and document that a caller-supplied `WorkView` contains only the valid items its caller supplied. Add regression coverage for the invalid-parent and invalid-linked-record cases, including the successful reparent edit above.
