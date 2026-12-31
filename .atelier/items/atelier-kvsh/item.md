---
schema: atelier.item
schema_version: 3
id: atelier-kvsh
title: Bring the documents, the server's log lines and refusals, and the open items to a tree with no web app
status: building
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

- [ ] The reference for every route that stays is in
  `docs/architecture/server.md`, or in a file beside it that it links to.
  `docs/architecture/desk.md` and `docs/product/desk.md` are gone, and
  nothing they said about a kept route is lost.
- [ ] `docs/design.md` records that the web app, its routes, the
  private-notes and library routes and the network listener were removed,
  and why, in the way it records everything else tried and removed.
- [ ] `README.md`, `AGENTS.md`, `docs/index.md`, `docs/product.md`,
  `ts/README.md` and `docs/upgrade.md` describe two executables and one
  server with no web app. The web app's pictures under `docs/images/` are
  deleted if nothing shows them.
- [ ] `docs/upgrade.md` gives, in one place, what a host that upgrades from
  an earlier build must do: the keys to delete, the listener, the notify
  argument, and that the web app's installed files can be removed.
- [ ] A log line, a refusal from the configuration loader and the subject
  of the mail `ts/service/notify-mail` sends say `atelier-server` or "the
  server", not "the Desk". No text inside an HTTP
  answer changes, in an error body or in a field of a 200 answer
  (`decisions.md`, "Words that say Desk"), and names in code stay.
  atelier-kt87's test passes with no assertion changed.
- [ ] The seven open items atelier-5t88 kept (`atelier-3zh2`,
  `atelier-h7e9`, `atelier-vv54`, `atelier-lmwb`, `atelier-b0lx`,
  `atelier-jz8q`, `atelier-5l1y`) and atelier-7x4a name no deleted file and
  ask for no check in `desk/`. Their Goals are unchanged.
- [ ] These searches over the tracked files, outside `.atelier/` and
  `CHANGELOG.md`, find only the mentions the Report lists as history, each
  with why it stays: `desk/`, `/embed`, `embed_origins`, `api/action`,
  `api/sessions`, `private-notes`, `private_notes`, `api/library`,
  `library_sources`, `library_origins`, `--listen`, `can_stop`,
  `can_answer`, `x-atelier-desk`, `tailnet`.
- [ ] No tracked document links to a file that does not exist. The Report
  says how that was checked.
- [ ] `ts/packages/cli/test/public-files.test.ts` passes. It proves it read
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
