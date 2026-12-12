---
schema: atelier.item
schema_version: 3
id: atelier-lg09
title: Resolve the base once in the shared model so a branch cannot choose the policy that judges it
status: in_review
mission: atelier-lbf7
labels: []
priority: medium
blocked_by: []
implementers:
- thread:delegated-task:command%3Amcp%3Add30f13f-a8af-4a7f-b464-e4deb81d1afc%3Adelegate-task%3Af914e4f4-fa67-49eb-b336-66828e45ee93
ready: null
trivial: null
caused_by: null
created_at: 2026-12-12T06:15:05.626305720Z
---

## Goal

Every reader of a repository agrees on which commit is the base and which configuration is trusted, so a branch cannot choose the policy, slug or guidance that judges it.

## Done when

- [x] `@atelier/core` has one base resolution that `openRepository` and `openSession` build on and that other packages call. It reads the base's name and the repository's slug from the base tip's own configuration, never from the branch being read, and reads each ref directly, including a tracking ref that has no saved remote.
- [x] A missing ref and an unreadable one are told apart. An unreadable base tip or configuration fails closed with a `Problem` that names it; no caller falls back to the checkout's copy.
- [x] Tests in disposable repositories show a branch that edits the base name, the slug or the configuration does not change what the session selects, a fetched tip ahead of the local base is the one used, and an unreadable tip refuses. Each guard has a control that fails when it is removed.
- [x] The comparison with the Rust tool on real histories still shows no differences, or the Report lists each one as intended.

## Scope

`ts/packages/core` and its callers' signatures. An enabler split out of atelier-svrd after three review rounds found the same cause: the session and the workflow package each decided the base. atelier-svrd then deletes its own `effectiveBase` and `sessionProblem`.

## Report

Every reader now takes the base from one function, `resolveBase` in `@atelier/core`. `openRepository` and `openSession` build on it, so the session's base tip, slug, branch prefix and forge come from the base's own configuration at its tip, never from the branch the checkout has out. The function is exported for atelier-svrd's policy, guidance and validators and for atelier-2463's delivery. `ts/README.md` ("The shared contract") documents it.

### What landed

