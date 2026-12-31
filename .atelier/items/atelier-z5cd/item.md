---
schema: atelier.item
schema_version: 3
id: atelier-z5cd
title: Delete the web app in desk/, its CI job and its half of the installer, and stop the server serving it
status: building
mission: atelier-w6hj
labels: []
priority: high
blocked_by:
- atelier-v01w
- atelier-kt87
implementers:
- thread:delegated-task:command%3Amcp%3Ab83e0089-3df2-414c-821f-5b60cac7e5f9%3Adelegate-task%3Ab0303d0e-d405-4f46-a141-b5f6f397a3cd
- thread:delegated-task:command%3Amcp%3A03c8c9a6-06d7-4993-b2ab-3c762437ae11%3Adelegate-task%3A9d5d98b8-c143-485f-86ae-c7dc45be13b2
- thread:delegated-task:command%3Amcp%3A5d5934b1-ae63-4ce7-abf5-0e19c8f2b976%3Adelegate-task%3A1aedcd26-3435-40f1-a407-8d2c23ffbc39
ready: null
trivial: null
caused_by: null
created_at: 2026-12-26T14:22:39.939Z
---

## Goal

Delete the web app and everything that exists to build, test, install or
serve it. After this item the tree has no `desk/`, CI has no `desk` job, the
installer installs the server alone, and the server answers its API and
nothing else.

`architecture.md` in atelier-w6hj's directory lists what goes with this item
("What goes, and with which item"), the routes afterwards, the two removed
configuration keys and how a removed key is refused, and the installer's
contract.

## Ready for review

- [x] `git ls-files desk` prints nothing.
- [x] `.github/workflows/ci.yml` has no `desk` job and its `changes` job no
  `desk` output. `scripts/ci-jobs.sh` prints `evals` and `ts` lines only,
  and no longer routes anything by `desk/` or by
  `ts/packages/server/src/api/` alone. `scripts/ci-jobs.test.sh`,
  `ts/atelier-component.toml` and `ts/packages/cli/test/dogfood.test.ts`
  agree with it and pass. The comment in `.atelier/config.toml` that says
  `desk/` reads the response types is corrected.
- [x] A path outside `/api/` answers 404 with the unknown route's body,
  after the Host check, whatever the configuration. `GET /api/embed`
  answers 404. `appFile` and `EmbedResponse` are gone. Tests hold `GET /`,
  `GET /embed`, `GET /assets/x.js` and `GET /api/embed`.
- [x] A configuration that holds `app` or `embed_origins` is refused with a
  line that names the key, says the web app was removed, and says to delete
  the line. It is not the sentence for an unknown key. A test holds each.
- [x] `ts/service/install.sh` builds and installs nothing from `desk/`,
  calls no `pnpm`, and writes a new configuration with no `app` and no
  `embed_origins`. Its test, `ts/packages/cli/test/service-install.test.ts`,
  covers a fresh home directory and one that holds an `atelier-desk`
  installation, follows "Rules for tests and checks", and has no case with
  a built web app.
- [x] `ts/packages/server/test/no-desk-dependency.test.ts` is deleted, and
  the item's Report says so: the directory it guarded is gone.
- [x] `ts/scripts/rehearse.ts` and every other script under `ts/` and
  `scripts/` that named a path in `desk/` no longer does, or the Report
  says why a mention stays.
- [ ] atelier-kt87's test passes with no assertion changed.
- [x] The guard controls in `ts/packages/server/test/controls.ts` pass:
  none is removed by this item unless its guard is.
- [x] `AGENTS.md`, `README.md`, `docs/index.md`, `ts/README.md` and
  `docs/architecture/server.md` link to no file under `desk/` and give no
  command that runs there. `docs/product/desk.md` and
  `docs/architecture/desk.md` stay for atelier-kvsh, with no broken link.
- [x] `CHANGELOG.md`'s `0.13.0 - Unreleased` entry says the web app, `/embed`
  and the two keys are gone.
- [x] The Report lists every tracked file outside `.atelier/` that still
  says `desk/`, with why.
- [ ] Every Ready for review line of atelier-ey7h, atelier-zhj8 and
  atelier-wyy7 holds on this branch, and the Report answers each of the
  three items under a heading of its own.

## Scope

In: `desk/`, the CI workflow, `scripts/ci-jobs.sh` and its test, the two
component descriptors, `ts/packages/server` (the app's serving, the embed
route, the two keys, their tests and types), `ts/service/install.sh` and
its test, and the links and commands in the documents named above.

Not in: `POST /api/action`, `POST /api/sessions` and their code, which
atelier-ey7h removes; the private-notes and library routes; `listen`; the
rewrite of the Desk's documents, which is atelier-kvsh's.

This branch also carries atelier-ey7h, atelier-zhj8 and atelier-wyy7, one
after another, each in commits of its own, and one review reads the four
together (atelier-w6hj's `decisions.md`, "Pace, 30 December 2026"). Their
Scope lines add to the ones above. The lead closes the three with this
branch's merge as their result. The second review by another model family
that the plan asked for is dropped, for the reason given there.
