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
- thread:delegated-task:command%3Amcp%3A9a608d33-fc40-494b-a503-a32a4760df64%3Adelegate-task%3A0fd8e73f-fb15-4012-bfc6-f6a5cb6e7a5c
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
rehearsed, unchanged since `ff2b3ab24`, with the released binary and no stand-in for
any `atelier` command.

**Since the approval,** the script changed three times. The two deferred findings take
no `atelier respond`, so they are answered here.

| Point | What was wrong | Now | Commit |
| --- | --- | --- | --- |
| `2-vf41.3` | `back` could discard, or push, a commit that was not the conversion | It drops only an unpushed conversion with nothing on top, and never commits or pushes | `9b40de325`, then `17b3bfa6e` |
| `2-vf41.4` | `ready` did not look for uncommitted changes in the branches' worktrees | It looks in both | `9b40de325` |
| second reader | `back` said "Nothing to undo" for a base with neither file | It goes by the missing `config.toml` | `9b40de325` |
| second reader | A policy with a wrong base was found only after the install | The new build reads every policy in `ready` | `9b40de325` |
| second reader | A failed server restart was skipped by the next `back` | `back` goes by what the server answers | `9b40de325` |
| lead, 1 | `install` could pass a clone that neither build accepts, when the remote had moved | It fetches, and runs the new build in each real clone before it replaces anything | `17b3bfa6e` |
| lead, 2 | `back` had grown into a rollback service, and made and pushed commits | It does three things, and prints the rest | `17b3bfa6e` |
| lead, 3 | A failed build, a moved vault and a base that never had a `config.toml` gave no next step | Each stops with a sentence, and so does any other command that fails | `17b3bfa6e` |
| lead, last 1 | The printed commands removed a leftover undo worktree with whatever it held | They remove it without `--force`, and say what to do when Git refuses | `ff2b3ab24` |
| lead, last 2 | A fetch between `install`'s check and `atelier trust` left a refused clone behind a success | `install` asks the installed build again after the trust, and stops | `ff2b3ab24` |
| lead, last 4 | A failed fetch gave no next step | It says to mend the remote or the network and run the step again | `ff2b3ab24` |

**When that second check fails, `install` also puts the released executables
back.** The lead did not ask for it. Without it the next command it names would not
work: `ready` and `merge` refuse to run once the new build is installed.

**How the declared base and forge are read:** the new build compares them with
Git's itself, but only at the base's tip; `atelier check --at <branch>` accepts a
wrong one. In `ready` the prepared commit is not the base's tip yet, so the script
runs that build's `status` and `check` in a throwaway shared clone where it is. In
`install` it runs them in the real clones, with `ATELIER_TRUST_EXTENSIONS=1`. The
build compares the forge's remote, not its provider, and cannot tell that a forge
was left out. The throwaway clone has no remote but `origin`, so `ready` refuses a
forge on another one.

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
4. **Before `push`, going back is one command and touches no remote,** except for
   this repository, which GitHub merges. **After `push`, it is commands that `back`
   prints** and someone runs, looking at what else is on each base: two of those
   pushes deploy live sites. Each repository undone that way needs a new item to
   convert again.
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
passed on this item's pull request. **Nobody pushes any of the seven bases during the
sitting.** `ready` checks the rest: 3 GB of memory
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
| `install` | 7 to 16 s, with a build | under 30 s |
| `server`, `push`, `check` | 7 s together | under a minute |

So `buildbook` is out for about eight minutes, `worldcrafter` for about two, and
`lor` for under one.

### Going back

`bash ~/.cache/atelier-ts-sitting/sitting.sh back`, from any point. It never
commits and never pushes. It does three things:

1. It puts the released build and server back, and goes by the commit the server
   answers with.
2. It drops a conversion that was never pushed, has nothing on top and sits on the
   remote's tip, and restores its item branch.
3. For every other one it changes nothing, lists what is only on the base, only on
   the remote, and staged, prints the commands, and exits with a failure that names
   what remains.

Then it runs the released `atelier check` in every repository, and counts a refusal
as not undone. After running what it printed, run it again: it exits 0 when the
released build accepts all seven. `back <name>` does one repository alone, which is
the way on when a remote moves between `ready` and `install`.

This repository is always the printed kind. For a conversion that was pushed the
commands are, here for `lor`:

```bash
(
set -e; export ATELIER_SKIP='going back to the TOML policy files'
git -C '~/projects/life-on-rails' worktree add --detach '~/.cache/atelier-ts-sitting/undo-lor' origin/main
git -C '~/.cache/atelier-ts-sitting/undo-lor' revert --no-commit -m 1 <the conversion>
git -C '~/.cache/atelier-ts-sitting/undo-lor' checkout HEAD -- .atelier/items   # the delivery records stay
git -C '~/.cache/atelier-ts-sitting/undo-lor' commit -m 'Go back to the TOML policy files' -m 'Reverts <the conversion>, but not its records.'
undone=$(git -C '~/.cache/atelier-ts-sitting/undo-lor' rev-parse HEAD)
git -C '~/projects/life-on-rails' merge --ff-only $undone
# This push deploys the live site.
git -C '~/projects/life-on-rails' push origin $undone:refs/heads/main
git -C '~/projects/life-on-rails' worktree remove '~/.cache/atelier-ts-sitting/undo-lor'
)
```

