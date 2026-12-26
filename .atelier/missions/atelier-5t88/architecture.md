# Architecture

The contracts the items build to. Facts under "Today" were read in the tree
at `c035faa61`. Anything not read there is marked as an assumption with the
item that checks it.

## Today

- The server's source is `ts/packages/desk/src/` (17 files), the package
  `@atelier/desk`. `ts/scripts/build.ts` compiles it to `atelier-desk` and
  fixes the commit in it as `ATELIER_DESK_BUILT_FROM`. `ts/scripts/install.ts`
  copies `atelier` and `atelier-desk` into `<prefix>/bin`.
  `.github/workflows/v-release.yml` packs both for four targets.
- `ts/packages/desk/src/api.ts` re-exports 116 hand-written type files from
  `desk/src/api/`, so `ts/`'s typecheck (a root merge check) reads `desk/`.
  The web app imports the same files by relative path, about 140 times.
- `desk/service/` holds `atelier-desk.service`, `install.sh`, `notify-mail`,
  `notify-mail.test.sh` and the `t3` wrapper. A running service executes the
  installed copies of the last three.
- Which CI jobs a change runs is decided by `scripts/ci-jobs.sh`, tested by
  `scripts/ci-jobs.test.sh`, and mirrored by the `watch` lists of
  `ts/atelier-component.toml` and `desk/atelier-component.toml`.
  `ts/packages/cli/test/dogfood.test.ts` fails when they disagree.
- `Desk.handle(request, boundHost)` in `server.ts` gets `boundHost` from the
  listener's own closure, never from a header. `/api/programs` answers only
  when it is `127.0.0.1` or `::1`, and 404 otherwise.
- `loadConfig` refuses an unknown key. `state` defaults to
  `~/.cache/atelier-desk`. There is no data directory.
