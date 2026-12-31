---
schema: atelier.item
schema_version: 3
id: atelier-sabl
title: Move the guidance policy and the review, plan and validate handlers into atelier.ts
status: approved
mission: atelier-a7yt
labels: []
priority: medium
blocked_by:
- atelier-uckh
implementers:
- thread:delegated-task:command%3Amcp%3A9138079b-2207-4bfd-9393-3b567d7820a8%3Adelegate-task%3A590b93f7-1298-4ba0-bb4f-d6e6c98a65ed
ready: null
trivial: null
caused_by: null
created_at: 2026-12-31T07:46:53.742Z
---

## Goal

Which bundled guidance a repository uses, which bundled documents its own
replace, and its `review`, `plan` and `validate` handlers are fields of
`atelier.ts`. `.atelier/workflow.toml` and the one-module extension loader
go. The Markdown under `.atelier/guidance/` stays where it is: it is
content, not policy.

What this owes the Outcome: one loader and one trust decision for
everything a repository can make the tool run, and one fewer file. No
tracked repository on the first host has a `workflow.toml`, so nothing is
converted; the tests are what must carry over, the fail-closed ones first:
a validator that cannot run never passes.

## Ready for review

- [x] `guide`, the review and plan briefs and `validate` take the policy from the base's `atelier.ts`, and the existing policy and engine tests pass against it, the refusals for an unanchored base, an untrusted clone and a broken handler included.
- [x] A handler may import a file of the repository, which the one-module loader could not; a test shows it.
- [x] `atelier eval` takes a repository's record kinds from the same default export, and the example projects under `ts/examples/` are rewritten to that shape and still pass `bun examples/run.ts`. `atelier-server`'s `programs.ts` still reads committed records without running anything.
- [x] No source file reads `.atelier/workflow.toml`, and `engine.ts` no longer writes a module to a temporary directory of its own.
- [x] `docs/product.md` and `ts/README.md` say where the policy lives.

## Scope

In: `ts/packages/workflow/src/policy.ts` and `engine.ts`, their callers and
tests, where `eval` finds the kinds, the examples' entry files, the two
documents.

Out: the text of any bundled role, procedure or standard.

## Report

A repository now says which bundled guidance it uses, which bundled documents
its own replace, and how it reviews, plans and validates, in `atelier.ts`.
`.atelier/workflow.toml`, the one-module extension loader and
`@atelier/workflow/api` are gone, and nothing reads the old forms. Both
commands cost less than 6 ms more. Two things to know first:

- **One wrong shape now stops more.** An unknown workflow name, or a handler
  that is not a function, makes `atelier.ts` refuse to load, so every command
  that reads the project refuses, `status` included. With two files, only the
  guidance commands did. A wrong address in `guidance.replace` still stops
  only the guides.
- **`atelier eval` no longer reads `export const workflows`.** A repository
  whose `atelier.ts` has only that must change. See "For atelier-mob2".

### Where a handler runs

`runHandler` in `ts/packages/core/src/project.ts` runs one handler in a child
process, the same evaluator that `loadProject` starts (`cli/src/entry.ts` in
the build, `workflows/src/evaluate.ts` from source). It reads the modules
again at the project's commit, after `mayRunHandlers` in `trust.ts` has
checked that the commit is the base's tip and that the clone is trusted. The
task goes in as JSON and the answer comes back as JSON. The child has the 10
second limit, starts in a private directory, and its output is discarded.

- `brief` calls `review` or `plan`; `validate` and `merge` call `validate`.
  The bundled briefs run in the command's own process. The server calls no
  handler. `eval` alone still imports the file into its own process.
- A branch's file gives data only, through `declaredIn`. Where its files
  differ from the base's, that data has the names of its handlers and no
  commit, so it cannot be passed to `runHandler`. Where they are the same,
  `declaredIn` returns the base's own project, commit included, whose handlers
  are the base's.
  `declaredIn` and `mayRunChange` remain the only two functions to change if
  the owner declines running branch files.
- The proof is in `workflow/test/workflow.test.ts`: for each kind of edit,
  "a branch that edits …" › "is still briefed, planned, guided and validated
  by the base's, and no function of its own is called" covers `review`,
  `plan`, `validate`, the guidance settings and an imported file. "handlers
  that exist only on an unmerged branch are never called" covers a base with
  none, and "the library's validate refuses a project read at a branch's
  commit instead of the base's" covers a caller that tries.

### Cost

Ten runs each, alternating, after one discarded, in a scratch clone with 451
refs. "Before" was built from `044a2d5f7`. Median (fastest to slowest), in
milliseconds:

| Command | Before | After | Added |
| --- | --- | --- | --- |
| `atelier status` | 1210 (1189 to 1236) | 1215 (1189 to 1239) | 5, under 150 |
| `atelier check --hook pre-commit` | 466 (457 to 493) | 469 (454 to 473) | 3, under 150 |

A project with a handler pays for a second child: `brief` took 349 ms with a
`review` handler and 257 ms without.

### Tests, by checklist line

