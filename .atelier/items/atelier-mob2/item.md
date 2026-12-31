---
schema: atelier.item
schema_version: 3
id: atelier-mob2
title: Move every tracked repository on the first host to atelier.ts in one pass, and delete the TOML files
status: approved
mission: atelier-a7yt
labels: []
priority: medium
blocked_by:
- atelier-sff0
- atelier-sabl
implementers:
- thread:delegated-task:command%3Amcp%3A4f232f61-3707-4022-a982-63c612b35eaa%3Adelegate-task%3A436e264b-e62e-4ed7-915f-1db1550eac99
ready: null
trivial: null
caused_by: null
created_at: 2026-12-31T07:46:55.238Z
---

## Goal

The first host runs the new build, and every repository it serves is on
`atelier.ts` with no TOML policy file left: this repository, the five other
tracked code repositories, and the owner's notes vault. After this the tool
has no memory of the old files, and neither does any tree.

One installed binary serves every repository on a host, so they move
together. `decisions.md`, 4, gives the order: each
repository's one change, which adds `atelier.ts` and deletes its TOML
files, is prepared and reviewed first; then, in one sitting, each is merged
with the released binary, which reads its policy from the base and so can
land the change that removes it, and the new binary and server are
installed. Each clone is unusable between its merge and the install, and
that is fine. How a repository reviews its change is its own lead's
business, under its own rules.

What this owes the Outcome: the **records-untouched** criterion, a
converter, and everything the cutover needs ready before the sitting.
This item's own merge is this repository's conversion, so its Report is
written before the cutover happens. What can only be seen afterwards, the
**host** criterion, is the lead's to check and write in the mission's
Result.

Everything before the sitting is done now, and the item then waits approved
and unmerged: its own merge is this repository's conversion, which belongs
to the sitting. The sitting waits for one answer from the owner, whether his
work host's older binary reads any repository this converts (`decisions.md`,
10). The other question it waited on, whether the tool may run a branch's
own `atelier.ts`, is decided (`decisions.md`, 2).

## Ready for review

- [x] Before any real repository is touched, the Report shows a rehearsal in a scratch repository with the released binary: a change that deletes `config.toml` and adds `atelier.ts` is refused while an old root check fails and merges when it passes, and the new build then gives `status`, a pre-push with no forge, and a listing by the server while the checkout's HEAD still names an older branch.
- [x] The Report names where the `git bundle create --all` of each of the seven repositories is, taken before the first conversion commit, and shows `git bundle verify` passing for each.
- [x] A script in `ts/scripts/` writes an `atelier.ts` from a repository's `config.toml` and descriptors, and a test runs it on a copy of each shape found on the host: with and without a forge, with and without checks, with and without components.
- [x] This item's branch deletes this repository's `.atelier/config.toml` and its two descriptor files, and the tests that compared them with `atelier.ts`. The build under test passes `atelier check` on the branch.
- [x] The Report says how each of the six other repositories' changes is made with the converter and checked with the new build (`atelier check --at` on the change), and the mission's `notes.md` names each prepared, reviewed change by slug before the sitting.
- [x] The Report gives the order of the sitting as commands: merge each prepared change with the released binary, install the new `atelier` and `atelier-server`, run `atelier trust` in each clone, and the checks of the mission's **host** criterion.
- [x] The converter is moved beside the cutover kit, as `decisions.md`, 10, decides.
- [x] `AGENTS.md`, `docs/product.md` and `docs/upgrade.md` describe a repository with one policy file, and `atelier-oz72` is dropped and `atelier-qnjx` no longer waits on it.

## Scope

In: the converter, this repository's own conversion, the install on the
first host, the coordination of the other six, the documents above.

Out: a second host. The notes vault's commit is made by the programme's
lead. CI in the one other repository that builds `atelier` is changed by
that repository's own item.

## Report

This branch converts this repository, and is approved (`2-vf41`). It must not
merge before the sitting. Nothing real was merged, installed, trusted, restarted
or pushed.

The order of the sitting is one script, `scripts/cutover/policy_sitting.sh`, and
going back is a mode of it. The file on this branch is the one that was
rehearsed, unchanged since `9b40de325`, with the released binary and no stand-in for
any `atelier` command.

**Since the approval,** `9b40de325` fixed five ways the script could fail, and made the
notes vault's change a prepared branch. The two deferred findings take no
`atelier respond`, so they are answered here.

