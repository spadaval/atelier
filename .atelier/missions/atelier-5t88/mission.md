---
schema: atelier.mission
schema_version: 3
id: atelier-5t88
title: Rename the Desk's server to atelier-server, free it from desk/, and give it durable follow-up cards with an agent CLI
status: open
labels: []
lead: thread:delegated-task:command%3Amcp%3Af754bb37-cda0-455a-90d2-6e350af23493%3Adelegate-task%3A5c34f58c-5c05-4e94-8906-8f2a2d757f0a
planners:
- thread:delegated-task:command%3Amcp%3Af754bb37-cda0-455a-90d2-6e350af23493%3Adelegate-task%3A5c34f58c-5c05-4e94-8906-8f2a2d757f0a
ready: null
created_at: 2026-12-26T07:05:16.682Z
---

## Why

Sumeet gave this direction on 26 December 2026. T3 Code's custom frontend now
draws the views the standalone Desk web app was built for, so that web app
(`desk/`) is to be retired. Its server stays: it is the backend the T3
frontend reads missions, items and programs from. He also wants follow-up
cards kept by that server. A follow-up card is what still needs him after a
conversation is finished: a decision, something to look at, or a warning.
T3's sidebar shows the cards and carries his reply back to the thread. Life
on Rails (LoR), another of his services, stores them today, which makes that
service a second backend for the same frontend.

Three things stand in the way today:

- The server cannot be built without the web app's directory. Its response
  types live in `desk/src/api/`, and its unit, installer, mail helper and
  `t3` wrapper live in `desk/service/`. Deleting `desk/` would break the
  server build and the running service.
- The server has no durable state. Its only state directory is under
  `~/.cache`, which is the wrong place for cards.
- This public repository's Desk documents and installer name one host's
  tailnet address, host names and repository list.

This mission is the first of three steps. The second, in other repositories,
points the T3 frontend's cards at this server and moves the live cards across.
The third deletes `desk/` and the routes only it used. So this mission only
adds and renames, and nothing the T3 frontend reads today may change.

## Outcome

- The server builds, tests, installs and runs with no file under `desk/`.
  `desk/` still builds and works, reading the response types from `ts/`.
- The server is `atelier-server`: the executable, the systemd unit, the
  configuration directory `~/.config/atelier-server/`, the installed
  directory `~/.local/share/atelier-server/` with durable data in its
  `data/` subdirectory, the build and install scripts, and the release
  archive. It listens on port `3780` as before, and every route that
  answered before answers the same. A host can go back to
  `atelier-desk.service` with two commands.
- The tracked documents and scripts no longer name one host's tailnet
  address, host names, home directory or repository list, and a test keeps
  the network details from coming back.
- `atelier-server` keeps follow-up cards in a SQLite database under its data
  directory. Writes are transactional, the schema is versioned, the server
  backs the database up every night, and a restore from a backup is tested,
  including one taken while a reply was waiting to be delivered.
- The server answers the follow-up cards API the T3 frontend already speaks
  (`/api/v1/cards…`), on the loopback listener only, to a caller that sends
  the token from a `0600` file.
- `atelier card add|list|show|settle|reopen` works from any directory, so an
  agent can leave and read cards without LoR.
- `atelier card export` writes every card, and `atelier card import` loads a
  complete export of LoR's `follow_up_card` table, keeping each id and each
  value exactly, so the second step can move the live rows and check them
  row for row.

## Success criteria

Each line names its check. `architecture.md` holds the contracts the checks
test.

- **no-desk-dependency:** with `desk/` removed from a scratch copy of the
  tree, `bun install --frozen-lockfile`, `bun run typecheck`, `bun test
  packages/server` and `bun run build` in `ts/` all pass, and a test in
  `ts/` holds that no file under `ts/` imports from `desk/`. CI's `desk` job
  passes on the same commit with `desk/` present.
