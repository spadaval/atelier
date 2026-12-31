---
schema: atelier.item
schema_version: 3
id: atelier-sff0
title: Declare components in atelier.ts, and delete the descriptor files and their scan
status: approved
mission: atelier-a7yt
labels: []
priority: medium
blocked_by:
- atelier-uckh
implementers:
- thread:delegated-task:command%3Amcp%3Ad3fc0225-a998-43e0-b099-19ef6c3479da%3Adelegate-task%3A196a7ce2-2a47-4b07-8fac-2f2877a7f161
ready: null
trivial: null
caused_by: null
created_at: 2026-12-31T07:46:52.234Z
---

## Goal

Components are values in `atelier.ts`, written there or imported from a file
beside their code, and the tool stops scanning the tree for
`atelier-component.toml`. A component keeps everything a descriptor holds
today and gains two fields that later items read: `userFacing`, and its
documents named by kind. Declaring one component turns components on, so the
`components = true` key goes and `atelier-oz72` is dropped with it.

What this owes the Outcome: the rules of `docs/product.md`, "Which checks a
merge runs" and "What a reviewer is told", hold exactly as written, with
"the base's descriptor" now meaning the component of that name in the
base's `atelier.ts`. This is a move, not a redesign.

## Ready for review

- [x] `affected`, `status`' forecast, `merge`'s selection, the review brief's Component standards and `patterns` read components from `atelier.ts`, and the cases of the existing component tests pass against it. The Report lists any case dropped, with the reason.
- [x] A branch that edits a kept component's checks, in `atelier.ts` or in a file it imports, still runs the base's, and runs every check, as an edit to `config.toml` does today. One that moves a component keeps its name's review guidance from the base, runs its checks from the new directory and prints no "not run" line; one that renames or deletes it behaves as the product specification says. Tests show each, with fixtures that have checks, since this repository's two components have none.
- [x] A branch whose `atelier.ts` and imported files are the base's byte for byte is never run: a test shows `status`, `affected`, `review` and the hook on such a branch load only the base's module. A branch that changes one has it evaluated in a child process with a time limit, its data taken and no function of it called; one that throws or outlives the limit gives a refusal naming the branch. `docs/product.md` says that trusting a clone trusts its branches' policy files, and nothing claims they are confined.
- [x] The fixtures of `evals/agent-factory/scenarios/component-standards/` declare their component in `atelier.ts`.
- [x] `atelier.ts` and every file it imports count as code wherever they sit, so a backlog branch cannot change one. A test shows it.
- [x] `ts/packages/core/src/patterns.ts` reads components from the same function as everything else.
- [x] `userFacing` and typed documents are accepted and validated as far as descriptors' `review.docs` are today: each named file exists inside the repository. Nothing else reads them yet.
- [x] This repository's two components are declared in its `atelier.ts`, and the test that compares them with the descriptor files names itself as one the cutover deletes.
- [x] No source file under `ts/packages/*/src` reads `atelier-component.toml` or the `components` key, and the descriptor cache is gone or keyed to what the project was built from.
- [x] `docs/product.md`, "Components", and `docs/design.md`, "Components", describe what exists, the second without the Rust names it still carries.

## Scope

In: `ts/packages/delivery/src/components.ts` and its callers, the two
documents' Components sections, this repository's `atelier.ts`.

Out: reading documents' contents (atelier-lskr, atelier-4xxn), the
`userFacing` line (atelier-ekqo), deleting the descriptor files from this
repository's tree (atelier-mob2), and `scripts/ci-jobs.sh` (`atelier-qnjx`).

## Report

Components are declared in `atelier.ts`, there or in a file it imports, and
the tool no longer scans for `atelier-component.toml`. The cost the owner
agreed to is real: `status`, `affected`, `review`, `check`, the pre-commit
hook and `merge` run a branch's own `atelier.ts`, unconfined, wherever it
differs from the base's.

### The one function

`declaredIn` (`ts/packages/core/src/declared.ts`) answers what a branch, a
merged tree, the index or the checkout declares. It returns the base's own
answer where the files are the same bytes, and otherwise asks `mayRunChange`
in `trust.ts` and evaluates them in the child process. Those two files alone
know the data is got by running, so reversing the decision changes them and
no caller. Its one caller is `catalogIn`
(`ts/packages/delivery/src/components.ts`), which validates the answer.
`catalogIn` is called by:

