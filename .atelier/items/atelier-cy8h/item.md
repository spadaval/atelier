---
schema: atelier.item
schema_version: 3
id: atelier-cy8h
title: Let agents inspect typed transition tables and see exactly which condition failed
status: changes_requested
mission: atelier-ghx8
labels: []
priority: medium
blocked_by: []
implementers:
- thread:delegated-task:command%3Amcp%3A9c867a94-2080-4cb4-b738-9213a5ba3956%3Adelegate-task%3A2f23a7da-790b-49a8-be2f-ad96fcc9422b
- thread:delegated-task:command%3Amcp%3A1d2ab531-e077-4fb5-82ea-3ba9524365ec%3Adelegate-task%3Acbfb0371-b2e2-42e2-96d8-68bd7d7c8b3d
- thread:delegated-task:command%3Amcp%3A40c54634-b799-469b-a406-2c37d1f1b2dc%3Adelegate-task%3A34f078e4-01ac-4c14-8457-14cfe949c682
ready: null
trivial: null
caused_by: null
created_at: 2026-12-14T02:49:43.487017190Z
---

## Goal

Rework the five live trial examples in ts/trials/ewfq around typed,
introspectable state machines. Sumeet wants agents to learn intent from
descriptions and see conditions in the actual code. A project author
should never have to translate a predicate into a second English rule
or maintain a parallel explanation of it.

## Done when

- [x] Each project remains an ordinary object mapping item types to workflows. Write readable transition tables as arrays of records using typed, first-class state, action and role values. A row looks like `{ from: review, on: accept, to: accepted, by: editor, requires: ({ item }) => currentReports(item).length >= 1, apply: ... }`. Use explicit self-loops. Use separate rows for journal accept from review and from the editor desk, sharing the action and its input. Keep completion independent from having outgoing transitions. Preserve readable stable IDs for stored status and requests. Check matching by (state, action) and reject ambiguities.
- [x] Exercise real TypeScript inference for item and action input, literal identities and workflow ownership. Reject wrong or foreign states (also with the same local ID), raw string references, wrong action inputs, non-boolean predicates and invalid graph references. Include negative compiler tests and runtime validation for malformed definitions. Keep inline code concise and type-safe.
- [x] Document intent once on workflows, states, actions, roles and relevant schema fields. Allow row descriptions where context adds meaning. Make `by`, `requires` and input checks use typed boolean predicates or role values. No project-authored diagnostic strings, rule text, English descriptions or stringified copies of conditions for these checks. Keep ordinary domain functions, useful constructors, and one complete workflow readable in one place. Apply this also to the engineering workflow used in Kiln.
- [x] Demonstrate runtime orientation with a documented command and serializable result. Show static documentation and graph edges for any of the five projects, including role descriptions, input fields, same-state actions and complete states. Inspect a loaded definition without invoking predicates or effects. Also show a concrete actor and item, current state, applicable rows, which conditions pass, fail or still need input, and relevant evidence. Reuse the real execution checks, recheck on act, avoid running effects during inspection. Surface original TypeScript and source locations for predicates with a way to find referenced helper definitions. Include the actual arguments of a parameterized rule. Do not use Function.toString, hardcoded line numbers or separate hand-written source text. Be explicit about unsupported source provenance. Demonstrate the journal with a changed report count and the resulting failed condition, source and evidence.
- [x] Preserve the five cases, working edits, negative tests and the 101 action outcomes from ba0f5097a across all seven scenarios. Replace assertions about old English messages with checks that identify the real failed rule and evidence. Keep missing dependencies, authority, freshness, independent completion, histories, single-target writes, immutable reads, ordered batches and cycle diagnostics working. Keep state graphs and item dependency graphs distinct.
- [x] Update the walkthrough and its runnable commands. Test a clean checkout, project and example typechecks, trial tests, actual changed rules and introspection (including no predicate execution for structural inspection). Report limitations. Keep examples readable end to end and explain any added machinery.

## Scope

Work inside ts/trials/ewfq, including the isolated public trial API, shared
engineering, five example projects, runner and tests. Use the installed
tools where practical. Keep earlier trials as historical evidence. No
production delivery, new host setup, live migration or external systems.
The decision at atelier-75lp is still Sumeet's. Return the independent review
task to the lead at submit. Do not delegate or merge.

## Report

Reworked `ts/trials/ewfq` around typed, introspectable state machines with
boolean predicates and TypeScript 7 AST/Checker source provenance:

- **Typed workflow API & shared check engine (`ts/trials/ewfq/workflow.ts`,
  `ts/trials/ewfq/compose.ts`)**: `defineModel` creates nominally owned
  first-class `State`, `Role` (prefix or custom boolean `matches`), and `Action`
  values; `.workflow({ initial, transitions, dependencies? })` infers item
  `Data`, literal state IDs, and per-row action `Input` across plain array rows
  with required explicit `to` self-loops, unique `(state, action)` matching,
  explicit `complete` flags independent of outgoing edges, and strict boolean
  predicates (`by`, `requires`, `validate`). `defineRule` wraps parameterized
  rule factories (`atLeastReports`, `hasDisciplineReply`) to capture definition
  site, call site, and actual runtime arguments. `extendWorkflow` updates rows
  by typed `(from, on)` and adds actions/roles/rows without mutating base
  workflows. `evaluateRowChecks` is shared by `run`, `available`, and
  `inspectItem`, using read-tracking proxies over deeply frozen snapshots to
  capture accessed item fields, actor, input fields, `work.get`/`work.read`
  targets, and matched `work.list` items.
