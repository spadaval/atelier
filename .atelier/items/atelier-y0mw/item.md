---
schema: atelier.item
schema_version: 3
id: atelier-y0mw
title: Stop a restore when moving the old database fails, and refuse card text SQLite would change
status: in_review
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

- [x] The documented restore stops, with the service stopped and nothing
  copied into place, when any old database file cannot be moved aside. It
  still works when there is no database to move, and when there is no
  `-wal` or `-shm` file. `restore.test.ts`, which runs the commands from the
  document, covers a `mv` that fails for the `-wal` file alone and each of
  those two cases, and the first fails against today's commands.
- [x] After the commands succeed, the data directory holds no
  `atelier-server.sqlite-wal` or `-shm` from before, and the test checks it.
- [x] Every string a card write stores is refused with 400 `bad-input` when
  it is not well-formed Unicode: on create (`subject`, `body`, each link's
  label and URL, the project's and thread's fields, `origin_key`,
  `created_by`), reply (`text`), delivered (`thread_id`), and any other
  write that stores a caller's string. API tests cover a lone surrogate in
  create's `body` and reply's `text` at least, fail without the fix, and
  show that what a write answers is what a later read returns.
- [x] `atelier card add` given such text prints the server's refusal in one
  line, as for any other.
- [x] `docs/architecture/server.md` says the text rule where it lists the
  create body. `CHANGELOG.md` needs no new entry if the unreleased notes
  for cards already cover it.
- [x] `bun run typecheck` and the changed tests pass locally; CI passes on
  the pull request.

## Scope

`docs/architecture/server.md`, `ts/packages/server/src/cards.ts` and the
server package's tests, and `.atelier/missions/atelier-5t88/architecture.md`
where it lists the create body. No change to the store's schema, the
routes, or the import's rules. Nothing is installed and no service is
touched: the lead installs after the merge.

## Report

A restore that cannot move an old database file aside now stops there, with
the service stopped and the backup not copied. A create, reply or delivery
whose text SQLite would change is refused with 400 `bad-input`.

### What I saw before the change

1. **Restore.** With a stand-in `mv` that refuses the `-wal` file alone, the
   document's commands exited 0 and started the service. The restored database
   then listed the card from the backup and the one written after it. The
   same happened when the `-shm` file or the database itself would not move.
2. **Text.** A lone surrogate was answered as sent and read back as U+FFFD in
   every text column. It also lost a card: two creates whose `origin_key`s
   differ only in which lone surrogate they hold were taken for the same key,
   so the second was answered `created: false` with the first one's card.

### The restore commands

- They move `-journal`, `-shm`, `-wal` and the database by name, the database
  last, and stop at the first that fails. So after a failed move the old
  database file is always still in place, and the document says how to start
  on it again. `-journal` is there because the old `*` covered it.
- There is no `set -e`, no wildcard (zsh stops on one that matches nothing)
  and no option that only GNU has. The `exit 1` is in a subshell, so it does
  not close the terminal of whoever pastes it.
- By hand, against temporary directories with a stand-in for `systemctl`, I
  ran no database, no log, a log, and a failed `-wal` move under dash, bash
  (interactive and `--posix`) and busybox. Not run: zsh and macOS, which this
  host does not have.

### Where a caller's string reaches the database

Only the server's `cards.ts` and `cards-file.ts` write rows.

| Write | Strings | Now |
| --- | --- | --- |
| Create | `subject`, `body`, link labels and URLs, `project.*`, `thread.*`, `origin_key`, `created_by` | All go through `text()`, which has the new check |
| Reply | `text` | The same |
| Delivered | `thread_id` | The same |
| Reply, delivered | `reply_id` | Only hex digits and hyphens pass, as before |
| Create, state | `kind`, `source`, `state` | Only the listed words pass, as before |
| Snooze | `until` | Stored as a time the server writes itself, as before |
| Every route with an id | the id in the path | Looked up only when it is a UUID, as before |
| Import | every column | Has its own check already; not changed |

Links were the one place that read back unchanged, because they are stored as
JSON, which escapes a lone surrogate. They are refused too, as the item asks
and as the import does. NUL, a byte order mark, noncharacters and whole
surrogate pairs are stored and read back unchanged, and a test holds that.

### For the reviewer

- **`atelier card add` cannot be given such text from a shell.** Bun ends a
  process whose arguments are not UTF-8 before its code runs. So the test of
  the refusal line runs the command in its own process. It is in
  `packages/cli/test/card.test.ts`, outside the Scope's list of tests, because
  the checklist asks for that line.
- **A related fault is left, filed as atelier-9o3m.** `card add` turns bytes
  of a `--body-file` or of standard input that are not UTF-8 into U+FFFD
  before sending them, so the server cannot tell. Its code is out of Scope.
- `CHANGELOG.md` is unchanged: its unreleased notes already announce the cards
  API and the restore steps.

### Evidence

Run one at a time on Linux with Bun 1.5.0 (CI pins 1.4.5):

| Check | Result |
| --- | --- |
| `restore.test.ts` | 8 pass; with the old document the 3 failed-move tests fail |
| `cards.test.ts`, `cards-api.test.ts`, `card.test.ts` | 23, 39 and 29 pass; with the old `cards.ts` one new test fails in each |
| `store`, `cards-file`, `no-desk-dependency`, `dogfood` and `public-files` tests | 46 pass |
| The 2 guards added to `packages/server/test/controls.ts` | each caught in 3 of 3 runs |
| `bun run typecheck`, `bun run build` | exit 0 |

Not run here: the older guards and the full suites, which are CI's. CI had not
run when this was written, so the last half of the last box rests on the pull
request's checks.
