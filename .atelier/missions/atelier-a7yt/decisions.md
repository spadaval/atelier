# Decisions: one atelier.ts, components and checked documents

Decided by the planner on 31 December 2026, after two contributors from
other labs read the code and the history: one for architecture and failure
modes, one for what each check is worth. Their evidence is cited where it
changed a decision. The forks the owner's taste would settle are marked
**Put to the owner**; each names the branch the mission proceeds on
meanwhile, chosen because it is the easiest to undo.

## What the code holds today

A repository's policy is in four places, not the three the direction named:
`.atelier/config.toml`; one `atelier-component.toml` per component;
`.atelier/workflow.toml` with its one-module extension; and a root
`atelier.ts` that only `atelier eval` reads. `architecture.md` lists each
reader. No tracked repository on the first host has a `workflow.toml`, one
(a notes vault) has an `atelier.ts`, and two descriptors exist, both here.

Delivery records are Markdown with front matter already, so nothing in this
mission rewrites one. The direction's "reading legacy v3 records cleanly
during transition" has nothing to apply to: the records do not change form,
and the policy files change in one pass.

## 1. Every command runs `atelier.ts` from the base's tip, in a trusted clone

`status`, the hooks, `merge` and the server take the project from one
function that materializes `atelier.ts` and its relative imports from the
base's commit and imports them, as `eval`'s loader does today. A clone that
has not run `atelier trust` can do nothing that needs the project.

- **The commit is chosen from Git alone, before anything is imported.** The
  architecture contributor found that `resolveBase` reads config from the
  local base, from remote copies and sometimes from HEAD to name the base
  and the forge, and that `trusted` needs the slug. Importing each
  candidate to find those would run code from refs that have no say. So a
  remote's default branch or the clone's own setting names the base, and
  the module's own `base` and `forge` are checked against that afterwards.
  `architecture.md`, Contracts, gives the rule in full: which remote, what
  `atelier.trust` now means, what `guide` does untrusted, and which
  readers stop at the Git step.
- **Cost.** `atelier status` takes a median 1,227 ms here today, and the
  loader adds about 50 to 70 ms. The mission's **cost** criterion stops the
  work if the first item measures more than 150 ms. A command loads once
  per commit; nothing is cached between commands unless that line is
  crossed.
- **The server** asks a child process with a time limit and checks trust
  again before reusing an answer.

Declined: **declarations read as syntax, never run** (the contributor's
option: literal exports for slug, base, forge and components, parsed, with
calls and spreads refused). It would let every reader work without running
anything, and it is the repair if running proves unsafe. It costs a parser
and a restricted dialect, against the owner's "TypeScript, warts and all".
Declined: **a data file for what guards read**, which is today's split.

## 2. A branch's policy files run when they differ from the base's. **Decided by the lead; the owner may still say no**

`merge`, `forecast`, `check` and `review` must see the components a branch,
a merged tree or the index declares, to tell an addition from a move from a
deletion. Where the branch's `atelier.ts` and its imports are the base's
byte for byte, the base's project answers and nothing of the branch runs,
which is nearly every branch. Where they differ, that file is evaluated in
a child process with a time limit and its data taken. No function from it
runs, and nothing it says applies to its own merge or review.

The first draft of this plan said such a file was "read for data, never
obeyed" and could affect only its own branch's command. A reviewer showed
that is false: importing a module runs its top-level statements with the
caller's privileges, and a child that writes a file and then hangs leaves
the write behind when it is killed. So the plan now says what is true.
Trusting a clone trusts the policy files of its branches. That is wider
than today, when only the accepted base's code runs. The time limit turns
a hang into a refusal and confines nothing.

The planner accepts the wider trust for this owner's repositories: the
agents that write branches there already run builds and tests as him, and
a reviewer who runs a branch's tests has already run its code. The rule
that matters, that a branch cannot loosen what judges it, still holds.

