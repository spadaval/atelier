---
schema: atelier.review
schema_version: 3
round: 2
commit: a5e6d09024e3e8a4e1a493e813860377732745de
reviewers:
- thread:delegated-task:command%3Amcp%3A2b848e97-f797-474c-9285-cf0d102d99ef%3Adelegate-task%3Ad48f57c2-2368-4caa-93b0-5798bcf8efc6
model: gpt-6.1-sol
verdict: conditional
created_at: 2026-12-14T07:37:20.489590159Z
---

## Summary

All four round-1 findings are fixed. One new error path in Promise detection can leave a committed write without an operation result or log entry. I approve on condition that this localized error path uses the existing rollback handler.

I read the commits from `1efdc65b12b00343cc0e0e59f65a87f18a2fb086` through `a5e6d09024e3e8a4e1a493e813860377732745de`, including the schema validator, operation invocation, Kiln policies, regressions, and documentation. `bun run typecheck` passes. `bun test trials/ewfq/` passes all 38 tests and 767 assertions, including the example typecheck, compile-time rejection cases, original four regressions, orientation demos, and live policy edits. Running `bun ts/trials/ewfq/run.ts` also passes all seven scenarios, 101 attempts, and 31 refusals. I independently typechecked and ran the reproduction in Finding 5.

I did not repeat the round-1 whole-change review, baseline comparison, clean-archive execution, dependency installation, or full repository suites. PR #445 at the reviewed head had eight passed checks, three pending checks, and no failures when inspected.

## Finding 1: Critical: A state schema can discard required base data and still commit
Recommendation: fix now
Was: 1-e3ux.1
Response: fixed in 677a65742824372f54b1687caf9cd950e00c1765
Now: fixed

`defineModel` now constrains state schemas to the base decoded type. The shared `validateDataForState` path rejects stripped or altered data at creation, update, and transition, and stores the validated base value. The compile-time and runtime regressions pass, including incompatible schemas supplied with `as any` and valid refinements.

## Finding 2: Critical: Kiln's reopen patches can remove unfinished children from dependency gating
Recommendation: fix now
Was: 1-e3ux.2
Response: fixed in 677a65742824372f54b1687caf9cd950e00c1765
Now: fixed

All three reopen edges share `onlyChanges<CodeData>("outcome")` and the existing partial-outcome check. The passing direct-call regression tests each source state against changes to dependency links, assignment, review evidence, checks, and title, then verifies ordinary reopening succeeds and the parent remains blocked. The equivalent delivery-landing restriction also passes its direct-call regression.

## Finding 3: Important: Refused operations retain write handles that can mutate the item later
Recommendation: fix now
Was: 1-e3ux.3
Response: fixed in 677a65742824372f54b1687caf9cd950e00c1765
Now: fixed

Both handle methods now check invocation activity before touching the store, and `finally` revokes the handle. Passing tests cover retained handles after successful, no-write, and thrown invocations, a deferred microtask, and an async return with rollback of the write before the await. Finding 5 concerns a separate error in detecting that return value after revocation.

## Finding 4: Important: Returning an old outcome reports success without writing the target
Recommendation: fix now
Was: 1-e3ux.4
Response: fixed in 677a65742824372f54b1687caf9cd950e00c1765
Now: fixed

The returned-object fallback is removed. The operation uses only the write outcome captured by its handle. Passing regressions show that returning a cached success without writing produces `no_write` with the target's snapshot, and returning it after a refused handle write preserves that refusal.

## Finding 5: Important: A throwing then getter leaves an operation write committed without a log
Recommendation: fix now

In `ts/trials/ewfq/workflow.ts:2712`, `isThenable(returned)` runs outside the rollback/error handler. Its property read at line 1549 can throw. The adjacent `try` protects calling `then`, but does not protect this first lookup. If the operation already wrote through its handle, `app.run` throws to its caller while retaining the write, and never calls `finish` to record the operation.

This operation on `engineering.states.building` typechecks without casts:

```ts
run: ({ item }) => ({
  ...item.update({ checks: [{ name: "updated", passed: true }] }),
  get then(): never { throw new Error("then getter failed") },
}),
```

Running it on a building item with empty checks throws `Error: then getter failed`, leaves `checks` equal to `[{ name: "updated", passed: true }]`, and leaves `app.log` empty. The returned object satisfies `WriteOutcome`; the new Promise probe reads an extra property that the earlier implementation did not access.

Keep the handle revoked before inspecting the return value, and evaluate thenability under the same rollback/error handler as `op.run`. A thrown lookup must restore `beforeItem` and return one logged `operation_error` outcome. Add a regression for this typechecked example asserting the unchanged item, refusal snapshot, and single failed log entry. This is suitable for conditional approval: the specified fix is to put this lookup under the existing rollback path while preserving revocation, which the diff alone can establish; no workflow or API redesign is required.
