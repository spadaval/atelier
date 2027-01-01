# Notes: one atelier.ts

The lead's notes. `architecture.md` holds what was built and `decisions.md`
what was decided; this holds what the lead ruled and what the cutover needs
named.

## The prepared changes of the cutover

atelier-mob2's Ready for review list asked its Report to name, for each of
the six other repositories, the prepared and reviewed change. The lead
reshaped that line on the item's branch on 31 December 2026: those changes
are made with the item's converter, so they could not exist before it did,
and the item's Report is fixed before they are reviewed. The line now asks
the Report to say how each is made and checked, and this file to name each
before the sitting. The sitting's first check reads the list below.

Each change adds `atelier.ts` and deletes `.atelier/config.toml`. Each was
reviewed under its own repository's rules by a thread that did not write
it, the new build's `atelier check --at` passes on it, and its policy was
compared with the old file's field by field, by its implementer and again
by its reviewer. None is merged: each merges in the sitting.

- `astromech`: `astromech-t7bl`, approved in review 1-n1kj
- `buildbook`: `buildbook-8l7v`, approved in review 1-vmwb
- `cosplay-studio`: `cosplay-studio-y58q`, approved in review 1-53ea
- `worldcrafter`: `worldcrafter-cys8`, approved in review 1-c2zi
- `lor`: `lor-kswh`, approved in review 1-i7z7
- notes vault: a plain commit by the programme's lead; no item

## The sitting, and the host criterion

The lead ran `scripts/cutover/policy_sitting.sh` on 31 December 2026, from
17:03 to 17:13 UTC, each step as a command of its own. Every step exited 0
and nothing was done that the script does not do, except adding the
`[snapshots]` table to the server's configuration before `server`, which is
mission atelier-94jg's.

| Step | Took | What it did |
| --- | --- | --- |
| `ready` | 24 s | built the new atelier, read each of the seven policies with it, took the six items over, saved the released build |
| `merge`, seven times | 1 min 36 s, 5 min 54 s, then 4 s or less each, and 20 s for this repository | `buildbook`, `worldcrafter`, `astromech`, `cosplay-studio`, the notes vault as a fast-forward, `lor`, and this repository through GitHub as pull request #549 |
| `install` | 19 s | built from `203c079f7`, checked every clone with that build, replaced both executables, `atelier trust` in each of the seven clones |
| `server` | 11 s | restarted `atelier-server`, which lists what it listed before |
| `push` | 10 s | pushed the six bases that no forge merged |
| `check` | 8 s | the checks below |

A clone could not be used from its merge until `install` ended: `buildbook`
for 7 minutes, `worldcrafter` for 67 seconds, the others for under a
minute.

The **host** criterion of `mission.md`, with what showed each:

- **The installed `atelier` and `atelier-server` are built from the cutover
  commit.** `sha256sum` of `~/.local/bin/atelier` equals that of
  `ts/dist/atelier` built at `203c079f7`, the merge of atelier-mob2, and the
  server's `/api/repos` gives `built_from` `203c079f7e03`. Both builds print
  version 0.13.0, so the version does not tell them apart.
- **Each repository has an `atelier.ts` on its base and no TOML policy
  file,** in its clone and on its remote: `policy_sitting.sh check` lists
  each base's tree for both. Their conversions: this repository
  `203c079f7`, `buildbook` `b953cef7e`, `worldcrafter` `4cc25ba4c`,
  `astromech` `5513a6a46`, `cosplay-studio` `1a7f42665`, `lor` `b6facf522`,
  the notes vault `89ff50249`.
- **`atelier status` and `atelier check` succeed in each:** the same step
  printed "Every record reads." and "The atelier.ts of <commit> is valid"
  for all seven, with 2 components here and none elsewhere.
- **The server lists each,** read as the ruling below has it: the listing
  after the restart is the listing before it, five repositories with no
  error and the notes vault as a programme source.
- **`atelier eval` still answers in the notes vault:** it lists the kinds
  `program`, `question`, `experiment` and `decision`.
- **records-untouched:** each conversion's merge changes, under `.atelier/`,
  only its own item's record and reviews, and the vault's changes none; the
  same step lists them. The bundles are named in atelier-mob2's Report.
- **One item merges here with its merge checks chosen from `atelier.ts`:**
  atelier-lskr merged at `f56f3521b` on 31 December 2026, by the installed
  build of `203c079f7`. Its merge commit lists the two `cd ts && ...`
  commands of `atelier.ts` under "These merge checks passed on this tree",
  and `atelier merge` printed "2 of 2 merge checks passed."

Clones the sitting does not list: the second clone of `lor`'s remote was
fetched and trusted by hand afterwards. Three clones on the host stay on
the old files and are refused by the new build until converted with
`scripts/cutover/convert_policy.ts`: an eighth repository outside this
cutover, and two old evaluation copies of `lor` whose hooks run `atelier`.

To go back, `~/.cache/atelier-ts-sitting` and the saved build in
`~/.local/share/atelier/before-atelier-ts` are still there. Since the bases
are pushed, `back` changes no repository and prints the commands for each.