- **renamed:** `bun run build` writes `ts/dist/atelier` and
  `ts/dist/atelier-server`; `ts/dist/atelier-server --version` prints
  `atelier-server <version>`; the release workflow's pull-request run packs
  both names for its four targets; and every mention of `atelier-desk` left
  in a tracked file outside `.atelier/` is about the old name on purpose
  (rollback, upgrade notes, history), each listed in the rename item's
  Report.
- **reads-unchanged:** the server package's contract tests pass unchanged in
  what they assert, and on the lead's host the responses of the read routes
  and `/api/programs` captured before and after the swap are the same once
  the fields that name a build or a time are set aside. The Result holds the
  route list and the comparison.
- **rollback:** on the lead's host, after the swap, the two rollback commands
  bring `atelier-desk.service` back on port `3780` and the two swap commands
  return to `atelier-server.service`. The Result holds the commands and what
  each printed.
- **scrubbed:** the guard test in `ts/` fails on a tracked file that holds a
  tailnet address, a tailnet DNS name or a home directory path, outside the
  two excepted directories `decisions.md` names, and passes on `master`.
- **durable-store:** the store's tests pass: a fresh database is created
  under the data directory in WAL mode at the current schema version, with
  the directory, the database, its `-wal` file and a backup readable by
  their owner only; a
  database at an older version is migrated in order and backed up first; a
  newer one is refused without being changed; a configuration whose data
  directory is under the user's cache directory is refused; a write that
  fails part-way leaves the row as it was.
- **restore:** a test backs up a database holding a card whose reply is
  recorded and not delivered, restores the backup into a fresh data
  directory by the documented steps, and then: the card and its reply read
  the same, the delivery acknowledgement with the same `reply_id` settles the
  card once, a repeat of it changes nothing, and one with another `reply_id`
  is refused. A second test kills the server with `SIGKILL` after a reply is
  acknowledged to the client and finds the reply after a restart.
- **cards-api:** the API tests pass against a server started on an ephemeral
  port: every route in `architecture.md`, each idempotent write repeated,
  every refusal with its status and code, and a request framed as the T3
  tunnel frames it (HTTP/1.0, `Connection: close`) answered with a
  `Content-Length` equal to the body's byte length.
- **cards-auth:** tests show a card route answers 401 without the token or
  with a wrong one, 404 on a listener that is not loopback even with the
  right token, and 503 when the token file is missing a usable token or is
  readable by others; that the token is never read from the URL; and that no
  log line or error body holds it.
- **card-cli:** tests run `atelier card add`, `list`, `show`, `settle` and
  `reopen` against a throwaway server from a directory that is not an
  Atelier repository; the same `add` run twice makes one card; a failure
  prints no token.
- **import-export:** tests import a file of rows written as Postgres's
  `row_to_json` prints them (microsecond timestamps with an offset, a null
  `origin_key`, a reply waiting for delivery, a settled card), export them,
  and find each exported row equal to its imported row value for value, the
  timestamp strings character for character; importing the same file again
  changes nothing; a file that conflicts with a stored row changes nothing
  and names the row.
- **live:** on the lead's host, `atelier-server.service` runs the merged
  build, the database and its backups sit under
  `~/.local/share/atelier-server/`, the token file is mode `0600`, one
  backup has been taken and restored into a throwaway instance whose export
  matches, and the live card table is empty. The Result records each with
  the command that showed it, and no host name, address or home path.

Not run or proven when the mission closes:

- The T3 frontend still reads cards from LoR. Nothing in this mission
  changes that frontend, so the cards API is proven by this repository's
  tests and a throwaway instance, not by the frontend.
- No live card is moved. The import is proven on test rows only.
- No host other than the lead's is installed or swapped.
- No release tag is pushed, so no release archive is published.
- The server still serves the web app, `/embed`, `/api/private-notes`,
  `/api/library`, `POST /api/action` and `POST /api/sessions`, and still
  listens on the tailnet address. Removing them is the third step.

## Scope

Items, in order. The first three make the server stand alone under its new
name, and the lead installs that on its host before the last four start.

Enablers:

1. `atelier-926l` (high): move the server package to `ts/packages/server/`,
   the response types to `ts/packages/server/src/api/` and the service files
   to `ts/service/`. Nothing a user or a client can observe changes.
2. `atelier-7am6` (high, may run beside `atelier-926l`): take the host's
   tailnet address, host names, home paths and repository list out of the
   Desk documents and the installer, and add the guard test.

Delivery:

3. `atelier-uhu3` (high, blocked by `atelier-926l` and `atelier-7am6`): the
   rename to `atelier-server`, with the upgrade and rollback steps written
   down.
4. `atelier-t3ky` (high, blocked by `atelier-uhu3`): the SQLite store, the
   card operations on it, the nightly backup and the restore tests. This is
   the walking skeleton of the cards work: the server opens the database at
   start, and the operations are tested without HTTP.
5. `atelier-tho0` (high, blocked by `atelier-t3ky`): the cards HTTP API, its
   token and the loopback rule.
6. `atelier-ue0o` (high, blocked by `atelier-tho0`): `atelier card`.
7. `atelier-hrym` (high, blocked by `atelier-ue0o`): export and import.

The lead's own steps change a host, not this repository, so they have no
item. After item 3 merges the lead installs `atelier-server` on its host and
swaps the unit, and after item 7 it installs again and runs the checks of
the `live` criterion. The Result records both.

The open items about the Desk are decided in `decisions.md`, "The open Desk
items", and the drops are on this mission's branch.

Out of scope:

- Deleting anything: `desk/`, `/embed`, `/api/private-notes`,
  `/api/library`, `POST /api/action`, `POST /api/sessions`, the tailnet
  listener, or the `desk` CI job.
- Any change to what an existing route answers.
- Changing the T3 frontend, LoR, or the skills and documents that tell
  agents to use `lor card`. They switch in the second step, together.
- Server state with no reader: no attention, last-seen or run-health tables.
- The helper that exports LoR's Postgres table. It belongs in LoR's
  repository. This mission defines and documents the file it must write.
- Rewriting Git history. `master` is never force-pushed, so the details the
  scrub removes stay in earlier commits; the Result lists them.
- Finished records under `.atelier/` and the frozen scorecard baseline,
  which keep the home paths they hold (`decisions.md`, "What the scrub
  covers").

## Authority

No step in this plan is one a revert cannot undo, so none waits for the
human. The limits below are stricter than normal development:

- No item's implementer or reviewer installs anything on a host, runs the
  service installer against the real home directory, or starts, stops or
  restarts a user service. Only the lead does, after the merge.
- No test or manual check sends a card write to a server it did not start
  itself. The live card table stays empty until the second step imports
  into it.
- Nothing outside this repository is changed: not the T3 frontend's
  checkout, not LoR's repository, services or database. T3 Code is never
  restarted.
- No commit, record or pull request holds a host name, a tailnet address, a
  home directory path, a personal repository list, or a link to a private
  note or thread.
- No release tag is pushed.

The lead may reshape a later item's checklist as earlier items land, split
an item, and file follow-ups, inside the Outcome above. A change to the
Outcome, or to a decision in `decisions.md` marked as the human's, goes back
to Sumeet.

## Result

## Plan responses

- 1-6wma.1: fixed in 361f9491e2a93c7af10396b6d8abc90e70ed3f83
- 1-6wma.2: fixed in 361f9491e2a93c7af10396b6d8abc90e70ed3f83
- 1-6wma.3: fixed in 361f9491e2a93c7af10396b6d8abc90e70ed3f83
- 1-6wma.4: fixed in 361f9491e2a93c7af10396b6d8abc90e70ed3f83
- 1-6wma.5: fixed in 361f9491e2a93c7af10396b6d8abc90e70ed3f83
- 1-6wma.6: fixed in 361f9491e2a93c7af10396b6d8abc90e70ed3f83
- 1-6wma.7: fixed in 361f9491e2a93c7af10396b6d8abc90e70ed3f83
