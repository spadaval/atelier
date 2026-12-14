---
schema: atelier.review
schema_version: 3
round: 2
commit: d6a4472f195710490ac078cca3c3b7045cea6b97
reviewers:
- thread:delegated-task:command%3Amcp%3A40c54634-b799-469b-a406-2c37d1f1b2dc%3Adelegate-task%3A4d97f1d8-24ae-42d5-a17e-8f103943e9bf
model: gpt-6.1-sol
verdict: changes
created_at: 2026-12-14T03:34:53.710120174Z
---

## Summary

Changes are still needed. The original array-spread reproductions now
report unsupported provenance correctly. Direct named dynamic predicates
are also rejected, but two other dynamic-construction paths still claim
resolved source, and an overridden helper property is attributed to the
wrong predicate.

I reviewed the changes from `a28cbdb185` through `d6a4472f19`, including the
new resolver guards, regression tests, and revised walkthrough. Independent,
fully typechecked temporary fixtures exercised the original predicate-array
and transition-table spreads, named and aliased dynamic bindings, ordinary
named helpers, named `defineRule` factories, bracket constructor access,
and overridden helper properties. The fixtures compared structural
inspection, runtime inspection, and outcome explanation. The added tests
also cover extension update/add tables, empty spreads, imported bindings,
and preservation of normal helper resolution.

Verification passed:

- `bun run typecheck` and the example typecheck run by the trial runner.
- `bun test trials/ewfq/`: 41 tests and 945 assertions.
- `bun test packages/cli/test/dogfood.test.ts`: six tests.
- `bun ts/trials/ewfq/run.ts --json`: seven scenarios and all 101 outcomes.
- `bun ts/trials/ewfq/orient.ts all --demo --changed-journal --json`:
  all normal predicate sources resolved, with 289 source, factory, helper,
  and role-declaration spans independently compared to the files. No span
  differed from its claimed code.
- All four documented edits in disposable copies: Journal requiring two reports,
  Film with an added QC predicate, Construction with zero required
  disciplines, and Construction with structural plus fire replies. Each
  produced the documented behavior, changed TypeScript, arguments and
  evidence; the baseline runner exited 1 as the revised README explains.
- `atelier check` and `git diff --check`.

The revised walkthrough is accurate, and the ordinary editable examples
retain useful, trustworthy source and evidence in these checks. I did not
repeat a fresh dependency install or run heavy builds, production changes,
or host changes. CI was still running when first read and is left to the
lead.

The array guard is proportionate to this isolated trial. The recursive
dynamic-origin analysis accounts for much of the resolver's 595 net added
lines this round and still treats an unproved origin as resolved. A bounded
set of provable forms, with conservative unsupported results elsewhere,
would better justify the machinery. The findings below require honest
classification, not support for additional dynamic authoring forms. I have
not reopened the earlier round's judgment of the overall trial's size.

## Finding 1: Critical: Array spreads can attribute a failed check to a different predicate
Recommendation: fix now
Was: 1-u038.1
Response: fixed in 9163b485f6d7a66455d9829b6523a64270427e0f
Now: fixed

Independent probes repeated the two-entry predicate spread followed by a
literal and the two-entry transition-table spread followed by a literal.
For `count: 1`, the predicate results remain fail/fail/pass, and all affected
sources report unsupported in structural inspection, `inspectItem`, and
`explainOutcome`. The second spread row no longer receives the final row's
source. `getStaticArrayElementAt` also guards extension update/add tables
and each predicate-list path; the regression suite verifies empty spreads
and resolution of literal elements before a spread.

## Finding 2: Critical: Named dynamic predicates bypass the unsupported-source check
Recommendation: fix now
Was: 1-u038.2
Response: fixed in 9163b485f6d7a66455d9829b6523a64270427e0f
Now: kept

The original `const dynamic = new Function(...)` case and its simple alias
now report unsupported. However, the fourth Done when line still fails for
a named factory passed to the public `defineRule` API:

```ts
type P = StatePredicate<{ count: number }, "open">
function makeDynamic(_min: number): P {
  return new Function("ctx", "return false") as P
}
const rule = defineRule(makeDynamic)
// In a transition row:
requires: rule(3),
```

`inspectWorkflow`, `inspectItem`, and `explainOutcome` all return
`status: "resolved"` for this dynamically constructed failed predicate.
The factory is shown as `const rule = defineRule(makeDynamic)`, with
`args: [{ value: 3 }]` and the constructor-bearing function listed as a
helper. In `ts/trials/ewfq/introspect.ts:1281`, the variable-declaration
branch prevents the following identifier-resolution branch from running.
The new check at line 1298 therefore receives the identifier `makeDynamic`
rather than its function body, finds no returns, and never checks the
constructor. Passing an alias of `makeDynamic` produces the same result.

A second fully typechecked named-binding probe also returns resolved in
all three inspection paths:

```ts
const dynamic = new globalThis["Function"]("ctx", "return false") as P
// In a transition row:
requires: dynamic,
```

`isFunctionConstructorRef` at line 848 handles identifiers and property
accesses, but falls through to false for this element access. The caller
at line 1087 then treats the unknown constructor as safe and resolves the
named binding. This has the same runtime constructor as the supported
`globalThis.Function` spelling.

Resolve and validate the actual named factory, and classify unproved
construction paths as unsupported. Regression coverage should compare
structural inspection, runtime inspection and outcome explanation for
these probes while preserving ordinary named TypeScript helpers. The
README's new factory/alias guarantee must match the resulting behavior.

## Finding 3: Critical: Overridden helper properties still identify the wrong predicate
Recommendation: fix now

The fourth Done when line requires the source of the actual predicate.
The new override guard is used for transition objects and bracket-indexed
containers, but `findUnsupportedPredicateReason` at
`ts/trials/ewfq/introspect.ts:1138` resolves a dot property directly through
its TypeScript symbol. It does not check the containing object's spreads
or property order. `resolveAstExpression` then publishes that symbol's
first declaration as the executed helper.

This fully typechecked probe uses only ordinary TypeScript predicates:

```ts
type P = StatePredicate<{ count: number }, "open">
const overrides: { check?: P } = {
  check: ({ item }) => item.data.count > 100,
}
const helpers = {
  check: (({ item }) => item.data.count > 0) as P,
  ...overrides,
}
// In a transition row:
requires: helpers.check,
```

For `count: 1`, the real predicate fails `count > 100`. Structural
inspection, `inspectItem`, and `explainOutcome` instead return resolved
source `helpers.check` with exactly one helper definition and location:
`check: (({ item }) => item.data.count > 0) as P`. Runtime evidence is
`{ itemFields: { count: 1 } }`, so the displayed code would pass while the
reported check failed. The actual override predicate is absent. Replacing
the override with a named dynamic Function gives the same false resolved
classification.

Apply the object-override proof to dot-property helper resolution too, or
report unsupported when the runtime property cannot be tied to its source.
Add this ordinary-predicate regression through all three inspection paths.
The conservative unsupported result already used for row spreads is enough;
resolving arbitrary spread contents is not required.
