---
schema: atelier.item
schema_version: 3
id: atelier-y0mw
title: Stop a restore when moving the old database fails, and refuse card text SQLite would change
status: building
mission: atelier-5t88
labels: []
priority: high
blocked_by: []
implementers:
- thread:delegated-task:command%3Amcp%3Ab0a305b9-1ed0-4dff-94ed-06b2eb3ea34c%3Adelegate-task%3A6522d0a5-c383-4abf-af1f-6ce0fb435e29
ready: null
trivial: null
caused_by: null
created_at: 2026-12-26T13:27:38.295Z
---

## Goal

An independent check of atelier-5t88 before its close found two ways a card
can be lost or changed with no error. Both were reproduced on a throwaway
server.

1. The restore commands in `docs/architecture/server.md`, "Backup and
   restore", move the old database files aside with `find ... -exec mv {}
   ... \;`. `find` exits 0 when a `mv` it ran fails, so the `&&` chain goes
   on: it copies the backup into place and starts the service. With the
   `mv` of the `-wal` file made to fail, the commands exited 0, and the
   server then opened the restored database with the old log beside it and
   showed a card written after the backup. The document itself says never
   to leave the old `-wal` file there.
2. A create or a reply whose text holds a lone UTF-16 surrogate (JSON
   `"body\ud800"`) is answered 200 with the text as sent, and stored with a
   replacement character in its place, because SQLite stores UTF-8. The
   import already refuses such a string (`isWellFormed()`); the shared text
   check in `cards.ts` does not.

## Ready for review

- [ ] The documented restore stops, with the service stopped and nothing
  copied into place, when any old database file cannot be moved aside. It
  still works when there is no database to move, and when there is no
  `-wal` or `-shm` file. `restore.test.ts`, which runs the commands from the
  document, covers a `mv` that fails for the `-wal` file alone and each of
  those two cases, and the first fails against today's commands.
- [ ] After the commands succeed, the data directory holds no
  `atelier-server.sqlite-wal` or `-shm` from before, and the test checks it.
- [ ] Every string a card write stores is refused with 400 `bad-input` when
  it is not well-formed Unicode: on create (`subject`, `body`, each link's
  label and URL, the project's and thread's fields, `origin_key`,
  `created_by`), reply (`text`), delivered (`thread_id`), and any other
  write that stores a caller's string. API tests cover a lone surrogate in
  create's `body` and reply's `text` at least, fail without the fix, and
  show that what a write answers is what a later read returns.
- [ ] `atelier card add` given such text prints the server's refusal in one
  line, as for any other.
- [ ] `docs/architecture/server.md` says the text rule where it lists the
  create body. `CHANGELOG.md` needs no new entry if the unreleased notes
  for cards already cover it.
- [ ] `bun run typecheck` and the changed tests pass locally; CI passes on
  the pull request.

## Scope

`docs/architecture/server.md`, `ts/packages/server/src/cards.ts` and the
server package's tests, and `.atelier/missions/atelier-5t88/architecture.md`
where it lists the create body. No change to the store's schema, the
routes, or the import's rules. Nothing is installed and no service is
touched: the lead installs after the merge.
