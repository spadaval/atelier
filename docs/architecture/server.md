# atelier-server

`atelier-server` is the HTTP service that reads Atelier records for programs
that draw them. For each repository it is told to serve, it answers with
missions, items, reviews and what is in motion, read from commits through
the tracker's own core (`@atelier/core`), and joins them to T3 Code's
threads. Its main client is the Atelier frontend in the T3 Code fork. It
answers under `/api` alone: any other path is an unknown route, 404. Its
source is `ts/packages/server`; its unit, installer and helpers are in
`ts/service/`.

Until 0.13.0 it was named `atelier-desk`, and served the Desk's web app too.
Its port stayed the same; its executable, unit and directories were renamed,
and the app is gone, with the keys and the route it needed. [Moving from atelier-desk](#moving-from-atelier-desk) says how a
host changes over, and how it goes back.

[The Desk's API](desk.md#routes) gives every route and response but those
for follow-up cards, which are [below](#the-cards-api). Two names in that
contract still say `atelier-desk` or Desk, because clients send or match
them: the header `x-atelier-desk: 1`, which `POST /api/action` and `POST
/api/sessions` require, and the wording of some errors.

It keeps one thing of its own that must last, [follow-up
cards](#data), in a SQLite database outside the cache.

It has no sign-in. Anyone who reaches an address it listens on, by a name in
`hosts`, reads every repository it serves and can act as its `caller`. It
therefore listens on loopback unless told otherwise. Only the follow-up
card routes ask for more: [a token](#the-token-file), and a listener on
loopback.

## Running it

It takes the configuration file as its argument:

```console
$ cd ts && bun install --frozen-lockfile && bun scripts/build.ts atelier-server
$ dist/atelier-server --config ~/.config/atelier-server/config.toml
atelier-server: built from <commit>, serving on http://127.0.0.1:3780
```

It prints that line for each address and serves until SIGINT or SIGTERM,
then revokes its T3 Code session and exits with success. The commit is the
checkout's `HEAD` when it was built, which `GET /api/repos` gives too as
`built_from`; changes not committed are not marked. `atelier-server
--version` prints `atelier-server <version>`, and `atelier-server backup
--config <file>` [writes a backup](#backup-and-restore). `bun
packages/server/src/main.ts --config <file>`, from `ts/`, runs it from
source.

## Configuration

The file is TOML. An unknown key is refused, so a typo is never ignored. So
is [a key that was removed](#removed-keys), in a line that names it. A path
may start with `~/`, and a relative one is read from the
configuration file's directory; that holds for `t3.command` too, while a
`notify.command` program is resolved only when it starts with `~/`. A
change takes effect at the next restart.

```toml
caller = "ada"
repos = ["~/projects/atelier", "<repository>"]
listen = ["127.0.0.1:3780", "192.0.2.10:3780"]
hosts = ["localhost", "127.0.0.1", "192.0.2.10", "<tailnet-host>"]

[t3]
command = "~/.local/share/atelier-server/t3"
url = "http://127.0.0.1:3773/mcp"
```

| Key | Default | What it is |
| --- | --- | --- |
| `caller` | required | The name the human acts under; every view is computed for it |
| `repos` | `[]` | Repositories served, each under its directory name. Of two with the same name the first is served, and the second is listed with an error, as is one that does not read |
| `roots` | `[]` | Directories: each direct child that is a Git checkout whose `HEAD` holds `.atelier/config.toml` is served too, and any other child is skipped |
| `program_repos` | none | `[[program_repos]]` tables with `path` and an optional `branch`, for the [local program reads](desk.md#local-program-reads) |
| `fetch_seconds` | `300` | How often each repository's remote is fetched (the forge's remote, else `origin`). `0` fetches nothing |
| `state` | `~/.cache/atelier-server` | The server's own directory: `news.json`, what it has told of, and `work-next/`, the clones it writes the human's actions in |
| `data` | `~/.local/share/atelier-server/data` | The directory of [the database and its backups](#data). One inside the user's cache directory (`$XDG_CACHE_HOME`, else `~/.cache`) is refused, since a clean-up would delete it |
| `cards_token_file` | `cards-token`, beside this file | The file of [the token](#the-token-file) that opens the [card routes](#the-cards-api) |
| `url` | none | The address the human opens it at, for the links it sends. Without it a link is a path |
| `gh` | `gh` | The `gh` command, for pull requests on a GitHub forge |
| `listen` | `["127.0.0.1:3780"]` | Addresses to listen on, each `<IP address>:<port>` |
| `hosts` | `["localhost", "127.0.0.1", "[::1]"]` | The names a request's `Host` header may give, without the port. Any other is refused with 403 |
| `read_origins` | `[]` | Origins that may read the API from a page ([Cross-origin reads](desk.md#cross-origin-reads)) |
| `library_sources`, `library_origins` | none | [Local Library reads](desk.md#local-library-reads) |
| `private_notes_file` | none | An absolute path: the grants of [`POST /api/private-notes`](private-notes.md) |
| `[t3]` `command`, `url` | none | How to reach T3 Code: the `t3` program that matches the running T3 Code, and its MCP server's address. Without the table every response reports its threads as unavailable |
| `[t3]` `session_message` | see [`POST /api/sessions`](desk.md#post-apisessions) | The first message of a planning session's thread, with `{mission}` and `{repo}` filled in |
| `[notify]` `command` | none | A program and its first arguments, run when a plan is proposed or merges with a title, a line of text and a link added ([Being told](desk.md#being-told)) |

It needs something to serve: at least one of `repos`, `roots`,
`program_repos`, `library_sources` and `private_notes_file`.

### Removed keys

The server does not start on a file that still holds one of these. Delete
its line.

| Key | Removed with |
| --- | --- |
| `app` | The web app |
| `embed_origins` | The web app's page for another page to frame |

## Data

A follow-up card is what still needs the human after a conversation is
finished: a decision, something to look at, or a warning. The server keeps
cards in the data directory (`data` above), and [the cards
API](#the-cards-api) reads and writes them.

| Path in `data` | What it is |
| --- | --- |
| `atelier-server.sqlite` | The database. Its one table is `follow_up_card` |
| `atelier-server.sqlite-wal`, `-shm` | SQLite's write-ahead log and its index, there while the database is open or after a crash. The log can hold writes the database file does not, so move or copy the three together |
| `backups/` | The backups |

- Only the owner can read any of it. At every start the server sets both
  directories to mode `0700` and the database and backups to `0600`.
- A write that the server has acknowledged survives a crash or a power cut
  (`journal_mode=WAL`, `synchronous=FULL`).
- The schema's version is SQLite's `user_version`. At start the server
  brings an older database up to date, after writing a backup of it. It does
  not open one that a newer build wrote.
- When the database does not open, the server says why in its log, the card
  routes answer 503, and everything else is served as before.

One server uses a data directory at a time. To run a second one, give it a
configuration with a `data` of its own.

### Backup and restore

The server writes a backup soon after it starts when the newest one is a day
old or there is none, and then once a day. Each is a whole database that
SQLite has checked, named for the UTC time it was taken, such as
`atelier-server-20261226T070729655Z.sqlite`. The newest 14 are kept. They
are on the same disk as the database, so copy them elsewhere to survive the
loss of that disk.

To write one now, beside a running server or without one:

```console
$ ~/.local/share/atelier-server/atelier-server backup --config ~/.config/atelier-server/config.toml
~/.local/share/atelier-server/data/backups/atelier-server-20261226T070729655Z.sqlite
```

It only reads the database, and never creates or migrates one. With no
database, or one whose schema version it does not know, it writes nothing
and exits with status 1.

To restore, put a backup's name in place of `<backup>`:

```sh
systemctl --user stop atelier-server.service &&
  cd ~/.local/share/atelier-server/data &&
  aside=aside-$(date +%s) && mkdir "$aside" &&
  (for end in -journal -shm -wal ''; do
    [ ! -e "atelier-server.sqlite$end" ] || mv "atelier-server.sqlite$end" "$aside"/ || exit 1
  done) &&
  cp backups/<backup> atelier-server.sqlite &&
  systemctl --user start atelier-server.service
```

If a step fails, the ones after it do not run and the service stays stopped.
Correct what failed, then run all of it again. The database file moves last,
so when a file could not be moved it is still in place. To start the service
on it again in place of a restore, first move what is in the new `aside-`
directory back beside it: the old `-wal` file can hold writes that the
database file does not.

What was written after that backup is only in the `aside-` directory, which
nothing deletes. Never leave the old `-wal` file beside a restored database:
SQLite would apply it to the wrong one.

## The cards API

T3 Code's sidebar reads and writes follow-up cards here, and agents do with
[`atelier card`](#cards-from-the-command-line). The routes
exist only on a listener at `127.0.0.1` or `::1`: on any other address in
`listen` they answer 404, as a path that is no route does, whatever the
request carries. Each request needs [the token](#the-token-file).

```console
$ printf 'Authorization: Bearer %s' "$(cat ~/.config/atelier-server/cards-token)" |
    curl -s -H @- http://127.0.0.1:3780/api/v1/cards
{"cards":[]}
```

The header goes in by a pipe because a process's arguments can be read by
the host's other users.

| Route | Body | Answers | What it does |
| --- | --- | --- | --- |
| `GET /api/v1/cards` | | `{ cards }` | The open cards, oldest first. `?state=all` adds the settled ones, the latest 200, newest first. `?replied=1` keeps only cards with a reply |
| `POST /api/v1/cards` | a new card | `{ card, created }` | Makes a card. One whose `origin_key` is stored already is given back as it is, with `created` false |
| `GET /api/v1/cards/<id>` | | `{ card }` | One card |
| `POST /api/v1/cards/<id>/state` | `{ state }` | `{ card }` | Settles (`settled`) or reopens (`open`) it |
| `POST /api/v1/cards/<id>/snooze` | `{ until }` | `{ card }` | Hides an open card until a time with an offset, such as `2026-12-26T09:00:00Z`, or wakes it with null |
| `POST /api/v1/cards/<id>/reply` | `{ reply_id, text }` | `{ card }` | Records the human's reply. The client makes `reply_id`, a UUID |
| `POST /api/v1/cards/<id>/delivered` | `{ reply_id, thread_id }` | `{ card }` | Records that the reply reached a thread, and settles the card |
| `GET /api/v1/cards/export` | | [an export file](#the-export-and-import-file) | Every card, with every stored value |
| `POST /api/v1/cards/import` | an export file | `{ imported, present }` | Stores the file's cards. `present` counts those that were stored already |

Every write can be sent again, and the repeat changes nothing. A reply that
was already delivered is answered with 200 when it is sent again; a new one
to that card is refused until the card is reopened. A card settled by hand
takes a reply and stays settled.

A new card:

| Key | Value |
| --- | --- |
| `kind` | Required: `decide`, `look` or `warning` |
| `subject` | Required: one line of 1 to 200 characters |
| `project` | Required: `{ name, root, t3_environment_id, t3_project_id }`, of which only `name` is required, up to 200 characters |
| `body` | Up to 64,000 characters. Default `""` |
| `links` | Up to 20 of `{ label, url }`, up to 200 and 4,000 characters. Default `[]` |
| `thread` | `{ id, t3_environment_id, title }`, of which only `id` is required. Without it the card has no thread |
| `origin_key` | What makes a repeat of this create the same card |
| `source` | `agent` or `settle`. Default `agent` |
| `created_by` | Who made it |

An optional key may be null, and an unknown one is ignored. A card has one T3
environment, so a `project` and a `thread` that name different ones are
refused. Ids, roots and the other names of things outside this server are
text of up to 1,000 characters, as is a thread's title. Text here, in a reply
and in a delivery is refused when it holds half of a UTF-16 surrogate pair,
which UTF-8 cannot hold: SQLite would store another character in its place.

A card in an answer has every key, with null for what it lacks. Times are UTC
to the millisecond, such as `2026-12-26T09:00:00.000Z`.

```
{ id, origin_key, kind, subject, body, links: [{ label, url }],
  project: { name, root, t3_environment_id, t3_project_id },
  thread: { t3_environment_id, id, title } | null,
  source, state, snoozed_until,
  reply: { id, text, at, delivered_at, thread_id } | null,
  created_by, created_at, updated_at, settled_at }
```

Success is 200. A refusal is `{ "error": { "code", "message" } }`, unlike the
`{ "error": "<text>" }` of the server's other routes, because the frontend's
client reads it that way. Nothing was changed.

| Status | Code | When |
| --- | --- | --- |
| 400 | `bad-json` | The body, or a line of an import, is not JSON in UTF-8, whatever the `Content-Type`. No body at all is read as `{}`, and by the import as a file with no card |
| 400 | `bad-input` | A value is missing or not one the route takes |
| 401 | `unauthorized` | The token is missing or wrong |
| 404 | `not-found` | No card has that id |
| 404 | `no-such-endpoint` | No card route has that method and path |
| 409 | `card-settled` | A settled card cannot be snoozed |
| 409 | `already-replied` | The card is settled and its reply was delivered: reopen it to reply again |
| 409 | `reply-mismatch` | The reply delivered is not the one the card holds |
| 409 | `import-conflict` | A row of an import is stored with other values, or its `origin_key` belongs to another card |
| 413 | `too-large` | The body is over 1 MiB, or an import's over 64 MiB |
| 503 | `token-unavailable` | The token file is not usable |
| 503 | `store-unavailable` | The database did not open, or failed on this request. The log says why |

Every answer has a `Content-Length` in bytes, because T3 Code's tunnel speaks
HTTP/1.0 and has no other way to know that an answer is whole. No answer
carries an `Access-Control-Allow-Origin`, and none answers a preflight, so a
page of another origin cannot use the token.

### The export and import file

One file holds every card, as [`atelier card export`](#cards-from-the-command-line)
writes it and `atelier card import` reads it. It carries cards between
servers, and it is how Life on Rails, which kept the cards before, hands them
over: each line is what Postgres's `row_to_json` prints for a row of its
`follow_up_card` table.

It is JSON Lines in UTF-8: one JSON object on each line, one line for each
card, no header and no blank line. No cards is an empty file. The export ends
each line with a newline and has no cap; the import also takes a last line
without one.

Each object has exactly these 24 keys, every one present, with null for what
a card lacks:

| Key | Value |
| --- | --- |
| `id` | A UUID in lower case, of any version. It names the card, here and after an import |
| `origin_key` | Text or null. No two cards have the same one; any number have null |
| `kind` | `decide`, `look` or `warning` |
| `subject`, `body` | Text |
| `links` | A list of `{ label, url }`, both text and nothing else beside them. `[]` for none |
| `project_name` | Text |
| `project_root`, `t3_environment_id`, `t3_project_id` | Text or null |
| `t3_thread_id`, `thread_title` | Text or null. A card with no `t3_thread_id` has no thread |
| `source` | `agent` or `settle` |
| `state` | `open` or `settled` |
| `snoozed_until` | A timestamp or null |
| `reply_id` | A UUID in lower case, or null for a card with no reply |
| `reply_text` | Text or null |
| `replied_at`, `reply_delivered_at` | A timestamp or null. A reply with no `reply_delivered_at` still waits for delivery |
| `reply_thread_id`, `created_by` | Text or null |
| `created_at`, `updated_at` | A timestamp |
| `settled_at` | A timestamp or null |

- **A timestamp** is an ISO 8601 string: `2026-12-25T08:51:00.123456+00:00`.
  It has a `T`, seconds, none to six fractional digits, and an offset, `Z` or
  `±hh:mm`. The year has four digits. What Postgres prints for a date outside
  those years, or for `infinity`, is refused.
- **Text** is stored and given back character for character. It has no limit
  of its own here, though a request that makes a card has. Half of a UTF-16
  surrogate pair, which UTF-8 cannot hold, is refused.
- **Two rows are equal** when their JSON values are: every key, every string
  character for character, and `links` as a JSON value. Spaces and the order
  of keys do not count, and Postgres orders a link's keys otherwise than this
  server. Timestamps are strings, so `…T09:00:00Z` and `…T09:00:00+00:00` are
  different values.

The export writes the keys in the table's order and the cards by `created_at`
as an instant, then by `id`. Its timestamps are the text that was stored: an
imported one as it came, one made here in UTC to the millisecond. The cards
API shows both in the second form.

An import is one transaction, so a file is stored whole or not at all:

- A card whose `id` is not stored is stored as it is.
- One that is stored with equal values is counted as present. So a file can be
  imported again, and changes nothing.
- One that is stored with other values, or whose `origin_key` is stored under
  another `id`, refuses the file with `import-conflict`. The message names the
  line, the card and the columns that differ. A card that was imported and
  then settled, say, is such a one.
- A line that breaks the format refuses it with `bad-json` or `bad-input`, and
  the message names the line.

To move cards, import the file and then compare it with the server:

```console
$ atelier card import cards.jsonl
Imported 12 cards. 0 of the file's were there already.
$ atelier card import --verify cards.jsonl
The server holds exactly the 12 cards of cards.jsonl.
```

The file holds everything the cards say, so keep it as private as the
database, and out of a repository.

### The token file

The server makes `cards_token_file` when it starts and finds none, with mode
`0600` and 64 hex digits in it, and never changes one that is there. The
token opens the card routes and nothing else. It is read only from the
`Authorization: Bearer` header, never from the address or the body, and is in
no log line or answer. It is needed on loopback too, because T3 Code's tunnel
arrives there as any local connection does.

To change the token, delete the file and restart the server.

A file that others can read or write, or that holds anything but 64 hex
digits (a newline at the end included), is not used: the log says which it
is, the card routes answer 503, and every other route is served as before.
Delete it and restart. The file is read only at start.

### Cards from the command line

An agent leaves a card with `atelier card`, a client of the routes above. It
runs in any directory.

```console
$ atelier card add --kind decide --subject "Delete the old importer?" \
    --body "Nothing has used it since October. I would delete it." \
    --link "Diff=https://example.com/pull/12"
Left this card:
- **decide** Delete the old importer? (kiln, open; 019b59a0-6c1e-7000-8a3f-5d0f3c1b2a44)
```

| Command | What it does |
| --- | --- |
| `card add --kind decide\|look\|warning --subject "<one line>"` | Makes a card, or finds the one the same command made before |
| `card list [--all] [--replied]` | The open cards. `--all` adds the settled ones. `--replied` lists every card with a reply, open or settled |
| `card show <id>` | One card, with its body, links and reply |
| `card settle <id>`, `card reopen <id>` | Settles it, or opens it again |
| `card export` | Writes [every card](#the-export-and-import-file) to standard output, the same with `--json` |
| `card import <file>` | Stores the cards of such a file, and says how many were there already |
| `card import --verify <file>` | Changes nothing. Names each card of the file that is missing here or differs, with the columns, and each stored one that is not in the file |

Each prints text, or the API's JSON with `--json`; `--verify` then prints
`{ same, missing, differs: [{ id, columns }], extra }`. `--json` and
`--thread` may also stand before `card` or its subcommand. `card add` also
takes:

| Flag | Value |
| --- | --- |
| `--body "<text>"`, `--body-file <path>` or `-` | The body. `-` reads it from standard input. Default: empty |
| `--link "Label=url"` | A link. Repeat it for more |
| `--project <name>` | Default: the name of the card's root. Needed outside a Git checkout unless `--root` is given |
| `--root <dir>` | Default: the Git checkout the command runs in; in a linked worktree, the main one |
| `--key <origin key>` | Default: made from the thread, kind, subject and body |
| `--thread <id>` | The T3 thread that leaves the card. Default: `T3CODE_THREAD_ID` |
| `--no-thread` | The card has no thread, so a reply starts a new one |

`card add` must know its T3 thread, also with `--no-thread`, and is refused
without one. It does not fall back to another harness's session or to `human`
as the other commands do, since T3 Code could deliver no reply there. The
thread is the card's `created_by`. The card's T3 environment and project are
`T3CODE_ENVIRONMENT_ID` and `T3CODE_PROJECT_ID`; the project is left out when
`--root` names another directory than the checkout the command runs in.

`ATELIER_SERVER_URL` names another server than `http://127.0.0.1:3780`, and
`ATELIER_CARDS_TOKEN_FILE` another token file than
`~/.config/atelier-server/cards-token`. A test must set both, or it writes to
the host's own cards. A host that is not loopback is refused before the token
is read, and the request takes no proxy and follows no redirect, so the token
stays on the machine.

It exits 0 when done, 1 with one line on standard error when the server
refuses or cannot be asked, 1 when `--verify` finds a difference, and 2 when the command does not read. A command
that got no answer can be run again: it makes no second card.

## Running it as a service

`ts/service/install.sh` installs it as the systemd user service
`atelier-server`:

| Source | Installed as | What it is |
| --- | --- | --- |
| `ts/service/atelier-server.service` | `~/.config/systemd/user/atelier-server.service` | The unit |
| `ts/dist/atelier-server`, built | `~/.local/share/atelier-server/atelier-server` | The server |
| `ts/service/t3` | `~/.local/share/atelier-server/t3` | The `[t3] command`: runs the `t3` of the T3 Code version that is running |
| `ts/service/notify-mail` | `~/.local/share/atelier-server/notify-mail` | A `[notify] command` that mails the human, off until they turn it on |
| written once by `install.sh` | `~/.config/atelier-server/config.toml` | The configuration |
| written once by the server | `~/.config/atelier-server/cards-token` | [The token](#the-token-file) of the card routes |

The server keeps its cards in `~/.local/share/atelier-server/data/`
([Data](#data)), which the installer never touches. What it can lose is in
`~/.cache/atelier-server/`, with its temporary files in `tmp/` there.

### Install

From a clean checkout of the branch to install:

```console
$ ts/service/install.sh --caller ada --repo ~/projects/atelier --root <directory>
```

It builds the server, copies it and the helpers into place, writes the
configuration, enables the unit and restarts it, and fails unless the server
answers on loopback with the commit it was built from. It refuses a checkout with uncommitted changes, since that commit would not
mark them.

- `--repo <dir>` adds a repository to `repos` and `--root <dir>` a directory
  to `roots`; both can be repeated. Without a configuration, `install.sh`
  needs `--caller` and at least one of them, and stops before it changes
  anything when they are missing.
- A new configuration listens on `127.0.0.1:3780` only. `--listen
  <address>`, repeatable, adds an IP address, such as the host's own on a
  tailnet, to `listen` and `hosts`; the port is 3780 unless it names one.
  To open the server by a name, such as `<tailnet-host>`, add the name to
  `hosts` in the file.
- `--no-build` installs what `ts/dist/` already holds, whatever state the
  checkout is in. It checks that the running server answers with a commit
  the installed executable holds.

### Update

Run it again from a clean checkout of `master`, with no argument:

```console
$ ts/service/install.sh
```

It never edits an existing configuration, and says so when given `--repo`,
`--root` or `--listen`. Delete any [removed key](#removed-keys) from the file
first, or the server does not start. New commits in a served repository need no update
and no restart: every request reads the repository's refs.

### Check

```console
$ systemctl --user status atelier-server
$ curl -s -H 'Host: localhost' http://127.0.0.1:3780/api/repos | jq -r .built_from
$ curl -s -o /dev/null -w '%{http_code}\n' -H 'Host: elsewhere.example' http://127.0.0.1:3780/api/repos   # 403
$ journalctl --user -u atelier-server
```

### The unit

- It starts at boot where lingering is enabled for the user
  (`loginctl enable-linger`), and restarts five seconds after a crash or a
  SIGKILL, with no limit on how often. `systemctl --user stop` is a clean
  exit, so it stays stopped.
- `MemoryMax=1G`, `CPUQuota=100%` and `Nice=10` keep it from starving the
  host's other services.
- `UMask=0077` makes every file the server creates readable by its owner
  only.
- `Conflicts=atelier-desk.service` stops the old unit when this one starts,
  and the other way round, because both listen on the same addresses.
  `After=` makes systemd finish that stop first.
- An address beyond loopback may not exist yet at boot. A tailnet's exists
  only once `tailscaled`, a system service that a user unit cannot be
  ordered after, has brought it up. Until then the server exits with an
  error and systemd starts it again, so loopback is not served in that time
  either.

### The `t3` command after a T3 Code update

A T3 Code update adds a directory under `~/.t3/runtime/versions/` and removes
old ones, so the configuration names no version. The wrapper reads
`activeVersion` from `~/.t3/runtime/service-state.json` and runs that
version's `t3`. The server runs it for each new token, so the next token
after an update comes from the new version. `~/.local/share/atelier-server/t3
--version` prints the version it finds. The configuration holds no token.

## Moving from atelier-desk

1. Copy the configuration, point the paths into the old installed directory
   at the new one, and delete each [removed key](#removed-keys):

   ```sh
   mkdir -p ~/.config/atelier-server
   cp ~/.config/atelier-desk/config.toml ~/.config/atelier-server/config.toml
   sed -i 's|/\.local/share/atelier-desk/|/.local/share/atelier-server/|g' ~/.config/atelier-server/config.toml
   sed -i -E '/^(app|embed_origins) *=/d' ~/.config/atelier-server/config.toml
   ```

   The first `sed` changes `[t3]` `command` and, where it is turned on,
   `[notify]` `command`. Left as they were, they would keep running the old
   installation's files. The second deletes a removed key written on one
   line, as the installer wrote them. Every other key stays, `listen`, `hosts` and
   `url` among them, so the server answers at the same addresses.

   Leave `state` as it is for as long as you may go back. The two servers
   never run at once, and sharing the directory means that neither forgets
   the news in the inbox or tells you of a plan a second time. To move it
   later, stop the service, copy `news.json` into `~/.cache/atelier-server/`,
   set `state` to that directory and start the service. Until you do, do not
   delete `~/.cache/atelier-desk`.

2. Run `ts/service/install.sh`, with no argument. It disables
   `atelier-desk.service` if that is enabled, prints the commands that go
   back, and starts `atelier-server.service`, which stops the old one. The
   old unit, installed directory and configuration are left as they were.

To go back to `atelier-desk`:

```sh
systemctl --user disable --now atelier-server.service
systemctl --user enable --now atelier-desk.service
```

To swap to `atelier-server` again, with no reinstall:

```sh
systemctl --user disable --now atelier-desk.service
systemctl --user enable --now atelier-server.service
```

Once you are sure you will not go back, delete
`~/.config/systemd/user/atelier-desk.service`, `~/.config/atelier-desk/` and
`~/.local/share/atelier-desk/` by hand; the installer never does. An
`atelier-desk` that `ts/scripts/install.ts` put in a `<prefix>/bin` stays
there too.