- **TypeScript 7 AST/Checker introspection & orientation CLI
  (`ts/trials/ewfq/introspect.ts`, `ts/trials/ewfq/orient.ts`)**:
  `inspectWorkflow`, `inspectProject`, `inspectItem`, and `explainOutcome` use
  `typescript/unstable/async` to surface original TypeScript code, exact
  `file:line:column` spans, parameterized factory parameter names + runtime
  arguments, and cross-file helper definitions without `Function.toString`,
  hardcoded line numbers, or hand-written rule copies. Dynamic `Function`
  constructors and untracked dynamic closures explicitly report
  `status: "unsupported"`. `bun ts/trials/ewfq/orient.ts` exposes static
  orientation (zero predicate/effect invocations), concrete item/actor
  orientation (zero effect invocations), `--changed-journal`, and `--json`.
- **Rewritten engineering & five example projects**: Updated `engineering.ts`,
  `examples/kiln/{atelier,ship}.ts`, `examples/journal/atelier.ts` (separate
  `editor -> accepted` and `review -> accepted` rows sharing `accept`),
  `examples/construction/atelier.ts`, `examples/localization/atelier.ts`, and
  `examples/film/atelier.ts`. Intent is documented once on workflows, states,
  actions, roles, schema fields, and contextual rows; zero diagnostic strings
  remain in transition predicates.
- **Verification**:
  - Clean `git clone` checkout verified: `(cd ts && bun install --frozen-lockfile)`,
    `bun ts/trials/ewfq/run.ts` (all 7 scenarios, 101/101 action outcomes: 70 ok,
    31 refused), `bun ts/trials/ewfq/orient.ts all`, `bun ts/trials/ewfq/orient.ts
    journal --demo --changed-journal`, `cd ts && bun run typecheck`,
    `tsc --noEmit -p trials/ewfq/examples/tsconfig.json`, and `bun test
    trials/ewfq/` (39 pass, 0 fail, 761 expect calls, including 11 negative
    compiler checks, runtime malformed-definition checks, zero-execution
    structural inspection spy, zero-effect runtime inspection spy,
    `Function.prototype.toString` zero-call spy, explicit unsupported provenance,
    and an on-disk edited Journal TS module test).
  - Also verified `atelier check` and `cd ts && bun test packages/cli/test/dogfood.test.ts` (6 pass).
  - Updated `ts/trials/ewfq/README.md` with runnable commands, changed-rule
    walkthrough, machinery overview, and explicit limits (in-memory only, async
    TypeScript 7 provenance requires readable `.ts` files, unsupported dynamic
    provenance, unauthenticated actor strings, top-level read-tracking evidence
    granularity).
- **Round-2 takeover & fixes**:
  - **Takeover reason**: Took over `atelier-cy8h` on PR #443 from the prior
    implementer thread to address both critical round-1 findings (`1-u038.1`,
    `1-u038.2`) and align `ts/trials/ewfq/README.md` with observed CLI output,
    preserving local round-1 review commit `89d157b8d`.
  - **Spread & object-override provenance guards (`1-u038.1`)**: Added
    `getStaticArrayElementAt` in `ts/trials/ewfq/introspect.ts` to refuse
    positional AST indexing across any preceding or target `SpreadElement`
    (including empty spreads) or sparse hole in predicate arrays (`requires`,
    `validate`, `appendRequires`, `replaceRequires`, `appendValidate`,
    `replaceValidate`), workflow `transitions`, and `extendWorkflow` `update`
    and `add` tables, while preserving normal resolution for elements before a
    spread. Updated `getObjectPropertyLookup` to scan object literal properties
    left-to-right so later object spreads, dynamic computed properties, or
    accessors invalidate earlier fields instead of attributing overridden code
    (while explicit fields after a spread still resolve). Also restricted
    `extractReturnedArray` to unambiguous single-return blocks.
  - **Named/aliased/imported dynamic `Function` checks (`1-u038.2`)**: Added
    `findUnsupportedPredicateReason` (plus `unwrapParensAndAssertions` support
    for `<Type>` assertions and `getShorthandAssignmentValueSymbol` for
    shorthand properties) to follow named bindings, aliases, casts, factories,
    `defineRule` factories, property accesses, destructuring, and cross-file
    named/renamed/default/namespace/re-exported imports to dynamic `Function`
    constructors (`Function`, `globalThis.Function`, `Function` aliases,
    `Reflect.construct`, `.bind`, etc.), reporting honest `unsupported`
    provenance while preserving resolution of ordinary named TypeScript helpers.
  - **README walkthrough accuracy**: Clarified in `ts/trials/ewfq/README.md`
    that baseline `run.ts` exits non-zero after policy edits and prints compact
    condition indexes/args, `run.ts --json` supplies full `evidence`,
    `orient.ts <project>` shows the exact TypeScript lines/factories/helpers,
    `orient.ts journal --demo` uses 0 reports on the live file, and
    `orient.ts journal --changed-journal` independently overlays
    `atLeastReports(2)` with 1 actual report; verified Journal, Film, and
    Construction edits in disposable copies.
  - **Round-2 verification**: `(cd ts && bun run typecheck)`,
    `(cd ts && ./node_modules/.bin/tsc --noEmit -p trials/ewfq/examples/tsconfig.json)`,
    `(cd ts && bun test trials/ewfq/)` (41 pass, 0 fail, 945 expect calls,
    adding structural, runtime `inspectItem`, and `explainOutcome` regression
    coverage for both findings and normal resolution),
    `(cd ts && bun test packages/cli/test/dogfood.test.ts)` (6 pass),
    `bun ts/trials/ewfq/run.ts` (7/7 cases, 101/101 outcomes),
    `bun ts/trials/ewfq/run.ts --json`,
    `bun ts/trials/ewfq/orient.ts all --demo --changed-journal --json`,
    `bun ts/trials/ewfq/orient.ts kiln --demo --json`, `atelier check`, and
    `git diff --check`.
