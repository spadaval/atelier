---
schema: atelier.review
schema_version: 3
round: 2
commit: 2861b5652b3962fb1bb98c459485f1b7bb85dd9a
reviewers:
- thread:delegated-task:command%3Amcp%3Afe78c497-c309-4a7a-95a9-c5584af22f1f%3Adelegate-task%3A18eac14c-5db0-40f0-b436-3a4967e3fd8a
model: gpt-6.1-sol
verdict: changes
created_at: 2026-12-14T19:29:32.956202706Z
---

## Summary

Reviewed the source, documentation and regression-test changes from
033703b576cfbea65d494cc539085f72aa515a8d through
2861b5652b3962fb1bb98c459485f1b7bb85dd9a against the seven carried
findings. Ran `bun run typecheck`, `bun test packages/workflows/` (28 pass,
356 assertions), `atelier check` and `git diff --check`; all passed.
Ran additional public-API probes against disposable directories for lossy
decoded Map codecs, Effect schema classes and mutually dependent state
invariants. Those probes reproduced the remaining problems below.

Findings 2, 3, 4, 5 and 7 are fixed. Finding 1 still admits lossy decoded
values, finding 6 still gives candidate writes a different validity view
from fresh reads, and finding 8 records a snapshot regression exposed by
the new decoded-input validation. I did not repeat the first round's whole
change review, run a heavy build or verify remote CI.

## Finding 1: Critical: Successful writes can produce records their own schema cannot read
Recommendation: fix now
Was: 1-e4v5.1
Response: fixed in aef4f1efcb1dea5e8a9a170a3e8909c23b00cfd2
Now: kept

The DateFromString/NumberFromString cases and rejection of raw Date and
undefined encoded values are fixed. The broader lossless-write boundary
is still incomplete: `src/model.ts:598` uses `deepEqual` to accept the
decoded round-trip, but `deepEqual` at lines 362-373 compares Map and Set
instances by their enumerable object keys. Two Maps with different entries
therefore compare equal.

I defined a codec from `S.Array(S.Tuple([S.String, S.Number]))` to
`S.ReadonlyMap(S.String, S.Number)`, decoding with `new Map(pairs)` and
encoding with `Array.from(map).filter(([key]) => !key.startsWith("_"))`.
With `schema: S.Struct({ values: codec })`, creating an item with
`new Map([["kept", 42]])` works. Updating it with
`new Map([["kept", 42], ["_lost", 99]])` also succeeds and writes new
history, but both the returned value and a fresh read contain only
`[["kept", 42]]`. A codec that encodes every Map to `[]` likewise passes
creation with a nonempty input Map and silently stores an empty one.
This is the same class of lossy-codec case already covered for numbers by
the new regression test; the equality check fails to detect it for these
decoded containers.

The durable public API must either compare every accepted decoded value
without losing its contents or refuse unsupported decoded shapes before
writing. Cover a lossy container codec on an existing item and verify that
the refused call preserves its data and history.

## Finding 2: Critical: A body write failure leaves a thrown transition committed
Recommendation: fix now
Was: 1-e4v5.2
Response: fixed in aef4f1efcb1dea5e8a9a170a3e8909c23b00cfd2
Now: fixed

`src/storage.ts:944` stages both replacements before publication and
restores prose when the final record rename fails. The fault-injection
tests cover body replacement, body removal, staging failures, the final
YAML rename and adding prose to a bodyless item; they also verify prior
successful writes remain intact. The documented crash and secondary-I/O
limits accurately describe the remaining per-file rename boundary.

## Finding 3: Critical: A symlink above workDir bypasses the project-root path check
Recommendation: fix now
Was: 1-e4v5.3
Response: fixed in aef4f1efcb1dea5e8a9a170a3e8909c23b00cfd2
Now: fixed

`assertWorkDirSafe` checks existing components between the project root
and work directory before opening, reading or writing. The focused tests
cover absent final directories, intermediate and broken symlinks, links
introduced after opening the store, and final-directory and item-file
links. The original `.atelier` ancestor escape is refused.

## Finding 4: Critical: Removing an occupied inherited-property state breaks diagnosis for every item
Recommendation: fix now
Was: 1-e4v5.4
Response: fixed in aef4f1efcb1dea5e8a9a170a3e8909c23b00cfd2
Now: fixed

