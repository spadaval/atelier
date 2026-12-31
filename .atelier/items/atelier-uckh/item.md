---
schema: atelier.item
schema_version: 3
id: atelier-uckh
title: Read slug, base, forge and root merge checks from atelier.ts at the base's tip, in every command
status: approved
mission: atelier-a7yt
labels: []
priority: high
blocked_by: []
implementers:
- thread:delegated-task:command%3Amcp%3A327da20f-2e5e-42d4-8452-5b5cbb87ed56%3Adelegate-task%3A49e6eb9a-4afc-4756-89a8-50e2e8645ded
ready: null
trivial: null
caused_by: null
created_at: 2026-12-31T07:46:50.724Z
---

## Goal

Prove the design the rest of the mission rests on, end to end and thin: a
build of `atelier` takes everything `.atelier/config.toml` holds today
(slug, base branch, branch prefix, forge, root merge checks) from
`atelier.ts` at the base's tip, in a clone that trusts it, for every command,
both hooks, `merge` and `atelier-server`. It has no TOML reader for them.

This is the riskiest guess in the plan. Today only `atelier eval` runs a
repository's TypeScript. After this, `status` at the start of every session
and the hook on every commit do. So this item also measures what that costs
and shows what an untrusted clone and a broken `atelier.ts` do, before
components and documents are built on it. `architecture.md` gives the
contract and what to do if the cost is too high.

## Ready for review

- [x] `defineProject` and its types are exported, and this repository has an `atelier.ts` whose settings and root checks say what its `.atelier/config.toml` says. A test compares the two while both exist, and names itself as one the cutover deletes.
- [x] One function gives a command the project at the base's tip, and every caller of `parseConfig` and of the root merge checks uses it. `git grep` finds no other reader of `.atelier/config.toml` under `ts/packages/*/src`.
- [x] `merge` chooses root checks from the base's `atelier.ts`: a test shows a branch that edits its own copy runs the base's checks.
- [x] In a clone that has not run `atelier trust`, each command that needs the project refuses in one line naming `atelier trust`, runs no file of the repository and exits non-zero. `atelier trust` and `--help` still work, and `guide` prints the bundled guidance with a line saying the project's own was not read. Tests cover `status`, `atelier check --hook pre-commit`, which is what the installed hook runs, and `merge`.
- [x] The base's ref is resolved by Git alone, as `architecture.md`, Contracts, sets out, in a function that loads nothing: tests cover a forge remote that is not `origin`, a clone with an `origin` whose project declares no forge, a clone with no remote, a module whose declared base or forge disagrees with Git, and a clone trusted by an older `atelier trust`. `programs` in the server, `findProject` and `trust --revoke` use that function and never load the project.
- [x] The commit whose `atelier.ts` runs is chosen from Git alone, before anything is imported. A test gives HEAD and a remote that loses the choice modules that throw when imported, runs `trust`, `status` and `check`, and finds that only the chosen base's module ran.
- [x] An `atelier.ts` that throws, never returns, imports a package, or exports the wrong shape gives a refusal that names the file and the base commit, within a stated time limit, and `atelier trust --revoke` still works. Tests cover each.
- [x] A command loads the project once for each commit it reads, however many of its steps ask. `merge` reads again after it fetches.
- [x] `atelier-server` serves this repository from its `atelier.ts`. The request test of atelier-w6hj keeps every assertion about a response and changes only how its fixture declares the project. A checkout whose `HEAD` names a branch without the file is still listed, because `isRepository` asks the base. Tests show that a repository whose `atelier.ts` hangs costs that repository's answers alone, and that revoking trust stops the server using what it read before.
- [x] CI trusts the repository for its own run, and its `ts` and `evals` jobs pass on this item's own pull request, whose base has no `atelier.ts` yet. Every caller `architecture.md`, Hotspots, lists outside `ts/packages/` is moved in this item: `pi-extension/test.mjs`, `ts/scripts/rehearse.ts` with its history step, `ts/scripts/mirror.ts` and `history.ts`, the fixtures of `evals/agent-factory/`, and `scripts/ci-jobs.sh`, which runs the `ts` job when the root `atelier.ts` changes.
- [x] The Report gives `atelier status` and `atelier check --hook pre-commit` in this repository, ten runs each, before and after, with the medians, and says which side of the 150 ms line in the mission's **cost** criterion the result falls.

