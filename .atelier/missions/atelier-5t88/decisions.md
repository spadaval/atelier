# Decisions

Sumeet set the direction on 26 December 2026; the first section is his. The
second came from the lead of the wider programme this mission is a step of,
so that two repositories agree. The rest are the planner's, made from the
code and the two systems this server has to agree with. Each says what was
turned down and why.

## The human's

- Retire the standalone web app in `desk/` completely. Keep its server.
- Rename the server to `atelier-server`, with its configuration in
  `~/.config/atelier-server/` and durable data in
  `~/.local/share/atelier-server/`, never under `~/.cache`.
- Keep follow-up cards in the server, in SQLite, with WAL mode, versioned
  migrations, a nightly `VACUUM INTO` backup and a tested restore.
- Serve card routes on loopback only, behind a scoped bearer token from a
  `0600` file. The tunnel from the T3 frontend is not authentication.
- Ship `atelier card` to replace `lor card`.
- This step only adds and renames. Deleting waits until the T3 frontend has
  switched over.
- No server state without a reader.

## The programme lead's: the import file

The import file is JSON Lines, one object for each row of LoR's
`follow_up_card` as Postgres's `row_to_json` prints it, with the table's 24
column names as keys. The import is idempotent by `id`, keeps `origin_key`
unique where present, and keeps every timestamp exactly, because the move
of the live cards is checked by comparing an export with that file row for
row. LoR's export helper is written to the same format, in LoR's
repository.

## One mission, with the rename live before the cards start

One mission of seven items, where the lead installs the renamed server on
its host after the third item and before the fourth.

Two missions were considered. They would cost a second plan review for work
that shares one outcome and the same files, and the order already gives what
two missions would: the rename is proven on a running host before any card
code depends on the new directories.

## The package moves in the first item, the names a user sees in the third

`atelier-926l` moves directories (`ts/packages/desk` to
`ts/packages/server`, the types, the service files) and changes nothing a
user or client can see. `atelier-uhu3` changes the executable, unit and
directories.

Doing both at once was turned down: a reviewer could not tell a moved file
from a changed one, and a fault in the swap would be mixed with a fault in
the move. Moving the types into `ts/packages/desk/src/api/` first and
renaming the package later was turned down because it moves 116 files
twice.

## What the scrub covers

In: every tracked file outside the two exceptions below. That is the tailnet
address and DNS name (found only in `docs/architecture/desk.md` and
`desk/README.md`), the bare host names beside them, home directory paths,
and the list of one person's repositories that the installer writes into a
new configuration and the document repeats. The installer change is also a
fix: it should not write someone else's repositories into a stranger's
configuration.

Left as they are, and named in the mission's Result:

- Finished records under `.atelier/`. 83 of them hold a home directory path,
  mostly reviewers' links to files in their checkouts, and 5 hold a host
  name. None holds a tailnet address or DNS name. They are the record of
  what was reviewed; rewriting them changes plan sections of agreed
  missions, which the merge gate treats as amendments needing their own
  reviews; and agents write such paths into new records daily, so a
  one-time rewrite would not hold. Keeping home paths out of records needs
  a rule for every agent, which is a decision of its own. It is filed as an
  item outside this mission.
- `docs/architecture/quality/scorecard-baseline/`. Its manifest holds home
  paths on about 4,100 lines, as the keys the scorecard scripts read. It is
  frozen evidence that open items (`atelier-c1z3`, `atelier-pwhn`) compare
  against.
- The names of his other repositories where they are the subject: the
  cutover kit written for those repositories, the recorded parity evidence,
  the design history and the changelog. The charge was lists in public
  documents and the installer; removing every mention would mean rewriting
  evidence.
- Git history, which is not rewritten.

The guard test checks tailnet addresses (`100.64.0.0/10`), `.ts.net` names
and home directory paths other than placeholder names. It cannot check for
a host name without holding it.

## Card routes keep LoR's paths, bodies and errors

`/api/v1/cards…`, with LoR's request and response shapes and error codes.

The T3 frontend's client and its tunnel's path check are written to them,
so the second step changes the port and the token file and leaves the rest.
A shorter path such as `/api/cards` was turned down: it would look tidier
here and cost a client rewrite there, in a checkout that serves live
sessions. The error body is `{ error: { code, message } }`, unlike this
server's older `{ error: "<text>" }`, because the client reads
`error.message`; the older routes are not changed, since their clients match
on them.

## Timestamps are stored as text, and a card shows them normalised

The export must return an imported timestamp character for character, with
its microseconds and offset, and JavaScript's `Date` holds milliseconds. So
the row keeps the text, ordering is by instant to the microsecond, and a
card in an API response shows `toISOString()`'s form, as LoR's API does
today.