| Found by | What was wrong | Now |
| --- | --- | --- |
| second reader, 1 | `back` said "Nothing to undo" for a base with neither file | It undoes any base that has lost its `config.toml` |
| second reader, 2 | A policy that names the wrong base was found only after the install and the pushes | The new build reads every policy before anything is taken over, and every base again before the install |
| second reader, 3 | A failed server restart was skipped by the next `back` | `back` goes by the commit the server answers with, and restarts it until that is the released one |
| `2-vf41.3` | `back` could discard, or push, a commit that was not the conversion | It drops the conversion alone, and stops where another commit is on top |
| `2-vf41.4` | `ready` did not look for uncommitted changes in the branches' worktrees | It looks in both |

**How the declared base and forge are read:** the new build compares them with
Git's itself, but only at the base's tip; `atelier check --at <branch>` accepts a
wrong one. So the script makes a throwaway shared clone in its own directory,
where the prepared commit is the base's tip, and runs that build's `atelier
status` and `atelier check` there. The build compares the forge's remote, not its
provider, and cannot tell that a forge was left out.

**CI's `ts` job failed on `5e5bdfb01`** in `e2e.test.ts:228`, two concurrent
`atelier start`s. This item cannot have caused it: it changes no file under
`ts/packages/*/src`.

### What would stop the sitting, or surprise it

1. **`buildbook` is the likeliest merge to be refused,** so it goes first. Its
   test suite once timed out under load (`buildbook-7wth`). A refusal there
   finds nothing merged, and it can be run again on a quieter host at no cost.
   After `worldcrafter`, each retry would keep that clone unusable for longer.
   The price is that `buildbook` is unusable during `worldcrafter`'s six
   minutes. To change it, swap two lines of the list.
2. **The notes vault's branch must be one commit on top of its base,** and its
   base equal to its remote. A note committed there after the branch was made
   stops `ready`, or `merge` if it comes later. Its lead then rebases the branch,
   and it is best that nobody commits there during the sitting. Edited notes that
   are not committed are not in the way.
3. **An approval covers what was committed after it.** The released `gate` and
   `merge` accept a code commit made on a branch after its approving review; I
   checked that in the scratch home. Nobody should touch the seven branches
   until they merge. (`atelier-3tqy`, open, is about reviewing such a change.)
4. **Going back after the pushes costs a new item for each repository** that is
   to convert again, since its conversion's item is done. Before the pushes it
   costs nothing for the five: their merges are dropped and their branches
   restored, and the notes vault's branch is still there. This repository merges on
   GitHub, so its merge is always reverted.
5. **`atelier --version` cannot tell the builds apart.** Both print 0.13.0. The
   script compares the files.
6. **Turning on `[snapshots]` sends every repository the server serves,**
   private ones included, to the receiver: item and mission titles, not record
   text. That belongs to `atelier-94jg`, whose lead should know it.

What the plan had wrong, with no effect on the order:

- A branch that forked before the conversion does **not** have to take the base
  in before it merges (`architecture.md`, "What atelier-sff0 built"), unless it
  changed a deleted file.
- The bundled `procedure/implementation` no longer named
  `atelier-component.toml`: atelier-sff0 had changed it.
- The revert cannot go through `atelier merge` with either build.

### The lines

| Line | Shown by |
| --- | --- |
| Rehearsal with the released binary | Rehearsal, below |
| Bundles | The bundles, below. The lead took and verified them |
| Converter, tested on each shape | `scripts/cutover/convert_policy.ts` and `ts/packages/cli/test/convert-policy.test.ts`, 14 tests |
| This repository's files and tests deleted, `atelier check` passes | What was deleted, below. The build of this branch prints "The atelier.ts of the checkout is valid (2 components)." and exits 0, with and without `--at HEAD` |
| The six other repositories | The six other repositories, below, for how. The mission's `notes.md` names the five approved changes and the notes vault, and `ready` reads it |
| The order of the sitting | Below |
| Converter beside the cutover kit | It was written in `scripts/cutover/` and never was in `ts/scripts/`, so the "in `ts/scripts/`" of the third line is not literally true. `decisions.md`, 10, decides the place |
| Documents, `atelier-oz72`, `atelier-qnjx` | `AGENTS.md`, `docs/product.md`, `docs/upgrade.md`, `docs/design.md`, and also `README.md`, `ts/README.md`, `CHANGELOG.md` and the kit's README. `atelier-oz72` was dropped already. The lead cleared `atelier-qnjx`'s wait on it on `master` |

