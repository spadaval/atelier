---
schema: atelier.item
schema_version: 3
id: atelier-lskr
title: Report each declared document's drift, dead paths and dead cross-repository links with atelier docs
status: in_review
mission: atelier-a7yt
labels: []
priority: medium
blocked_by:
- atelier-mob2
implementers:
- thread:delegated-task:command%3Amcp%3A7bcf67fd-b536-4f07-a7f2-59ec93b744c8%3Adelegate-task%3Aa636af30-d81b-4a8b-bc63-b905c02a95ca
ready: null
trivial: null
caused_by: null
created_at: 2026-12-31T07:46:56.730Z
---

## Goal

`atelier docs` prints a report that stops nothing: for each document a
component declares, the commits that touched the component's paths since
the document last changed, or since the `verified_at` date in its front
matter when that is later; repository paths written in a declared document
that do not exist; and `atelier://` links whose target is gone, read from
checkouts the reader has granted. The gardener's procedure names the
command.

It comes before the check (atelier-4xxn) on purpose. What a contract should
ask is a matter of taste, and a report over real repositories is something
the owner can look at. The lead sends him this item's first report for this
repository and one other, and carries on.

What this owes the Outcome: the **report** criterion. It is aimed at the
document defects this repository's history does show, which are about
meaning: about 20 findings on retired behaviour still described or a
procedure that no longer works (`decisions.md`, 5 and 6). A count of
commits behind cannot say a document is wrong; it says where to read
first. `verified_at` is optional, so an ordinary change never has to touch
a document's front matter.

## Ready for review

- [x] The tests of the **report** criterion pass: a component that changes after its document is listed with the count and the newest three commits, and a later `verified_at` clears it.
- [x] With `--links --sources <file>`, a link to another repository is resolved through `resolveProjectLink` from a checkout the reader has granted, and a key the reader has not bound is listed as not checked, never as broken. Nothing is fetched.
- [x] A path in a code fence, a package-relative shorthand and a path under a heading the document marks as history are not listed as dead, or the Report says how many such false alarms the first run on this repository gave and what was done.
- [x] The command exits zero whatever it finds, and no hook, `check` or `merge` calls it.
- [x] `atelier guide procedure/garden` names the command, changed under the authoring rules of `docs/product/agent-factory.md`.
- [x] The Report holds the first real report for this repository.

## Scope

In: the command, its tests, the garden procedure's one mention,
`docs/product.md`.

Out: failing anything (atelier-4xxn); the `userFacing` count (atelier-ekqo).

## Report

`atelier docs` says which declared document to read first, and stops
nothing. The command is `ts/packages/cli/src/docs.ts`; what a Markdown
document names is read by `ts/packages/core/src/document.ts`, apart from the
report so that atelier-4xxn can use it. `docs/product.md`, "Documents that
may have drifted", is its contract.

### The first report

Run from this branch's source at 82057f47f on a checkout of `master` at
a2347c048:

```text
3 documents are declared in this checkout's atelier.ts. First come those whose component has changed most since the document did.
A count says what to read first, and a missing path may be named on purpose: neither says that a document is wrong.

docs/product/agent-factory.md
  Declared by agent-factory-evals (review.docs).
  Last changed 2026-12-27, in bfa7ec098.
  3 changes to evals/agent-factory/ since:
    2026-12-31 203c079f7 Merge atelier-mob2: Move every tracked repository on the first host to atelier.ts in one pass, and delete the TOML files
    2026-12-31 dc469d7c6 Merge atelier-sff0: Declare components in atelier.ts, and delete the descriptor files and their scan
    2026-12-31 f3867e828 Merge atelier-uckh: Read slug, base, forge and root merge checks from atelier.ts at the base's tip, in every command
  7 more changes touched only paths agent-factory-evals watches.

evals/agent-factory/README.md
  Declared by agent-factory-evals (review.docs).
  Last changed 2026-12-31, in dc469d7c6.
  1 change to evals/agent-factory/ since:
    2026-12-31 203c079f7 Merge atelier-mob2: Move every tracked repository on the first host to atelier.ts in one pass, and delete the TOML files
  3 more changes touched only paths agent-factory-evals watches.
  Names 4 paths that are not in the repository:
    lines 395, 406: crates/ (deleted 2026-12-12, in a9e60b07c)
    line 414: .atelier/workflow.yaml (deleted 2026-11-11, in 7f499285e)
    line 415: .atelier-state/ (deleted 2026-06-11, in dbdf7d87a)
    line 515: skills/agent-factory (deleted 2026-12-27, in 3cb57566b)

ts/README.md
  Declared by atelier-ts (review.docs).
  Last changed 2026-12-31, in 203c079f7.
  Nothing in ts/ has changed since.
```

