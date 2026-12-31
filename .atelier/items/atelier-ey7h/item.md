---
schema: atelier.item
schema_version: 3
id: atelier-ey7h
title: Remove the server's stop, answer and planning-session routes, and what pointed a person at the web app's pages
status: done
mission: atelier-w6hj
labels: []
priority: high
blocked_by:
- atelier-v01w
- atelier-z5cd
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-26T14:22:41.558Z
---

## Goal

Take away the server's power to act. `POST /api/action` and `POST
/api/sessions` were sent only by the web app, and they are the only routes
through which the server writes to a repository or starts a T3 Code thread.
With them go the fields and links that told a person the web app could do
something: `can_stop`, `can_answer`, the `link` on a piece of news, and the
`url` key that built it.

After this item the server reads and answers, and nothing else.
`architecture.md` in atelier-w6hj's directory has the list for this item,
the three fields, the notify command's arguments and the assumptions to
check.

## Ready for review

- [ ] `ts/packages/server/src/act.ts` and `sessions.ts` are gone, with
  `act.test.ts`, `stop-forge.test.ts`, the action and session types under
  `src/api/`, and every guard control that tested a guard in them.
- [ ] `POST /api/action` and `POST /api/sessions` answer 404 with the
  unknown route's body, with and without the `x-atelier-desk` header. Tests
  hold both.
- [ ] `ts/packages/delivery/src/writes.ts` and its export from the package
  are gone, once a search shows the server was their only caller, and
  `ts/packages/server/package.json` no longer depends on
  `@atelier/delivery` if nothing else in the server imports it. `bun
  install --frozen-lockfile` passes with the lockfile the item commits.
  `ts/packages/delivery/src/forge.ts` is unchanged.
- [ ] No file under `ts/packages/server/src/` pushes, commits, closes a pull
  request or issues a T3 Code token that may operate. The Report gives the
  searches and what they print, and says what became of `forge.writes`,
  `Client.launch`, `Threads.projects` and the in-flight bookkeeping in
  `close`.
- [ ] A mission's page has no `can_stop`, an item's page no `can_answer`,
  and a piece of news no `link`. In atelier-kt87's test only the lines
  marked for these three change, and the Report quotes them before and
  after.
- [ ] A `news.json` written by the build before this item, with a `link` in
  each event, is read, told of nothing twice, and written back without the
  field. A test holds it.
- [ ] `[notify] command` is run with a title and a line of text and no
  third argument. `ts/service/notify-mail` and its test take the two. The
  text of a piece of news names no page.
- [ ] A configuration that holds `url`, or `session_message` under `[t3]`,
  is refused by name as atelier-z5cd's two are. The installer writes
  neither.
- [ ] `ts/scripts/rehearse.ts` passes in CI with its server step reading
  only.
- [ ] Stopping `atelier-server` still revokes the T3 Code read token it
  holds, and a test holds it.
- [ ] The sections of the documents about the two routes, the stop and the
  planning session are deleted, with no broken link, and `CHANGELOG.md`
  says what went, that the three fields are gone, and that a host's own
  notify program gets one argument fewer.

## Scope

In: `ts/packages/server` (routes, `act.ts`, `sessions.ts`, `news.ts`,
`t3.ts`, `threads.ts`, `forge.ts`, `config.ts`, types, tests, controls),
`ts/packages/delivery/src/writes.ts` with its export, `ts/bun.lock`,
`ts/service/notify-mail` and its test, `ts/service/install.sh` for the keys
it writes, `ts/scripts/rehearse.ts`, and the document sections named.

Not in: `ts/packages/delivery/src/forge.ts`, the adapter `atelier` itself
uses;
any other field of any answer; the read routes no client calls
(atelier-l358).

Delivered on atelier-z5cd's branch, in commits of its own, and reviewed there
with it (atelier-w6hj's `decisions.md`, "Pace, 30 December 2026"). It has no
branch, and the lead closes it with that merge as its result.

## Report

Delivered on atelier-z5cd's branch in commits of its own and reviewed there with it, one round, approved with no findings. Merged to master at 519995437197 (pull request 522). atelier-z5cd's Report answers each Ready for review line of this item under a heading of its own.
