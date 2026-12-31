---
schema: atelier.item
schema_version: 3
id: atelier-ekqo
title: Tell the implementer and the reviewer when a change touches a userFacing component
status: approved
mission: atelier-a7yt
labels: []
priority: medium
blocked_by:
- atelier-mob2
- atelier-lskr
implementers:
- thread:delegated-task:command%3Amcp%3Af8d1ccc6-7f0f-4f4b-9e3e-4831a6994b77%3Adelegate-task%3A2c7d4dc0-b572-4d32-94a7-48a4bcea49f9
ready: null
trivial: null
caused_by: null
created_at: 2026-12-31T07:46:59.723Z
---

## Goal

A change that touches a `userFacing` component says so where the two
people who can act on it read: the implementer's `status`, and the
reviewer's brief beside the component's standards. The line names the
component and what the repository says to run before such work lands, a
string the component declares. `atelier docs` lists merged items that
touched a `userFacing` component and whose Report says nothing of a
usability run, as a queue for the gardener to sample. A Report may say
`usability: not applicable`, since builds, tests and refactors touch such a
directory without changing a screen.

It adds no gate, because a flag cannot run a usability check and cannot
tell a real run from a claimed one (`decisions.md`, 7). The queue is the evidence for deciding later whether a line is
enough.

## Ready for review

- [x] Tests show the line in `status` and in the brief for a change that touches a `userFacing` component, and its absence otherwise.
- [x] `atelier docs` lists the items in the queue, by ID, and tests show that an item whose Report describes a run, and one that says `usability: not applicable`, are not listed.
- [x] `merge` and `gate` decide exactly as before: a test merges such an item with no usability section.

## Scope

In: `status`, the review brief, the report.

Out: starting any agent, and reading or judging a usability report.

## Report

An implementer now learns from `status`, from the first commit on, that the
change touches a component people use and what to run before it lands. The
reviewer reads the same line in the brief, and `atelier docs` lists the merged
items whose Report has no word on usability. Nothing holds a merge on it:
`gate`, `merge` and `select` are not edited.

From a scratch repository, `status`, for the implementer of `t-a`:

```text
What t-a touches that people use, from t-a at e235d83b4d94:
  web is user-facing. The Report says what its usability run found, or `usability: not applicable`. Before a change to it lands, run: the usability check, at both screen sizes
```

`brief t-a`, for its reviewer:

```text
- web, in web/: production.
  web is user-facing. The Report says what its usability run found, or `usability: not applicable`. Before a change to it lands, run: the usability check, at both screen sizes
  Guidance: One person uses it.
```

`docs`, where four merged items changed `web`, one Report describes a run and
one says `usability: not applicable`:

```text
No component in this checkout's atelier.ts declares a document.

2 merged items changed a user-facing component and have no word on usability in their Report:
  2026-12-31 51bb1e45e t-pay: Pay with a saved card (web)
  2026-12-31 0ae5b3706 t-cart: Show the cart total (web)
Sample them: only the word `usability` is looked for, so an item listed may have been tried, and one that is not may only say so.
```

### How it is built

`touchedBy` in `ts/packages/cli/src/components.ts` is the selection
`reviewStandards` made, moved into a function of its own. The brief's standards
and `heldUserFacing`, for `status`, both call it, so there is one answer to
which components a change touches. `usabilityQueue` in
`ts/packages/cli/src/docs.ts` takes the merge that landed each item from
`endings` and matches its paths with `Catalog.touched`. `status --json` gains
`userFacing`, and `docs --json` gains `usability`.

### Judgment calls

- **`status` speaks for every item the caller holds,** not only one ready to
  merge, since after approval is too late to run a check. So `status` now runs
  the `atelier.ts` of a held item's local branch, where it differs from the
  base's, from the start; before, only once its next action was to merge.
  `docs/product.md` says so. It still runs no copy only a remote has.
- **A moved component keeps the base's flag.** The lead's ruling lists moved
  components as the branch's, "as `docs/product.md` says for standards", and
  that document says the base's copy holds for a name the base has, moved or
  not. The document's rule is what is built. By the other reading, a branch
  could silence its line by moving the directory.
- **A flag the branch adds to a component the base has gives no line yet,** by
  the same rule. The queue lists that item, since it reads today's
  declaration.
- **A change that reaches a component only through its `watch` gets the line,**
  and counts for the queue: a watched stylesheet can change a screen, and a
  needless line costs three words in a Report. A `!` glob excludes a path.
- **Items merged before a component was marked are listed,** though nobody
  told their authors. Items merged before its directory moved are not, unless
  they changed a path it still has or watches. Both follow from judging by the
  checkout's declaration.
- **An item another Atelier branch's merge carried counts,** by that whole
  merge's paths, so it may be listed for a change that was not its own. One
  closed without a merge does not count. On a branch, neither do items that
  came in with a merge of the base.
- **The procedure `garden` gained one sentence** on the queue, since it sent a
  gardener to `atelier docs` only where documents are declared. No comparison
  of runs has tested that sentence.

### Checked

- Run whole and passing: `components`, `docs`, `documents`, `guidance`,
  `dogfood`, `cli` and `public-files` in `ts/packages/cli/test/`, `moments` in
  `ts/packages/workflow/test/`, and the typecheck. The no-records test of
  atelier-4xxn is among them, unchanged.
- A test approves and merges an item that touches a `userFacing` component and
  says nothing of usability. Its forecast, gate and checks are as before.
- Counting items a merge of the base brought into a branch makes the test for
  it fail, tried by removing the guard.
- With `atelier-ts` marked for a moment in this repository, uncommitted, the
  queue held 113 items and `docs` took 1.9 s, against 1.1 s. `status` took
  1.37 s at the median of five runs before and after.

### After the approval

A second, advisory reader tried to miss, forge or silence the line at
4df13bea6 and reproduced four things. The lead changed no code for them and
made two sentences of `docs/product.md` true, on this branch, without taking
the item over:

- A `run` with a line break in it is shown on one line, which changes what a
  command written over two lines means. `docs/product.md` now says `run` is a
  sentence or one command.
- `status` gives no notice for a held branch that only the remote has when the
  base declares no `userFacing` component, so a first one such a branch adds
  is not seen until it is fetched; the brief shows it. `docs/product.md` said
  the notice was always given and now says when.
- The queue reads a Report as every command reads a record's sections, so
  `## Report ##` or an indented heading is not one. Records are written with
  `## Report`, and the lead left it.
- A path that holds the byte the log is split on is lost to the queue and to
  the count of changes. The lead left it.

The same reader found that a policy file that throws gives a notice, that one
that hangs costs its holder ten seconds and another thread nothing, and that
24 runs of `gate`, `merge`, `check` and the hook answered as `master` does.

### Not checked

- `guide.test.ts` and the other suites, which CI runs.
- Whether an agent runs the usability check because of the line.
- A clone that lacks part of its history: the sentence that says older items
  may be missing has no test.
