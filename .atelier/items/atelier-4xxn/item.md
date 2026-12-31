---
schema: atelier.item
schema_version: 3
id: atelier-4xxn
title: Hold a repository to the documents its components declare, in atelier check
status: approved
mission: atelier-a7yt
labels: []
priority: medium
blocked_by:
- atelier-lskr
implementers:
- thread:delegated-task:command%3Amcp%3Aa101bc86-29ad-4516-94db-a33164aa5b53%3Adelegate-task%3A07bdcc40-54a2-4553-a5b1-8131c3d310f4
ready: null
trivial: null
caused_by: null
created_at: 2026-12-31T07:46:58.204Z
---

## Goal

`atelier check`, the pre-commit hook and `merge` each refuse when a
document a component declares is missing, lacks a heading its kind
requires, or holds a relative link that does not resolve in the tree; and
when an `atelier://` link in a declared document is malformed or names a
key the repository's `atelier.ts` does not declare. Each refusal gives the
file and the line. A repository that declares no documents is asked for
none.

What this owes the Outcome: the **documents-checked** criterion, with the
kinds' required headings as `decisions.md`, 5, gives them, unless the owner
has answered that fork otherwise by then. Whether a target in another
repository exists stays in the report: a hook must not need the network.

This check is small on purpose. One of 758 past findings here was
something it would have caught, so it must cost an ordinary change
nothing: it reads declared documents only, and a repository that declares
none never meets it.

## Ready for review

- [x] The five refusals of the **documents-checked** criterion each have a test that finds the file and line, and a repository with no declared documents passes.
- [x] A link inside a code fence or a code span is not checked, `#heading` fragments use the heading rules of `ts/packages/core/src/project-links.ts`, and the Report gives the false alarms found when the check first ran on this repository and what was done about each.
- [x] A declaration may give its own required headings in place of its kind's, and a test shows it.
- [x] The `links()` shell loop in the readiness procedure is deleted if `atelier check` now covers what it checked, changed under the authoring rules of `docs/product/agent-factory.md`; if it does not, the Report says what it still catches.
- [x] The three surfaces behave as `decisions.md`, 11, says: `atelier check` reports every failure and reads no skip; the pre-commit hook and `merge` refuse under one named rule that `ATELIER_SKIP` passes with a reason; a declaration that does not parse is still "invalid input". Tests cover each.
- [x] The **no-records-needed** test passes: `atelier check`, `atelier affected` and `atelier docs` each succeed in a repository whose only Atelier file is `atelier.ts`.
- [x] `docs/product.md` says what each kind requires and why.

## Scope

In: `check`, the hook's path, the kinds and their headings, the product
specification.

Out: any rule about a document nobody declared; drift and age, which stay
a report.

## Report

`atelier check`, the pre-commit hook and `merge` now refuse a declared
document that is missing, lacks a heading its kind requires, or holds a link
that leads nowhere, with the file and line. One function finds all of it,
`documentProblems` in `ts/packages/delivery/src/documents.ts`, and those three
are its only callers. `docs/product.md`, "Checked documents", is the contract.

What the hook leaves out: it reads only the declared documents a commit
changes, and all of them when the commit changes `atelier.ts` or a file it
imports. So it accepts a commit that deletes or renames what an unchanged
document links to, which `atelier check` (CI runs it) and `merge` refuse. In
return an ordinary commit pays nothing measurable, and a problem already in
`HEAD` does not stop commits that have nothing to do with it.

The mission's lead ruled this scope after the first implementer measured
180 ms on every commit. A second implementer made the change, before round 1.

### Fixed after the approval

The mission's lead ruled that these are fixed before the merge. They are in
commit `407481547`, each with a test that failed before it.

- **Headings are read from the CommonMark tree,** by their plain text, for
  what a kind requires and for a `#heading` link alike. The check used
  `headingsOf`, the line reader of `atelier open`, which refused fine
  documents: `# _Decisions_`, `# [Decisions](other.md)`, a heading after a
  fence in a list item, and one after a `---` break that opens the document.
  The checklist's line on fragments names that reader's rules. What stays of
  them is `headingKey`, which the second round below loosens for fragments.
  `headingsOf` and `atelier open` are as they were.
- **Front matter is told from a thematic break.** Otherwise a document that
  opens with `---` and has another `---` further down lost every heading
  between them. The second round below replaced the test this used.
  `atelier docs` shares this reader.
