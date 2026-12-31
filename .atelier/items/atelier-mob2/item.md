---
schema: atelier.item
schema_version: 3
id: atelier-mob2
title: Move every tracked repository on the first host to atelier.ts in one pass, and delete the TOML files
status: changes_requested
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

This branch converts this repository and is ready to be approved. It must not
merge before the sitting: its merge is the first step nobody can use a clone
after. Nothing real was merged, installed, trusted or restarted.

The six other repositories' changes are not prepared yet. The mission's
`notes.md` is to name each one before the sitting, and the sitting's first
check stops if one is missing. The tick on that line stands for the how, below,
and not for those changes.

### What would stop the sitting as planned

1. **A fresh agent could not have made the merges.** `merge` lets only an
   item's holder or its mission's lead merge it. A dry run stopped at the last
   merge for that reason, with the other clones already unusable. Step 0 below
   takes each item over with `atelier start <id>`, which keeps its approval.
2. **No converted base can be pushed until the new build is installed and the
   clone trusted.** The released pre-push hook refuses every push there. So the
   five repositories with no forge are pushed after the install, from the clone
   that merged, since the hook passes only merges that clone recorded.
3. **`atelier --version` cannot tell the builds apart.** Both print 0.13.0.
   Step 6 compares checksums, and the server's `built_from`.
4. **`astromech`'s CI needs its own change in the same pull request,** if it
   still installs a pinned `atelier`: an older one fails on a tree with no
   `config.toml`. The pin can already move to a commit of `master` from
   `0d839dc10` on, with `ATELIER_TRUST_EXTENSIONS=1`. I did not open that
   repository; I know this only from the workflow template the November kit
   gave it, `scripts/cutover/astromech-atelier.yml`.
5. **Turning on `[snapshots]` sends every repository the server serves,**
   private ones included, to the receiver: item and mission titles, not record
   text. That belongs to `atelier-94jg`, whose lead should know it.

What the plan had wrong, with no effect on the order:

- A branch that forked before the conversion does **not** have to take the base
  in before it merges (`architecture.md`, "What atelier-sff0 built"). An
  approved one merged as it was. It must only where it changed a deleted file,
  which is a conflict, and before `atelier check` passes in its checkout.
- The bundled `procedure/implementation` no longer names
  `atelier-component.toml`: atelier-sff0 had changed it. Only the installed
  0.13.0 still prints the old text.
- The revert cannot go through `atelier merge` with either build. See Going
  back.

### The lines

| Line | Shown by |
| --- | --- |
| Rehearsal with the released binary | Rehearsal, below |
| Bundles | The bundles, below. The lead took and verified them |
| Converter, tested on each shape | `scripts/cutover/convert_policy.ts` and `ts/packages/cli/test/convert-policy.test.ts`, 15 tests |
| This repository's files and tests deleted, `atelier check` passes | What was deleted, below. The build of this branch prints "Every record reads. The atelier.ts of the checkout is valid (2 components)." and exits 0, with and without `--at HEAD` |
| The six other repositories | The six other repositories, below, for how. Naming them in `notes.md` is the lead's and is still to do |
| The order of the sitting | Below |
| Converter beside the cutover kit | It was written in `scripts/cutover/` and never was in `ts/scripts/`, so the "in `ts/scripts/`" of the third line is not literally true. `decisions.md`, 10, decides the place |
| Documents, `atelier-oz72`, `atelier-qnjx` | `AGENTS.md`, `docs/product.md`, `docs/upgrade.md`, `docs/design.md`, and also `README.md`, `ts/README.md`, `CHANGELOG.md` and the kit's README. `atelier-oz72` was dropped already. `atelier-qnjx` still waited on it, since a dropped blocker keeps blocking; the lead cleared that on `master` |

**The lead reshaped the line on the six repositories.** It asked this Report to
name six changes that can only be made with this converter, and to call them
reviewed before this item is. A second implementer prepares them while this
item is reviewed, and this Report is fixed before they exist, so the lead's
`notes.md` names them.

### The bundles

