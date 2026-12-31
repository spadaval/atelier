---
schema: atelier.item
schema_version: 3
id: atelier-kvsh
title: Bring the documents, the server's log lines and refusals, and the open items to a tree with no web app
status: approved
mission: atelier-w6hj
labels: []
priority: high
blocked_by:
- atelier-v01w
- atelier-wyy7
implementers:
- thread:delegated-task:command%3Amcp%3Ab83e0089-3df2-414c-821f-5b60cac7e5f9%3Adelegate-task%3Ab0303d0e-d405-4f46-a141-b5f6f397a3cd
- thread:delegated-task:command%3Amcp%3A7b8842c3-6a7b-4d7d-9063-a65ec51df5ff%3Adelegate-task%3A851bfded-e7c0-498b-b8e0-47c14b95e41d
ready: null
trivial: null
caused_by: null
created_at: 2026-12-26T14:22:46.209Z
---

## Goal

Read the documents, the server's log lines and refusals and the open items
against the tree as it is once the deletions have landed, and make them say
what exists. Earlier items each removed the sections about what they deleted;
this one is the pass over the whole, and it gives the reference for the
routes that stay a home that is not named after the web app.

What this owes the Outcome: nothing presents the web app, a removed route
or a network listener as something a host has.

## Ready for review

The lead may sharpen these once atelier-wyy7 has landed.

- [x] The reference for every route that stays is in
  `docs/architecture/server.md`, or in a file beside it that it links to.
  `docs/architecture/desk.md` and `docs/product/desk.md` are gone, and
  nothing they said about a kept route is lost.
- [x] `docs/design.md` records that the web app, its routes, the
  private-notes and library routes and the network listener were removed,
  and why, in the way it records everything else tried and removed.
- [x] `README.md`, `AGENTS.md`, `docs/index.md`, `docs/product.md`,
  `ts/README.md` and `docs/upgrade.md` describe two executables and one
  server with no web app. The web app's pictures under `docs/images/` are
  deleted if nothing shows them.
- [x] `docs/upgrade.md` gives, in one place, what a host that upgrades from
  an earlier build must do: the keys to delete, the listener, the notify
  argument, and that the web app's installed files can be removed.
- [x] A log line, a refusal from the configuration loader and the subject
  of the mail `ts/service/notify-mail` sends say `atelier-server` or "the
  server", not "the Desk". No text inside an HTTP
  answer changes, in an error body or in a field of a 200 answer
  (`decisions.md`, "Words that say Desk"), and names in code stay.
  atelier-kt87's test passes with no assertion changed.
- [x] The seven open items atelier-5t88 kept (`atelier-3zh2`,
  `atelier-h7e9`, `atelier-vv54`, `atelier-lmwb`, `atelier-b0lx`,
  `atelier-jz8q`, `atelier-5l1y`) and atelier-7x4a name no deleted file and
  ask for no check in `desk/`. Their Goals are unchanged.
- [x] These searches over the tracked files, outside `.atelier/` and
  `CHANGELOG.md`, find only the mentions the Report lists as history, each
  with why it stays: `desk/`, `/embed`, `embed_origins`, `api/action`,
  `api/sessions`, `private-notes`, `private_notes`, `api/library`,
  `library_sources`, `library_origins`, `--listen`, `can_stop`,
  `can_answer`, `x-atelier-desk`, `tailnet`.
- [x] No tracked document links to a file that does not exist. The Report
  says how that was checked.
- [x] `ts/packages/cli/test/public-files.test.ts` passes. It proves it read
  the documents by naming `docs/architecture/desk.md` among the tracked
  files; it names `docs/architecture/server.md` instead, in the commit that
  deletes the other.

## Scope

In: the documents, the text of log lines and of the loader's refusals in
`ts/packages/server/src/`, `ts/service/notify-mail`,
`ts/packages/cli/test/public-files.test.ts`, open items' records, and
`ts/atelier-component.toml`'s description and guidance.

Not in: finished records under `.atelier/`, the scorecard baseline, the
cutover kit's account of the hosts it was written for, Git history, and
renaming any identifier or test file.

## Report

A reader of the documents is no longer told that a host has a web app, a
removed route or a network listener, and a host that upgrades finds all it
must delete in one table.

- **The routes.** `docs/architecture/server-api.md` describes every route that
  stays, beside `server.md`, which links to it. It replaces
  `docs/architecture/desk.md`, which described the retired Rust service, so
  each statement carried over was checked against the Bun code. What
  `docs/product/desk.md` still said of a kept route is there too, and its list
  of differences from the Rust service is in `docs/rust-differences.md`.
