---
schema: atelier.review
schema_version: 3
round: 2
commit: 4243da5cb7d9e7f1eac8b5c0612629f1c7420515
reviewers:
- thread:delegated-task:command%3Amcp%3A23b0b39e-f8cb-43d3-b900-3c9ce3a0093f%3Adelegate-task%3Abdedda3c-68d6-4b08-b801-b647dc86820f
model: gpt-6.1-sol
verdict: changes
created_at: 2026-12-14T21:00:05.033990014Z
---

## Summary

I checked the two carried findings and the changes from `4c877a8410aa0754435fda7556a888b582b6d129` to `4243da5cb7d9e7f1eac8b5c0612629f1c7420515`, against the mission's delivery contract and decision. I read the new module lexer, scoped SDK and binding loaders, error/display changes, live item handle, revised tests and documentation. Both carried findings are fixed. The revised module execution introduces the caller-file regression below.

Local verification passed: `bun run typecheck`; all 14 eval tests (249 assertions); 127 related CLI, workflow and public workflow tests (1,227 assertions); the CLI guard text check; `atelier check`; and `git diff --check`. Separate-process probes in disposable projects reproduced both new findings. For the caller-file cases, the same scripts also ran successfully through native Bun imports from their real paths. No implementation files were changed.

I did not run the new standalone executable build test locally. I inspected its revisions and CI inclusion. At the last CI check, PR #448 at `4243da5cb` had passing Linux x64/arm64 executable builds and extension checks; the TypeScript job, controls, evals and macOS builds remained pending. I cannot attest to their final results.

## Finding 1: Important: Project exports overwrite the evaluator's own JavaScript globals
Recommendation: fix now
Was: 1-bzoo.1
Response: fixed in 0b32dff4f0c436aa2afa2281aa4473476a524814
Now: fixed

Module bindings now use lexical imports from a private context module instead of replacing host globals. Statement completion obtains the context outside the scope that declares injected `Symbol` and `globalThis`. The regression test passed with `Date`, `Object`, `Symbol` and `globalThis` exports, including module store writes, local declarations, and a separate CLI process. The host globals remain intact.

## Finding 2: Important: A module's runtime SyntaxError hides its completed writes in text output
Recommendation: fix now
Was: 1-bzoo.2
Response: fixed in 0b32dff4f0c436aa2afa2281aa4473476a524814
Now: fixed

Compilation occurs before module execution, and runtime `SyntaxError` is no longer classified as a compilation failure. The regression test passed for top-level `JSON.parse("{")` and a default-exported function throwing after a successful update, in text and JSON modes. Text reports the persisted write, JSON identifies `runtime_error`, and a fresh CLI process reads the update. Actual entry and imported-file syntax errors still produce `syntax_error`.

## Finding 3: Important: Virtualized caller scripts lose their real file location and module resolution
Recommendation: fix now

`ts/packages/cli/src/eval.ts:750` registers every `--file` ES module as `atelier-eval:entry/<seq>` and imports that virtual identity at line 754. The mapping at line 733 only repairs diagnostic text. It does not preserve the original module's `import.meta` or resolution context. The static rewriting at line 700 only handles SDK names and literal relative specifiers, so normal caller scripts that load neighboring data, choose a helper at runtime, or import their own installed package now fail.

I reproduced all three cases in separate CLI processes, with the requested file, sibling files and package outside this source tree:

- With sibling `data.json` containing `{"value":42}`, `import { readFileSync } from "node:fs"; export default JSON.parse(readFileSync(new URL("./data.json", import.meta.url), "utf8"))` fails with `ENOENT`, trying `/atelier-eval:entry/data.json`. Inspecting the metadata returns `file:///atelier-eval:entry/1` and `/atelier-eval:entry` instead of the script's URL and directory.
- With sibling `helper.ts` exporting `value = 42`, `const path = "./helper.ts"; export default (await import(path)).value` fails with `Cannot find module './helper.ts'`.
- With a valid `review-local-package` in the script directory's `node_modules`, `import { value } from "review-local-package"; export default value` fails with `Cannot find package 'review-local-package'`.

Importing each same script through native Bun from its actual file path succeeds and returns 42 (or the data object). The previous implementation imported the actual file URL, so this is a regression from the scoped-binding fix. Preserve caller files' real metadata and module-resolution context while keeping bindings lexical. Add regression coverage for these cases and an SDK-using helper that reads a sibling asset, since helpers are virtualized at line 720 too. This concerns explicitly chosen caller code; the accepted project's documented restriction on computed imports should remain separate.

## Finding 4: Useful: The module-specifier rewriter changes literal JSX text
Recommendation: defer

`ts/packages/cli/src/eval-loader.ts:274` passes raw TSX/JSX source to `rewriteModuleSpecifiers`. At `ts/packages/cli/src/eval-js.ts:403`, the lexer treats any identifier `from` followed by a string token as an import/export clause, without recognizing JSX text. In an accepted-base `.tsx` helper that imports `Schema` from `effect` and exports `label = () => <tag>from "effect"</tag>` using a classic JSX factory, `atelier eval 'label()'` succeeds but returns `from "atelier-eval:sdk/effect"`. The source literal is `from "effect"`.

Only rewrite actual module specifiers, preserving JSX text, and add a regression for quoted SDK names in JSX content. This is a narrow TSX literal case and does not prevent the core workflow/eval outcome, so it can follow separately.