The fork for the owner is this trade. The other branch is the contributor's
option under "Declined" above: policy written as plain literals that the
tool parses and never runs, which confines everything and costs a parser
and the freedom of "TypeScript, warts and all". The mission proceeds on
running, since atelier-uckh does not depend on the answer and atelier-sff0
is the first item that reads a branch's file.

**Decided on 31 December 2026 by the programme's lead, on the planner's
pick: the tool may run a branch's own `atelier.ts`.** This is the lead's
call and not the owner's answer, which had not come. It rests on what the
three items that built it showed (`architecture.md`, "What atelier-sff0
built" and "What atelier-sabl built"): a branch's file runs only where its
policy files differ from the base's, only for the change a command is asked
about, never in `atelier-server`, and nothing it declares judges it; and
`merge` already runs the root checks on the merged tree with the same
privileges. If the owner later says no, the cost is the literal parser this
section names, in `declaredIn` and `mayRunChange`. The cutover no longer
waits on it.

`atelier.ts` and every file it imports are code, anywhere outside
`.atelier/`, and a change to any of them runs every check, as a change to
`config.toml` did. Without that, an edit to an imported declaration could weaken a
check whose own globs do not match the edited file.

## 3. Components are declared in `atelier.ts`

As values, which may be imported from a file beside the code. No tree scan,
one entry point, and declaring one turns components on, so
`components = true` and `atelier-oz72` go. The rulings of 2026-12-08 keep
their meaning: a component is its name for standards and its name and
directory for coverage.

This reverses one reason given on 2026-12-08 for a file in each directory,
that it "moves with `git mv`". The owner's direction of 30 December is one
file per repository, and an import keeps a declaration beside its code for
whoever wants that.

## 4. Moving a host: one reviewed commit per repository, merged by the released binary

The architecture contributor found the released binary can land its own
replacement: `land` in `merge.ts` reads policy from the base and records
from the merged tree, `preCommit` leaves deleted config out of what it
parses, and `isCode` already treats the change as an item's. So each
repository's change adds `atelier.ts` and deletes its TOML files together,
is reviewed under the old binary, and is merged by it. All are merged in
one sitting and the new binary and server are installed in that sitting.
A clone is unusable between its merge and the install.

The planner's first lean, two merges per repository with both files in the
tree between them, would have left two sources that can disagree on every
base. Only this repository holds both, from the first item to the cutover,
because its CI runs the build under test on its own records while the
released binary still merges it.

Declined: conversion commits pushed around review, as in November. That
was needed then because the old tool could not read what conversion
produced. Here it can still merge it.

The plain backup is a `git bundle` of each repository before its commit.
Records are in Git and on the forge, so the bundle guards one thing: a
branch that exists only in a local clone.

## 5. A repository requires what it declares. **Put to the owner**

`atelier check` reads the documents components declare and nothing else. It
fails on a declared document that is missing, lacks a heading its kind
requires, or holds a relative link that does not resolve, and on an
`atelier://` link that is malformed or names an undeclared key. The tool
requires no document of any component by default.

What the product contributor counted, at `34d408d2b`:

- Of 758 distinct findings in 393 item reviews and 126 plan reviews, one
  (`atelier-6w8d/3-kvll.1`) was a dead file name in Markdown. None was a
  missing document, a missing heading or a broken relative link. None of
  the 57 bug items was caused by one.
- About 20 findings were real document defects, and all were about
  meaning: retired behaviour still described, a wrong procedure, a missing
  row. No linter finds those.
- All four broken relative links, and the 238 backticked paths that do not
  exist, are examples, package-relative shorthand or history on purpose. A
  check over all Markdown would start by failing on false alarms.

So this repository's history gives document linting little to catch, and
the check is small on purpose: scoped to declared documents, links outside
code only. What history supports strongly is the threat model. Mission
`atelier-23pi` drew 27 plan findings and 7 item findings asking for pinned
directory handles, key files and double-check guards on a local reader for
one user, which `atelier-zhj8` deleted days later. Where a boundary was
written down, in this repository and in a private one whose 37-line threat
model four reviews cited, reviewers caught real holes and declined to
harden what the document listed as not defended.

Headings, taken from the documents that worked and not from a template:

- `threatModel`: opening prose that says what is protected and from whom,
  then `What stands in the way`, `Decisions` and `Not defended`.
- `design`: `Decisions`. The design documents that work here share no other
  heading.
- A declaration may give its own list of headings in place of its kind's.

Declined: a document required by lifecycle, such as a design document for
every `production` component. The tool cannot tell which components need
one, and the 2026-12-08 decision already declined a gate per component.

The fork for the owner is whether the tool should require any document by
default, and whether these headings are the right ones. The mission
proceeds on "requires nothing by default", which adds no rule to any
repository until that repository declares a document.

## 6. Drift, age and dead paths are a report

`atelier docs` lists, for each declared document, the commits that touched
its component since the document changed or was stamped `verified_at`, and
the repository paths it names that are gone. Nothing blocks. `verified_at`
is optional and the gardener sets it, so an ordinary change never has to
touch a document's front matter.

This is the part aimed at the defects history does show. A count of
commits behind cannot say a document is wrong. It can say where a gardener
should read first, among documents that a quarter of all items touch.

Declined: refusing a merge when a document is N commits behind. It would
stop the changes that least need a document edit.

## 7. `userFacing` is a line and a queue. **Put to the owner**

A change that touches a `userFacing` component is told so in `status` and
in the review brief, with what the repository says to run. `atelier docs`
lists merged items that touched one and whose Report says nothing of a
usability run, as a queue for the gardener to sample, not a defect count.
A Report may say `usability: not applicable`, because builds, tests and
refactors touch a user-facing directory without changing a screen.

A flag cannot run the check, which is a skill that starts agents, and
cannot tell a real run from a pasted one. Holding the merge on a Report
section is an evidence gate, removed once already because it "checked that
a receipt existed, not that it was true".

The fork for the owner: one of the three failures his programme names is
agents shipping screens nobody could use, so he may want more than a line.
The mission proceeds on the line and the queue, which a later gate could be
added to without undoing anything.

## 8. Links: local in the check, remote in the report

`atelier check` verifies relative links and `#heading` fragments in
declared documents, with the heading rules `resolveProjectLink` already
has, and the grammar and declared key of each `atelier://` link.
`atelier docs --links --sources <file>` resolves `atelier://` targets
through that same function, from checkouts the reader has granted, and
says "not checked" for a key the reader has not bound. A repository
declares its keys as a plain list of names.

Nothing resolves a link from the forge. The direction asked for "remote
/GitHub resolution", and a reviewer of this plan asked to cut it: it needs
a second way to read files and headings, a second shape for a key, and a
rule to keep private repositories' names out of a public `atelier.ts`, all
for one user whose linked repositories are cloned on the same host. The
planner agrees and departs from the direction's wording here. A reader
with no clones, such as a viewer on another machine, turns an address into
a forge page from the `forge_url` a snapshot carries (`atelier-94jg`),
which needs none of this. **Put to the owner**, since it is his sentence
being cut; adding it later undoes nothing.

## 9. The second repository. **Put to the owner**

The planner's choice is the private repository that serves the owner's
notes vault. It already has a threat model its reviewers used, it has a
user-facing part that the usability check has been run on, and it has no
Atelier records, so adopting there proves the checks need none. It keeps
its own way of working: `atelier.ts` for components, documents and links,
and no items or missions unless its lead wants them.

Other candidates: an application repository already tracked here, which
would exercise the review brief on real items at once; and the life
operations repository, which another track of the same programme is about
to rewrite, so contracts written now would be rewritten with it.

The mission proceeds on the vault's server repository. Another choice
changes one item's last line.

## 10. The work host. **Decided by the lead; the owner may still say a clone there matters**

`atelier-7w9s` says the owner's work host still runs the Rust tool at
0.10.0, and no agent here can reach it. The planner assumes it reads none
of the repositories this mission converts. If it does, those repositories
stop working there at the cutover, since 0.10.0 cannot read a repository
with no `config.toml`. Either way that host needs the converter when it is
moved, so atelier-mob2 moves the converter beside the cutover kit in
`scripts/cutover/` instead of deleting it, until `atelier-7w9s` closes.

**Decided on 31 December 2026 by the programme's lead: the cutover does not
wait for this.** It is the lead's call and not the owner's answer, which
had not come in twelve hours. `atelier-7w9s` says the work host "keeps the
old binary, skill and records, which still work together", and that its
records need the cutover kit run from `694df136d`. So the cutover of 12
December on the first host already put these repositories' records in a
form the Rust 0.10.0 tool does not read: a clone of any of them on the
work host either has not pulled since, or stopped working there three
weeks ago. Deleting `config.toml` adds nothing to that. If the owner says
a clone there matters, the answers are the sitting's way back and the work
host's own conversion, for which the converter stays in `scripts/cutover/`.

## 11. What `ATELIER_SKIP` passes in the document check

Three surfaces read declared documents, and today they differ: `atelier
check` reads no `ATELIER_SKIP` and reports everything; the pre-commit hook
does not let a skip pass a descriptor problem; and `merge` refuses a bad
descriptor as "invalid input", which no skip passes. For documents:
`atelier check` reports every failure and skips none; the pre-commit hook
and `merge` refuse under one named rule that `ATELIER_SKIP` passes with a
reason, as it passes the other rules, so a broken link never leaves a
repository unable to merge the change that fixes something else. A
declaration that does not parse stays "invalid input".

## What each check catches

| Added | Catches, that slips through today | Evidence |
| --- | --- | --- |
| Threat model named in the review brief, with required headings | Hardening findings on things a repository chose not to defend, and real holes against stated defences | `atelier-23pi` (34 findings, work deleted); four reviews in a private repository |
| Declared documents exist, have headings, links resolve | A contract that names a file later moved or emptied | Weak: 1 of 758 findings. Kept small for that reason |
| `atelier docs` drift and dead paths | Where meaning has likely drifted; paths that name deleted code | About 20 findings on meaning; 11 dead paths in `docs/design.md` after the Rust workspace left |
| `userFacing` line and queue | Nothing by itself; it makes the question visible and countable | 11 usability findings and one escaped bug across 79 web-app items |
| Policy from one file at the base | A branch weakening a check by editing a file the selection does not watch | The rule exists today for `config.toml`; decision 2 keeps it |

## What is deleted

- The TOML readers: `parseConfig`'s file, the descriptor scan in
  `delivery/src/components.ts`, the second scan in
  `core/src/patterns.ts`, the server's own parse in `Desk.github`, and
  `policy.ts`'s `workflow.toml`.
- `loadExtension`'s one-module import, replaced by the shared loader.
- The `components = true` key, `atelier-oz72`, and the opt-in wording in
  `merge` and `status`.
- Every `.atelier/config.toml`, `atelier-component.toml` and
  `.atelier/workflow.toml` in the seven repositories.
- Conditional: the `links()` shell loop of the readiness procedure. It
  checks `AGENTS.md` and what that links to, which `atelier check` reads
  only where a repository declares them. atelier-4xxn deletes it if the
  check then covers it, and says what it still catches if not.
- The tests that compare the two forms, at the cutover.
- `scripts/ci-jobs.sh` becomes deletable (`atelier-qnjx`); this mission
  does not delete it.

Not deleted here: `atelier eval`, `ts/examples/` and `ts/trials/`, which
the spike `atelier-2vny` decides.

## Recorded disagreement

The architecture contributor would read declarations as syntax and never
run a candidate's file (decisions 1 and 2). The planner runs them, for the
owner's stated preference and because a branch's code already runs in its
checks. If the first item's tests show a candidate can affect anything
beyond its own branch's commands, the contributor's option is the repair.
