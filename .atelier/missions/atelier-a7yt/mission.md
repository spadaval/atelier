---
schema: atelier.mission
schema_version: 3
id: atelier-a7yt
title: Give each repository one atelier.ts, with components whose documents are checked
status: done
labels: []
lead: thread:delegated-task:command%3Amcp%3A2c672bf0-24e7-43ba-88c2-3d0f7aff5624%3Adelegate-task%3Adf91a32c-4686-421d-a8bc-e90a21624e5e
planners:
- thread:delegated-task:command%3Amcp%3Ab355c215-d54a-4924-9812-7b87e86f30fc%3Adelegate-task%3A04274017-b350-4d78-b36d-da2f716da6c0
ready: null
created_at: 2026-12-31T07:42:22.895Z
---

## Why

Sumeet gave this direction on 30 December 2026, in the charter of a
programme he keeps in his private notes. That charter is not in this
repository; what it asks of this one is quoted or restated here.

He asked for "one repo-native `atelier.ts`" in place of
`.atelier/config.toml`, `atelier-component.toml` and the separate
`@atelier/workflows` and `atelier eval` path, "TypeScript, warts and all",
run locally and in CI under `atelier trust` on the accepted base branch. He
asked that components carry a lifecycle, checks, a `userFacing` flag and
typed required-document contracts such as `DESIGN.md` and `THREAT_MODEL.md`,
with deterministic document linting and Git code-versus-document drift and
age checks that feed reports to the gardener, and validated `atelier://`
links between repositories. The sentence that governs all of it is his:
"The features around components and docs and workflows should be useful
within a repo itself". What his notes need from them is a bonus.