## Scope

In: the project file's settings and root checks, the loader, trust, how
the base is resolved, the callers inside and outside `ts/packages/`, the
server's read, CI's trust, `ts/README.md` and the Configuration section of
`docs/product.md`.

Out: components (atelier-sff0), the guidance policy (atelier-sabl), deleting
any repository's `config.toml` (atelier-mob2). The released binary still
merges this repository from `config.toml` until the cutover, so that file
stays and stays true.

## Report

Every command, both Git hooks, `merge` and `atelier-server` now take the slug,
base, prefix, forge and root checks from `atelier.ts` at the base's tip, and
nothing under `ts/packages/*/src` reads `.atelier/config.toml`. It costs less
than the 150 ms line on both commands, so nothing here stops atelier-sff0.
Three things to know before the cutover:

- A broken `atelier.ts` can still land. Pre-commit and `merge` read only the
  base's copy, so until atelier-sff0 evaluates a branch's own, only CI's
  `check --at HEAD` sees it. Once on the base it refuses every command but
  `trust`. The way back is a commit past the hook with `ATELIER_SKIP`, merged
  on the forge by hand.
- The new pre-commit hook refuses the commit that adds `atelier.ts` where the
  base has none, unless it is skipped. The cutover (atelier-mob2) makes that
  commit in seven repositories, so make it with the old binary or a reason.
- The new `atelier trust` writes `true`, not the slug, and the old binary's
  extension check compares the slug. A clone both binaries use, with a
  project extension, must be trusted by the old one, whose value the new one
  accepts.

### Cost

Ten runs each, alternating, after one discarded, on one commit in a scratch
clone of this repository with all 597 refs, whose base is this branch.
"Before" was built from `bb9068e0c` and "after" from this branch, both by
`bun run build`. Median (fastest to slowest), in milliseconds:

| Command | Before | After | Added |
| --- | --- | --- | --- |
| `atelier status` | 1231 (1208 to 1249) | 1325 (1301 to 1332) | 94, under 150 |
| `atelier check --hook pre-commit` | 411 (403 to 460) | 500 (491 to 558) | 89, under 150 |

The child process that runs the file starts through its own thin entry point
(`cli/src/entry.ts`, `server/src/entry.ts`), so it does not load the command
line. Compiling with Bun's `--bytecode` looked likely to save some 20 ms more
in a trial; it is not used.

### Where each thing is decided

- **Trust:** `mayRun` in `ts/packages/core/src/trust.ts`. Atelier-sff0 adds
  the branch case there.
- **The base's ref:** `resolveBase` in `ts/packages/core/src/base.ts`, which
  loads nothing. `programs`, `findProject` and `atelier trust` use it or its
  parts; `trust --revoke` reads no ref at all.
- **The project:** `loadProject` in `ts/packages/core/src/project.ts`, which
  `projectAtBase` calls at the base's tip. `readModules` in `project-files.ts`
  is the materializer that was `eval`'s.
- **Deleted:** `parseConfig` in core and its TOML reading, `parsePolicy`, the
  server's own `github` reader, `anchored` and every fallback to the
  checkout's configuration, the slug comparison in trust, `eval`'s own
  materializer, the rehearsal's `--rust` rollback step, and two tests against
  the retired Rust binary, which cannot read `atelier.ts`.

### Tests, by checklist line

1. `cli/test/project.test.ts`, "this repository's atelier.ts says what its
   .atelier/config.toml says", which names the cutover as what deletes it.
2. `core/test/base.test.ts` and `core/test/project.test.ts`; `git grep
   config.toml 'ts/packages/*/src'` finds nothing.
3. `delivery/test/merge.test.ts`, the test whose branch relaxes its own
   checks: the base's run, and the branch's file never does.
4. `cli/test/project.test.ts`, "a clone that has not run `atelier trust`", for
   `status`, `check --hook pre-commit`, `merge` and four others; `guide` in
   `cli/test/guide.test.ts`.
5. `core/test/base.test.ts`: `atelier.forge`, `origin` with no forge declared,
   no remote, and a disagreeing base and forge. The older trust value is in
   `core/test/project.test.ts`. `server/test/programs.test.ts`, "reading
   programs runs none of the repository's atelier.ts".