They work in a worktree of their own, so nothing staged or on top goes out with the
revert. The merge comes before the push because the released push hook cannot read
a converted base, and refuses even with `ATELIER_SKIP`; the rehearsal found that.
Where the base has commits of its own, the merge is an ordinary one and they stay
unpushed. If something staged is in its way, the commands stop there.

**Known limit:** if the local base and the remote each took the TOML files away in a
commit of their own, the printed merge keeps the local deletion and the older push
hook then refuses the push. Reset the local base to the remote's tip first (`git
reset --keep origin/<base>`, noting the commit it leaves), then run `back <name>`
again and what it prints.

A clone of its own that had already advanced to a conversion, such as `lor`'s
second one, must fetch and advance its base again after the revert.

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
$ sitting.sh back
The released server answers, built from e36794a426d4.
== buildbook
Nothing was changed here. The conversion is 1b3957be8407, on origin/main.
To undo it, look at those first, then run:
...
STOPPED: not undone: buildbook worldcrafter astromech cosplay-studio vault lor atelier. Run what is printed above for each, or mend it, and run back again.
```

**Stopped after each merge,** with `ready` run again before the next: each
`ready` and `merge` exited 0. After the install, `merge` and `ready` refuse.

**Back from every point,** each from a copy of the home at that stop:

| Stopped after | Dropped | Printed | Nothing to undo | `back` exits |
| --- | --- | --- | --- | --- |
| nothing, or `ready` | 0 | 0 | 7 | 0 |
| `buildbook` | 1 | 0 | 6 | 0 |
| `worldcrafter` | 2 | 0 | 5 | 0 |
| `astromech` | 3 | 0 | 4 | 0 |
| `cosplay-studio` | 4 | 0 | 3 | 0 |
| the notes vault | 5 | 0 | 2 | 0 |
| `lor` | 6 | 0 | 1 | 0 |
| this repository, `install`, `server` | 6 | 1 | 0 | 1 |
| `push` | 0 | 7 | 0 | 1 |

`back` took at most 7 s and changed no remote. The released `check` and `status`
then passed in every repository but those printed. After `push`, every ref, index,
worktree, setting and uncommitted change of the seven clones, and every remote, was
the same after `back` as before it. The printed commands, run as they are, then
ended with `back` exiting 0, the released build accepting all seven, each base equal
to its remote with the files it had before, and the vault's unsaved note there.

**What goes wrong, on purpose:**

| Fault | What happened |
| --- | --- |
| A branch misnamed and not in `notes.md`, unsaved work on a base, a base ahead of its remote, the vault's base moved past its branch | `ready` names all of them, and nothing is taken over |
| An uncommitted change in `astromech`'s branch worktree | `ready` names that worktree, and nothing is taken over |
| The vault's policy names `master`, and `buildbook`'s the forge remote `upstream` | `ready` names both, with what Git says; nothing is taken over or installed |
| An item that is not approved | `ready` stops at its gate, and `merge` refuses to start |
| The vault's base moves after `ready` | `merge` stops, and says to rebase the vault's branch and run `ready` again |
| A base not converted when `install` runs | "nothing was installed" |
| A converted base that names `master` when `install` runs | `install` names it, and nothing is installed |
| `lor`'s remote moves, after `ready`, to a converted commit whose policy names `master` | `install` names it, and no clone, remote or executable has changed |
| `lor`'s remote moves to an ordinary commit | The same. Then `back lor`, its two printed commands, `ready`, `merge`, `install`, `server`, `push` and `check` all pass, on the same approval |
| `lor`'s remote moves and a `git fetch` lands after the executables are replaced: to a commit with no `atelier.ts`, and to one that names `master` | `install` names `lor`, puts the released executables back and exits 1. After the first, `back lor`, its commands, `ready`, `merge`, `install`, `server`, `push` and `check` all pass. The second is the known limit, and its way by hand ends with `back lor` exiting 0 |
| After `push`, a leftover undo worktree with an edited file and a new one; and a clean one | The printed commands stop at Git's refusal, both files are there, and nothing was committed or pushed. A clean one is removed and the undoing goes through |
| The build fails in `install`, or a remote cannot be fetched | It says so and what to do next, and the released build is still there |
| The vault's base with neither file, unpushed, and again pushed | Dropped; and printed. The released build accepts it after each, and the unsaved note is there |
| `daemon-reload` or `restart` fails in `back`, or the server is stopped and does not start | `back` says what the server answers and exits 1, each time it is run; once `systemctl` works, the released server answers |
| Before `push`: files staged in the vault, a commit on top of `lor`'s conversion titled like the undo, one below `buildbook`'s, `astromech`'s remote ahead | `back` changes none of the four and prints commands. After them it exits 0: nothing was published, the vault's staged and unsaved text is as it was, and both commits are on their bases |
| After `push`: the same staged files and commit, and `buildbook`'s local base behind | `back` changes nothing. After the commands it exits 0, and neither the vault's text nor the commit is on a remote |
| A `config.toml` the released build cannot parse, and a base where no commit ever had one | `back` names both as not undone, and exits 1 |
| The vault with another commit checked out | `merge` and `back` work |
| `[snapshots]` still in the configuration | `back` stops before it changes anything |

On the final file, `ff2b3ab24`, these were run: the straight run, the two rows on a
fetch after the replacement and a leftover worktree, `back` after `push` with its
commands, and the failed fetch. The rest was run on `17b3bfa6e`, which it differs
from only in those three changes. Two faults were rehearsed in round 2 only, in code
that has not changed: at a failing merge check `merge` stops, and passes when run
again; and it goes on to the next after a merge that kept its branch.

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