The lead took all seven at 2026-12-31T14:13Z, before any conversion commit (the
first, this branch's `e88a7fc14`, is of 14:20Z), with `git bundle create --all`
in each repository's main clone. They are in
`~/backups/atelier-a7yt-cutover-2026-12-31/` on the first host, with a
`SHA256SUMS` file. These are the lead's results. I saw the seven files there and
did not verify them again.

| Repository | Bundle size | Refs | `git bundle verify` |
| --- | --- | --- | --- |
| `atelier` | 363 MB | 4,659 | okay |
| `astromech` | 211 MB | 2,194 | okay |
| `buildbook` | 114 MB | 3,052 | okay |
| `cosplay-studio` | 2.9 MB | 165 | okay |
| `worldcrafter` | 29 MB | 2,910 | okay |
| `lor` | 102 MB | 2,505 | okay |
| the notes vault | 357 MB | 2,529 | okay |

A bundle holds every ref, a stash included, and no uncommitted file. Four of the
clones had one uncommitted path each when the bundles were taken, and those four
are in no bundle.

### The six other repositories

Each change is made on its own item's branch, in a checkout of that repository.
`$W` is a checkout of this branch, built with `cd ts && bun install
--frozen-lockfile && bun run build`.

```bash
bun $W/scripts/cutover/convert_policy.ts .      # writes atelier.ts, prints a `git rm` and the old comments
# read atelier.ts, carry over by hand each comment worth keeping, and run the printed `git rm`
git add atelier.ts && git commit                # the hooks are still the released build's, and pass on such a branch
ATELIER_TRUST_EXTENSIONS=1 $W/ts/dist/atelier check --at HEAD      # "Every record reads.", "... is valid", exit 0
```

`--at HEAD` is needed: without it the new build refuses, since the base has no
`atelier.ts` yet. Do not run `atelier trust` there before the sitting.

### The converter

`bun scripts/cutover/convert_policy.ts <checkout>` writes `atelier.ts`, deletes
nothing, and prints the `git rm` for the same commit and the old files'
comments, which it does not carry over.

| Shape | What it writes |
| --- | --- |
| No forge, checks or components | `defineProject({ slug, base })` and nothing else |
| Forge with CI | `forge: { provider, remote, ciWorkflow }` |
| Branch prefix with a slash | `branchPrefix`, as it was |
| One or six checks, with redirects, quotes and `:!` | `checks: [{ run }]`, in order, each command the same string |
| Components | `component({ name, dir, ... })` for each, every descriptor field kept |
| `atelier.ts` with only `export const workflows` | The same file, `const workflows`, and `export default defineProject({ slug, base, workflows })`. `atelier eval` then lists the kind |

It refuses, and writes nothing, where `atelier.ts` already has a default export
or has no record kinds; for a field it does not know; for a base or forge
remote other than the one Git names in that clone; for a `workflow.toml`; and
for a component check that never ran because `components` was off.

**The two readings are compared field by field.** The test takes the released
reader's own source from `e36794a42`, the commit the running server reports it
was built from, gives it the TOML, and compares its config, root checks and
components with what this build's loader takes from the converted file. I broke
the converter six ways (checks reversed, `cwd`, `branch_prefix`, `setup` or
`ci_workflow` dropped, a command altered), and each failed at least one test.
The test needs this repository's history, which CI's `ts` job fetches.

A component whose directory held only its descriptor has no directory once that
is deleted, and `check` says so.

### What was deleted, and what still names the old files

Deleted: `.atelier/config.toml`; `ts/atelier-component.toml` and
`evals/agent-factory/atelier-component.toml`; the comparison test in
`project.test.ts` and the one in `dogfood.test.ts`; and both names in the
`watch` list, `scripts/ci-jobs.sh` and its test. The converter took their place
in those three, since a test in `ts/` runs it.

`git grep` over `ts/packages/*/src` finds none of the three names as a policy
file; the hits are the server's own `config.toml`. What still names them, on
purpose: the converter and its test; `docs/upgrade.md`, `docs/product.md`,
`docs/design.md` and `README.md`, which say how to convert; dated decisions in
`docs/design.md`, `CHANGELOG.md`, `docs/rust-differences.md` and `ts/README.md`'s
differences from Rust, which are history; the rest of `scripts/cutover/`, which
converts to the Rust tool's form; and recorded eval results and scenarios.

### The order of the sitting

Run it in one Bash session, in a T3 thread of its own. I ran steps 0 to 3, 5
and 6 as written, in a scratch home with this repository's real branch, two
repositories with no forge, and a stand-in for GitHub, as a thread that held
none of the items. The first check in step 0 came later: I ran it alone, against
a made-up `notes.md` and a stand-in for `atelier gate`, and it caught an unnamed
item and an unapproved one. Step 4's restart was not run: `service-install.test.ts`
covers the script, and this host's configuration parses with this build's
reader, with and without `[snapshots]`.

**How this host is installed**, read only: `~/.local/bin/atelier` and
`~/.local/bin/atelier-server` are what `ts/scripts/install.ts --prefix ~/.local`
writes. The service runs a second copy of the server, in
`~/.local/share/atelier-server/`, which `ts/service/install.sh` writes and
restarts.

**Before it**: all seven changes approved and named in `notes.md` with CI passed on this one's and
`astromech`'s, the bundles taken, about 3 GB of memory free, and no agent in
the middle of a command. Each base checkout must have no uncommitted change.

```bash
# 0. Settings, and the listing before. `dir` is the clone each branch is in; `branch` the prepared, approved item branch.
set -u
A=~/projects/atelier
declare -A dir branch
dir[atelier]=$A
# dir[astromech]=... dir[buildbook]=... dir[cosplay-studio]=... dir[worldcrafter]=... dir[lor]=... dir[vault]=...
branch[atelier]=atelier-mob2
# branch[astromech]=... and so on
quiet="astromech buildbook cosplay-studio worldcrafter lor vault"   # the slowest merge first, the busiest repository last
all="atelier $quiet"
keep=~/.local/share/atelier/before-atelier-ts
base() { basename "$(git -C "${dir[$1]}" symbolic-ref refs/remotes/origin/HEAD)"; }
listing() { curl -s http://127.0.0.1:3780/api/repos | jq -r '.repos[] | [.name, .slug, .error] | @tsv'; curl -s http://127.0.0.1:3780/api/programs | jq -r '.repos[] | "program source " + .'; }
# First check: the mission's notes.md names every slug with its item, on one line, and each item may merge.
git -C $A fetch -q; missing=
for r in $all; do
  name=$r; [ $r = vault ] && name="notes vault"
  git -C $A show origin/master:.atelier/missions/atelier-a7yt/notes.md | grep -F -- "$name" | grep -F -- "${branch[$r]##*/}" || missing="$missing $r"
  (cd "${dir[$r]}" && atelier gate "${branch[$r]##*/}") || missing="$missing $r"      # exit 0 only for an approved item that may merge
done
echo "not named, or may not merge:${missing:- none}"      # go on only at "none"
listing > ~/.cache/listing-before; cat ~/.cache/listing-before
# Only an item's holder or its mission's lead may merge it, so take each over. Its approval stays.
for r in $all; do (cd "${dir[$r]}" && atelier start "${branch[$r]##*/}" | head -1; atelier gate "${branch[$r]##*/}" | head -3; echo "$r: base $(base $r), $(git status --porcelain --untracked-files=no | wc -l) changed files"); done

# 1. Save what is installed.
mkdir -p ~/.local/share/atelier && mkdir $keep && mkdir $keep/service
cp ~/.local/bin/atelier ~/.local/bin/atelier-server $keep/
(cd ~/.local/share/atelier-server && cp atelier-server t3 notify-mail $keep/service/)
cp ~/.config/systemd/user/atelier-server.service $keep/unit

# 2. Merge each with the released binary, this repository last. After a stop, mend it and run this again: it skips what merged.
stopped=
for r in $quiet atelier; do
  git -C "${dir[$r]}" show-ref -q --verify "refs/heads/${branch[$r]}" || continue
  (cd "${dir[$r]}" && atelier merge "${branch[$r]}") || { stopped=$r; break; }
done
echo "stopped at: ${stopped:-nowhere}"       # go on only at "nowhere"; exit status 3 of a merge means CI is not done

# 3. Install the command from the merged commit, and trust every clone at once.
cd $A && git switch -q master && git status -sb --untracked-files=no | head -1   # "## master...origin/master"
(cd ts && bun scripts/install.ts --prefix ~/.local)
for r in atelier $quiet; do (cd "${dir[$r]}" && atelier trust); done

# 4. The server.
# atelier-94jg: the receiver file goes here, written by that mission's lead (see below).
# Only once that file exists, add the table at the end of the configuration:
#   printf '\n[snapshots]\ncommand = ["~/.local/bin/atelier", "snapshot", "--send"]\n' >> ~/.config/atelier-server/config.toml
$A/ts/service/install.sh --no-build        # copies the server built in step 3, restarts atelier-server.service, waits for its answer
listing > ~/.cache/listing-after; diff ~/.cache/listing-before ~/.cache/listing-after && echo "the same repositories"
curl -s http://127.0.0.1:3780/api/repos | jq -r .built_from; git -C $A rev-parse master     # the same commit twice

# 5. Push the base of each repository with no forge, from the clone that merged. astromech and atelier merged on GitHub.
for r in $quiet; do [ $r = astromech ] || git -C "${dir[$r]}" push origin "$(base $r)"; done

# 6. The host criterion.
sha256sum ~/.local/bin/atelier $A/ts/dist/atelier | cut -c1-16                    # the same twice
for r in $all; do
  b=$(base $r); echo "== $r"
  git -C "${dir[$r]}" ls-tree -r --name-only "$b" | grep -E '^(atelier\.ts|\.atelier/(config|workflow)\.toml)$|(^|/)atelier-component\.toml$'   # atelier.ts alone
  (cd "${dir[$r]}" && atelier check --at "$b" && atelier status | head -1)      # "Every record reads.", "... is valid", "You are ... Read <base> at ..."
  m=$(git -C "${dir[$r]}" log --first-parent --format='%H %s' "$b" | grep -m1 "Merge ${branch[$r]##*/}:" | cut -d' ' -f1)
  git -C "${dir[$r]}" diff --stat "$m^1" "$m" -- .atelier/items .atelier/missions   # the conversion's own item and its reviews
done
(cd "${dir[vault]}" && atelier eval 'Object.keys(inspect().workflows)')      # its record kinds
# atelier-94jg: that mission's live check goes here.
```

Then find the other clones on the host, and in each run `git fetch` and
`atelier trust`. A worktree needs nothing: it shares its clone's setting.

```bash
find ~ -xdev -path '*/hooks/pre-commit' -type f -exec grep -l 'atelier check' {} + 2>/dev/null
```

The last check of the **host** criterion is the next item that merges in this
repository: its merge commit must list the two `cd ts && ...` commands under
"These merge checks passed on this tree". The rehearsal shows one.

**"The server lists each"** is read by the lead's ruling as: the server lists
every repository it listed before the sitting (this repository, `astromech`,
`worldcrafter`, `lor` and `cosplay-studio`) and still reads the notes vault as a
programme source. `buildbook` and the notes vault are converted but were never
served, and the sitting does not change which repositories are.

**Snapshots (`atelier-94jg`).** `[snapshots]` is a table of its own in
`~/.config/atelier-server/config.toml`, so it goes after the top-level keys; the
end of the file is right. It is read only at a restart, so adding it later costs
one more `systemctl --user restart atelier-server`. The feature also needs the
new `~/.local/bin/atelier` (step 3), `atelier trust` in each served clone (step
3), and `~/.config/atelier/snapshot-receiver.toml`, readable by its owner only
and outside any Git repository. That directory is in none. With the table and
no file, each send fails and is logged. Going back needs the table taken out:
the released server refuses a key it does not know.

**What cannot be used, and for how long**

- A converted clone, from its merge to its `atelier trust`: every command but
  `atelier setup`, commits on the base, and every push. A commit on a branch
  that still has `config.toml` works. A merge says "Could not finish the local
  cleanup", which is expected.
- A repository not yet converted, from the install until it is: everything,
  commits and pushes included. So nothing may be installed after a stop.
- The server, from the first merge to its restart: up, with an error in place
  of each converted repository.

| Step | Measured here | Expected in the sitting |
| --- | --- | --- |
| 0, 1 | 1 s | under a minute |
| 2 | 5.5 s for three | about 5 s for this repository, 1 s and its own checks for each of the others. CI must have passed before |
| 3 | 1.3 s | under 10 s |
| 4 | not run | 5 to 30 s |
| 5, 6 | 3 s | under a minute |

The clones are unusable for steps 2 and 3 only. So the slowest merges go first,
while nothing waits on them, the repository where agents are working goes last
of the six, and this one, which the install needs, goes after it. Trusting
before the server's restart keeps the restart out of the gap.

### Going back

`docs/upgrade.md`, "Going back to the TOML files", has the same with its
reasons. Rehearsed below in this repository, with a later item merged on top.

```bash
# The released binaries and server, from step 1. Take [snapshots] out of the configuration first.
share=~/.local/share/atelier-server
for f in atelier atelier-server; do cp $keep/$f ~/.local/bin/$f.new && mv -f ~/.local/bin/$f.new ~/.local/bin/$f; done
for f in atelier-server t3 notify-mail; do cp $keep/service/$f $share/$f.new && mv -f $share/$f.new $share/$f; done
cp $keep/unit ~/.config/systemd/user/atelier-server.service
systemctl --user daemon-reload && systemctl --user restart atelier-server.service
# Each conversion, by hand: the released merge cannot read the base, and the new one refuses a tree without atelier.ts.
for r in $all; do
  cd "${dir[$r]}" && b=$(base $r) && git switch -q $b && git pull -q --ff-only || break
  m=$(git log --first-parent --format='%H %s' | grep -m1 "Merge ${branch[$r]##*/}:" | cut -d' ' -f1)
  git revert --no-commit -m 1 "$m" && git checkout HEAD -- .atelier/items || break     # the records stay
  ATELIER_SKIP="going back to the previous release" git commit -qm "Go back to the TOML policy files"
  ATELIER_SKIP="going back to the previous release" git push origin "$b"
  atelier status | head -1; atelier check
done
(cd "${dir[vault]}" && atelier trust)     # the released eval does not count the trust the new build wrote
```

This repository's `master` is not protected, so the push passes. I did not
check whether the others are.

### Rehearsal

`released` is `~/.local/bin/atelier` 0.13.0, `new` the build of this branch, and
"install" is a change of `PATH`, so the Git hooks change with it. The records
are scratch ones. Output is cut to what matters.

**A repository with no forge, one check `test ! -e broken.txt`, released.**

```console
$ atelier merge                                    # the change deletes config.toml, adds atelier.ts and broken.txt
`merge` refused; nothing changed.
- merge check `test ! -e broken.txt` failed on the merged tree: exit 1
$ atelier merge                                    # broken.txt removed
1 of 1 merge checks passed.
Merged shop-4cw8 into main at 2e5e08f5de88.
Deleted shop-4cw8.
Could not finish the local cleanup: 2e5e08f5... has no .atelier/config.toml: this is not an Atelier repository
  exit 0
```

**The released binary in that clone, before the install.** `status`, `check`,
`list`, `show`, `start`, `guide`, `prune`, `merge` and `trust` each print
"2e5e08f5... has no .atelier/config.toml: this is not an Atelier repository" and
exit 1. `setup` and the post-checkout hook still work.

```console
$ git commit                                       # on the base
Atelier's pre-commit hook refused this commit; nothing was committed.
$ git commit                                       # on a branch that forked before
  exit 0
$ git push origin main                             # and the same for a branch
2e5e08f5... has no .atelier/config.toml: this is not an Atelier repository
error: failed to push some refs
```

**The new build, HEAD on a branch from before the conversion.**

```console
$ atelier status
this clone has not trusted atelier.ts, so none of it was run: read it at 2e5e08f5de88, then run `atelier trust`
$ atelier trust
This clone now runs atelier.ts, and any handlers it has, from its base main (at 2e5e08f5de88), there and as main moves.
$ atelier status
You are impl. Read main at 2e5e08f5de88 and this clone's branches.
$ atelier check
Every record reads.
The checkout has no atelier.ts:
  atelier.ts: it is missing: this branch forked before the base had one, so merge the base into it
  exit 1
$ atelier setup                                    # the hooks the released setup installed
Atelier's Git hooks are in <scratch>/shop/.git/hooks already; nothing changed.
$ git push origin main                             # no forge
   4ce4d9e..2e5e08f  main -> main
$ git push origin main                             # after a commit made by hand
The push is refused by Atelier's pre-push hook: main takes only the merges `atelier merge` made in this clone
```

So `atelier setup` need not run again. With the base merged in, `atelier check`
passes on that branch, and it merged and was pushed.

**The new server**, from `ts/dist/`, on port 38123 with its own configuration,
while the checkout's HEAD named a branch that holds only `config.toml`; the
second time through `roots`. The released server, given the converted
repository, lists it with the error "has no .atelier/config.toml".

```console
$ curl -s 127.0.0.1:38123/api/repos | jq ...
"e88a7fc14aad"
{"name":"shop","slug":"shop","base":"main","base_tip":"1ceaf1635c44","error":null}
{"name":"shop","slug":"shop","error":null}
```

**Another clone, with the new build.**

```console
$ atelier status                                   # it has only config.toml, as a clone nobody converts
4ce4d9eeecd5 has no atelier.ts: this is not an Atelier repository there
$ git commit                                       # refused with the same line, and so are check, trust and a push
$ git fetch && atelier status
this clone has not trusted atelier.ts, so none of it was run: read it at 1ceaf1635c44, then run `atelier trust`
$ atelier trust && atelier status                  # both pass
```

`atelier guide` still prints the bundled guidance there. A clone with no
`origin/HEAD` needs `atelier trust` with the base checked out, which records it.

**Branches approved before the conversion, base not taken in, new build.**

```console
$ atelier merge tee-36q7
Merged tee-36q7 into main at 24a7e0c7d36d.
$ atelier merge tee-8s3n                           # it had edited config.toml
- tee-8s3n conflicts with main in .atelier/config.toml: merge main into it, resolve, commit, and merge again
```

**This repository's branch**, in a clone, through the test suite's stand-in for
`gh`. The review and the CI run were made up; the merge checks ran.

```console
$ atelier merge                                    # released
2 of 2 merge checks passed.
The forge merged pull request #1 of atelier-mob2 into master.
Could not finish the local cleanup: 473d0631... has no .atelier/config.toml: this is not an Atelier repository
$ git diff --stat origin/master^1 origin/master -- .atelier/items .atelier/missions
 .atelier/items/atelier-mob2/item.md
 .atelier/items/atelier-mob2/reviews/1-9zga.md
$ atelier trust && atelier check                   # new
The atelier.ts of the checkout is valid (2 components).
$ atelier merge                                    # new, the next item
2 of 2 merge checks passed.
$ git log -1 --format=%B origin/master
These merge checks passed on this tree:
- cd ts && test -f bun.lock && bun install --frozen-lockfile
- cd ts && bun install --frozen-lockfile && bun run typecheck
```

**Going back there**, with that later item on top, and in a repository with
record kinds.

```console
$ git revert --no-commit -m 1 473d0631 && git checkout HEAD -- .atelier/items      # no conflict
$ git push origin main                             # without a reason, in the no-forge repository
The push is refused by Atelier's pre-push hook
$ ATELIER_SKIP="..." git commit ... && ATELIER_SKIP="..." git push origin master
   17f11c023..b47a9cef3  master -> master
$ atelier check                                    # released
Every record reads.
Every component descriptor in the checkout validates (2 components).
$ atelier eval 'Object.keys(inspect().workflows)'  # released, trust written by the new build
`eval` refused: this clone has not trusted `kinds`'s project code
$ atelier trust && atelier eval 'Object.keys(inspect().workflows)'
[ "note" ]
```

### Not checked

- The step 4 restart and the snapshot sending, on this host.
- Any of the other six repositories. The shapes are the lead's account of them.
- A real GitHub merge of this branch by the released binary. The stand-in
  answers `gh` as the test suite has it.
- The full test suite, the rehearsal script and the controls: CI runs them on
  the pull request. Here I ran `convert-policy`, `project`, `dogfood`,
  `guidance` and `public-files`, each file whole, the type check and
  `scripts/ci-jobs.test.sh`, and all passed.