- **`atelier docs` lists a document declared below a regular file** as
  missing. It died with `ENOTDIR`. It also did where a file had taken the
  place of a tracked directory, and `atelier check` did on a link into one.
- **Finding 1 of review `1-nx10`:** a document path that leads to the
  repository's root is a declaration that is not valid.
- **Finding 2 of review `1-nx10`:** a directory named in `review.docs` is
  missing, in the review brief too.
- **A link that ends in `/` needs a directory.** `other.md/` is refused.
- **A submodule whose directory is gone from the checkout** is still one, so
  a link into it passes `atelier check` as it does `--staged` and `--at`.

On the 1,306 Markdown files here, the old and the new reader give the same
headings but for two titles in reviews, which hold `__` in a word. The price
is that a file a `#heading` link leads to is parsed too: `atelier check` on
this repository takes 1,838 ms, up from 1,667 (medians of nine alternating
runs from source). The hook pays it only for a commit that changes a document
with such links, or `atelier.ts`.

### Fixed after the approval, a second round

A second reader of `407481547` found one regression and one mismatch that was
there before. The lead ruled that both are fixed before the merge, each with
tests that failed before.

- **Front matter is the block that parses as a YAML mapping.** `407481547`
  judged it by an expression on its first line, which missed a first key such
  as `"my title":` or `.title:`, an indented mapping and a flow mapping. Such a
  block was read as Markdown, so a heading in it satisfied the check, a link
  in it could be refused, and its `verified_at` was lost. `verified_at` now
  comes from the same parse. A block that is not valid YAML is read as
  Markdown, and `atelier docs` still says its `verified_at` is ignored.
- **A `#heading` that a forge's page finds is accepted.** The lead had ruled
  that the check keeps the matching of `atelier open`, and changed that for
  the check alone: it refused `#a--b` for `## A & B`, a repeated heading with
  or without its number, and `#top`, which generated tables of contents use. A
  run of hyphens or spaces now counts as one. Two cases beyond the ruling are
  in the same comparison: a hyphen at either end does not count, since GitHub
  gives `## 🚀 Launch` the fragment `#-launch`, and neither does a combining
  mark, such as the emoji selector in `## ⚠️ Limits`. `#setup-0` stays refused,
  as no forge writes it. An HTML anchor stays refused.

One older test changed with the first point: its front matter was not valid
YAML, so it is now quoted. The typecheck passes, and so do the whole files
`documents`, `docs`, `public-files`, `hooks`, `components` (CLI) and
`scoped-checks`. `atelier check` from source passes on this repository.

### The first run on this repository

Run from this branch's source, on the documents declared today:

```text
Every record reads.
The atelier.ts of the checkout is valid (2 components).
The 3 documents it declares hold: headings and links.
```

All three are in `review.docs`; no component here declares one in `docs`, so
no heading was asked for. There was no false alarm in either place.

To look for more I declared all 227 Markdown files outside `.atelier/` in an
uncommitted `atelier.ts`. It gave 18 problems:

- 14 were symbolic links: scenario `rubric.md` files that lead to a shared
  file. A declaration is asked to name the file itself. Nobody declares these.
- 4 were links in `ts/examples/decision-notes/`, whose two files are written
  to be copied elsewhere. Three relative links do not resolve where they
  stand, and one names the made-up repository `kite`. Nobody should declare them.

No link in a document that stands where it is read was refused, and nothing
was edited to pass. With `docs/design.md` declared as the CLI's design
document, its existing `## Decisions` satisfies the kind.

### What was settled

- **How a heading matches.** At any level, and by the key a link's
  `#heading` has, so letter case and punctuation do not count. The documents
  here that have the heading write `## Decisions`. A mission's file has it as
  its title. Fragments and required headings share the CommonMark tree's
  headings and `headingKey` in `project-links.ts`. A fragment is compared more
  loosely since the second round above.
- **"Missing" moved out of the declaration.** A document that is not a file
  used to make `atelier.ts` invalid, which no reason passed and which stopped
  `merge` and `affected`. It is now a document problem: a reason passes it in
  the hook and in `merge`, `atelier docs` lists it and exits 0, and the review
  brief says the document is missing in place of a `git show` that would fail.
  A path that is absolute, leaves the repository or leads to its root is a
  declaration that is not valid, since no tree could satisfy it.