- **Upgrading.** `docs/upgrade.md`, "From atelier-desk to atelier-server",
  holds the keys to delete, the listener, the notify argument, the move, the
  way back and what can be removed. `server.md` had a second copy of the keys
  and the steps, and now links there.
- **What was removed, and why.** Three rows in `docs/design.md`, "Tried and
  removed": the web app, the routes only it used, and the network listener.
  The row for the private-notes and library routes was there already.
- **Words.** The loader's two refusals that said "a Desk configuration" say
  "an atelier-server configuration", and the mail's subject starts with
  `atelier-server:`. No log line said Desk, so none changed. No text in an
  HTTP answer changed.
- **Open items.** `atelier-h7e9`, `atelier-vv54` and `atelier-jz8q` named a
  deleted file or a check in `desk/`, and are corrected. The other five needed
  nothing. `atelier-b0lx` still names `docs/architecture/desk.md`, inside the
  finding its Goal quotes, and Goals stay as they are.

### Validation

Run from `ts/` with Bun 1.5.0, the host's; the pinned 1.4.5 runs in CI:

- `bun run typecheck` passes.
- `bun test` passes on the server's `config`, `frontend-requests`, `desk`,
  `contract`, `news`, `t3`, `programs` and `restore` test files, and the CLI's
  `public-files`, `guidance`, `service-install` and `dogfood`.
  `frontend-requests.test.ts` is not touched.
- `bash ts/service/notify-mail.test.sh`, `bash scripts/ci-jobs.test.sh` and
  `atelier check` pass.
- The upgrade section's four commands, run as written in a temporary home on a
  configuration that held every removed key, left one that the loader reads.
- **Links.** A script read every tracked Markdown file outside `.atelier/`,
  227 of them, and looked up each relative link and picture among the tracked
  files, and each heading a link names. Three do not resolve:
  `ts/examples/decision-notes/decision.md` and `overview.md` link to
  `Power.md` and `Cell-test.md`, which a starter template expects in the
  project that copies it. Finished records under `.atelier/` hold older dead
  links and were left.

CI failed on the first submit, in `evals (2)`: `removed-debrief` holds the
`brief` and `debrief` row of "Tried and removed" word for word, and this item
had reworded it. The row is the reason given at the time, so it reads as it did
again. The five `removed-*` evals, which read those rows, pass.

The full test suite was not run here; CI runs it. The installer was not run on
a real host.

### Mentions left as history

| Where | What | Why it stays |
| --- | --- | --- |
| `docs/upgrade.md` | `desk/` in `atelier-desk/` paths and in the Rust installer's path at an old commit, `/embed`, `embed_origins`, `api/action`, `api/sessions`, `private-notes`, `private_notes`, `api/library`, `library_sources`, `library_origins` | They tell an upgrading host what is gone, what to delete and how to go back |
| `docs/design.md` | `desk/`, `/embed`, `api/action`, `api/sessions`, `private-notes`, `api/library`, `can_stop`, `can_answer`, `x-atelier-desk`, `tailnet` | Rows of "Tried and removed", and dated rows of "Decisions" |
| `docs/rust-differences.md` | `api/action`, `api/sessions`, `can_stop`, `can_answer` | How the server differs from the Rust one |
| `ts/packages/server/src/config.ts` | `embed_origins`, `private_notes`, `private-notes`, `library_sources`, `library_origins` | The refusals that name a removed key |
| Comments in `config`, `fetch`, `history`, `news`, `server`, `t3` and `threads.ts` under `ts/packages/server/src/` | `desk/` in `crates/atelier-desk/` | Where the Rust original is in Git history |
| `config.test.ts` and `desk.test.ts` under `ts/packages/server/test/`, `service-install.test.ts` | All but `can_stop`, `can_answer` and `tailnet` | They hold that a removed key, route or flag is refused, and that an old host moves over |
| `ts/service/install.sh` | `desk/` in `atelier-desk/` | It finds the old installation's configuration |
| `components`, `prune`, `repository-checks` and `worktree` tests under `ts/packages/delivery/test/` | `desk/` | An invented component's directory |
| `scripts/cutover/`, `ts/trials/ygil/comparison.md` | `desk/`, `api/action` | Accounts of finished work |
| `AGENTS.md`, `public-files.test.ts` | `tailnet` | The check that keeps such an address out of the repository |