## Where the mission stands after its last item

The second lead's account, on 31 December 2026, after atelier-21lk merged at
`a580ed004`. All eight items are done and the base's CI passed on each
merge. Three things keep the mission from being closed, and none is an item:

- **The installed `atelier` and `atelier-server` on the first host are still
  the build of `203c079f7`.** That build has no `atelier docs`, checks no
  declared document in `check`, the hook or `merge`, prints no `userFacing`
  line, and names no kinded document in a brief. Everything the last four
  items built was run from source or in CI. Installing a build of
  `a580ed004` or later is what makes it true on the host. The second lead's
  brief stopped at merged, so it was not installed.
- **The notes server's pull request is not merged.** Its declared documents
  pass `atelier check`, run from this repository's source, at the commit
  atelier-21lk's Report names. Its lead merges it.
- **`## Result` is not written,** and no thread has checked every success
  criterion at the base's tip in one pass, as the lead's procedure asks
  before a close. What the second lead ran from source at `a580ed004`:
  `atelier check` (3 components, 6 documents hold) and `atelier docs` (no
  declared document behind). The **adopted** criterion's brief line is held
  by a test in `ts/packages/cli/test/dogfood.test.ts`.

What the owner's taste would still settle, with what the items showed:

- **Whether drift by count is worth having** (`decisions.md`, 6). A document
  nearly every item edits always shows zero, an adopting edit resets the
  count, and committing a `verified_at` stamp is itself an edit that resets
  it. On this repository the dead paths were the more useful half: 12 in
  `docs/design.md`, all left from the Rust workspace.
- **The required headings** (`decisions.md`, 5). The threat model had
  something true under each of its three. `Decisions` for a design cost one
  partly repeated section here (`docs/architecture/server.md`), and two
  documents out of four took their own headings instead.
- **Whether a line is enough for `userFacing`** (`decisions.md`, 7). No
  tracked repository marks a component yet, so the queue is empty
  everywhere. Marking a long-lived component lists its whole past.

## What the third lead found before the close

The third lead's account, on 1 January 2027. The two things outside this
repository that kept the mission open are gone: the programme's lead
installed the build of `04da708a9` on the first host, and merged the
application repository's pull request. The third lead then checked every
success criterion at `04da708a9` in one pass, and `mission.md`, Result, has
what showed each, what could not be seen and what nobody tested.

A reader who did not write the Result then checked it against the evidence
and found nine claims that were wrong or said too much, none of which
changed whether a criterion holds. Each is corrected there.

Two things a later reader of the plan should know:

- **The one-reader search proved nothing the way two Reports ran it.**
  Quoted, `'ts/packages/*/src'` reaches Git as a pattern that matches no
  file, so `git grep` with it prints nothing for any search. atelier-uckh's
  and atelier-sabl's Reports quote it that way. Unquoted, the shell names
  the six directories and the search reads them, as `'ts/packages/*/src/*'`
  does. Run either way, it finds no reader of the three files.
- **CI does not run the suite on a merge of records.** The tip a lead checks
  at a close is usually such a merge, so the run to cite is the last merge
  that changed code, with a `git diff` showing that nothing outside
  `.atelier/` differs since.

## Rulings

- **The review brief names a component's kinded documents, added to
  atelier-21lk's Scope by the second lead before its review** (31 December
  2026): the brief named `review.docs` alone, so the mission's main promise,
  a threat model named to the reviewer, held only for a repository that
  listed it twice. The lead had the cause fixed in the item that found it
  and did not keep the double listing for the installed build's sake.
- **atelier-21lk's Report keeps the notes server's commit and what its
  contract cost** (31 December 2026): a second reader held them private. The
  mission's criterion asks for the commit, and the cost is evidence about
  this tool. One sentence on that repository's documents was made less
  particular. `public-files.test.ts` does not read `.atelier/`, so nothing
  guards a record against such a sentence but its readers.
  The programme's lead confirmed the ruling on 31 December 2026: a bare
  commit ID of a private repository names nothing, and the timings are
  about an agent's work.
- **The base's declaration decides whether a component is `userFacing`,
  for a moved one too** (atelier-ekqo, 31 December 2026, the second lead):
  the lead's brief had called a moved component the branch's, and the
  implementer followed `docs/product.md`, where the base's copy holds for
  any name the base has. The lead accepted it, since otherwise moving a
  directory would silence the line.
- **"Says nothing of a usability run" is the absence of the word
  `usability` in the Report** (atelier-ekqo): crude on purpose, and said
  so in `docs/product.md`, since the tool does not judge a report and
  `decisions.md`, 7, adds no gate.
- **A second reader's four findings on atelier-ekqo changed no code:** two
  sentences of `docs/product.md` were made true on the branch, and the
  item's Report names all four.