- `select`, for `merge` and, through `forecast`, `status` and `affected`;
- `checkProject` (`ts/packages/cli/src/components.ts`), for `check`,
  `check --staged`, `check --at` and the pre-commit hook;
- `reviewStandards` (same file), for the commit under review and, where the
  branch edits the policy, for the commit it forked from.

`loadProject` is called only for the base's tip and for a revision the user
named (`--at`, `affected <base>`).

### Each line and its tests

Tests are under `ts/packages/`.

1. Readers and ported cases: `delivery/test/components.test.ts`,
   `scoped-checks.test.ts` and `places.test.ts` (was `worktree.test.ts`),
   `cli/test/components.test.ts`, and `core/test/patterns.test.ts`,
   "components are those the base tip declares".
2. Edits, moves, renames and deletions, in `scoped-checks.test.ts`: "a branch
   cannot loosen an existing component's checks...", "a change to atelier.ts,
   or to a file it imports, runs every check...", "a component moved keeping
   its name...", "a component renamed in place...". The brief's side is in
   `cli/test/components.test.ts`, "a moved component keeps the base's
   standards...".
3. Never run where equal: `cli/test/project.test.ts`, "status, affected,
   review and the hook on a branch whose files are the base's load only the
   base's", and `core/test/project.test.ts`, "a change whose files are the
   base's gets the base's own answer...". Removing the comparison, or the
   trust check, makes the second fail, and both are now guards in
   `cli/test/controls.ts`. Throwing, hanging and missing files:
   `scoped-checks.test.ts`, "a branch whose atelier.ts throws, never returns,
   or is gone does not merge, and no reason passes it", and
   `cli/test/project.test.ts`, "a branch that edits the imported file has its
   own run too, and one that throws is refused by name".
4. `evals/agent-factory/scenarios/component-standards/setup.sh` declares its
   three components. Its `test_grade.py` was not run here; CI's `evals` job
   runs it.
5. Code: `delivery/test/merge.test.ts`, "a backlog branch may file, close and
   drop, never bring code...", which now tries `atelier.ts`, an imported
   module and an imported data file; and `scoped-checks.test.ts`, "atelier.ts
   and what it imports are code...".
6. `patterns` reads the project every command loads: the test in line 1.
7. `userFacing` and typed documents: `delivery/test/components.test.ts`, "a
   full component keeps every field...", "each field is validated..." and "a
   document that is a directory is no document".
8. `cli/test/dogfood.test.ts`, "each component says what its
   atelier-component.toml says", which says the cutover deletes it.
9. A search of `ts/packages/*/src` for `atelier-component` finds nothing. The
   key is refused as the wrong type (`core/test/project.test.ts`), and there
   is no cache on disk.
10. Both Components sections are rewritten, with Configuration in
    `docs/product.md` saying what trust covers. `ts/README.md`,
    `docs/rust-differences.md`, `AGENTS.md`, `README.md`, `CHANGELOG.md` and
    three guidance procedures follow.

### Cost

Medians of ten alternating runs after one discarded, in scratch clones of
this repository. "Before" is built from 9512cc249.

| Command | Before | After |
| --- | --- | --- |
| `atelier status` | 602 ms | 582 ms |
| `atelier check --hook pre-commit` | 467 ms | 460 ms |

`status` with one approved item to forecast takes 612 ms where the branch's
`atelier.ts` is the base's and 697 ms where it differs, so running the
branch's file costs about 85 ms. The approved record in that clone was made
by hand.

### Cases dropped or changed

- TOML spelling, `schema_version` and its token reader, a descriptor that is
  not UTF-8 text, and descriptors at non-UTF-8 or backslash paths: no such
  file is read or scanned for.
- "Every check of a component when its descriptor changed": any edit to the
  policy now runs every check.
- Components switched off, on the base or by a branch: there is no switch.
  Removing the declarations is a deletion, and is reported as one.
- One unmerged descriptor named by its path: any unmerged path in the index
  now makes `check --staged` a problem, since no tree can be written from it.
