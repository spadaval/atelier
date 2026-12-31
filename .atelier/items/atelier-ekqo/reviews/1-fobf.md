---
schema: atelier.review
schema_version: 3
round: 1
commit: 4df13bea6bd8b896a4ef2869139830b49eac528d
reviewers:
- thread:delegated-task:command%3Amcp%3Ac3e224cd-fde4-45c9-afd8-d6627bffcac3%3Adelegate-task%3A679c454c-db9f-4cb8-a945-a376b240686e
model: gemini-4-neon
verdict: approve
created_at: 2026-12-31T21:21:10.317Z
---

## Summary

### Sizing

- **Complexity:** low. `touchedBy` extracts the existing selection from `reviewStandards`, `heldUserFacing` and `usabilityQueue` reuse existing primitives (`catalogIn`, `Catalog.touched`, `endings`, `section`), and no new moving part or gate is added.
- **Value:** medium. It surfaces `userFacing` components to implementers and reviewers in the commands they already read and gives gardeners a sampling queue, directly serving mission `atelier-a7yt`'s Outcome.
- **Risk of merging it:** low. `gate`, `merge`, `select`, and `forecast` are untouched; a broken or hanging branch `atelier.ts` degrades to an explanatory line and never stops `status`; and the change is easy to revert.

The value is worth the cost. No unnecessary options, shims, or speculative guards were added.

### What I checked

- **Ready for review lines and untouched merge/gate:** Inspected the full diff (`master...4df13bea6bd8`) and confirmed `ts/packages/core/` and `ts/packages/delivery/` have zero changes, so `gate`, `merge`, `select`, and `forecast` decide as before. Verified every checklist claim against passing tests in `ts/packages/cli/test/components.test.ts` (40/40) and `ts/packages/cli/test/docs.test.ts` (40/40): the line in `status`, `status --json`, `review`, and `brief` beside component standards; absence on other changes and repos without `userFacing`; `watch` inclusion and `!` exclusion; base-wins precedence on drops, rewords, moves, and deletes, and branch precedence on added or renamed components; queue listing by ID newest first, omitting Reports that describe a run or say `usability: not applicable` while ignoring `usability` outside `## Report`; and approving and merging a `userFacing` item with no usability section.
- **Widening `status` to evaluate held items' differing `atelier.ts`:**
  - *Needed for the line:* Where a branch's policy files match the base's bytes, `declaredIn` returns the base's answer and runs nothing. Evaluating a differing local branch (and `fork` when the branch edits policy files and `fork !== baseTip`) is needed so `status` agrees with `brief` when a branch adds or renames into a `userFacing` component, edits `atelier.ts` to change a base `userFacing` component without editing files in its directory, or lags behind a base that moved a `userFacing` component. Avoiding this would require a second base-only matcher that disagrees with `brief` on all three cases; reusing `touchedBy` fits `decisions.md`, 2. (`architecture.md`, "What atelier-sff0 built", should be updated by the lead when this lands to reflect that `status` now reads every held item's local branch, and `fork` when policy files changed.)
  - *Can a branch judge itself or alter forecasts:* No. For any name the base declares, `touchedBy` returns the base's copy (`at: baseTip`, `added: false`). A branch-only component emits only an advisory line under `What <id> touches that people use`, and `heldUserFacing` does not touch `heldForecasts`, `gate`, or `merge`.
  - *Time cost:* Holding 0 items adds 0 ms. In this repository, `status` holding `atelier-ekqo` (unchanged `atelier.ts`) took 1,190 ms median vs 1,187 ms holding nothing (3 runs each). In a scratch repository, `status` on a held item took 53 ms median with unchanged `atelier.ts` and 79 ms median with a differing `atelier.ts` (+26 ms, 5 runs each).
  - *Throws and hangs:* Throwing (`throw new Error("broken")`) is covered by `components.test.ts:398-403`. Hanging (`while (true) {}`) was reproduced in a scratch repository: `evaluate` killed the child after `LOAD_SECONDS` (10,054 ms), `catalogIn` caught `DoesNotLoad` as problems, and `status` exited `0`, printed the base's touched `userFacing` component line, and added the `unknown` note pointing to `atelier check`. A broken or hanging branch `atelier.ts` does not stop `status`.
- **`procedure/garden` edit (`ts/packages/workflow/guidance/default/procedures/garden.md:125-126`):** Belongs and is required by `mission.md` Outcome ("The gardener's procedure names it"). Before this sentence, the paragraph sent gardeners to `atelier docs` only where documents are declared, and `gardener` has no CLI lifecycle pointer in `status`. It follows `docs/product/agent-factory.md` on role scoping (only `procedure/garden`, not shared instructions or `procedure/review`), clarity (one plain sentence stating the sampling judgment), and repository-agnosticism. It has no eval comparison behind it (Section 6), as the Report notes, which is acceptable here because `evals/agent-factory` has no garden scenario and the CLI gives gardeners no other prompt.
- **Long-history `atelier docs` output:** Ran `docsReport` and `docsText` against this repository's real history with `atelier-ts` marked `userFacing` in memory: 1,996 ms, 113 queued items, 0 unread. Text output stays readable at 6 lines: the count with `, the newest 3:`, three formatted entries, the `atelier docs --json` pointer, and the `Sample them:` note.
- **Other local checks run:** `bun run typecheck`, `components.test.ts`, `docs.test.ts`, `documents.test.ts`, `cli.test.ts`, `dogfood.test.ts`, `public-files.test.ts`, and `guidance.test.ts` all passed in `ts/`.

### What I could not check

- `guide.test.ts`, `controls.ts`, `server-controls`, `evals`, and compiled binary builds (left to CI due to host memory limits).
- Shallow-clone output for the usability queue (no test constructs a shallow clone for it, though the text line is a single `if (shallow)` branch in `docs.ts:355`).
- Whether an agent runs the usability check in practice when shown the line.

No findings.