Workflow and state resolution now uses own-key lookup, and construction
uses own data properties. The regression test removes an occupied
`constructor` state, preserves its diagnostic data, reads and updates a
healthy item, diagnoses an inherited-name workflow, and repairs the
obsolete record successfully.

## Finding 5: Important: Extending state invariants invalidates the original first-class state references
Recommendation: fix now
Was: 1-e4v5.5
Response: fixed in aef4f1efcb1dea5e8a9a170a3e8909c23b00cfd2
Now: fixed

Creation and transition resolve the registered state by its declared ID
and ownership token, then execute the registered extension's policy. The
regression test verifies original base references and `store.for(base)`
while enforcing added invariants and rejecting a different model with
the same workflow and state names.

## Finding 6: Important: Current-state validation and mutation validation use different related-item views
Recommendation: fix now
Was: 1-e4v5.6
Response: fixed in aef4f1efcb1dea5e8a9a170a3e8909c23b00cfd2
Now: kept

The original invalid-peer read example is fixed, including transitive
dependents. However, the new pruning in `src/store.ts:468-509` is applied
only when loading existing records. Candidate validation at lines
1054-1061, and the equivalent create/transition paths, still substitutes
the candidate into the old valid-item map and checks only its own
invariants. Related items invalidated by that candidate remain visible
to its checks, although they disappear during the next load.

I reproduced this using one `active` state with
`schema: S.Struct({ ready: S.Boolean, peer: S.NullOr(S.String) })` and
the invariant
`({ item, work }) => item.data.peer === null || work.get(item.data.peer)?.data.ready === true`:

```ts
store.create("task", { id: "a", data: { ready: true, peer: null } })
store.create("task", { id: "b", data: { ready: true, peer: "a" } })
store.update("a", { peer: "b" })
// Both items are valid here.
store.update("a", { ready: false }) // Returns successfully and writes history.
store.inspect("a")?.valid // false
store.inspect("b")?.valid // false
store.get("a") // Throws WorkflowRefusalError; manual correction is required.
```

The update's check sees B as valid, but its proposed data invalidates B;
the next read prunes B and then A. A successful mutation has therefore
persisted a target that the same store immediately refuses to read or
edit. Apply the same bounded related-validity semantics to the proposed
snapshot before writing and require the target to survive. This requires
no multi-item write or global mutation policy. Add regression coverage
for a candidate that invalidates evidence on which its own invariant
depends, with unchanged target files/history on refusal.

## Finding 7: Important: Naming an Effect schema hides its fields from inspection
Recommendation: fix now
Was: 1-e4v5.7
Response: fixed in aef4f1efcb1dea5e8a9a170a3e8909c23b00cfd2
Now: fixed

Inspection resolves named schema references before extracting properties
and descriptions. The focused test verifies named base and state schemas,
required flags, direct named nested fields and a nullable named field's
description.

## Finding 8: Important: Snapshot cloning erases schema classes and makes subsequent valid edits fail
Recommendation: fix now

The new decoded-value check at `src/model.ts:569-572` requires the public
`schema.Type`, but `src/store.ts:245-257` still passes every decoded value
through `freezeClone`, whose `structuredClone` at `src/model.ts:349`
strips custom prototypes. A successfully accepted Effect schema class
therefore becomes an object that fails the new check on the next call.

I ran this through the public API with the ordinary Effect codec:

```ts
class Person extends S.Class("Person")({ name: S.String }) {
  greeting() { return "Hello " + this.name }
}
// Workflow schema: S.Struct({ person: Person }).
const person = new Person({ name: "Ada" })
const created = store.create("task", { id: "a", data: { person } })
created.data.person instanceof Person // false
typeof created.data.person.greeting // "undefined"
store.read(wf, "a")!.data.person instanceof Person // false
store.for(wf).update("a", {}) // Refused: Expected Person at ["person"].
```

The codec encodes to a plain YAML mapping and passes the new lossless
validation; its decoded instance is lost afterwards during snapshot
construction. Returned values are mis-typed, predicates cannot call the
class's methods, and an empty in-state edit fails without any definition
or file change. This is a separate cause from finding 1's equality check.

Preserve accepted decoded values through returned and related-item
snapshots, or detect an unsupported decoded shape and refuse it before
persisting. Verify that successful creation returns the promised runtime
type and permits a subsequent empty update and transition using the
freshly read data.
