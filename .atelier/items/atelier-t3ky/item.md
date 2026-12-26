---
schema: atelier.item
schema_version: 3
id: atelier-t3ky
title: "Give atelier-server a durable SQLite store for follow-up cards: migrations, transactional writes, a nightly backup and a tested restore"
status: in_review
mission: atelier-5t88
labels: []
priority: high
blocked_by:
- atelier-uhu3
implementers:
- thread:delegated-task:command%3Amcp%3A6f990792-cfa9-4e5e-a611-c7c7e916397d%3Adelegate-task%3Aa42c4355-7845-445d-b262-d1fb34b83fb6
ready: null
trivial: null
caused_by: null
created_at: 2026-12-26T07:07:29.655Z
---

## Goal

Give `atelier-server` somewhere durable to keep follow-up cards. Today its
only state directory is under `~/.cache`. Add a SQLite database under a data
directory, the card operations on it, a nightly backup and a restore that is
tested, so the later items only have to put HTTP and a CLI in front of
operations that are already proven.

This is the walking skeleton of the cards work: the server opens the
database when it starts, and the operations are tested directly.

## Ready for review

- [x] The configuration key `data` names the data directory, defaulting to
  `~/.local/share/atelier-server/data`. A `data` inside the user's cache
  directory is refused when the configuration loads. An existing
  configuration without the key still loads.
- [x] At start the server creates or opens `<data>/atelier-server.sqlite` in
  WAL mode with the settings in `.atelier/missions/atelier-5t88/architecture.md`, "The store", and applies the
  migrations in order. Tests cover a fresh database, one at an older
  version (migrated, with a backup written first), and one at a newer
  version (refused and left unchanged).
- [x] Only the owner can read the data: the data and backups directories
  are mode `0700` and the database, its `-wal` file and each backup `0600`,
  when the server starts on a directory that does not exist and on one that
  already exists with mode `0755`. A test checks each mode.
- [x] If the database cannot be opened, the server starts and its existing
  routes answer as before. A test holds it.
- [x] The card operations (create, list, get, state, snooze, reply,
  delivered) behave as "Operations" says, each write in one transaction.
  Tests cover each rule there, including every repeat that must change
  nothing, each refusal, the 200-card cap that never hides an open card,
  and ordering by instant across rows whose stored offsets differ.
- [x] A write that fails part-way leaves the row as it was. A test forces
  the failure.
- [x] The server writes a backup as "Backup and restore" says: soon after
  start when the newest is more than a day old, then daily, keeping the
  newest 14, with no partly written file ever carrying a backup's name.
  Tests set the clock.
- [x] `atelier-server backup --config <file>` writes one backup and prints
  its path, beside a running server. It never migrates or creates a
  database: with none, or one at a schema version it does not know, it
  writes nothing and exits non-zero. Tests cover both.
- [x] The restore test backs up a database holding a card with a reply that
  is recorded and not delivered, restores it into a fresh data directory by
  the steps the document gives, and finds the card and reply the same; the
  delivery with the same `reply_id` settles it once, a repeat changes
  nothing, and another `reply_id` is refused.
- [x] A test starts a child process that records a reply through the store
  and reports that the write returned, kills it with `SIGKILL`, opens the
  same data directory again and reads the reply. (The same proof through a
  running server and its reply route is `atelier-tho0`'s.)
- [x] `docs/architecture/server.md` describes the data directory, the
  database, the backups and the restore steps. `CHANGELOG.md` notes the new
  key.
- [x] No table but `follow_up_card` exists.
- [x] `bun run typecheck` and the changed tests pass locally; CI passes on
  the pull request.

## Scope

The store, the operations and the backup, in `ts/packages/server/`. No HTTP
route and no CLI command for cards: `atelier-tho0` and `atelier-ue0o` add
them. No import or export: `atelier-hrym`. The schema must hold what
"Card rows" says, timestamps as text included, since the import depends on
it. Tests use temporary directories only. Say in the Report if a runtime
dependency is added and why.

## Report

`atelier-server` now opens a SQLite database when it starts, backs it up
daily, and has the card operations ready for a route to call. Nothing calls
them yet, and no existing route or response changed. No runtime dependency
was added: `bun:sqlite` is part of Bun, and the request checks are written by
hand in `cards.ts`.

For the lead, before the next install: the server creates
`~/.local/share/atelier-server/data` itself at its first start. The installer
and the configuration need no change.

### For the items that follow

- `atelier-tho0`: `main.ts` holds the open `Store`, or null when the database
  did not open, which is the 503 case. Each operation in `cards.ts` takes the
  store and the parsed body, and throws `CardRefusal`, whose `code` is the
  API's code. A malformed body is `bad-input`.
- `atelier-hrym`: `cards.ts` exports `COLUMNS` (in the file's key order),
  `CardRow`, `uuid` and `instant`. The table itself refuses only a wrong
  `kind`, `state` or `source`, `links` that is no JSON array, and a missing
  required value. The import must check the rest, including the limit of six
  fractional digits, which `instant` does not enforce.

### Where Life on Rails and architecture.md differ

- Its create refuses `null` for `body`, `links` and `source`.
  architecture.md says an optional key may be null, so null gives the
  default here.
- A settled card with no `settled_at`, which only an import could store,
  sorts last here and first there. architecture.md does not say.

### Choices the plan left open

- **UUIDs** are RFC 9562's (versions 1 to 8, nil and max), which is what Life
  on Rails accepts. `11111111-1111-1111-1111-111111111111` is refused.
- **A snooze** is stored in `toISOString()`'s form. architecture.md says both
  that a timestamp is stored as it arrived and that a value the server writes
  has that form; I read the first as being about imports. The comparison is
  still to the microsecond, so repeating a snooze sent with microseconds
  changes nothing.
- **Order** is worked out in code, not SQL, because stored offsets differ. A
  list reads every open card, and the id and time of every settled one.
- **The database opens after the server has its addresses**, so a second
  server started by mistake on the same port exits before it can migrate the
  first one's database.
- **A failed daily backup** is logged and tried again an hour later. A backup
  dated in the future, from a wrong clock, does not put off the next one.
- **The restore steps** are six lines of shell, which the test runs from
  `docs/architecture/server.md` itself, with a stand-in for `systemctl`. So a
  change to that document now runs CI's `ts` job (`scripts/ci-jobs.sh`, its
  test, `ts/atelier-component.toml` and `dogfood.test.ts`).
- `desk/live/action-is-a-record.ts` and two tests that start the server now
  name a scratch `data`. Without it they would have opened the real one.

### Evidence

Run one at a time on Linux with Bun 1.5.0 (CI pins 1.4.5):

| Check | Result |
| --- | --- |
| `bun run typecheck` | exit 0 |
| `bun test packages/server/test` | 195 pass, 0 fail |
| `dogfood.test.ts`, `public-files.test.ts`, `scripts/ci-jobs.test.sh` | pass |
| The 26 guards added to `test/controls.ts` | each makes a test fail when removed |
| `bun run build`, then `dist/atelier-server` on a scratch directory | database and backup created with mode `0600`; `backup` prints a path beside it, and exits 1 with no database |
| `bun scripts/rehearse.ts` | every step ok; it now checks that the installed server made its database. The Rust rollback step needs `--rust` and was skipped |

Not run: the older guards in `controls.ts` and the full suites, which CI
runs; macOS, where Bun uses the system's SQLite; a real power cut; and
`pnpm action-is-a-record`, where one line changed. `submit` starts CI, so its
line above was ticked before the result was known.
