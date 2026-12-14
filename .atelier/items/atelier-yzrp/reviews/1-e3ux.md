---
schema: atelier.review
schema_version: 3
round: 1
commit: 1efdc65b12b00343cc0e0e59f65a87f18a2fb086
reviewers:
- thread:delegated-task:command%3Amcp%3A2b848e97-f797-474c-9285-cf0d102d99ef%3Adelegate-task%3A06650ffe-f2fe-4ca0-8217-5f60f23e877d
model: gpt-6.1-sol
verdict: changes
created_at: 2026-12-14T07:17:58.985727290Z
---

## Summary

The separation works for the seven supplied scenarios, but the new public API can commit invalid data, bypass Kiln's dependency policy, and report an operation result that does not match the store. These need fixes before this trial establishes the proposed API's behavior.

- Complexity: high. This replaces the workflow and operation contracts, composition, inspection, and all five consumers across 16 files.
- Value: high. The change directly tests the requested separation of state machines from independently replaceable operations.
- Risk of merging: high within the trial. The reproduced failures silently lose fields or report incorrect results. The diff stays in the isolated in-memory trial and its item record, so production behavior is unaffected.

I read the core, composition, inspection, orientation, shared engineering, five project definitions, runner, tests, and walkthroughs. Both typechecks pass. `bun test trials/ewfq/` passes all 34 tests and 589 assertions. I ran the baseline and reviewed commit from separate clean Git archives with the existing dependency installation: both pass all seven scenarios, 101 attempts, and 31 refusals. Their actors, item targets, outcomes, state changes, and cross-item isolation match; the referee-report label changes to describe its in-state update. All five static and runtime orientation demos serialize successfully, and the changed-Journal demo refuses revision with one report.

I also ran independent reproductions for every finding below and typechecked the schema and operation examples. I did not repeat a fresh dependency installation or the full repository suites. PR #445 had eight passed checks and three pending checks, with no failures, when inspected. The split is worth continuing; the findings concern its enforcement rather than a need to abandon or expand the trial.

## Finding 1: Critical: A state schema can discard required base data and still commit
Recommendation: fix now

The second Done when line requires schema checks on the writes, and the third requires state-specific data refinement. In `ts/trials/ewfq/workflow.ts:401`, a state schema accepts `DataSchema<any>`, without requiring its decoded type to refine the base data. At lines 1902-1916, its decoded output replaces the already validated base value and is committed without establishing that the replacement still satisfies the base schema. Creation repeats this at lines 1775-1784.

I defined a base schema `S.Struct({ title: S.String, count: S.Number })` and a `ready` state's schema `S.Struct({ count: S.Number })`. This definition typechecks. After creating `{ title: "Keep me", count: 1 }`, a patchless transition to `ready` returns `ok: true` and stores only `{ count: 1 }`, because the second decoder strips the extra field. `app.read(workflow, "x")!.data.title` remains typed as `string` but is `undefined`. This also permanently prevents later writes from passing the base schema.

Make state schemas refine the base contract, and ensure the exact data being stored satisfies both contracts without silently dropping base fields. Cover creation, updates, and transitions, including an incompatible state schema supplied at runtime and a compile-time check for the invalid refinement above.

## Finding 2: Critical: Kiln's reopen patches can remove unfinished children from dependency gating
Recommendation: fix now

The second Done when line says direct callers cannot bypass important domain rules; the fifth requires preserving dependency and history checks. In `ts/trials/ewfq/examples/kiln/atelier.ts:106`, all three added reopen edges check only `recordedPartialOutcome`. They accept arbitrary patches to `parentId`, `blockedBy`, `implementer`, `reviewer`, `reviewNote`, and `checks`. The previous `apply` functions changed only `outcome`; moving that restriction into `recordProgress.run` does not protect the new public transition API.

I created an approved parent and approved child with `parentId: "parent"`, plus a landed delivery linked to the child. Completing the parent initially refuses with `unfinished: ["child"]`. Calling `app.transition("child", code.states.open, "agent:dev", { outcome: "Partial", parentId: null, blockedBy: [], reviewer: null, reviewNote: null })` succeeds. Completing the parent then succeeds while the child is still `open`. A separate reproduction also replaced failed checks with passing checks on the same edge.

Constrain every Kiln progress/reopen edge to the intended outcome patch in the workflow policy. Add direct-call regressions for all three source states proving that attempts to alter dependency links, assignment, review evidence, or checks refuse atomically, while the normal partial-progress transition still works.

## Finding 3: Important: Refused operations retain write handles that can mutate the item later
Recommendation: fix now

In `ts/trials/ewfq/workflow.ts:2506`, the operation's handle guards only its write count. Neither method checks whether `op.run` is still executing, and returning or throwing never revokes the handle. This allows a later callback to change an item after `run` has returned a refusal and recorded its log entry.

A fully typechecked operation on `engineering.states.building` with `run: ({ item }) => { queueMicrotask(() => item.update({ checks: [{ name: "late", passed: true }] })); throw new Error("refuse") }` returns `ok: false` with `operation_error`, initially restores the item, then successfully changes its checks on the next microtask. The only operation log entry says it failed; the delayed write uses `recordLog: false`. Simply retaining the handle from a no-write operation reproduces the same problem without a callback. This uses one process and no concurrent clients.

Limit both handle methods to the active synchronous invocation, revoke them on every exit, and reject later calls before they reach the store. Test retained handles after both a normal no-write return and an exception, including the deferred callback case, and assert that the item and log remain consistent.

## Finding 4: Important: Returning an old outcome reports success without writing the target
Recommendation: fix now

At `ts/trials/ewfq/workflow.ts:2531`, any returned object containing `ok` is accepted as `writeOutcome` when the operation did not use its handle. The subsequent result combines the current invocation's item ID with the returned outcome's state and item snapshot. This bypasses the intended `no_write` refusal and can return internally inconsistent results.

I saved a successful direct transition outcome for item `source`, created another item `target` in `open`, and defined a typechecked operation scoped to `open` with `run: () => previousOutcome`. `app.run("target", operation, "agent:dev")` returns `ok: true`, `itemId: "target"`, `toStatus: "building"`, and `item.id: "source"`. The actual target remains unchanged in `open`.

Derive the operation outcome only from writes observed through that invocation's target handle. If no handle write occurred, return `no_write` regardless of an unrelated returned outcome. Test returning a cached successful outcome from another item and verify that the invocation refuses with a consistent target snapshot.
