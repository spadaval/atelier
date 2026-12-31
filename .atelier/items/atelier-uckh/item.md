---
schema: atelier.item
schema_version: 3
id: atelier-uckh
title: Read slug, base, forge and root merge checks from atelier.ts at the base's tip, in every command
status: open
mission: atelier-a7yt
labels: []
priority: high
blocked_by: []
implementers: []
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
- [ ] In a clone that has not run `atelier trust`, each command that needs the project refuses in one line naming `atelier trust`, runs no file of the repository and exits non-zero. `atelier trust`, `--help` and `guide` still work. Tests cover `status`, `check --staged` as the hook runs it, and `merge`.
- [ ] The commit whose `atelier.ts` runs is chosen from Git alone, before anything is imported. A test gives HEAD and a remote that loses the choice modules that throw when imported, runs `trust`, `status` and `check`, and finds that only the chosen base's module ran.
- [ ] An `atelier.ts` that throws, never returns, imports a package, or exports the wrong shape gives a refusal that names the file and the base commit, within a stated time limit, and `atelier trust --revoke` still works. Tests cover each.
- [ ] A command loads the project once for each commit it reads, however many of its steps ask. `merge` reads again after it fetches.
- [ ] `atelier-server` serves this repository from its `atelier.ts`, the request test of atelier-w6hj passes unchanged, and tests show that a repository whose `atelier.ts` hangs costs that repository's answers alone, and that revoking trust stops the server using what it read before.
- [ ] CI trusts the repository for its own run and its `ts` job passes.
- [ ] The Report gives `atelier status` and `atelier check --staged` in this repository, ten runs each, before and after, with the medians, and says which side of the 150 ms line in the mission's **cost** criterion the result falls.

## Scope

In: the project file's settings and root checks, the loader, trust, the
callers, the server's read, CI's trust, `ts/README.md` and the Configuration
section of `docs/product.md`.

Out: components (atelier-sff0), the guidance policy (atelier-sabl), deleting
any repository's `config.toml` (atelier-mob2). The released binary still
merges this repository from `config.toml` until the cutover, so that file
stays and stays true.