- The server's existing routes answer an error as `{ "error": "<text>" }`.
- The T3 frontend is in another repository and holds its own copy of the
  response types, so moving the types here changes nothing for it. It reads
  this server through T3's tunnel as plain HTTP/1.0 with `Connection:
  close`, and takes a response as whole only when `Content-Length` equals
  the body's byte length.
- `CHANGELOG.md`'s newest entry is `0.13.0 - Unreleased`. No `v0.13.0` tag
  exists.

## Names after the rename

| Thing | Before | After |
| --- | --- | --- |
| Package directory | `ts/packages/desk/` | `ts/packages/server/` |
| Package name | `@atelier/desk` | `@atelier/server` |
| Response types | `desk/src/api/` | `ts/packages/server/src/api/` |
| Service files | `desk/service/` | `ts/service/` |
| Executable | `atelier-desk` | `atelier-server` |
| Build-time define | `ATELIER_DESK_BUILT_FROM` | `ATELIER_SERVER_BUILT_FROM` |
| Unit | `atelier-desk.service` | `atelier-server.service` |
| Configuration | `~/.config/atelier-desk/config.toml` | `~/.config/atelier-server/config.toml` |
| Installed files | `~/.local/share/atelier-desk/` | `~/.local/share/atelier-server/` |
| Default `state` | `~/.cache/atelier-desk` | `~/.cache/atelier-server` |
| Start line | `atelier-desk: built from …` | `atelier-server: built from …` |

`atelier-926l` makes the first four changes and `atelier-uhu3` the rest. The
port stays `3780`. The configuration file's keys, and every route's path,
status and body, stay as they are. Words inside existing responses that say
"Desk" stay too: a client may match on them, and the third step rewrites
what remains.

One copy of each response type exists, under `ts/`. The web app reads that
copy. How it reaches it (rewritten imports, an alias, a link) is the item's
choice. CI's `desk` job must then also run for a change under
`ts/packages/server/src/api/`, and the `ts` job no longer for one under
`desk/`.

## Swapping the service and going back

Both units listen on the same addresses, so only one can run.

- `atelier-server.service` declares `Conflicts=atelier-desk.service`.
  Starting either stops the other.
- The installer (`ts/service/install.sh`) installs into the new directories
  only. It never removes or edits the old unit, the old directories or the
  old configuration. If the old unit is enabled it disables it, so that only
  one starts at boot, and prints the rollback commands.
- Swap: `systemctl --user disable --now atelier-desk.service` then
  `systemctl --user enable --now atelier-server.service`.
- Rollback: `systemctl --user disable --now atelier-server.service` then
  `systemctl --user enable --now atelier-desk.service`.
- The installer writes a configuration only when none exists, as today. A
  host that has the old configuration copies it to the new directory and
  changes the paths that point into the old installed directory;
  `docs/upgrade.md` says which keys.
- The installer writes no host's repositories into a new configuration. It
  takes them from its arguments.
- The installer installs the web app from `desk/` while that directory
  exists and installs the server without it when it does not, so the third
  step can delete `desk/` without touching the installer's server half.

## The store

`bun:sqlite`, which Bun builds into the compiled executable.

- A new configuration key, `data`, names the data directory. Default:
  `~/.local/share/atelier-server`. The database is
  `<data>/atelier-server.sqlite` and backups are in `<data>/backups/`.
  The directory is created with mode `0700` and the files with `0600`.
- `loadConfig` refuses a `data` that resolves inside the user's cache
  directory (`$XDG_CACHE_HOME`, else `~/.cache`).
- Opened with `journal_mode=WAL`, `synchronous=FULL`, `foreign_keys=ON` and
  a busy timeout. `FULL` is chosen so that a write the server has
  acknowledged survives a power cut; the write volume is a few rows a day.
- The schema version is `PRAGMA user_version`. Migrations are an ordered
  list in code, each applied in its own transaction. Before migrating a
  database that already holds a schema, the server writes a backup of it. A
  database whose version is newer than the build knows is not opened and not
  changed.
- If the database cannot be opened, the server still starts and still serves
  every other route. Card routes then answer 503. A card failure never takes
  the reads down.
- Every card write is one transaction that reads the row, decides, and
  writes. The server is the only writer in normal running.
- The only table is `follow_up_card`. No other state is added.

### Card rows

The table has the 24 columns of LoR's `follow_up_card`, under the same
names: `id`, `origin_key`, `kind`, `subject`, `body`, `links`,
`project_name`, `project_root`, `t3_environment_id`, `t3_project_id`,
`t3_thread_id`, `thread_title`, `source`, `state`, `snoozed_until`,
`reply_id`, `reply_text`, `replied_at`, `reply_delivered_at`,
`reply_thread_id`, `created_by`, `created_at`, `updated_at`, `settled_at`.

- `id` is the primary key, a lower-case UUID. A card the server creates gets
  a UUIDv7.
- `origin_key` is unique where it is not null. Several rows may have none.
- `kind` is `decide`, `look` or `warning`; `state` is `open` or `settled`;
  `source` is `agent` or `settle`. `links` is a JSON array of
  `{ label, url }`.
- The six timestamps (`snoozed_until`, `replied_at`, `reply_delivered_at`,
  `created_at`, `updated_at`, `settled_at`) are stored as the text they
  arrived as. An imported value keeps its microseconds and its offset,
  character for character. A value the server writes is
  `Date.prototype.toISOString()`'s form.
- Ordering and comparison are by instant, to the microsecond, never by the
  text: two stored values may carry different offsets.

### Operations

The behaviour is LoR's, which the T3 frontend already depends on.

- Create: the fields and limits below. If a row with the same `origin_key`
  exists, it is returned as it is now, settled or answered included, and
  `created` is false. A project and a thread that name different T3
  environments are refused.
  Limits: `subject` 1 to 200 characters on one line, trimmed; `body` up to
  64,000 characters, default empty; up to 20 `links`, each label 1 to 200
  and URL 1 to 4,000; `project.name` 1 to 200; every id-like field 1 to
  1,000 characters (thread ids are not UUIDs); `thread.title` up to 1,000.
- List: open cards oldest first by `created_at` then `id`. With
  `state=all`, the settled ones follow, newest `settled_at` first, capped at
  200. The cap never hides an open card. `replied=1` keeps only cards with a
  reply.
- Get: one card by id. An id that is not a UUID is "not found".
- State: `settled` sets `settled_at` if unset and clears `snoozed_until`;
  `open` clears `settled_at`. Setting the state it already has changes
  nothing.
- Snooze: sets `snoozed_until`, or clears it with null (wake). Refused on a
  settled card (`card-settled`). The same instant again changes nothing.
- Reply: records `reply_id`, the text (not blank, up to 64,000 characters)
  and `replied_at`, and clears the delivery fields. The same `reply_id`
  again changes nothing. Refused when the card is settled and its reply was
  delivered (`already-replied`).
- Delivered: with the recorded `reply_id` and a `thread_id`, sets
  `reply_delivered_at` and `reply_thread_id` and settles the card. Another
  `reply_id` is refused (`reply-mismatch`). A repeat after delivery changes
  nothing, so a late repeat cannot settle a card that was reopened.
- Every change sets `updated_at`; a call that changes nothing leaves it.

## The cards API

Served only when `boundHost` is `127.0.0.1` or `::1`. On any other listener
these paths answer 404, as an unknown route does, whatever the request
carries. The existing host-name check applies as it does to other routes.

| Method and path | Body | Answers |
| --- | --- | --- |
| `GET /api/v1/cards` (`?state=open\|all`, `?replied=1`) | | `{ cards }` |
| `POST /api/v1/cards` | a new card | `{ card, created }` |
| `GET /api/v1/cards/<id>` | | `{ card }` |
| `POST /api/v1/cards/<id>/state` | `{ state }` | `{ card }` |
| `POST /api/v1/cards/<id>/snooze` | `{ until }`, a timestamp with an offset, or null | `{ card }` |
| `POST /api/v1/cards/<id>/reply` | `{ reply_id, text }` | `{ card }` |
| `POST /api/v1/cards/<id>/delivered` | `{ reply_id, thread_id }` | `{ card }` |
| `GET /api/v1/cards/export` | | every row, as JSON Lines |
| `POST /api/v1/cards/import` | JSON Lines | `{ imported, present }` |

The paths and bodies of the first seven are the ones the T3 frontend sends
today, so the second step changes its port and token file and nothing else.

A card in a response:

```
{ id, origin_key, kind, subject, body, links: [{ label, url }],
  project: { name, root, t3_environment_id, t3_project_id },
  thread: { t3_environment_id, id, title } | null,
  source, state, snoozed_until,
  reply: { id, text, at, delivered_at, thread_id } | null,
  created_by, created_at, updated_at, settled_at }
