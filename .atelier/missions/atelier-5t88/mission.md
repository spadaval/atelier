---
schema: atelier.mission
schema_version: 3
id: atelier-5t88
title: Rename the Desk's server to atelier-server, free it from desk/, and give it durable follow-up cards with an agent CLI
status: done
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

The plan's seven items and one more merged on 2026-12-26, each approved in
its first review round. The eighth fixes two faults that a check before the
close found. The first host runs `atelier-server.service` in place of
`atelier-desk.service`, built from `c5897434cae9`, with an empty card table.
Nothing reads or writes cards on it yet: the frontend still uses Life on
Rails, and switching it is the second step.

### Items

| Item | Pull request | What it did |
| --- | --- | --- |
| atelier-926l | #482 | Moved the server package to `ts/packages/server/`, its API types to `ts/packages/server/src/api/` and the service files to `ts/service/` |
| atelier-7am6 | #481 | Took the tailnet address, host names, home paths and repository list out of the Desk documents and the installer, and added the guard test |
| atelier-uhu3 | #484 | Renamed the executable, unit, directories, build, installer and release archive to `atelier-server` |
| atelier-t3ky | #487 | The SQLite store, the card operations, the daily backup and the restore test |
| atelier-tho0 | #489 | The cards API on loopback behind the token; also fixed a descriptor leak in how the core package feeds Git its input |
| atelier-ue0o | #491 | `atelier card add`, `list`, `show`, `settle`, `reopen` |
| atelier-hrym | #493 | `atelier card export`, `import`, `import --verify`, and their two routes |
| atelier-y0mw | #495 | The documented restore stops when an old database file cannot be moved aside, and a card write refuses text that is not well-formed Unicode |

The plan was #479. Record changes by the lead were #480, #483, #488, #490,
#492 and #494.

### The criteria

The lead's own runs below were at `58500d9844c8`, before atelier-y0mw, unless
they say otherwise. A `gpt-6.1-sol` thread that wrote none of the work then
checked every line at that commit: it ran each named test file and read the
host's state, and confirmed all but what it could not repeat (the earlier
side-by-side comparison, the rollback, and the restore on the host).

- **no-desk-dependency:** in a copy of the tree with `desk/` deleted,
  `bun install --frozen-lockfile`, `bun run typecheck`, `bun test
  packages/server` (250 pass, 0 fail) and `bun run build` passed, run by the
  lead. `no-desk-dependency.test.ts` holds the import rule. CI's `desk` job
  passed on atelier-926l's and atelier-uhu3's pull requests, the last two
  that changed `desk/`; it does not run for a change that leaves `desk/`
  alone, so it was skipped on the later ones.
- **renamed:** `bun run build` wrote `dist/atelier` and
  `dist/atelier-server`, and `dist/atelier-server --version` printed
  `atelier-server 0.13.0`. The release workflow's four builds passed on the
  last pull requests, #493 and #495, and pack both names; on #484, #487 and
  #491 the two macOS builds were cancelled when a newer commit replaced
  theirs. atelier-uhu3's Report lists the mentions of the old name that
  stay.
- **reads-unchanged:** the contract tests pass with their assertions
  unedited. On the first host the old executable (built from
  `8dac5e4085e2`) and the new one ran side by side on two spare loopback
  ports with the host's configuration, fetching off. 26 GETs gave the same
  status and the same JSON once `built_from` and `age_seconds` were set
  aside, before the swap (new built from `769312c680b4`) and again for the
  installed final build, `c5897434cae9`: `/api/repos`, `/api/inbox`, `/api/sidebar`, `/api/motion`,
  `/api/programs`, `/api/programs?repo=<repository>`,
  `/api/repos/<repo>/missions`, two mission pages and one mission's history,
  two item pages, `/api/records/<id>`, `/api/roadmap`, `/api/launch`,
  `/api/history` by days and by ids, `/api/checks`, `/api/ties`,
  `/api/thread` (404 from both), `/api/disputed`, `/api/proposed`,
  `/api/declined` and an unknown route (404 from both), `/embed` and `/`.
  Two reads of the live server a minute apart differ on their own, as
  threads move, which is why the comparison is side by side and not before
  and after.
- **rollback:** after the swap, `systemctl --user disable --now
  atelier-server.service` and `systemctl --user enable --now
  atelier-desk.service` each printed the symlink they removed or made, and
  `/api/repos` answered from the old build 2 seconds later, with
  `atelier-desk` holding both listeners. `systemctl --user disable --now
  atelier-desk.service` and `systemctl --user enable --now
  atelier-server.service` returned to the new build in 4 seconds. This was
  done once, with the build of atelier-uhu3, and not repeated after the
  cards items; the old unit, its directories and its configuration have not
  been touched since.
- **scrubbed:** `public-files.test.ts` passes on `master` in CI's `changes`
  and `ts` jobs. atelier-7am6's Report shows it failing on the nine lines the
  item removed.
- **durable-store**, **restore**, **cards-api**, **cards-auth**,
  **card-cli**, **import-export:** the tests named in each item's Report
  pass in CI's `ts` job, and the guard controls catch the removal of each
  guard they added. Two faults got past these tests and the reviews, and
  atelier-y0mw fixed both with tests that fail without the fix: the
  documented restore went on after a failed move of the old `-wal` file and
  opened the restored database with that log beside it, and a create or
  reply holding half of a surrogate pair was answered as sent and stored
  changed.
- **live:** below.

### The first host