1. `workflow/test/workflow.test.ts` and `moments.test.ts`, and
   `cli/test/guide.test.ts`. Unanchored base: "with nothing naming the base,
   no command reads the project". Untrusted clone: "every command that reads
   the project refuses in one line, and guide prints the bundled guidance
   alone". Broken handlers: "a validator %s is refused, never passed", which
   includes one that hangs and one that exits; "a brief whose handler %s is
   refused…"; and "a validator the file had when it was first read and has
   not when it is to run is refused".
2. The same file, "it imports files of the repository, however deep, and has
   its own copy of the task and none of the checkout".
3. `cli/test/eval.test.ts`, `eval-program.test.ts` and
   `eval-standalone.test.ts`; `examples/examples.test.ts`; `bun
   examples/run.ts`, all nine sections. `server/test/programs.test.ts`,
   "reading programs runs none of the repository's atelier.ts, trusted or
   not".
4. `git grep 'workflow\.toml' 'ts/packages/*/src'` finds nothing, and
   `engine.ts` writes no file.
5. `docs/product.md`, "Configuration", and `ts/README.md`, "Guidance and
   handlers".

Run locally and passing: the typecheck, the files above, and core `project`,
delivery `components`, `repository-checks` and `merge`, and cli `project`,
`forms`, `guidance`, `dogfood` and `public-files`. The rehearsal, the guard
controls, the evals and the full suite were not run here; CI runs them.

### Fixed after round 1

- **A handler process that failed could pass validation, and so merge an
  item** (found by the second reader, not in the recorded review). Fixed in
  `631cf943e`. The parent read whatever answer the child had left, without asking
  how the child ended or what shape the answer had. An answer now counts only
  when the child exited 0, and only as an object the task or the load can
  use, or an error. Anything else is a refusal that says the process failed,
  or that it ran past the limit. `engine.ts` reads "no validator" only from a
  project that declares none.
  - `workflow.test.ts`, "a validator %s is refused, never passed", has the
    three cases: it answers and then fails as it exits, it answers and then
    hangs as it exits, and it leaves an empty answer of its own. "a brief
    whose handler %s is refused" has the first and the third, and the compiled
    executable's test has the first.
  - `delivery/test/merge.test.ts`, "the base's validator judges the
    approval", has the first through `merge`.
  - `core/test/project.test.ts` has the first and the third for a project's
    load. `atelier-server` loads through the same function; a compiled one,
    run by hand as the child on a file that fails as it exits, exits 1, which
    that function refuses.
  - Two guard controls are new, one for the exit and one for the shape.
  - What this does not stop: a base handler that writes a whole, valid answer
    itself and exits 0. It has the same say as one that returns that answer.
- **Deferred finding 1**, the README on replacements in an unanchored clone:
  corrected in `631cf943e`, with the same stale sentence in `docs/design.md`.
- **What a change declares and its commit**: corrected above, in the comment
  on `runHandler` and in `docs/design.md`, in `631cf943e`.

### Old cases dropped, and why

- TOML that does not parse, an extension outside `.atelier/`, one that climbs
  out, and one whose file is missing: no setting names a file any more. A
  handler that is not a function and a missing import take their place.
- "An import of another file is refused": it is now allowed, line 2 above.
- "`status` works with a broken policy": it no longer does, as said above.
- The `untrusted` and `stale` extension states in `guide`: a project cannot
  be read without trust. `validate` keeps both refusals.
- A handler that is not a function, a promise as the export, an unknown
  handler and a syntax error moved from `validate`'s refusals to the load's.
- The guard control "a wrong `replace` does not stop the merge that puts it
  right": `merge` no longer reads the guidance settings, so the control could
  not fail. I checked that by breaking the code by hand. Its test stays.
  Three controls are new: handlers come from the base's tip alone, a handler
  that is not a function is refused, and an unanswered validator never passes.

### What the plan did not settle

Each is small to undo.

- The fields are `guidance: { workflow, replace }` and `handlers: { review,
  plan, validate }`. Their types come from `atelier`.
- `guide --json` and its siblings give `handlers`, a list of names, where they
  gave `extension`.
- `merge` past a missing review is refused only where the project has a
  `validate` handler. Before, any extension refused it.
- `eval` refuses a default export the other commands would refuse, a base or
  forge that disagrees with Git included.
- The plan has the loader give functions to the handlers' callers. Functions
  cannot leave the child process, so the child calls them.

### Deleted

`workflow/src/api.ts`, `parsePolicy`, `loadExtension`, `extensionState`,
`sources`, `baseProblem`, `POLICY_FILE`, `eval`'s reader of named `workflows`,
and the README's warning about older builds and `replace`.

### For atelier-mob2

- A repository whose `atelier.ts` only has `export const workflows` must
  change to `export default defineProject({ slug, base, workflows })` in the
  cutover's commit, or `eval` refuses it. One tracked repository has this.
- No tracked repository has a `workflow.toml`, so none is converted.
- The bundled `procedure/implementation` still names `atelier-component.toml`.
  Bundled text was out of scope here.