Two of his standing rules shape the plan, and where the charter's wording
differs the plan follows the rules. He is the only user of these tools, so
a change replaces in place, moves everything in one pass and deletes the old
path in the same change: the tool is never built to read both forms. And he
distrusts ceremony: the programme exists partly because agents kept "adding
enterprise-SRE cutover ceremony to single-user tools". So each check here
names what it catches that slips through today, and the plan says what is
deleted in exchange (`decisions.md`, "What each check catches" and "What is
deleted"). This repository's history supports the threat model strongly and
document linting weakly, and the plan is sized to that: the linting is
small, scoped to what a repository declares, and mostly a report.

What the planner inferred, and he did not say: that the three files he named
are four, since `.atelier/workflow.toml` and its one-module extension are a
policy file too; that no delivery record needs rewriting; and that
`atelier eval` and the record kinds of `@atelier/workflows` stay as they are
in this mission, because whether delivery and those kinds become one model
is a question of taste that a spike settles first (`atelier-2vny`).

## Outcome

- A repository's policy is one file, `atelier.ts` at its root: its slug,
  base branch, branch prefix and forge, its root merge checks, its
  components, which bundled guidance it uses and what it replaces, its
  `review`, `plan` and `validate` handlers, the keys of the other
  repositories its documents link to, and the record kinds `atelier eval`
  reads. Every command, both hooks, `merge` and `atelier-server` take the
  policy from that file at the base's tip, in a clone that trusts it.
- The tool reads no `.atelier/config.toml`, no `atelier-component.toml` and
  no `.atelier/workflow.toml`, and no tracked repository on the first host
  holds one. Declaring a component is what turns components on.
- A component can say it is `userFacing` and can name its documents by
  kind. `atelier check` fails, with the file and line, when a declared
  document is missing, lacks a heading its kind requires, or holds a link
  that does not resolve inside the repository, and when an `atelier://`
  link in one is malformed or names a key the repository does not declare.
  It reads declared documents only. The tool requires no document of a
  component that declares none, and no Markdown nobody declared is checked.
- `atelier docs` reports, and stops nothing: for each declared document,
  the commits that touched its component since the document last changed or
  was last stamped as verified; repository paths written in a document that
  do not exist; `atelier://` links whose target is gone, read from a
  checkout the reader granted; and merged items that touched a `userFacing`
  component and say nothing of a cold-start usability run. The gardener's
  procedure names it.
- A change that touches a `userFacing` component says so to its implementer
  and its reviewer, with what the repository says to run. It adds no gate,
  and a Report may say a usability run does not apply.
- This repository and one application repository declare their components
  with `DESIGN.md` and `THREAT_MODEL.md` contracts and pass `atelier check`
  with them. The owner's notes vault runs on the same file. A repository
  whose only Atelier file is `atelier.ts`, with no items and no missions,
  can use the component, document and link checks.
- The conversion rewrites no delivery record and changes no record's form.
  The only records it adds or changes are those of the items that carry it
  out, with their reviews.

## Success criteria

Each line names its check. `architecture.md` holds the contracts.

- **one-reader:** `git grep` over `ts/packages/*/src` finds no reader of
  `config.toml`, `atelier-component.toml` or `workflow.toml`, and the tests
  that parsed them are gone or rewritten against `atelier.ts`. `bun run
  typecheck` and `bun test` pass in `ts/`, and CI's jobs pass.
- **from-the-base:** tests show that a branch which edits `atelier.ts`, or
  a file it imports, changes neither the merge checks its own merge runs
  nor the standards its own review is shown, for the root checks and for a
  component kept in place; that such an edit runs every check, as an edit
  to `config.toml` does today; and that a moved, renamed or deleted
  component behaves as `docs/product.md`, "Which checks a merge runs", says
  today. The existing component tests carry over with their cases, and the
  item's Report lists any case it dropped and why.
- **chosen-before-run:** the commit whose `atelier.ts` is run is chosen from
  Git alone. A test gives HEAD and a remote that loses the choice modules
  that throw when imported, runs `trust`, `status` and `check`, and finds
  that only the chosen base's module ran. `atelier trust --revoke` works
  when the module is broken.
- **branches-run-when-they-differ:** a branch whose `atelier.ts` and
  imported files are the base's, byte for byte, is never run: a test shows
  `status`, `affected`, `review` and the hook on such a branch load only
  the base's module. A branch that changes one of those files has it run,
  with the caller's privileges, to read what it declares; one that throws
  or outlives the time limit gives a refusal that names the branch. No
  criterion claims such a file is confined, and `docs/product.md` says
  that trusting a clone trusts its branches' policy files.
- **untrusted:** in a clone that has not run `atelier trust`, every command
  that needs the policy refuses with one line that names `atelier trust`,
  runs no file of the repository, and exits non-zero. `atelier trust`
  itself and `--help` still work, and `guide` prints the bundled guidance
  with a line saying the project's own was not read. A test covers each,
  the installed hook's `atelier check --hook pre-commit` included.
- **cost:** the first item's Report gives the time of `atelier status` and
  of `atelier check --hook pre-commit`, the command the installed hook
  runs, in this repository before and after, measured the same way ten
  times each. The mission continues on this design only if
  the median grows by less than 150 ms; otherwise the lead stops and
  rules, as `architecture.md`, "If the cost is too high", sets out.
- **server:** `atelier-server` serves a repository whose policy is
  `atelier.ts` and gives every answer it gave before for this repository
  (the request test of atelier-w6hj still passes), and a repository whose
  `atelier.ts` hangs or throws costs that repository's answers alone.
- **records-untouched:** before the cutover the lead makes a `git bundle
  create --all` of each tracked repository on the host and says where they
  are. After it, in each repository, `git diff --stat` across the
  conversion's merge shows changes under `.atelier/items/` and
  `.atelier/missions/` only in the records of the item that carried the
  conversion and its reviews, each named; no other record differs; and
  `atelier check` passes.
- **host:** checked by the lead after the cutover and written in this
  mission's Result, since an item's Report is fixed before it merges. On
  the first host, with the command that showed each: the
  installed `atelier` and `atelier-server` are built from the cutover
  commit or later; each of the six tracked repositories and the notes vault
  has an `atelier.ts` on its base and no `config.toml`, descriptor or
  `workflow.toml`; `atelier status` and `atelier check` succeed in each;
  the server lists each; one item merges in this repository with its merge
  checks chosen from `atelier.ts`; and `atelier eval` still answers in the
  notes vault.
- **documents-checked:** tests give `atelier check` a declared document
  that is missing, one without a required heading, one with a broken
  relative link, a malformed `atelier://` link and one with an undeclared
  key, and find each refusal with its file and line. A repository that
  declares no documents passes with none, and a broken link in Markdown
  nobody declared, or inside a code fence or code span, is not reported.
- **report:** `atelier docs` runs in this repository and prints, for each
  declared document, the count and the newest three commits behind it. A
  test builds a history where a component changes after its document and
  finds it listed, and another where a `verified_at` stamp clears it. The
  item's Report holds the first real report for this repository.
- **adopted:** this repository's `atelier.ts` declares its components with
  a design document each and a threat model for `atelier-server`,
  `atelier check` passes on the base, and the review brief of a change to
  the server here names that threat model. The application repository's
  lead reports the commit at which its declared documents pass
  `atelier check` there.
- **no-records-needed:** a test in atelier-4xxn runs `atelier check`,
  `atelier affected` and `atelier docs` in a repository whose only Atelier
  file is `atelier.ts`, and each succeeds.
- **deleted:** the list in `decisions.md`, "What is deleted", is gone from
  the tree, except the one entry that list marks as conditional, and each
  item's Report names what it deleted.

What will still not be true or proven when this closes:

- `atelier eval` and `.atelier/work/` remain, reading their kinds from the
  same `atelier.ts`. Delivery and those kinds are not yet one model
  (`atelier-2vny`).
- No snapshot is published (`atelier-94jg`).
- Whether the document checks reduce review rounds is not measured here.
  `atelier patterns` can show it after some weeks of merges.
- `atelier://` links are checked against checkouts on the reader's host
  only. Nothing resolves one from the forge (`decisions.md`, 8).
- A repository with no items shows its threat model to nobody through
  `atelier`: the review brief is the only place the tool prints one.
- A host other than the first, such as the owner's work host
  (`atelier-7w9s`), is not converted. `decisions.md`, 10, says
  what that host needs.
- Nothing shows that an agent runs the usability check because of the
  `userFacing` line. `atelier docs` counts how often the Report mentions
  one, which is the evidence for a later decision.

## Scope

Enabler, first, because everything rests on it:

- atelier-uckh: every command reads the whole of today's `config.toml` from
  `atelier.ts` at the base's tip, and its cost and its behaviour in an
  untrusted clone are measured. This is the walking skeleton: `status`,
  the hooks, `merge` and the server on the new file, in this repository.

Delivery, in order:

- atelier-sff0: components are declared in `atelier.ts`.
- atelier-sabl: the guidance policy and the handlers move into `atelier.ts`.
- atelier-mob2: the cutover of the first host, every tracked repository in
  one pass, with the bundles first. Each repository changes in one reviewed
  commit that the released binary can still merge. It comes before the
  document work so that the riskiest step lands while the change is small.
- atelier-lskr: `atelier docs` reports drift, dead paths and dead
  cross-repository links, and nothing fails. Its first report goes to the
  owner, since what a contract should ask is a matter of taste.
- atelier-4xxn: `atelier check` holds a repository to the documents it
  declares.
- atelier-ekqo: a `userFacing` component is named to the implementer and
  the reviewer, and counted in the report.
- atelier-21lk: this repository and one application repository adopt
  contracts for their components.

Out of scope:

- Any change to `.atelier/items/`, `.atelier/missions/` or review files, or
  to what `plan`, `start`, `submit`, `review`, `verdict` and `merge` decide.
- `@atelier/workflows`, `atelier eval` and `.atelier/work/` beyond where
  they find the project's kinds.
- Choosing CI's jobs with `atelier affected` (`atelier-qnjx`), which this
  mission unblocks and does not do.
- A build cache, a dependency graph between components, and a `components`
  field on items: declined on 2026-12-08 and not reopened.
- A required document for any component by default, a merge gate on drift
  or age, and a gate on a usability run: see `decisions.md`.
- The snapshot, and anything in the notes vault's viewer.

## Authority

- **Waits for the owner: nothing.** A wrong step here is reverted.
- **Before the cutover the lead takes the bundles.** They are the plain
  backup the owner's rule asks for when history could be lost. Nothing
  heavier is wanted: no rehearsal suite, no read-only period and no
  rollback service. Going back is reinstalling the previous release and
  reverting each repository's conversion commit.
- **Other repositories keep their own rules.** A change to another
  repository is made the way that repository's `AGENTS.md` says, by its own
  item or pull request, and its lead decides how. The notes vault is
  changed by the programme's lead, not by an implementer of this mission.
- **Private material stays out.** This repository is public. No record,
  test or document here names a path under a home directory, a private
  hostname, or the contents of a private repository.
- **No reader of both forms.** No build may fall back to a TOML file when
  it finds no `atelier.ts`. This repository alone holds both files, from
  the first item to the cutover, because its CI runs the build under test
  on its own records while the released binary still merges it; a test
  compares the two and goes at the cutover. No other repository holds both
  on its base.
- **No new gate without its evidence.** An item that finds it wants to
  stop a merge for something this plan only reports brings that to the
  lead with the cases from history, as the design record asks of any new
  rule.

## Result

Closed on 1 January 2027. Each of the six tracked repositories of the
cutover, the notes vault and the application repository takes its policy
from one `atelier.ts` on its base, none of those bases holds a TOML policy
file, and the first host runs the build of `04da708a9`. Every success
criterion holds. The third lead checked each one at `04da708a9` on
31 December 2026, in one pass, with the installed `atelier` wherever a
command could show it. The base has moved since only by atelier-f8yz, which
changed one test file. A reader who did not write this Result then checked
it against the evidence, and it was corrected on what that reader found.

What is still not true, and what nobody tested:

- **No tracked repository marks a component `userFacing`.** The line to the
  implementer and the reviewer, and the queue in `atelier docs`, have run
  only in tests. Nothing shows that an agent runs a usability check because
  of the line.
- **`atelier docs --links` has never read a real second repository.** No
  declared document here holds an `atelier://` link outside a code fence,
  and the tests use the fictional checkouts of `ts/examples/project-links`.
- **No merge through the forge has been refused for a document.** The rule
  has a test in `delivery/test/scoped-checks.test.ts`. The lead saw
  `atelier check` refuse in a scratch clone and did not try a merge.
- **The review brief naming the server's threat model was not seen on a
  live review.** `cli/test/dogfood.test.ts` holds it. The one live brief
  the lead read, atelier-f8yz's, touched no server code; it named the
  design documents of the two components it did touch, with their kind.
- **Nobody compared the final build with the build before the mission.**
  atelier-uckh did for its own build, atelier-sabl compared its build with
  0.13.0, and atelier-4xxn timed `check` and the hook from source, each in
  its Report. None is of the whole mission. On the final build, in this
  repository's main clone with 4,533 refs and another thread's tests
  running, the median of ten runs was
  1,499 ms for `atelier status` and 604 ms for `atelier check --hook
  pre-commit`. Those cannot be set beside the first item's numbers, which
  came from a clone with 597 refs.
- **Not tried at all:** `atelier-server` with a broken declared document on
  its base, `atelier docs` on a repository with a submodule, a shallow clone
  beyond one try by hand, any claim
  of the server's threat model as an attack, and any system but Linux.
- **An eighth repository on the host, outside this cutover, was left on
  `.atelier/config.toml` at the sitting,** with two old evaluation copies
  of `lor` (`notes.md`, "The sitting, and the host criterion"). The new
  build refuses each until it is converted. The third lead did not look at
  them.
- **One tracked clone's checkout fails `atelier check`.** `astromech`'s sits
  detached on a commit of 25 December, from before its conversion, with one
  uncommitted path, so the checkout has no `atelier.ts`. Its base passes
  `atelier check --at origin/main`. The lead left the checkout as it was.
- **Sixteen other checkouts under the host's projects directory still show
  `.atelier/config.toml` in their working trees.** Each is a second checkout
  or a worktree of a converted repository, left on an older commit. The
  lead ran nothing in them.
- **No other host is converted** (atelier-7w9s).
- **The owner has not answered the three questions of taste** that
  `notes.md` lists: whether drift by count is worth having, the required
  headings, and whether a line is enough for `userFacing`.
- The mission's own list stands: `atelier eval` and `.atelier/work/` are
  not one model with delivery (atelier-2vny), nothing resolves an
  `atelier://` link from the forge, and whether the document checks reduce
  review rounds is not measured.

How it was delivered: eight items in nine recorded review rounds, each by a
thread that did not write the change; atelier-mob2 took two. Most of the
eight were changed again after their review, on second readers' findings
(`notes.md`, Rulings, and `architecture.md`). They merged at
`f3867e828992` (atelier-uckh),
`dc469d7c615a` (atelier-sff0), `0d839dc10e1a` (atelier-sabl), `203c079f7e03`
(atelier-mob2, the cutover), `f56f3521bd32` (atelier-lskr), `21990e978d8e`
(atelier-4xxn), `9560385dbca8` (atelier-ekqo) and `a580ed004319`
(atelier-21lk). Three leads carried it.

Success criteria, with what showed each. A test named here passed in CI's
`ts` job on `master` at `a580ed004`, the last merge that changed code
before `04da708a9`: 1,283 passed, 3 were skipped and none failed, in 78
files. The three
skipped are the hand-off guard's and two that need the Rust tool beside
this one. `git diff a580ed004 04da708a9` shows nothing outside `.atelier/`,
and at `04da708a9` itself CI ran its `changes` job alone, as it does for a
merge of records. The lead did not run the suite on the host.

- **one-reader:** quoted, as the Reports of atelier-uckh and atelier-sabl
  ran it, the pathspec `'ts/packages/*/src'` matches no file, so that
  search finds nothing whatever the tree holds. With `'ts/packages/*/src/*'`,
  or unquoted so that the shell names the six directories, `git grep` also
  finds nothing for `config.toml`, `atelier-component.toml` or
  `workflow.toml`. The source parses two TOML files, and neither is a
  repository's policy: the host's `snapshot-receiver.toml` in
  `cli/src/send.ts`, and the server's own configuration in
  `server/src/config.ts`. Among the tests,
  `convert-policy.test.ts` writes the old files as the converter's input,
  and every other `config.toml` there is the server's own configuration.
  The typecheck and `bun test` passed in that CI run, with its `controls`,
  `server-controls` and four `evals` jobs.
- **from-the-base:** `delivery/test/scoped-checks.test.ts`, "the base's
  components judge the merge", twelve cases, among them "a branch that
  loosens the root checks and a component's guidance is still judged by the
  base's" and "a component moved keeping its name runs from its new place,
  and a deleted one is said not to run"; and `cli/test/components.test.ts`,
  "review's brief gives the standards of the components the change
  touches". That an edit to `atelier.ts` runs every check is in the first
  file's "which checks a merge runs": "a change to atelier.ts, or to a file
  it imports, runs every check, whatever their paths". atelier-sff0's
  Report lists the cases it carried over.
- **chosen-before-run:** `cli/test/project.test.ts`, "only the chosen base's
  atelier.ts runs in trust, status and check, though HEAD's and another
  remote's throw", and "a base's atelier.ts that does not load", four of
  whose five cases end "and trust can be taken back".
- **branches-run-when-they-differ:** the two cases of "a branch's own
  atelier.ts runs only where it, or a file it imports, differs from the
  base's" in the same file, the second with a branch's file that throws.
  One that outlives the limit is in `delivery/test/scoped-checks.test.ts`,
  "a branch whose atelier.ts throws, never returns, or is gone does not
  merge, and no reason passes it". `docs/product.md` says "Trusting a clone
  trusts its branches' policy files too".
- **untrusted:** "a clone that has not run `atelier trust`" in the same
  file, and `guide.test.ts`. In a fresh clone of this repository the
  installed build refused `status`, `check`, `check --hook pre-commit`,
  `docs` and `affected`, each in one line that names `atelier trust`, with
  exit status 1. `--help` exited 0, and `guide role/lead` printed the
  bundled guide with a line saying the project's own was not read.
- **cost:** atelier-uckh's Report: the median of ten runs went from 1,231
  to 1,325 ms for `atelier status` and from 411 to 500 ms for `atelier
  check --hook pre-commit`, 94 and 89 ms more, both under 150.
- **server:** `server/test/frontend-requests.test.ts`, "the eighteen
  requests of the T3 frontend", and `server/test/desk.test.ts`, "a
  repository whose atelier.ts hangs costs its own answers alone" and "a
  repository that does not open is reported in the list, beside one that
  does". The installed server lists the five repositories it serves, none
  with an error.
- **records-untouched:** as `notes.md` records for the sitting. The eight
  bundles of atelier-mob2's Report are still on the host and each still
  matches its line of `SHA256SUMS`.
- **host:** the installed `atelier` and `atelier-server` are byte for byte
  the two executables in `ts/dist/`, by `sha256sum`. Both were written in
  one minute of one build, and the server's `/api/repos` gives `built_from`
  `04da708a90ab`. The `atelier` executable does not carry its commit, so
  its origin rests on that. For each of the six tracked repositories, the
  notes vault and the application repository, the tree of the base's tip
  on its remote holds `atelier.ts` and no `config.toml`, descriptor or
  `workflow.toml`. `atelier status` exits 0 in all eight clones, and
  `atelier check` in seven; the eighth is the detached checkout above. The
  server lists what it listed before the sitting (`notes.md`, Rulings).
  atelier-f8yz merged here at `60c079a763e6` by the installed build, and its
  merge commit lists the two `cd ts && ...` commands of `atelier.ts` under
  "These merge checks passed on this tree". In the notes vault `atelier
  eval 'Object.keys(inspect().workflows)'` prints `program`, `question`,
  `experiment` and `decision`.
- **documents-checked:** `cli/test/documents.test.ts`, "what check refuses,
  each with its file and line", ten cases, and "what check leaves alone".
  In a scratch clone the lead took a required heading out of the server's
  threat model and added a broken relative link, a malformed `atelier://`
  link and one with an undeclared key. The installed `atelier check` named
  all four with file and line and exited 1, and did not report a broken
  link inside a code fence. A broken link added to `AGENTS.md`, which no
  component declares, left it at exit 0.
- **report:** `atelier docs` here lists the six declared documents. At
  `04da708a9` none was behind, since atelier-21lk's merge edited each. Since
  atelier-f8yz merged it prints "1 change to ts/ since" under
  `docs/design.md` and `ts/README.md`, with that merge's commit. It names
  13 paths in `docs/design.md` and 4 in `evals/agent-factory/README.md`
  that are gone. `cli/test/docs.test.ts`,
  "what has changed since a document did", has "is counted, with the newest
  three named" and "is cleared by a later verified_at". The first real
  report is in atelier-lskr's Report.
- **adopted:** `atelier check` here says "The atelier.ts of the checkout is
  valid (3 components). The 6 documents it declares hold: headings and
  links." The brief line is the test in `cli/test/dogfood.test.ts`, "the
  brief of a change to the server names its threat model, and one to the
  command does not". The application repository's pull request is merged,
  as the programme's lead reports. At its base's tip the installed
  `atelier check` says its `atelier.ts` is valid with 3 components and that
  its 2 declared documents hold. Its lead had reported commit `5cc4643`.
- **no-records-needed:** `cli/test/documents.test.ts`, "check, affected and
  docs need no record: a repository whose only Atelier file is atelier.ts
  passes each". The application repository is such a one: it has no
  `.atelier/` directory, and `check`, `affected` and `docs` each exit 0
  there.
- **deleted:** nothing under `ts/` says `loadExtension`. No source reads a
  TOML policy file, as above. atelier-oz72, the item that would have set
  `components = true` here, is dropped. That key is now written only where
  a document describes the Rust tool or the decision this mission replaced,
  and in the converter `scripts/cutover/convert_policy.ts` and its test,
  which read the old form on purpose. None of the eight bases named at the
  top holds a TOML policy file. The two tests that compared the forms, for
  `config.toml` and for a component's descriptor, are gone. The
  `links()` loop of the readiness procedure stays, as the list allowed, and
  atelier-4xxn's Report says what it still catches. `scripts/ci-jobs.sh`
  stays for atelier-qnjx.

## Plan responses

- 1-ukau.1: fixed in 88a318ec963f3eec2a294179d8bbc54c469a456f
- 1-ukau.2: fixed in 88a318ec963f3eec2a294179d8bbc54c469a456f
- 1-ukau.3: fixed in 88a318ec963f3eec2a294179d8bbc54c469a456f
- 1-ukau.4: fixed in 88a318ec963f3eec2a294179d8bbc54c469a456f
- 1-ukau.5: fixed in 88a318ec963f3eec2a294179d8bbc54c469a456f
- 1-ukau.6: fixed in 88a318ec963f3eec2a294179d8bbc54c469a456f
- 1-ukau.7: fixed in 88a318ec963f3eec2a294179d8bbc54c469a456f
- 1-ukau.8: fixed in 88a318ec963f3eec2a294179d8bbc54c469a456f
- 1-x2bt.1: fixed in 88a318ec963f3eec2a294179d8bbc54c469a456f
- 1-x2bt.2: fixed in 88a318ec963f3eec2a294179d8bbc54c469a456f
