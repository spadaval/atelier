---
schema: atelier.review
schema_version: 3
round: 1
commit: 4c877a8410aa0754435fda7556a888b582b6d129
reviewers:
- thread:delegated-task:command%3Amcp%3A5ec5341a-645c-4144-8a74-ae6e27d498db%3Adelegate-task%3A8e71f40d-8edf-4f2c-8443-6a197b21b87c
model: gpt-6.1-sol
verdict: changes
created_at: 2026-12-14T20:35:40.124263398Z
---

## Summary

Complexity: high. This adds an accepted-base module loader, several evaluation modes, binding injection, write observation and result serialization across 1,513 source lines.
Value: high. The mission needs the supported eval command to make its public workflow API usable by agents and project helpers.
Risk of merging: medium. This opt-in command executes trusted code and persists edits; the failures below are observable, but can mislead callers about what ran or persisted.

I read the mission's delivery contract and decision, the complete implementation and tests, the public store interface, and the documentation changes. The scope serves the mission's outcome without requiring an operations layer.

Local verification passed: `bun run typecheck`; all 7 eval tests (154 assertions); 127 related CLI, workflow and public workflow tests (1,227 assertions); the CLI guard text check; `atelier check`; and `git diff --check`. Disposable-project probes reproduced the findings below. Separate CLI processes reproduced the global replacement, runtime SyntaxError and result-display failures, and confirmed that prior writes remained readable in another process. No implementation files were changed.

I inspected the standalone test and its inclusion in CI. I did not run the new standalone build test locally. At the last check, PR #448 had passing Linux executable builds and extension checks; its full TypeScript job, controls, evals and macOS builds were still pending. I cannot yet attest to their final result.

## Finding 1: Important: Project exports overwrite the evaluator's own JavaScript globals
Recommendation: fix now

`ts/packages/cli/src/eval.ts:491-501` installs all eligible project exports on the process's actual `globalThis` before importing a module script. This changes the globals used by the public core and Effect as well as the caller's script. A project with `export const Date = Schema.String` works for an inline store write, but a module containing `export default ({ store }) => store.update("task-1", { title: "changed" })` fails inside the core's timestamp function with `new Date().toISOString is not a function`. An export named `Object` breaks binding installation itself, before the cleanup `try` begins. An export named `globalThis` caused a spawned CLI process to hang after an Effect failure; I terminated that probe.

The statement path also captures its own bootstrap names at `eval.ts:426`: a project exporting `Symbol` or `globalThis` makes even `const x = 2; x + 1` fail with a temporal-dead-zone ReferenceError. The exported value need not be used by the script.

These are valid ordinary project exports under the documented binding contract. Keep eval bindings local to caller code, preserve the host globals used by the CLI and core, and make the statement bootstrap independent of injected names. Add regression coverage for module store writes with a `Date` schema export and statement completion with `Symbol` and `globalThis` exports.

## Finding 2: Important: A module's runtime SyntaxError hides its completed writes in text output
Recommendation: fix now

`ts/packages/cli/src/eval.ts:515-517` converts every `SyntaxError` thrown during module import or invocation into `EvalSyntaxError`. Runtime code also legitimately throws this class, including `JSON.parse`. In a disposable project, a valid module containing `import "node:fs"; store.update("task-1", { title: "changed before JSON parse" }); JSON.parse("{")` exited 1 with only `eval syntax error` and the parse message. A separate CLI process confirmed the edit had persisted. The JSON envelope also mislabeled the failure as `syntax_error`, although it retained the write list.

The text branch at `eval.ts:983` omits `completedWrites`, so this ordinary runtime failure contradicts the documented report of edits that survive a later exception. Distinguish module compilation failures from exceptions thrown by executing valid code. Preserve the runtime error and report persisted writes in both output modes, including when a default-exported function throws. Add a separate-process regression for the JSON.parse case.

## Finding 3: Useful: Exceptions while displaying results escape the eval diagnostic boundary
Recommendation: defer

Result conversion at `ts/packages/cli/src/eval.ts:958` runs after the protected evaluation has completed, and it runs even for text output. `Object.entries` in `toJsonValue` invokes enumerable getters. After a successful update, returning `({ get title() { throw new Error("result getter") } })` makes the real CLI emit an unhandled Bun stack trace on stderr and no JSON envelope or completed-write report. A fresh process still reads the update.

Keep failures encountered while displaying user results within the eval diagnostic boundary, and avoid converting to JSON when producing text. Regression coverage should preserve the persisted-write report when a getter or proxy raises during result display.

## Finding 4: Useful: The advertised TSX imports are scanned with the TypeScript parser
Recommendation: defer

`ts/packages/cli/src/eval-loader.ts:139-145` uses a `loader: "ts"` transpiler for `.tsx` files. Importing a valid JSX-bearing helper from `atelier.ts` fails with `syntax error while scanning helper.tsx`, even though Bun loads that helper directly. The README explicitly lists `.tsx` among supported relative imports.

Either scan TSX with its matching parser and verify standalone resolution, or narrow the documented supported source subset. This does not block ordinary TypeScript helpers.

## Finding 5: Useful: JSON display drops an own __proto__ result property
Recommendation: defer

`ts/packages/cli/src/eval.ts:562-565` copies arbitrary result keys into `{}` using assignment. An own `__proto__` key changes that temporary object's prototype instead of creating an own property. For example, `atelier eval '({ ["__proto__"]: { foo: 123 }, title: "retained" })' --json` returns only `title` in `result`, silently discarding JSON-safe data.

Use a property-safe dictionary or own-property definitions when converting arbitrary result objects, and check that JSON.parse-created objects with this key retain it.

## Finding 6: Useful: Document that accepted local imports must be statically discoverable
Recommendation: defer

`ts/packages/cli/src/eval-loader.ts:232-236` materializes only import specifiers returned by `Bun.Transpiler.scan`. An accepted helper containing `const path = "./lazy.ts"; return (await import(path)).value` cannot load an accepted `lazy.ts`, because that file is never copied. I reproduced `Cannot find module './lazy.ts' imported from atelier.ts` with both files committed on the accepted base.

The README currently promises all transitive relative local imports without identifying this static-discovery limit. Document the restriction and give a useful refusal where practical, or resolve these imports from the accepted snapshot on demand. Do not fall back to working-tree modules.
