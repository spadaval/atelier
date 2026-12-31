---
schema: atelier.item
schema_version: 3
id: atelier-lskr
title: Report each declared document's drift, dead paths and dead cross-repository links with atelier docs
status: approved
mission: atelier-a7yt
labels: []
priority: medium
blocked_by:
- atelier-mob2
implementers:
- thread:delegated-task:command%3Amcp%3A7bcf67fd-b536-4f07-a7f2-59ec93b744c8%3Adelegate-task%3Aa636af30-d81b-4a8b-bc63-b905c02a95ca
- thread:delegated-task:command%3Amcp%3A270ebe7a-e71e-4f11-944f-1291c557208b%3Adelegate-task%3A83cdf70d-1102-497d-ac26-47dad2f463e0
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

Run from this branch's source at 5e5ccaa7e on a checkout of `master` at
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
    lines 395, 406: crates/ (deleted 2026-12-12, in 4c777431c)
    line 414: .atelier/workflow.yaml (deleted 2026-11-11, in 7f499285e)
    line 415: .atelier-state/ (deleted 2026-06-11, in dbdf7d87a)
    line 515: skills/agent-factory (deleted 2026-12-27, in bfa7ec098)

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

The 15 tests `docs.test.ts` had before the fix round pass. I took out eight
rules, one at a time, and a test failed for each: first-parent walking, the component's own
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

### Fix round after the approval

The lead asked for five fixes before the merge, since atelier-4xxn will
refuse on what `document.ts` extracts. All are in 5e5ccaa7e. The 23 tests of
`docs.test.ts` pass. Eight are new and three older ones are extended, and ten
of those eleven failed on the old code. The other, a path only a merged branch
held, guards what the old code already did.

- **Documents are read with `mdast-util-from-markdown`,** not regular
  expressions, declared in `ts/packages/core/package.json`. No package is new
  to the lockfile. One expression is left beside the front matter's: it takes
  the colon from `[^1]:`, because CommonMark has no footnotes and reads
  `[^1]: See` as a definition that leads to `See`. The text of a footnote
  keeps its own code spans and links.
- **Empty front matter** ends at its own closing line.
- **`verified_at`** takes a string alone. A list, a map, a number or nothing is
  ignored with the reason, and does not throw.
- **A path deleted in a merge's own resolution** is found. Deletions are read
  from the first-parent line, then from the rest of the history. The first
  walk alone lost `.atelier-state/`, which only a merged branch ever held.
- **A component's directory that moves** is not followed. `docs/product.md`
  says so where it describes the count.

Review 1-22a2's three deferred findings are fixed in 5e5ccaa7e: links counted
twice (1), footnotes read as links (2) and empty front matter (3). `atelier
respond` takes only fix-now findings and refused all three, so that is recorded
here alone, and they will still be listed as unsettled once the item is done.

**The report above changed in two commits only.** The same four paths show, on
the same lines. `crates/` now names 4c777431c and `skills/agent-factory` names
bfa7ec098, the merges that landed the deletions, in place of a commit on each
branch. The parser added no false alarm and removed none. Over the 227
Markdown files outside `.atelier/`, about 13,300 code spans and links, the old
and new readers differ only in spans that are not paths: spacing inside a
span, and a few where a line that starts with `<base>` opens an HTML block or
where a backslash stands before a backtick.

**Other commands do not load the parser.** `document.ts` imports it inside
`readDocumentText`, which only `docs` calls. Under `strace`, `status`, `check`,
`check --hook pre-commit` and `--help` opened none of its files, and `docs`
opened them. Loading it takes about 11 ms.

The compiled `ts/dist/atelier docs` printed the same report as the source did,
byte for byte.

Two things a reader might not expect. An `atelier://` link in angle brackets
with a literal space is now listed as leading nowhere, because `atelier open`
refuses that address too; before, it was not seen at all. A link inside a raw
HTML block is no longer read, since CommonMark does not read it as Markdown.

**The lead's change after a second read of the fix.** A second advisory reader
ran the seven reproductions again at d8c0bcd6f and found each cured, and four
new misreads. The lead fixed one on this branch without taking the item over,
since its diff shows it: the rewrite that turns a footnote's `[^1]:` into prose
applied anywhere in the text, so a link to a file whose name holds those
characters was read wrongly. It now applies only where a line starts with it,
and a test shows such a destination kept. The lead left three as they are:
`docs/product.md` now says a footnote's later, indented paragraphs are read as
the code blocks CommonMark takes them for; a link whose destination is written
on a later line than its text is listed at the line its text ends or starts
on; and a heading whose only word of history is an image's alternative text
marks nothing.

### Responses