**The lead reshaped the line on the six repositories.** It asked this Report to
name six changes that can only be made with this converter, and to call them
reviewed before this item is. This Report is fixed before they are reviewed, so
the lead's `notes.md` names them.

### The bundles

The lead took these at 2026-12-31T14:13Z, before any conversion commit (the
first, this branch's `e88a7fc14`, is of 14:20Z), with `git bundle create --all`
in each repository's main clone. They are in
`~/backups/atelier-a7yt-cutover-2026-12-31/` on the first host, with a
`SHA256SUMS` file. These are the lead's results; I did not verify them again.

| Repository | Bundle size | Refs | `git bundle verify` |
| --- | --- | --- | --- |
| `atelier` | 363 MB | 4,659 | okay |
| `astromech` | 211 MB | 2,194 | okay |
| `buildbook` | 114 MB | 3,052 | okay |
| `cosplay-studio` | 2.9 MB | 165 | okay |
| `worldcrafter` | 29 MB | 2,910 | okay |
| `lor` | 102 MB | 2,505 | okay |
| the notes vault | 357 MB | 2,529 | okay |
| an eighth clone outside the cutover | 105 MB | 168 | okay |

A bundle holds every ref, a stash included, and no uncommitted file. Four of the
seven clones had one uncommitted path each when the bundles were taken, and
those four are in no bundle.

### The six other repositories

Each change was made on its own item's branch with `convert_policy.ts` and
checked with this build's `ATELIER_TRUST_EXTENSIONS=1 atelier check --at HEAD`;
`docs/upgrade.md`, "Prepare each repository", has the commands. The notes
vault's file is written by hand, since it has an `atelier.ts` already, and is
one commit on a branch, made by the programme's lead.

A second implementer prepared the five and found what `docs/upgrade.md` now
says: a repository whose own typecheck or formatter covers root `.ts` files
fails on the new file. `buildbook`'s did both (`Cannot find module 'atelier'`),
and its change formats the file and excludes it in its `tsconfig.json`.

### The converter

It writes `atelier.ts`, deletes nothing, and prints the `git rm` for the same
commit, with its paths quoted, and every old line that has a `#`, since it
carries no comment over.

| Shape | What it writes |
| --- | --- |
| No forge, checks or components | `defineProject({ slug, base })` and nothing else |
| Forge with CI | `forge: { provider, remote, ciWorkflow }` |
| Branch prefix with a slash | `branchPrefix`, as it was |
| One or six checks, with redirects, quotes and `:!` | `checks: [{ run }]`, in order, each command the same string |
| Components | `component({ name, dir, ... })` for each, every descriptor field kept |
| Any `atelier.ts` already there | Nothing: it refuses |

It also refuses, and writes nothing, for a field it does not know; for a base or
forge remote other than the one Git names in that clone; for a `workflow.toml`;
and for a component check that never ran because `components` was off.

Round 1's converter also rewrote an `atelier.ts` that held only `export const
workflows`. No repository on the host has that shape, so that code and its tests
are gone.

**The two readings are compared field by field.** The test takes the released
reader's own source from `e36794a42`, the commit the running server reports it
was built from, gives it the TOML, and compares its config, root checks and
components with what this build's loader takes from the converted file. In round
1 I broke the converter six ways, and each failed at least one test. The test
needs this repository's history, which CI's `ts` job fetches.

### What was deleted, and what still names the old files

Deleted: `.atelier/config.toml`; `ts/atelier-component.toml` and
`evals/agent-factory/atelier-component.toml`; the comparison test in
`project.test.ts` and the one in `dogfood.test.ts`; and both names in the
`watch` list, `scripts/ci-jobs.sh` and its test. The converter took their place
in those three, since a test in `ts/` runs it.

`git grep` over `ts/packages/*/src` finds none of the three names as a policy
file; the hits are the server's own `config.toml`. What still names them, on
purpose: the converter, its test and `policy_sitting.sh`; `docs/upgrade.md`,
`docs/product.md`, `docs/design.md` and `README.md`, which say how to convert;
dated decisions in `docs/design.md`, `CHANGELOG.md`, `docs/rust-differences.md`
and `ts/README.md`'s differences from Rust, which are history; the rest of
`scripts/cutover/`, which converts to the Rust tool's form; and recorded eval
results and scenarios.

### The order of the sitting

**Before it:** no agent in the middle of a command in the seven, `lor`'s lead
told that its merge comes near the end, the notes vault's branch made, and CI
passed on this item's pull request. `ready` checks the rest: 3 GB of memory
available, Node 24.11 or later for `buildbook`'s checks, each base equal to its
remote, no uncommitted changes where a base or a branch is checked out, each
approved change named in `notes.md`, each branch converted, each new policy read
by the new build, and each gate, after it has taken the items over.

Run it in a T3 thread of its own, from a copy, since a merge moves the checkout
it came from. The notes vault's directory is not written here, as this
repository is public.

```bash
mkdir -p ~/.cache/atelier-ts-sitting
git -C ~/projects/atelier show atelier-mob2:scripts/cutover/policy_sitting.sh > ~/.cache/atelier-ts-sitting/sitting.sh
cat > ~/.cache/atelier-ts-sitting/repos <<'E'
buildbook ~/projects/buildbook v2-work/buildbook-8l7v
worldcrafter ~/projects/demiurge worldcrafter-cys8
astromech ~/projects/astromech astromech-t7bl
cosplay-studio ~/projects/cosplay-studio cosplay-studio-y58q
vault <the notes vault's directory> <its branch>
lor ~/projects/life-on-rails lor-kswh
atelier ~/projects/atelier atelier-mob2
E
s="bash $HOME/.cache/atelier-ts-sitting/sitting.sh"
$s ready
$s merge      # seven times, each as a command of its own: worldcrafter's check takes six minutes
$s install    # refuses unless all seven bases are converted
$s server     # atelier-94jg: add its receiver file and the [snapshots] table before this
$s push
$s check
```

A step that stops says `STOPPED` and why, exits with a failure, and can be run
again. `merge` goes by what each base holds, and names what is next. The script
knows the notes vault by the name `vault`, and fast-forwards it with plain Git.
When it is all over, `~/.cache/atelier-ts-sitting` can be deleted.

**`push` deploys two live sites:** `worldcrafter`'s `master` and `lor`'s `main`.
These changes touch no application code. `astromech`'s full CI runs on its push.
None of the five has a forge; only this repository merges on GitHub.

**After `install`,** tell `lor`'s lead that `atelier trust` is done there.
**After `check`:**

- **The second clone of `lor`'s remote** needs `git fetch` and `atelier trust`.
  So does any other this finds:
  `find ~ -xdev -path '*/hooks/pre-commit' -type f -exec grep -l 'atelier check' {} +`
- **An eighth repository with Atelier records stays on the old files.** There
  the new build prints "<commit> has no atelier.ts: this is not an Atelier
  repository there", and refuses commits and the push of new ones. To convert it
  later: `bun ~/projects/atelier/scripts/cutover/convert_policy.ts <its clone>`.
  The commit then passes the hook, and pushing its base needs `ATELIER_SKIP`.
- **`astromech`'s main checkout** stays on its detached commit, and needs nothing:
  `atelier status` there reads the base. `atelier check` without `--at main`
  passes once a converted commit is checked out.
- **The last check of the host criterion** is the next item that merges in this
  repository: its merge commit must list the two `cd ts && ...` commands under
  "These merge checks passed on this tree".

**Branches in flight.** None touches a TOML policy file, so none has to take the
base in.

| Branch | What it needs after the sitting |
| --- | --- |
| Approved (some of `astromech-qjle`, `cosplay-studio-fgb8`, `cosplay-studio-ktgi`, `lor-j26w`, `lor-mhbo`) | Nothing. Its holder runs `atelier merge` |
| In review (the others of those) | Nothing. The verdict and the merge work as before |
| Being built (two in `buildbook`, one in `worldcrafter`) | Nothing to commit, submit or merge |
| Any of them, for `atelier check` in its checkout | The base merged in. Until then it says "it is missing: this branch forked before the base had one" |

Between a repository's merge and its trust, commits on these branches still
work; every other `atelier` command there is refused, a review's included.

**"The server lists each"** is read by the lead's ruling as: the server lists
every repository it listed before the sitting and still reads the notes vault as
a programme source. `server` compares the two listings.

**Snapshots (`atelier-94jg`).** `[snapshots]` is a table of its own at the end of
`~/.config/atelier-server/config.toml`, and is read only at a restart. It needs
`~/.config/atelier/snapshot-receiver.toml`, readable by its owner only; with the
table and no file, each send fails and is logged. `back` refuses to start until
the table is taken out, since the released server does not know it.

**How long a clone cannot be used,** from its merge to the end of `install`:

| Step | In the scratch home | Expected |
| --- | --- | --- |
| `ready` | 10 to 19 s, with a build | about a minute, with seven fetches |
| `merge`, each | 1 s; this repository 7 s | its own checks and a second: `buildbook` 3 min, `worldcrafter` 6 min |
| `install` | 7 s, with two builds | under 20 s |
| `server`, `push`, `check` | 7 s together | under a minute |

So `buildbook` is out for about eight minutes, `worldcrafter` for about two, and
`lor` for under one.

### Going back

`bash ~/.cache/atelier-ts-sitting/sitting.sh back`, from any point. It puts the
released files back, then for each repository does nothing, or drops a merge that
was not pushed, or reverts one that was. `docs/upgrade.md` has the reasons.

It undoes each repository on its own, so one that fails does not hold up the
others, and a second run finishes it. A commit that is neither the conversion nor
its undoing is never discarded or pushed: one from before the conversion stays on
the base, and one on top stops `back` for that repository, with the two commands
that move it aside.

A clone of its own that had already advanced to a conversion, such as `lor`'s
second one, must fetch and advance its base again after `back`.

### Rehearsal

A scratch home on disk held a copy of the installed released files, seven
repositories with bare remotes, and a running released server. They had the
shapes of the real ones: `buildbook` with six checks and a slash in its prefix,
`astromech` detached two commits behind, the notes vault with no items, no hooks,
an unsaved note and its change on a branch, and this repository's real branch. Each item was in a
worktree of its own, approved, and held by another thread. The stand-ins were
`gh` (the test suite's) and `systemctl`, which started that home's server. The
reviews and the CI run were made up.

**Straight through, as a thread that held nothing.**

```console
$ sitting.sh ready
buildbook: v2-work/buildbook-sda5 into main
...
vault: atelier-ts into main
...
Building the new atelier, to read each policy with.
...
buildbook: the new build can use v2-work/buildbook-sda5 as main
...
vault: the new build can use atelier-ts as main
...
Took over buildbook-sda5 from impl on v2-work/buildbook-sda5. Its record and branch hold what was done so far.
...
buildbook-sda5 may merge from v2-work/buildbook-sda5 at a20c781c094d, approved by 1-b446.
...
Ready. The installed build is saved in ~/.local/share/atelier/before-atelier-ts.
$ sitting.sh merge
buildbook: merging v2-work/buildbook-sda5
6 of 6 merge checks passed.
Merged v2-work/buildbook-sda5 into main at d4abdc33a2dc.
...
Could not finish the local cleanup: ... has no .atelier/config.toml: this is not an Atelier repository
buildbook: converted. Next: worldcrafter astromech cosplay-studio vault lor atelier
$ sitting.sh merge                                 # the fifth
vault: merging atelier-ts
Updating 34aeb33..04a315a
Fast-forward
vault: converted. Next: lor atelier
$ sitting.sh merge                                 # the seventh and last
The forge merged pull request #1 (https://github.com/t/t/pull/1) of atelier-mob2 into master.
atelier: converted. Next: install
$ sitting.sh install
This clone now runs atelier.ts, and any handlers it has, from its base main (at ...), there and as main moves.
$ sitting.sh server
The server is the new build, and lists what it listed before.
$ sitting.sh push
$ sitting.sh check
Every repository is on atelier.ts, here and on its remote.
```

**Stopped after each merge,** with `ready` run again before the next: each
`ready` and `merge` exited 0. After the install, `merge` and `ready` refuse.

**Back from every point,** each from a copy of the home at that stop:

| Stopped after | Dropped | Reverted and pushed | Nothing to undo |
| --- | --- | --- | --- |
| nothing, or `ready` | 0 | 0 | 7 |
| `buildbook` | 1 | 0 | 6 |
| `worldcrafter` | 2 | 0 | 5 |
| `astromech` | 3 | 0 | 4 |
| `cosplay-studio` | 4 | 0 | 3 |
| the notes vault | 5 | 0 | 2 |
| `lor` | 6 | 0 | 1 |
| this repository, `install`, `server` | 6 | 1 | 0 |
| `push` | 0 | 7 | 0 |

Each exited 0, in at most 11 s. Afterwards each base equalled its remote and held
the files it had before; nothing unpushed was published; each dropped item had
its branch again; the vault's unsaved note was there; the released `status` and
`eval` worked; the installed files were the released ones; the server listed all
five without an error; and a second `back` found nothing to undo.

**What goes wrong, on purpose:**

| Fault | What happened |
| --- | --- |
| A branch misnamed and not in `notes.md`, unsaved work on a base, a base ahead of its remote, the vault's base moved past its branch | `ready` names all of them, and nothing is taken over |
| An uncommitted change in `astromech`'s branch worktree | `ready` names that worktree, and nothing is taken over |
| The vault's policy names `master`, and `buildbook`'s the forge remote `upstream` | `ready` names both, with what Git says; nothing is taken over or installed |
| An item that is not approved | `ready` stops at its gate, and `merge` refuses to start |
| The vault's base moves after `ready` | `merge` stops there: "Not possible to fast-forward" |
| A base not converted when `install` runs | "nothing was installed" |
| A converted base that names `master` when `install` runs | "the new build cannot use the base of: lor. Nothing was installed; run back" |
| The vault's base with neither file, unpushed, and again pushed | `back` drops it, and reverts it; the released `status` works, and the unsaved note is there |
| `daemon-reload` or `restart` fails in `back`, or the server is stopped and does not start | `back` undoes the repositories, says what the server answers and exits 1, each time it is run; once `systemctl` works, the released server answers and it exits 0 |
| A local commit in `lor` between `ready` and `merge`, then `back` | Only the conversion is dropped. The commit is the base's tip again, and is not pushed |
| A local commit on `lor`'s conversion, unpushed and again pushed, then `back` | It stops for `lor`, names the commit and pushes nothing. After the two commands it gives, `back` exits 0, and the commit is on its branch only |
| Gone back after three merges, then the whole sitting again | Every step passes, on the same approvals |
| A push refused during `back` | The other six are undone, and a second `back` pushes it |
| The vault with another commit checked out | `merge` and `back` work |
| `[snapshots]` still in the configuration | `back` stops before it changes anything |

All of this was run on the final file. Two faults were rehearsed in round 2 only,
in code that has not changed: at a failing merge check `merge` stops, and passes
when run again; and it goes on to the next after a merge that kept its branch.

Round 2's rehearsal found one fault in the script: `git reset --keep` refused where
only a file's time had changed, which stopped `back`. It now refreshes first.

**After the install,** in round 2's home: an item in review got its verdict and
merged, and one being built was committed to, submitted, approved and merged,
neither taking the base in. A second clone worked after `git fetch` and
`atelier trust`.

Round 1's rehearsal, which the reviewer repeated, showed the rest: the released
`merge` refuses the conversion while an old root check fails and merges when it
passes; the new build then gives `status`, a pre-push with no forge, and a
listing by the server while the checkout's HEAD names an older branch; a branch
that edited `config.toml` conflicts; and the next item here merges with its
checks from `atelier.ts`.

```console
$ atelier merge                                    # released; adds atelier.ts and broken.txt
- merge check `test ! -e broken.txt` failed on the merged tree: exit 1
$ atelier merge                                    # broken.txt removed
Merged shop-4cw8 into main at 2e5e08f5de88.
$ atelier status                                   # new build, HEAD on an older branch, after `atelier trust`
You are impl. Read main at 2e5e08f5de88 and this clone's branches.
$ git push origin main                             # no forge
   4ce4d9e..2e5e08f  main -> main
$ curl -s 127.0.0.1:38123/api/repos | jq ...       # new server
{"name":"shop","slug":"shop","base":"main","base_tip":"1ceaf1635c44","error":null}
```

### Not checked

- The real `systemctl` restart, and snapshots, on this host.
- The six other repositories: I opened none. The list above is the lead's
  account of them, and `ready` checks it before anything merges.
- A real GitHub merge of this branch by the released binary.
- The full test suite, the rehearsal script and the controls: CI runs them on
  the pull request. No test runs `policy_sitting.sh`, which is used once. Here I
  ran the test files I touched and those that read what I changed, each whole,
  the type check and `scripts/ci-jobs.test.sh`, and all passed.

### Responses

- 1-w37o.1: fixed in 5c7c0fd534803a7725007092baae849320fa59bc
- 1-w37o.2: fixed in 5c7c0fd534803a7725007092baae849320fa59bc