| What | Where | Shown by |
| --- | --- | --- |
| Unit | `atelier-server.service`, active and enabled; `atelier-desk.service` inactive and disabled | `systemctl --user is-active`, `is-enabled` |
| Executable | `~/.local/share/atelier-server/atelier-server`, built from `c5897434cae9` | the unit's `ExecStart`; `built_from` in `/api/repos` |
| Listeners | loopback and the tailnet address, port `3780`, as before | `ss -ltnp` |
| Configuration | `~/.config/atelier-server/config.toml`, mode `0600`, a copy of the old one with three paths changed | `diff` of the two |
| Database | `~/.local/share/atelier-server/data/atelier-server.sqlite`, WAL, schema version 1, one table of 24 columns, no rows; directory `0700`, files `0600` | `stat`; `sqlite3` opened read-only |
| Token | `~/.config/atelier-server/cards-token`, mode `0600`, 64 hex digits | `stat`; a pattern match that prints no digit |
| Backups | `~/.local/share/atelier-server/data/backups/`, three so far: the one the server took at its first start and two from `atelier-server backup --config ~/.config/atelier-server/config.toml`, all `0600` | `ls`, `stat` |
| `atelier` on `PATH` | `~/.local/bin/atelier`, the same commit, with `card` | `atelier card --help` |

- A card route there answered 401 with no token, with a wrong one, and with
  the right one in the query and none in the header; 200 and `{"cards":[]}`
  with the right one; and 404 on the tailnet listener with the right one,
  where `/api/repos` answered 200. The journal holds no token.
- The lead sent the token in a query once to make that check, so the token
  was replaced afterwards, by deleting the file and restarting, as the
  document says. Nothing used it yet.
- Restore, with the final build: a throwaway server under a scratch home
  directory held a copy of the live backup in its `backups/` and one card
  written after it, and was killed with `SIGKILL`, leaving its `-wal` and
  `-shm` files. The restore commands, taken from
  `docs/architecture/server.md` as printed and run with a stand-in
  `systemctl`, exited 0, moved the three old files into an `aside-`
  directory and left the backup alone in their place. The server started on
  it listed no cards, as the live one does, and `quick_check` said `ok`. The
  live table still held none afterwards.
- A throwaway server with its own configuration, data and token, never the
  live one, ran `atelier card add` (twice, one card), `add --no-thread`,
  `list`, `show`, `settle` and `reopen`; refused an `add` with no thread
  (exit 2) and a URL that is not loopback (exit 1); recorded a reply whose
  delivery was never reported; took a backup; exported; and was killed with
  `SIGKILL`. The backup, copied into a second data directory, showed the
  card with its reply not delivered, and `card import --verify` found
  exactly the exported cards. The delivery sent again then settled the
  card. The first directory, started again after the kill, still held the
  reply. This ran with the build of atelier-hrym and again with the
  installed final build.
- `state` still names the old cache directory, and `private_notes_file` and
  `library_sources` still point into the old configuration directory. Both
  are on purpose while a rollback is possible; `docs/upgrade.md` and
  `docs/architecture/server.md` say how to move them.

To go back to the old server:

```sh
systemctl --user disable --now atelier-server.service
systemctl --user enable --now atelier-desk.service
```

### Review

Eight items, eight first-round approvals, all by `gemini-4-neon`; a round
took 5 to 10 minutes from submission to verdict. This build's `status`
prints no pace line, so those numbers are from the records' commits. The
reviews deferred six findings: five were taken into a later item of the
mission and fixed there, and atelier-hrym's one was fixed before its merge.
No finding was raised after a round one, because no item had a second
round.

That record is better than the work was. Two items took a change after
their approval: atelier-tho0 the Git input fix, where a second reviewer the
lead asked for found two faults, fixed before the merge, and atelier-hrym
the fix for its deferred finding. Atelier could not record a review of
either (atelier-3tqy). And the check before the close, by another family's
model, found the two faults atelier-y0mw fixes, in code three of the
reviews had approved.

The plan had two round-1 reviews: `gpt-6.1-sol` approved, and
`gemini-4-neon` asked for changes with seven findings, all fixed in the plan
before it merged.

### Not done

- The frontend was not run against this server, no live card was moved, no
  other host was installed, and no release tag was pushed. All four are as
  the plan said.
- Home directory paths remain in 83 finished records and in the frozen
  scorecard baseline, and five records name a host. atelier-n36c asks whether
  they should stay.
- What the scrub removed is still in Git history: the tailnet address, the
  tailnet DNS name and a host name in earlier versions of
  `docs/architecture/desk.md` and `desk/README.md`; one person's list of
  repositories in those two and in `desk/service/install.sh`; and a home
  path in one file under `evals/agent-factory/results/`. `master` is never
  rewritten, so they stay there.
- The server still drops a read that takes it longer than 10 seconds
  (atelier-7x4a). It did so before this mission.
- `atelier card add --body-file`, and a body on standard input, replace
  bytes that are not UTF-8 before sending them (atelier-9o3m).
- The restore commands were run under dash, bash and busybox, not under zsh
  or on macOS.

## Plan responses

- 1-6wma.1: fixed in 361f9491e2a93c7af10396b6d8abc90e70ed3f83
- 1-6wma.2: fixed in 361f9491e2a93c7af10396b6d8abc90e70ed3f83
- 1-6wma.3: fixed in 361f9491e2a93c7af10396b6d8abc90e70ed3f83
- 1-6wma.4: fixed in 361f9491e2a93c7af10396b6d8abc90e70ed3f83
- 1-6wma.5: fixed in 361f9491e2a93c7af10396b6d8abc90e70ed3f83
- 1-6wma.6: fixed in 361f9491e2a93c7af10396b6d8abc90e70ed3f83
- 1-6wma.7: fixed in 361f9491e2a93c7af10396b6d8abc90e70ed3f83