- `ts/packages/core/src/repository.ts`: `resolveBase(git)` returns a `Base`: `branch`, `tip`, `config`, `namedBy` (`clone config`, `forge` or `checkout`), `anchored` and `forge`. `openRepository` uses it, and the `RepositoryView` gains `base`. `configCommit` is now the base tip. `readConfig` tells an absent configuration from an unreadable one. The old `baseTip` helper, which read the configuration at HEAD, is gone.
- `ts/packages/core/src/git.ts`: `Git.ref` (a ref's commit, undefined only when the ref does not exist; an error naming the ref when its contents are malformed, it is a symbolic ref to nothing, or its target cannot be read), `Git.listRefs` (fails on a ref Git would skip as broken) and `Git.file` (undefined only when the tree lacks the file).
- No exported signature changed. `openRepository`, `openSession` and `readConfig` keep theirs, and `RepositoryView` only gains an optional field.

### Evidence for Done when

Run in `ts/`: `bun run typecheck` passes. `ATELIER_BASELINE=<Rust 0.11.0 debug build> bun test` gives 123 pass, 0 fail. 28 of them are in the new `packages/core/test/base.test.ts`.

1. One resolution that reads the base's name and slug from its tip and every ref directly. Tests: checking out a branch that edits the base's name, the slug, the branch prefix or the forge leaves `baseTip`, `configCommit` and `config` as the base's (four cases). The remotes' default branch names the base when the clone's config does not. With nothing naming it, the base is the checkout's and reports `anchored: false`. The remotes that count are named: those `git remote` lists, and the forge remote the local base names (`origin` when it names none), whose tracking refs are read even when it is not saved. A forge tip ahead of the local base is used whether it was fetched through a saved remote or straight into `refs/remotes/origin/master` with no saved remote, and both hold for a forge named `team/origin`. A saved `team/origin` names the base through its `HEAD`. Nothing else under `refs/remotes/` counts: origin's branches `feature/master` and `feature/HEAD`, symbolic or not, are not another remote's base, and neither is round 3's case, an unsaved `up` whose symbolic `HEAD` and nested symbolic `feature/HEAD` would have named a remote `up/feature`. In each the base, its slug and its records stay master's. A symbolic `HEAD` under an unsaved name does not name the base, and a newer base fetched into an unsaved name that is not the forge is ignored. A local base from before the project adopted a forge cannot hide the forge's tip. A local base strictly ahead is used.
2. Missing and unreadable are told apart and fail closed. A fetched base tip whose commit object is gone refuses the repository, and the error names the ref and the commit. A tracking ref with malformed contents, one that is a symbolic ref to a ref that does not exist, and one in a cycle of symbolic refs refuse the repository and name the ref. A remote-tracking copy that does not exist is simply absent. A base configuration the tree lists but Git cannot read refuses, on the local copy and on the forge's copy. Remotes naming different default branches, and a base whose own configuration names another base, are refused.
3. Controls, all rerun on the round-4 code. Each guard was removed in turn, and the base tests were run:
   - configuration read from the checkout's HEAD: 5 fail;
   - `atelier.base` ignored: 6;
   - remote default branches ignored: 3;
   - a guess between disagreeing remote defaults: 1;
   - the forge's tracking refs read only when the remote is saved: 5;
   - no default forge `origin` when the local base names none: 1;
   - the forge taken from the local copy only: 1;
   - the local base always used: 6;
   - a base whose configuration names another base accepted: 1;
   - an unreadable commit read as absent: 1;
   - an unreadable file read as absent: 2;
   - malformed tracking refs ignored, as `for-each-ref` does: 1;
   - symbolic refs Git does not list read as absent: 2;
   - a cycle of symbolic refs read as absent: 1;
   - remotes whose names hold a slash skipped: 2;
   - remotes guessed from refs ending in the base's name: 4;
   - default branches guessed from symbolic `HEAD` refs under any name: 1.
4. Real histories, rerun after the round-3 ruling. `bun scripts/compare.ts --baseline <Rust 0.11.0>` on read-only mirrors shows 0 differences in each of the six repositories: atelier at 02d006f03 (343 items, 432 refs), astromech at 0a5afbeed (286), buildbook at 1883ca7dd (158), cosplay-studio at e92456daf (38), demiurge at d2543f8da (90) and life-on-rails at cd6606260 (129).

### Round 1

Review 1-3ar0 asked for two fixes, both made in one commit.

- 1-3ar0.1: a malformed or dangling tracking ref was dropped by `git for-each-ref` and read as absent, so the local base was used. `Git.listRefs` now fails on Git's "ignoring broken ref" warning, and `Git.ref` asks `git symbolic-ref` about a name it cannot list, failing when it names a ref that does not exist.
- 1-3ar0.2: copies were found with a one-component glob and remote names holding `/` were skipped. Remotes now come from `git remote`, from every `refs/remotes/**/HEAD`, from any tracking ref ending in the base's name that no known remote owns, and from the local base's forge. Each copy is then read by its exact name.

### Round 2

Review 2-3m8g kept one finding and found one new one.

- 2-3m8g.1 (was 1-3ar0.1): Git also leaves a cycle of symbolic refs out of its listing, and `git symbolic-ref` then fails, which read as absent. `Git.ref` now asks `git symbolic-ref --no-recurse` whether the name exists as a symbolic ref at all, and refuses any symbolic ref that does not resolve to a commit.
- 2-3m8g.3: an ordinary remote branch whose name ends in `HEAD` invented a remote, and that remote's "copy" could become the base. A remote's default is now only a symbolic `HEAD` naming one of its own branches, and a `HEAD` under a saved remote belongs to that remote.

### Round 3

Review 3-nfi6 confirmed the symbolic-ref cycle fix and kept 3-nfi6.2: an unsaved remote found through its symbolic `HEAD` did not own the refs nested under it, so `up/feature/HEAD` invented a remote whose `feature/master` became the base. Three rounds had found three variants of a guessed remote becoming the trusted base. The lead ruled (`.atelier/missions/atelier-lbf7/notes.md`, 2026-12-12, and architecture.md "One base") to stop guessing. `resolveBase` now reads only named remotes: those `git remote` lists, and the forge the local base names (`origin` by default). The discovery loops and the ownership logic that existed only for them are deleted. The tests that only exercised discovery (an unsaved `team/origin` naming the base through its `HEAD`) are dropped, and round 3's case is now a test that the nested refs are ignored.

### Limitations

- When nothing outside the branches names the base (no `atelier.base`, no remote default branch), the checkout's configuration still names it, as before, and `Base.anchored` is false. Readers that need trusted policy must refuse then; atelier-svrd does. Requiring an anchor for every read would break `status` in a fresh `git init` repository.
- A ref whose commit cannot be read fails with a `GitError` that names it, not a `ConfigError`. Both refuse the open.
- A fetch into a remote name that is neither saved (`git remote`) nor the forge the local base names is ignored, as the lead ruled: its copy of the base, and its `HEAD`, count for nothing. Save the remote with `git remote add` for it to count.
- Before the base is known, a remote's `HEAD` names the base only for saved remotes and `origin`, not for an unsaved forge under another name; `atelier.base` names it then.
- `scripts/history.ts` and `scripts/replay.ts` still read configuration per historical revision, which is right for replaying history.

### Responses

- 1-3ar0.1: fixed in 2c1115a635c789cee965bb16371aea75a69c16db
- 1-3ar0.2: fixed in 2c1115a635c789cee965bb16371aea75a69c16db
- 2-3m8g.1: fixed in e0c132c503db69a6a86fda24902326a5258dfe21
- 2-3m8g.3: fixed in e0c132c503db69a6a86fda24902326a5258dfe21
- 3-nfi6.2: fixed in 4cefca29ab5a8bdeed050ace7e6555460851050a