```

`thread` is null when the row has no `t3_thread_id`, and `reply` is null
when it has no `reply_id`. Timestamps in a card are always
`toISOString()`'s form (milliseconds, `Z`), whatever text is stored, because
that is what the frontend receives today. Only the export gives the stored
text.

Every success is 200 with a JSON body and a `Content-Length` header. Errors
are `{ "error": { "code", "message" } }`, which is the shape the frontend's
client reads, and differs on purpose from the server's older routes:

| Status | Codes |
| --- | --- |
| 400 | `bad-json`, `bad-input` |
| 401 | `unauthorized` |
| 404 | `not-found`, `no-such-endpoint` |
| 409 | `card-settled`, `already-replied`, `reply-mismatch`, `import-conflict` |
| 413 | `too-large` |
| 503 | `store-unavailable`, `token-unavailable` |

### The token

- A new configuration key, `cards_token_file`. Default: `cards-token` beside
  the configuration file, so `~/.config/atelier-server/cards-token`.
- At start, if the file does not exist the server creates it, mode `0600`,
  holding 64 hex digits from 32 random bytes. It never replaces an existing
  file. To change the token, delete the file and restart.
- The file is usable only if it holds exactly 64 hex digits and no one but
  its owner can read or write it. Otherwise card routes answer 503
  `token-unavailable`, the server logs why once without the contents, and
  every other route is unaffected. The frontend's client accepts 32 to 256
  hex digits, so 64 fits it.
- A request is authorised only by `Authorization: Bearer <token>`, compared
  in constant time. The token is never read from the query string, a cookie
  or the body.
- The token opens the card routes and nothing else. No other route reads it.
- Card responses carry no `Access-Control-Allow-Origin`, and the card routes
  do not answer a preflight, so a web page cannot send the header from
  another origin.
- The token is never written to a log, an error message or a response.
- The tunnel from the T3 frontend arrives as an ordinary loopback
  connection. It is not authentication, which is why the token is required
  even on loopback.

## The CLI

`atelier card` is a client of the HTTP API, so the server stays the only
writer and the CLI needs no database code.

- It works in any directory. It reads no Atelier records and needs no
  repository, though `add` uses the Git checkout it is in, if any, for the
  project's name and root.
- It talks to `http://127.0.0.1:3780` and reads the token from
  `~/.config/atelier-server/cards-token`. `ATELIER_SERVER_URL` and
  `ATELIER_CARDS_TOKEN_FILE` override them. It refuses a URL whose host is
  not loopback, so the token never leaves the machine.