- **Round-3 takeover & positive-proof refactor**:
  - **Takeover reason**: Took over `atelier-cy8h` on PR #443 from the round-2
    implementer thread to address both critical round-2 findings (`2-vzlw.2`,
    `2-vzlw.3`), preserving local round-2 review commit `98285808f`, and to
    replace round 2's open-ended dynamic-constructor blacklist with a small
    positive proof of supported original TypeScript predicate forms.
  - **Positive-proof predicate provenance (`2-vzlw.2`, `2-vzlw.3`)**: Removed
    `isFunctionConstructorRef`, `resolveFactoryFunctionNode`,
    `resolveStaticContainerExpr`, `findUnsupportedDeclarationReason`,
    `findUnsupportedPredicateReason`, `isVariableReassigned`, and the
    unwrapped-call heuristic in `ts/trials/ewfq/introspect.ts` (-193 net lines
    in `introspect.ts`, 2,075 -> 1,882 lines; -72 net lines across all three
    changed files). Replaced them with `proveFunctionExpression` /
    `proveDeclaration` / `isModuleNamespaceExpr`: a predicate resolves only if
    it is a direct arrow/function/method literal, a real `function` declaration
    with a body (unique value declaration via `resolveSymbol`), a stable
    `const`/import/re-export/ESM-namespace-import alias traced to one of those,
    or `defineRule(...)` metadata whose actual resolved factory function AND
    every returned expression (at least one, no bare `return;`) are likewise
    proven. All other forms fail closed as `status: "unsupported"` — including
    named/aliased dynamic `defineRule` factories, `globalThis["Function"]` and
    other constructors, dot/bracket lookups on plain objects (`helpers.check`
    with or without spread overrides, `helpers["check"]`), mutable `let`/`var`
    bindings, arbitrary non-`defineRule` call results, conditionals, and
    parameters without `defineRule`. Preserved all array/table/object spread
    guards, ordinary named/imported/namespace helpers, parameter binding, and
    all five demos (including mapped Construction `hasDisciplineReply` and
    changed Journal `atLeastReports(2)`).
  - **Explicit limits & regressions**: Updated `ts/trials/ewfq/README.md` to
    document the exact positive-proof bounds and added focused regressions in
    `ts/trials/ewfq/ewfq.test.ts` verifying `2-vzlw`'s named/aliased dynamic
    `defineRule`, `globalThis["Function"]`, and overridden `helpers.check`
    reproductions plus representative unknowns and positive named/aliased
    `defineRule` factories across `inspectWorkflow`, `inspectItem`, and
    `explainOutcome`.
  - **Round-3 verification**: `(cd ts && bun run typecheck)`,
    `(cd ts && ./node_modules/.bin/tsc --noEmit -p trials/ewfq/examples/tsconfig.json)`,
    `(cd ts && bun test trials/ewfq/)` (41 pass, 0 fail, 1016 expect calls),
    `(cd ts && bun test packages/cli/test/dogfood.test.ts)` (6 pass, 0 fail),
    `bun ts/trials/ewfq/run.ts` (7/7 cases, 101/101 outcomes),
    `bun ts/trials/ewfq/orient.ts all --demo --changed-journal --json`
    (66 resolved, 58 role_prefix, 0 unsupported across all five demos +
    changed Journal), `bun ts/trials/ewfq/orient.ts construction --demo`,
    `bun ts/trials/ewfq/orient.ts journal --changed-journal`, `atelier check`,
    and `git diff --check`.

### Responses

- 1-u038.1: fixed in 9163b485f6d7a66455d9829b6523a64270427e0f
- 1-u038.2: fixed in 9163b485f6d7a66455d9829b6523a64270427e0f
- 2-vzlw.2: fixed in 433daf3ceeab84d7f5cb7675cf48fe4ecafb2063
- 2-vzlw.3: fixed in 433daf3ceeab84d7f5cb7675cf48fe4ecafb2063