- **A missing document's line** is where a policy file quotes the component's
  name and then the path. The data an `atelier.ts` gives has no lines. Where
  the path is computed, the problem names `atelier.ts` and no line. A missing
  heading is given at line 1.
- **The checkout is judged by the files Git tracks.** A link to a file that
  is written and not added fails in `atelier check`, as the lead ruled.
  `atelier.ts` and its imports may still be untracked there, as before.
- **A symbolic link is refused as a document.** It used to count as a file.
  Relative links in one could be read from either place.
- **What the tree cannot tell passes:** a path inside a submodule or past a
  symbolic link.
- **A `review.docs` file that is not Markdown** is only asked to be there.
- **With a reason, the hook does not read the documents at all,** so nothing
  about one can stop that commit.
- **`links` is taken as written.** A name there that no address could use is
  not refused, since that would stop every merge over a spelling.

### The hook's timing

`atelier check --hook pre-commit` from source, in a clone of this repository
at `master` (3 documents declared) with one file staged that is no declared
document. Medians of five alternating runs after one to warm up:

| Build | First measurement | Measured again for this handoff |
| --- | --- | --- |
| `master` | 525 ms | 482 ms |
| This branch, the hook reading every document | 705 ms | 660 ms |
| This branch now | | 480 ms |

`strace` shows no file of the parser opened for that commit now. A commit that
changes a declared document still pays for reading that one, and one that
changes `atelier.ts` for all three: about 180 ms here when measured, about 120
of it parsing `ts/README.md`, which is 130 KB. The files those documents link
to by `#heading` have been parsed too since.

### Deleted

The file test in `catalogOf` with its two tests, and `docs.ts`'s own reading of
declared documents and relative links, which it now shares. The readiness
procedure's `links()` loop stays. It reads `AGENTS.md`, the paths that file
names in backticks, and the links of each Markdown file it names or links to.
Nobody declares `AGENTS.md`, and this check reads no backticked path and does
not follow links to a second file. Run on this repository the loop still gives
two false alarms, for links in code of `ts/README.md`, which this check does not.

### Checked

At the approval: 18 tests in `ts/packages/cli/test/documents.test.ts`, one for `merge` in
`scoped-checks.test.ts`, and one for the review brief. Two guard controls are
added, for the hook's rule and `merge`'s. I removed each guard by hand and its
test failed. The typecheck passes, and so do these whole files: `docs`,
`components` (CLI and delivery), `hooks`, `project` (CLI and core),
`project-links`, `forms`, `open`, `guidance`, `dogfood`, `public-files`,
`places`, `scoped-checks`, `repository-checks`, `merge`, `types` and
`workflow`.

Three of the 18 came with the hook's new scope. Two fail on the code before it:
a commit that changes no declared document passes while a broken one is in the
index, whose object is spoilt so that reading it would fail; and a commit that
deletes a link's target passes the hook while `atelier check` refuses the tree.
`merge` refusing such a deletion was already tested in `scoped-checks.test.ts`.
The third, a commit that changes `atelier.ts` or a file it imports, passes on
the older code too, which read everything. It fails with either half of the
new rule removed. The test of the refusal and its reason now stages the broken
document, and fails without the guard its control removes. After this change I
ran the typecheck and the whole files `documents`, `hooks`, `components`
(CLI), `docs`, `dogfood`, `public-files` and `scoped-checks`.

CI's first run failed one test, `convert-policy.test.ts`. It copied this
repository's three declared documents into a scratch repository without the
files they link to, and the new check refused that, rightly. The test is about
converting the policy, so it now writes stub documents. The rule did not
change. A host that converts a repository later will meet the check on the
documents that repository declares.

### Not tested

- `atelier-server` with a broken document on its base. It calls nothing
  that reads one.
- The built executable, `guide.test.ts`, the end-to-end tests and the full
  controls, which I left to CI.
- `merge` through a forge with a document problem. The rule is judged after
  the wait for CI, as the other rules on the merged tree are.
- A renderer's own reading of a link. An anchor written in HTML works on a
  forge's page and is refused, with a test. None occurs in this repository.
- For the fixes after the approval: `merge` with a document path that leads
  to the root. It validates by the same `catalogIn` as `check --at`, which is
  tested.