- `add --kind decide|look|warning --subject "…" [--body "…" | --body-file
  <path> | -] [--link "Label=url"]… [--project <name>] [--root <dir>]
  [--key <origin key>] [--no-thread]`. The writer's thread is `atelier`'s
  usual `--thread` (from `T3CODE_THREAD_ID` and the harness variables), and
  a write without one is refused. The T3 environment and project come from
  `T3CODE_ENVIRONMENT_ID` and `T3CODE_PROJECT_ID`. Without `--key` the
  origin key is `agent:<thread>:<hash of kind, subject and body>`, so the
  same command run twice makes one card. These are `lor card add`'s flags
  and defaults, so the skills change one word in the second step.
- `list [--all] [--replied]`, `show <id>`, `settle <id>`, `reopen <id>`.
  Text by default, the API's JSON with `--json`.
- `export` writes the export to standard output. `import <file>` sends the
  file and prints how many rows were imported and how many were already
  there. `import --verify <file>` changes nothing: it compares the file with
  the export and exits non-zero naming each row that is missing or differs,
  and each stored row the file does not hold.
- No output or error holds the token.

## The export and import file

JSON Lines, UTF-8: one JSON object on each line, one line for each row, no
header.

- Each object has exactly the 24 keys listed under "Card rows", named as the
  columns are. This is what Postgres's `row_to_json` prints for a row of
  LoR's table, so LoR's export helper needs no mapping.
- `links` is a JSON array. Timestamps are ISO 8601 strings with an offset
  and up to six fractional digits, or null. `id` and `reply_id` are UUIDs.
- The export writes every row, with no cap, ordered by `created_at` then
  `id`, with the keys in the order above. A timestamp is written as the text
  that is stored.
- Two rows are equal when their parsed JSON values are equal: every key,
  every string character for character, and `links` as a JSON value.
  Whitespace and key order in the file do not matter.
- An import is one transaction: all of it or none.
  - A line that is not an object with exactly those keys, or whose values
    the table would not hold, refuses the whole file and names the line.
  - A row whose `id` is not stored is inserted as it is.
  - A row whose `id` is stored and equal to the stored row is counted as
    present.
  - A row whose `id` is stored and differs, or whose `origin_key` is stored
    under another `id`, refuses the whole file with `import-conflict` and
    names the row.
  So importing the same file twice changes nothing the second time.

## Backup and restore

- The server backs the database up in-process with `VACUUM INTO`, to
  `<data>/backups/`. It writes to a temporary name, checks the copy with
  `PRAGMA quick_check`, and only then renames it, so a file with a backup's
  name is always whole. Names carry the UTC time they were taken.
- When: soon after start if the newest backup is more than a day old or
  there is none, and then once a day. A restart does not skip a night.
- It keeps the newest 14 and removes older ones.
- `atelier-server backup --config <file>` takes one backup now and prints
  its path. It is safe beside a running server.
- Restore is the documented copy: stop the service, move the database and
  its `-wal` and `-shm` files aside, copy the chosen backup to the
  database's path, start the service. The restore test runs those steps.

## Rules for tests and checks

- A test starts its own server on a port the system assigns, with a
  temporary configuration, data directory and token file, and passes the
  URL and token file to the CLI. No test or manual check uses port `3780` or
  the real configuration directory.
- The installer is tested with `HOME` set to a temporary directory and
  `systemctl` replaced by a stub. It is never run against the real home
  directory by an item.
- Time is passed in, so tests set the clock.

## Shared files

Items touch these in turn, so the mission runs one item at a time after the
first two: `ts/packages/server/src/server.ts`, `config.ts`, `main.ts`,
`ts/service/install.sh`, `docs/architecture/desk.md`, `ts/README.md`,
`CHANGELOG.md`, and the CLI's `main.ts`. The scrub (`atelier-7am6`) edits
two documents and the installer while `atelier-926l` moves the installer;
Git follows the move.

## Documents

- `docs/architecture/server.md` is new with `atelier-uhu3`: what the server
  is, its configuration keys, running it as a service, upgrading from
  `atelier-desk` and going back. The sections of `docs/architecture/desk.md`
  that say how to run the server move there. The cards items add the data
  directory, the cards API, the token, the file format, and backup and
  restore.
- Every example uses placeholders: `<tailnet-host>`, an address from
  `192.0.2.0/24`, `~` for the home directory, `<repository>` for a checkout.
- `CHANGELOG.md`: each item that changes what a user sees adds to the
  `0.13.0 - Unreleased` entry. The version does not change.