On this branch the same command puts `ts/README.md` at the branch's own
commit, since the branch edits it.

What a reader can take from it: `docs/product/agent-factory.md` is the one to
read first. The four missing paths are named on purpose, so none is a
defect. `ts/README.md` shows the report's weak side: nearly every item edits
some line of that 2,100-line file, so its count returns to zero whether or
not the rest still holds.

### False alarms in the first run

The first run listed 19 mentions of missing paths: 14 in `ts/README.md`, all
false alarms, and 5 in `evals/agent-factory/README.md`.

- 8 were file names in a table of the code clients used to hold, such as
  `home/model.ts` and `lib/mission.ts`. The first version matched a shorthand
  to the end of any deleted path, and half of these are files of another
  repository. That matching is gone: a path is listed only as written from the
  root, the document's directory or the component's.
- 6 were `.atelier/work/`, which `atelier eval` makes when it is used. A path
  under `.atelier/` that the history never held is not listed.
- 5 remain, as the 4 paths above. Each really was deleted, and the prose
  around it says so or implies it. No rule tells that from a stale mention, so
  the report's second line says that a path may be named on purpose. Mentions
  of one path share a line.

A path in a code fence, a shorthand of a path that exists, a path under a
heading that marks history and one Git ignores were left out from the start,
and `ts/packages/cli/test/docs.test.ts` has each. As a trial I declared eight
more documents in an uncommitted `atelier.ts`: `docs/design.md` listed 12
missing paths, eight of them in or under
`crates/`, and none of them exists in the tree.

### How changes are counted

It walks `HEAD`'s first-parent history and compares each commit with its
first parent. A merge is one change, named by its item, whatever number of
commits its branch had. Two cases a reader might not expect:

- On a branch, taking the base in is one change. If that merge also brought
  an edit of the document, the count starts there, so items that landed on the
  base after that edit are not counted. Run on the base, the report counts
  them.
- An item that edits the document and the component counts as zero, even
  where its edit has nothing to do with its code.

### Choices

- **What only touches a component's `watch` is counted apart.** The evals
  watch `ts/**`, so one count would have put them behind after every change
  to the tool.
- **A change to any document the component declares does not count,** not only
  the document at hand, so stamping one does not put the other behind.
- **A date counts from the start of its day, in UTC.** What landed on that day
  is still listed, since a date cannot say which came first.
- **`docs` reads the checkout and refuses `--at`.** An `atelier.ts` that is
  not valid, a declared document that is missing included, exits 1 with the
  problems `atelier check` names.
- **A link is broken only where the checkout was read** and the document or
  heading is missing or ambiguous, or where the address is malformed. Every
  other failure is listed as not checked, with its reason.

- **Only the `default` workflow's garden procedure names the command,** as the
  Scope asks for one mention. The `latest` workflow has its own, which does not.

`verified_at` does less than the plan supposes. Committing a stamp edits the
document, which already starts the count again, so the date matters only
before that commit. A fixed typo starts the count again just as well.

### Checked

The 15 tests of `docs.test.ts` pass. I took out eight rules, one at a time,
and a test failed for each: first-parent walking, the component's own
documents, the later stamp, history headings, ignored paths, shorthand,
missing headings, and unbound against broken links. The typecheck passes, and so do the whole files
for `open`, `forms`, `components` (CLI and delivery), `guidance`, `dogfood`,
`project`, `project-links`, `public-files`, `moments` and `workflow`. `guide`
passed too, before the last commit changed one sentence of the report.

### Not tested

- `--links` against a real second repository: no declared document here holds
  an `atelier://` link outside a code fence. The tests use the fictional
  checkouts of `ts/examples/project-links`.
- A submodule, whose paths are taken as present. A shallow clone I tried by
  hand: it reports a document as changed at the oldest commit it holds, and
  says first that its history is not whole.
- The built executable: every run here was from source.
- A deletion made only in a merge commit is not found, so such a path reads
  "never in this history".

### Responses
