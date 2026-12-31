---
schema: atelier.item
schema_version: 3
id: atelier-uckh
title: Read slug, base, forge and root merge checks from atelier.ts at the base's tip, in every command
status: building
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

- [ ] `defineProject` and its types are exported, and this repository has an `atelier.ts` whose settings and root checks say what its `.atelier/config.toml` says. A test compares the two while both exist, and names itself as one the cutover deletes.
- [ ] One function gives a command the project at the base's tip, and every caller of `parseConfig` and of the root merge checks uses it. `git grep` finds no other reader of `.atelier/config.toml` under `ts/packages/*/src`.
- [ ] `merge` chooses root checks from the base's `atelier.ts`: a test shows a branch that edits its own copy runs the base's checks.
- [ ] In a clone that has not run `atelier trust`, each command that needs the project refuses in one line naming `atelier trust`, runs no file of the repository and exits non-zero. `atelier trust` and `--help` still work, and `guide` prints the bundled guidance with a line saying the project's own was not read. Tests cover `status`, `atelier check --hook pre-commit`, which is what the installed hook runs, and `merge`.
- [ ] The base's ref is resolved by Git alone, as `architecture.md`, Contracts, sets out, in a function that loads nothing: tests cover a forge remote that is not `origin`, a clone with an `origin` whose project declares no forge, a clone with no remote, a module whose declared base or forge disagrees with Git, and a clone trusted by an older `atelier trust`. `programs` in the server, `findProject` and `trust --revoke` use that function and never load the project.
- [ ] The commit whose `atelier.ts` runs is chosen from Git alone, before anything is imported. A test gives HEAD and a remote that loses the choice modules that throw when imported, runs `trust`, `status` and `check`, and finds that only the chosen base's module ran.
- [ ] An `atelier.ts` that throws, never returns, imports a package, or exports the wrong shape gives a refusal that names the file and the base commit, within a stated time limit, and `atelier trust --revoke` still works. Tests cover each.
- [ ] A command loads the project once for each commit it reads, however many of its steps ask. `merge` reads again after it fetches.
- [ ] `atelier-server` serves this repository from its `atelier.ts`. The request test of atelier-w6hj keeps every assertion about a response and changes only how its fixture declares the project. A checkout whose `HEAD` names a branch without the file is still listed, because `isRepository` asks the base. Tests show that a repository whose `atelier.ts` hangs costs that repository's answers alone, and that revoking trust stops the server using what it read before.
- [ ] CI trusts the repository for its own run, and its `ts` and `evals` jobs pass on this item's own pull request, whose base has no `atelier.ts` yet. Every caller `architecture.md`, Hotspots, lists outside `ts/packages/` is moved in this item: `pi-extension/test.mjs`, `ts/scripts/rehearse.ts` with its history step, `ts/scripts/mirror.ts` and `history.ts`, the fixtures of `evals/agent-factory/`, and `scripts/ci-jobs.sh`, which runs the `ts` job when the root `atelier.ts` changes.
- [ ] The Report gives `atelier status` and `atelier check --hook pre-commit` in this repository, ten runs each, before and after, with the medians, and says which side of the 150 ms line in the mission's **cost** criterion the result falls.

## Scope

In: the project file's settings and root checks, the loader, trust, how
the base is resolved, the callers inside and outside `ts/packages/`, the
server's read, CI's trust, `ts/README.md` and the Configuration section of
`docs/product.md`.

Out: components (atelier-sff0), the guidance policy (atelier-sabl), deleting
any repository's `config.toml` (atelier-mob2). The released binary still
merges this repository from `config.toml` until the cutover, so that file
stays and stays true.