- **The notes server adopted `atelier.ts` without the tracker**
  (atelier-21lk's second repository, `decisions.md`, 9): one file, three
  components and two documents, no `.atelier/` directory and no hooks,
  since `atelier setup`'s pre-push hook would refuse that repository's
  ordinary pushes. Its change is a pull request there that the programme's
  lead merges.
- **The pre-commit hook reads only the declared documents a commit changes,
  and all of them when the commit changes `atelier.ts` or a file it
  imports** (atelier-4xxn, 31 December 2026, the second lead). Reading
  every declared document cost each commit in this repository 180 ms, most
  of it parsing one 130 KB file, and the item's Goal says the check must
  cost an ordinary change nothing. `check` and `merge` still read every
  one, so nothing the hook leaves unread can land. A commit that deletes a
  link's target without touching the document passes the hook and is
  refused by `check` and `merge`.
- **A tree is judged by the documents that same tree declares**
  (atelier-4xxn): the index for the hook, the merged tree for `merge`, the
  checkout for `check`. A branch that adds a declaration is held to it
  before it merges, and loosening one is an edit to `atelier.ts`, which is
  code a reviewer sees and which runs every check. The second reader looked
  for another way for a branch to weaken the check on it and found none.
- **A document problem stops only `check`, the hook and `merge`**
  (atelier-4xxn): a declared document that is missing is no longer an
  invalid declaration, so `status`, `brief`, `review`, `affected`, `docs`,
  `guide` and the server carry on, and `ATELIER_SKIP` passes it. A path
  that leaves the repository or resolves to its root is still invalid
  input.
- **The check accepts a `#heading` a forge's page would open, which departs
  from `decisions.md`, 8** (atelier-4xxn): that decision kept the heading
  rules of `resolveProjectLink`. A second reader showed those rules refuse
  what GitHub generates for ordinary headings, `#a--b` for `## A & B` and a
  plain link to a heading that appears twice, and misread a heading with
  emphasis in it, one after a fence in a list, and one after a leading
  `---`. A check that refuses a document that is fine is worse than one
  that passes a wrong spelling. So the check reads headings from the
  CommonMark tree and compares them loosely, and accepts `#top` and the
  numbered form of a repeated heading. An HTML anchor is still refused.
  `atelier open` is unchanged, and atelier-0b8d has its misreads.
- **atelier-4xxn was fixed three times between its first submit and its
  merge,** once before review (the hook's cost) and twice after its
  approval in review 1-nx10, on a second reader's findings: six defects,
  then one regression and one inherited mismatch in the fix. The lead ran
  the last fix's cases from source before merging, in place of a third
  advisory read.
- **A declared document is one in `docs` or in `review.docs`** (atelier-lskr,
  31 December 2026, the second lead): `atelier docs` reads both and says
  which list each comes from, and atelier-4xxn's check reads both, requiring
  headings only of a kinded one. This repository declares no kinded document
  until atelier-21lk, so a report over `docs` alone would have been empty
  when the owner was to read it, and a reviewer is told to read the
  `review.docs` files, so their drift matters as much.
- **atelier-lskr was fixed after its approval and before its merge**
  (31 December 2026): review 1-22a2 approved it with three deferred
  findings, and an advisory second reader then reproduced five ways the
  report could be wrong. Six of the eight had one cause, hand-written
  expressions reading Markdown, and atelier-4xxn turns what that code
  extracts into refusals. So a fresh implementer replaced them with the
  CommonMark parser already in the lockfile, and fixed `verified_at` and
  deletions made in a merge, on the branch. A second advisory read found
  each cured and four new misreads; the lead fixed one and stated the rest
  in the item's Report. No new recorded round was asked for: `AGENTS.md`
  lets code change after an approval, and the advisory reader stood in for
  one.
- **Changes made before a component's directory moved are not counted by
  `atelier docs`** (atelier-lskr): following a component across a move
  would mean evaluating `atelier.ts` at every commit. The move itself is
  listed, and `docs/product.md` says so.
- **The host criterion's "the server lists each"** (31 December 2026): read
  as "the server lists every repository it listed before the sitting, and
  still reads the notes vault as a programme source". The server on the
  first host serves five of the seven; `buildbook` and the notes vault are
  converted and were never served. A conversion does not change which
  repositories the owner sees there.
- **`merge` refuses a branch whose `atelier.ts` names another base or forge
  remote than Git does** (atelier-sff0, rule `renames base`): two reviewers
  disagreed and the lead ruled it in. `architecture.md`, "What atelier-sff0
  built", has the reason.
- **Nothing under `.atelier/` is policy code** (atelier-uckh): the lead's
  fix for a backlog branch weakening a check through an imported file.
  `architecture.md`, "What atelier-uckh built".
- **The way back never commits and never pushes** (atelier-mob2): three
  readings each found a way for it to lose or publish work that was not the
  conversion, so the lead cut it to what is mechanical. It restores the
  released build, drops a conversion that was never pushed, and for any
  other repository prints the commands for someone to run. `mission.md`,
  Authority, had already declined a rollback service.
- **The converter refuses any existing `atelier.ts`** (atelier-mob2): no
  repository on the first host has the one shape it had been written to
  rewrite, so that code went, and the notes vault's file is written by hand.