6. `cli/test/project.test.ts`, "only the chosen base's atelier.ts runs in
   trust, status and check".
7. `cli/test/project.test.ts`, "a base's atelier.ts that does not load", and
   `core/test/project.test.ts`. The limit is 10 seconds.
8. The test of line 6 counts one run for each command.
   `delivery/test/forge.test.ts`, "a CI workflow the forge's base starts
   requiring", changes the base's `atelier.ts` between a merge's fetches.
9. `server/test/frontend-requests.test.ts`, changed only in how its fixture
   declares the project and names its remote. `server/test/desk.test.ts` has
   the hanging repository, trust taken back, and a `HEAD` without the file.
10. CI on the pull request. Locally: the rehearsal with its history step,
    `pi-extension/test.mjs`, `examples/run.ts`, `scripts/ci-jobs.test.sh`, and
    the eval fixtures `loop`, `component-standards`, `non-atelier-repo` and
    `advisory-plan` passed. The other eval fixtures and the guard controls
    ran only in CI, since this host has too little memory for them.
11. The table above.

### What the plan did not settle

- **`eval` and the project share a file.** The policy is the default export.
  `workflows` may be in it or a named export. A file with only `workflows`
  still serves `eval`, and every other command refuses it. `eval` imports the
  file into its own process, because it runs the workflows' functions, so the
  time limit does not cover `eval`.
- **`--at REV` and `affected BASE`** read that revision's own `atelier.ts`,
  and need trust too.
- **`components`** is a boolean in `defineProject` until atelier-sff0 replaces
  it. That item also takes over the component descriptors, still TOML.
- **Nothing under `.atelier/` is policy code.** The loader refuses an import
  that resolves there, so `isCode` is one rule, "outside `.atelier/`", and the
  loader, `branchChanges` and `codeChanged` all ask it. The one-module
  extension that `.atelier/workflow.toml` names is still loaded from there,
  and an edit to it is still a record-only change, until atelier-sabl. A
  project that turns its extension into an import must move the file.
- **A failed `atelier trust` changes nothing** (the review's deferred finding
  1-liqj.3). It was a small reorder, done in 5be4e13cc. A deferred finding is
  settled only once its item is done, so after the merge `drop` it as fixed.
- **What keeps a clone from trusting itself** through a committed `.env` is
  `--no-compile-autoload-dotenv` in `ts/scripts/build.ts`, which builds both
  executables for the install and the release. Built without it, under Bun
  1.4.5 and 1.5.0 alike, `atelier` and `atelier-server` each ran the
  `atelier.ts` of an untrusted clone whose `.env` sets
  `ATELIER_TRUST_EXTENSIONS=1`; built with it, neither did. No test held the
  flag there, so the rehearsal now has the step "a clone cannot trust itself".
  Run from source, Bun still reads the `.env` where it starts.
- **A file that waits for what never comes** is refused at once under Bun
  1.5.0, which exits with code 13. Under 1.4.5, which CI and the releases use,
  the process spins until the 10-second limit. Both are refusals.
- **What `atelier.ts` prints is discarded**, and a package it names is never
  fetched.
- **A process keeps what a file gave**, by content, and a failure for five
  minutes, so a repository that hangs delays a page listing every repository
  by 10 seconds at most once in that time. Trust is asked on every read.

### What the plan got wrong

- It says nothing visible changes in a trusted clone. Two things do. The
  remote's default branch now wins over `atelier.base`, and only `origin` or
  `atelier.forge` is asked. And in a project with no forge but an `origin`,
  `merge` refuses while the local base lacks commits origin's copy holds; it
  merged before, and the later push was refused.
- Its list of outside callers missed `evals/agent-factory/harness/facts.py`,
  whose graders replay the pre-commit hook in a clone of their own.
- `docs/design.md` still describes `config.toml` throughout, with a note at
  that section. Atelier-mob2's checklist does not name that page and should.

### Responses

- 1-liqj.1: fixed in 5b9deb561b41778a8266d56f449c748a94048627
- 1-liqj.2: fixed in a1e96072ec1af7aea124a6fe18c5162c05007ee6