- A `GIT_INDEX_FILE` that names no usable index is a Git error, where it read
  as an empty index.
- "The branch's own file never ran" in `merge.test.ts` now says that it ran
  and judged nothing.

### Choices, each easy to undo

- A component's `dir` must exist in the tree, so `git mv` without the edit to
  `dir` is refused.
- `merge` also refuses root checks or identities a branch leaves that would
  stop every later merge. `ATELIER_SKIP` passes no invalid `atelier.ts`, in
  the hook or in `merge`; `docs/product.md` said it did.
- `userFacing` is `{ run }`; a bare `true` is refused.
- Typed `docs` are not listed in the brief or in its policy-edit line;
  `review.docs` still are.
- `check --staged` and `check` now need a trusted clone and a project.
- Where this clone does not hold the commit under review, the brief says the
  components cannot be told and goes on.
- JSON names changed: `check`'s `descriptors` is `project`, a forecast's
  `policy` is `scoped`, and a gone component's `descriptor` is `dir`.

### For later items

- `atelier-mob2`: `atelier trust` fails while the base has no `atelier.ts`, so
  in an untrusted clone the hook lets the first commit of one through without
  running it, and prints that. Run `atelier trust` and `atelier check` after
  the merge. Delete the comparison test, the two descriptor files, and
  `**/atelier-component.toml` and `.atelier/config.toml` from `watch`.
- `atelier-sabl`: read what a branch declares through `declaredIn`. A second
  route would run a branch's file where nobody looks for it.
- `status` and `affected` do not forecast the `renames base` refusal below;
  only `merge` gives it.
- A component the base deleted after the branch forked is still shown in the
  brief as one the branch adds, because the branch's file still declares it. I
  read this in `reviewStandards` and did not reproduce or change it.

### After review round 1

Commit 87795d264 fixes finding 1, and 27a84bca8 fixes the rest.

- **Finding 1.** Two tests in `core/test/project.test.ts` wrote the same
  `atelier.ts`, and a process remembers what a file gave by its text. The one
  mechanism is now `ownText` in `ts/packages/core/test/fixture.ts`: it ends a
  repository's `atelier.ts` with that repository's temporary directory name.
  `Fixture`, `commitOn` and the hand-built repositories of the delivery and
  eval tests write through it, so core, cli, delivery, server and workflow
  tests get it without choosing any text. Tests that start `atelier` as its
  own process need none. `AGENTS.md` says so, and says to run files whole.
- **Renaming the base.** `merge` refuses a branch whose `atelier.ts` names
  another base branch or forge remote than Git does. It is a rule,
  `renames base`, that an `ATELIER_SKIP` reason passes, and the refusal names
  both values and the Git command each clone then needs. The hook does not
  check it. Test: `scoped-checks.test.ts`, "a branch whose atelier.ts names
  another base or forge remote than Git merges only with a reason...".
- **A component the base moved.** The brief now collects the touched names
  through both trees and shows the base's declaration of each. Test:
  `cli/test/components.test.ts`, "a component the base moved from under the
  branch still gives its standards...".
- **1-y1no.2.** The brief says when the base's root checks are not valid: "a
  base whose own root check is not valid is said in the brief".
- **1-y1no.3.** `check` and `check --staged` say `atelier.ts` is missing and
  fail. The hook refuses it too, except on a branch that forked before the
  base had one, which must be able to commit the merge that brings it. Tests:
  "a branch that took atelier.ts away in an earlier commit fails..." and "a
  branch older than the project's atelier.ts is told it has none...".
- **1-y1no.4.** `merging` no longer looks for shared names and returns a
  `Catalog`. No test: the check could not fire.

### Validation

The typecheck is clean and the test files covering the change pass locally,
each run whole and one process at a time. The full suites, the guard controls and the evals
are left to CI. While checking guard texts I started the server's controls by
mistake, which edit source as they run. I stopped them and restored the one
file they had changed, `ts/packages/server/src/server.ts`; this change
touches only `test/desk.test.ts` in that package.

### Responses

- 1-y1no.1: fixed in 87795d26407aff82b3ba3bc4006cdc7b507b1342
