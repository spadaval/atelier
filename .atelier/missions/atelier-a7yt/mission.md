---
schema: atelier.mission
schema_version: 3
id: atelier-a7yt
title: Give each repository one atelier.ts, with components whose documents are checked
status: open
labels: []
lead: thread:delegated-task:command%3Amcp%3A9013d065-197d-477a-ac48-6905721a0c73%3Adelegate-task%3Aaae31e2f-f83d-4972-bff2-6d7bd55248a2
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