Storing epoch numbers was turned down: it loses the offset, so the export
could not reproduce the file. Showing the stored text in cards was turned
down: the frontend would receive a different string than it does today for
the same card.

## The server makes the token file, and a card fault never stops the reads

The server creates the token file at first start and never replaces it, as
LoR does, so installing needs no extra step and a restart does not
invalidate a client. When the token file or the database is unusable, card
routes answer 503 and everything else runs.

Refusing to start was turned down: the T3 frontend reads missions from this
server all day, and a problem with cards should not take that away.

## `atelier card` is an HTTP client

It calls the server. Opening the database from the CLI was turned down: two
writers, the CLI carrying the schema, and the token rule bypassed.
`atelier card` must work outside an Atelier repository, since agents leave
cards from any project.

Import and export go through the server too, with a route each, for the
same reason. `import --verify` compares on the client and needs no route.

## Backups are in-process, and a restore is a copy

The server takes the nightly backup itself, so there is no timer unit to
install or forget. `atelier-server backup` takes one on request, for the
installer's checks and before risky work. Restore stays the documented
copy with the service stopped. A restore command was turned down for now:
it would have to know whether a server is running, and the copy is four
commands that a test runs as written.

## The version stays 0.13.0, and no tag is pushed

`0.13.0` is not released, so the rename goes into its entry: no published
archive ever held `atelier-desk` under that version. Pushing a tag
publishes archives, which is outside this mission.

## The open Desk items

The web app is going, so an item that only improves it is dropped. An item
about what the server reads or answers on a route the T3 frontend uses is
kept. Dropped items are dropped on this mission's branch.

| Item | Decision | Why |
| --- | --- | --- |
| `atelier-yy4j` Delete the Desk's three T3-only pages | Drop | The third step deletes all of `desk/`, these pages included. This was the last open item of `atelier-osel`, which its lead can now close. |
| `atelier-bbia` Show a gardener's run on the Desk | Drop | A new page in the web app. |
| `atelier-hj6b` Show a mission's history on the Desk | Drop | A new tab in the web app. |
| `atelier-ic22` Cmd-K finder | Drop | Web app only. T3 Code has its own finder. |
| `atelier-sorp` A proposed plan's items as waves | Drop | A new view in the web app. |
| `atelier-tybt` A finding waiting on the lead's ruling, on the Disputed page | Drop | The Disputed page exists only in the web app. `status`, `show` and `list --disputed` already list such a finding. |
| `atelier-zc0o` Mission control's j and k keys | Drop | A bug in a web app page. |
| `atelier-plr9` A mission's page as a one-file snapshot | Drop | It snapshots the web app's page, and the T3 frontend now draws the mission page beside the thread. |
| `atelier-uwqy` Read the fixture Desk's address once it is whole | Drop | Its file, `t3-extension/fixture-desk.mjs`, left this repository with the extension. |
| `atelier-f3ax` Say `atelier-yclc` was dropped | Drop | The sentences are about the Desk's stop action, which the third step deletes with its documents. |
| `atelier-3zh2` A thread waiting on an approval, in the Inbox and the waiting count | Keep | The fix is in the server's `/api/inbox` and `/api/sidebar`, which the T3 frontend reads. |
| `atelier-h7e9` Count branch-filed loose items as the roadmap does | Keep | The count is in the server's missions read. |
| `atelier-vv54` Malformed Responses lines | Keep | The server's item read drops them before any client sees them. |
| `atelier-lmwb` Merge's own rule for which branches change a plan | Keep | Server correctness: it restates a rule core owns. |
| `atelier-b0lx` Resolve a relative notify program beside the configuration | Keep | Server configuration. |
| `atelier-jz8q` Move `/api/history` and `/api/launch` to core's record history | Keep | Both are routes the T3 frontend reads. Its stated wait, on the extension's fixture, ended when the extension left. |
| `atelier-5l1y` One account of the same work for CLI and Desk | Keep | About shared projections, not the web app. It waits on `atelier-n248`. |
| `atelier-en75` Install on hosts before migrating open items | Keep | A host rollout. Its "rebuilt Desk" is `atelier-server` once this mission lands. |

Kept items name `ts/packages/desk/`, which `atelier-926l` moves. That item
updates the paths in open items' text.

Not decided here: the open items about the T3 extension (`atelier-8r3i`,
`atelier-jr1b`, `atelier-ngzf`, `atelier-kjc4`, `atelier-m3hw`,
`atelier-eqzk`, `atelier-u914`). The extension's source left this
repository, so they may be stale, and they are not about the web app.
