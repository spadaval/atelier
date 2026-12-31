# Architecture

The contracts the items build to. Facts under "Today" were read in the tree
at `8262cb8ca`, and the frontend's requests in the `spadaval/t3code` fork,
branch `graia/frontend`, at `271f7b58cd`. Anything not read there is marked
as an assumption with the item that checks it.

This is a living document. atelier-v01w closed on 30 December 2026 with the
frontend live at `898d909b27` of the same branch. The lead read its requests
again at that commit and brought "What the frontend calls" up to date;
`notes.md` says what changed.

## Today

- `desk/` holds the web app: 63 tracked files, among them `desk/e2e/` (a
  Playwright suite that answers every API call from fixtures) and
  `desk/live/` (two scripts that run against a built server). It builds
  against the response types in `ts/packages/server/src/api/`.
- CI's `desk` job runs for a change under `desk/` or
  `ts/packages/server/src/api/`. `scripts/ci-jobs.sh` decides that,
  `scripts/ci-jobs.test.sh` tests it, `desk/atelier-component.toml` mirrors
  it, and `ts/packages/cli/test/dogfood.test.ts` fails when they disagree.
  `.github/workflows/v-release.yml` does not build or pack the web app.
- `Desk.handle(request, boundHost)` in `ts/packages/server/src/server.ts`
  routes in this order: `/api/private-notes` and `/api/library`, each
  before the Host check, with a Host gate of its own; the Host check; any
  path outside `/api/`, which `appFile` answers from the `app` directory, or
  404 when `app` is not set; `/api/programs` and the cards paths, on a
  loopback listener only; `/api/action` and `/api/sessions`, which need the
  header `x-atelier-desk: 1` and an Origin the server answers to; and the
  read routes in `route()`.
- `GET /api/embed` answers the `embed_origins` list. Only the web app's
  `/embed` page reads it.
- `act.ts` (353 lines) commits a stop or an answer in a clone at
  `<state>/work-next/<repo>` and pushes it through `forgeWrites`. When the
  push fails the commit stays in that clone and nowhere else. The retired
  Rust service kept its clones under `<state>/work/`. `sessions.ts` starts
  a T3 Code thread with a token that may operate, issued for that one call.
  Every other use of T3 Code is with a token that only reads.
- A mission's page carries `can_stop` and an item's page `can_answer`. Both
  are worked out in `server.ts` from `forge.writes`.
- `news.ts` keeps what it has told of in `<state>/news.json`, gives each
  piece of news a `link` to `/r/<repo>/mission/<id>` (prefixed with `url`
  when that key is set), and runs `[notify] command` with a title, a line of
  text and the link. `ts/service/notify-mail` takes the three.
- `library.ts` and `private-notes.ts` in the server are transports for
  `ProjectLibrary` (`ts/packages/core/src/library.ts`) and
  `PrivateNotesReader` (`ts/packages/core/src/private-notes.ts`, with
  `private-notes-fs.ts`). Their other callers are their tests and
  `ts/examples/library/` and `ts/examples/private-notes/`.
  `ts/examples/decision-notes/notes.ts` imports `markdownCitations` from
  core's `library.ts`.
- `loadConfig` refuses an unknown key. The top-level keys are `caller`,
  `repos`, `roots`, `program_repos`, `fetch_seconds`, `state`, `data`,
  `cards_token_file`, `url`, `gh`, `listen`, `hosts`, `app`,
  `embed_origins`, `read_origins`, `library_sources`, `library_origins`,
  `private_notes_file`, `t3` and `notify`. `[t3]` holds `command`, `url` and
  `session_message`.
- `listen` takes any IPv4 or bracketed IPv6 address with a port. The
  installer's `--listen` adds addresses to a new configuration, and the
  unit's comments explain a start that fails until a tailnet address exists.
- Two tests name a listener beyond loopback in a configuration to show a
  route is closed there: `programs.test.ts`, whose helper lists
  `192.0.2.1:3780`, and `cards-api.test.ts`, which starts a real server on
  `0.0.0.0` with a port the system assigns. The second is the only test
  behind the guard control "card routes on a loopback listener alone".
- `ts/scripts/rehearse.ts`, which CI's `ts` job runs, starts the built
  server, reads `can_answer`, and answers a question through `POST
  /api/action`.
- The T3 frontend reads through T3 Code's tunnel as plain HTTP/1.0 with
  `Host: 127.0.0.1:3780`, `Accept: application/json` and `Connection:
  close`, and takes an answer as whole only when `Content-Length` equals the
  body's byte length. Where the tunnel is not available it reads some routes
  directly from the desktop app's origin, which `read_origins` allows.
- `CHANGELOG.md`'s newest entry is `0.13.0 - Unreleased`.

## What the frontend calls

Every request `apps/web/src/atelier/` and `apps/web/src/cards/` send to this
server at `898d909b27`, and two that the commit the plan read sent and this
one no longer does (7 and 14), which the test keeps because the routes stay.
The first eighteen are GETs with no credentials.

| # | Request |
| --- | --- |
| 1 | `GET /api/repos` |
| 2 | `GET /api/inbox` |
| 3 | `GET /api/sidebar` |
| 4 | `GET /api/launch?repo=<repo>` |
| 5 | `GET /api/roadmap?repo=<repo>` |
| 6 | `GET /api/history?repo=<repo>&days=7` |
| 7 | `GET /api/history?repo=<repo>&ids=<id>,<id>` |
| 8 | `GET /api/repos/<repo>/missions` |
| 9 | `GET /api/repos/<repo>/missions/<id>` |
| 10 | `GET /api/repos/<repo>/missions/<id>/history` |
| 11 | `GET /api/repos/<repo>/doc?path=<path>&at=<commit>` |
| 12 | `GET /api/repos/<repo>/items/<id>` |
| 13 | `GET /api/records/<id>` |
| 14 | `GET /api/thread?id=<identity>&full=1` |
| 15 | `GET /api/ties?thread=<identity>` |
| 16 | `GET /api/programs` |
| 17 | `GET /api/programs?repo=<repo>` |
| 18 | `GET /api/repos/<repo>/missions?done=true` |

With the cards token, on loopback: `GET /api/v1/cards`, `GET
/api/v1/cards?state=all`, `GET /api/v1/cards/<id>`, `POST /api/v1/cards`,
and `POST /api/v1/cards/<id>/state`, `/snooze`, `/reply` and `/delivered`.
`atelier card` also uses `GET /api/v1/cards/export` and `POST
/api/v1/cards/import`. No item touches the nine card routes or the files
that serve them.

The frontend sends nothing to `/embed`, `/api/embed`, `/api/action`,
`/api/sessions`, `/api/private-notes` or `/api/library` at that commit, and
no request to a path outside `/api/`.

atelier-kt87's test sends requests 1 to 18 against a fixture, framed as the
tunnel frames them, and holds status, `Content-Length` and body. Every one
of the eighteen answers 200 there. The fixture configures T3 Code through
the stand-in in `ts/packages/server/test/t3-stand-in.ts`, with a thread
whose identity the records name, so that request 14 answers with that
thread's full read and the mission and item pages carry its joins. Without
it the baseline would hold a 404 and empty joins, and would not notice the
thread read breaking when the session code goes. It also
holds which of them answer a direct read from a configured origin with
`access-control-allow-origin`, as `integrationRead` decides today. It does
not repeat the cards tests, which already send the tunnel's framing.

## What goes, and with which item

| Thing | Item |
| --- | --- |
| `desk/`, `desk/e2e/`, `desk/live/`, `desk/atelier-component.toml` | `atelier-z5cd` |
| CI's `desk` job; the `desk` output and rule in `scripts/ci-jobs.sh` and its test; the web app's share of `dogfood.test.ts` and of `ts/atelier-component.toml`'s notes | `atelier-z5cd` |
| The installer's build and copy of the web app, and `desk/dist/` under `--no-build` | `atelier-z5cd` |
| `appFile`, the `/embed` page, `GET /api/embed`, `app`, `embed_origins`, `EmbedResponse` | `atelier-z5cd` |
| `no-desk-dependency.test.ts`, which guards a directory that no longer exists | `atelier-z5cd` |
| `POST /api/action`, `POST /api/sessions`, `act.ts`, `sessions.ts`, the `x-atelier-desk` header check, the in-flight and closing bookkeeping that exists for them | `atelier-ey7h` |
| `forge.writes` in the server and its tests (`act.test.ts`, `stop-forge.test.ts`); `ts/packages/delivery/src/writes.ts` and its export; the server package's dependency on `@atelier/delivery` | `atelier-ey7h` |
| The operating token, `launch` and `projects` in `t3.ts` and `threads.ts`, and `[t3] session_message` | `atelier-ey7h` |
| `can_stop`, `can_answer`, the news `link`, `url`, the third argument of the notify command | `atelier-ey7h` |
| The action step of `ts/scripts/rehearse.ts` | `atelier-ey7h` |
| `POST /api/private-notes`, `POST /api/library`, the server's `private-notes.ts` and `library.ts`, `private_notes_file`, `library_sources`, `library_origins` | `atelier-zhj8` |
| Core's `library.ts`, `private-notes.ts`, `private-notes-fs.ts` and their tests; `ts/examples/library/`, `ts/examples/private-notes/`; `docs/architecture/private-notes.md` | `atelier-zhj8` |
| A `listen` address that is not loopback; the installer's `--listen`; the unit's words about an address beyond loopback | `atelier-wyy7` |
| `docs/product/desk.md`, `desk`'s share of `docs/architecture/desk.md`, the web app's sections and pictures in `README.md` | `atelier-kvsh` |

Assumptions, each checked by the item named:

- Nothing but `act.ts` uses `forgeWrites` or `<state>/work-next`.
  `forgeWrites` is defined in `ts/packages/delivery/src/writes.ts`, which
  only the server imports; `atelier` itself pushes and closes through
  `ts/packages/delivery/src/forge.ts`, which stays. The server imports
  nothing else from `@atelier/delivery`. (`atelier-ey7h`)
- Nothing but `sessions.ts` uses the operating scope, `Client.launch` or
  `Threads.projects`. (`atelier-ey7h`)
- Nothing but the two routes, their tests and the two examples uses
  `ProjectLibrary`, `PrivateNotesReader`, `PrivateRoot` or `pinPrivateFile`.
  `project-links.ts` and `project-source.ts` have other callers and stay.
  (`atelier-zhj8`)
- `desk/` is read by nothing under `ts/` but the installer, the rehearsal
  and the tests named above. (`atelier-z5cd`)

## Routes after the mission

- A path outside `/api/` answers 404 with `{ "error": "No such route." }`,
  as an unknown path inside it does. The Host check still comes first.
- `/api/embed`, `/api/action`, `/api/sessions`, `/api/private-notes` and
  `/api/library` are unknown routes: 404 for any method, after the Host
  check like every other.
- Every other route answers as it does today, apart from the three fields.
  The loopback rule for `/api/programs` and the cards paths stays in
  `handle` as it is, though every listener is now loopback.
- The server answers `read_origins` as today.

## Configuration

Kept, unchanged in meaning: `caller`, `repos`, `roots`, `program_repos`,
`fetch_seconds`, `state`, `data`, `cards_token_file`, `gh`, `listen`,
`hosts`, `read_origins`, `[t3]` with `command` and `url`, and `[notify]`
with `command`.

Removed:

| Key | Removed with | Item |
| --- | --- | --- |
| `app` | the web app | `atelier-z5cd` |
| `embed_origins` | the embedded page | `atelier-z5cd` |
| `url` | the links to the web app's pages | `atelier-ey7h` |
| `[t3] session_message` | planning sessions started from the web app | `atelier-ey7h` |
| `private_notes_file` | the private-notes route | `atelier-zhj8` |
| `library_sources` | the library route | `atelier-zhj8` |
| `library_origins` | the library route | `atelier-zhj8` |

- A file that holds a removed key does not load. The refusal names the file
  and the key, says what was removed, and says to delete the line. It is a
  different sentence from the one for a key the loader never knew.
- `listen` holds `127.0.0.1:<port>` or `[::1]:<port>`. Any other address,
  `0.0.0.0` and `[::]` included, is refused with a line that names it and
  says the server listens on loopback only.
- The loader's refusal means no test can open a network listener through a
  configuration. A test of what a route answers beyond loopback calls
  `Desk.handle(request, boundHost)` with the address, which is how the
  listener's closure calls it. The checks in `handle` stay, and so does a
  control for each.
- A file that names no repository, root or program source is still refused.
  The two removed files no longer count as something to serve.
- `state` holds `news.json` and nothing else. Its default stays
  `~/.cache/atelier-server`.

## The three fields

- `MissionPage` has no `can_stop`, `ItemPage` has no `can_answer`, and
  `NewsEvent` has no `link`. The types in `ts/packages/server/src/api/`
  lose them.
- A `news.json` written by an earlier build holds a `link` in each event.
  The server reads such a file, drops the field, and tells of nothing twice.
  A test holds it.
- The text of a piece of news no longer says "from its page". It says a
  plan was proposed or merged, and names the mission and the repository.

## The notify command

`[notify] command` is run with two arguments after its own: the title and
the line of text. `ts/service/notify-mail` takes `<alias> <title> <text>`.
The CHANGELOG says a host's own notify program gets one argument fewer.

## The installer and the unit

- `ts/service/install.sh` takes `[--no-build] [--caller <name>] [--repo
  <dir>]... [--root <dir>]...`. `--listen` is an unknown argument.
- A configuration it writes holds no removed key and listens on
  `127.0.0.1:3780`. It still never edits an existing one.
- It builds and installs the server, the `t3` wrapper and `notify-mail`,
  and nothing from `desk/`. It needs no `pnpm`.
- It still disables `atelier-desk.service` where a host has it enabled and
  prints the two commands that go back. It does not remove that host's old
  files; atelier-lb8m removes them on the first host by hand.
- The unit keeps `Conflicts=atelier-desk.service`, for a host that still
  has the old unit, and `UMask=0077`. It says nothing about an address
  beyond loopback.
- `docs/upgrade.md` says what a host that upgrades must delete from its
  configuration before the new build will start, and that a host whose
  `listen` names a network address must take it out.

## The first host

What atelier-lb8m leaves, with `~` for the home directory:

| Thing | Before | After |
| --- | --- | --- |
| Executable and tools | `~/.local/share/atelier-server/` | the same, at the final commit |
| Installed web app | `~/.local/share/atelier-server/app/` | gone |
| Configuration | names `app`, `embed_origins`, `url`, `private_notes_file`, `library_sources`, a tailnet address in `listen` and tailnet names in `hosts`; `state` and two other paths point into `atelier-desk` directories | none of those; `state` under `~/.cache/atelier-server` |
| `news.json` | in the old state directory | moved to the new one, so nothing is told twice |
| Database, backups, token | `~/.local/share/atelier-server/data/`, `~/.config/atelier-server/cards-token` | untouched |
| `private-notes.json`, `library-projects.json` | `~/.config/atelier-desk/` | deleted; copies in the evidence directory |
| Old unit, executable, directories | `atelier-desk.service`, `atelier-desk` on `PATH`, `~/.config/atelier-desk/`, `~/.local/share/atelier-desk/`, `~/.cache/atelier-desk/` | gone |

- The evidence directory is `~/.cache/graia-evidence/<date>-atelier-server/`,
  mode `0700`. It holds the two JSON files, every configuration file the
  item changes or removes, the old unit file, a bundle of every clone that
  held a commit its remote does not, and a list of what was deleted with
  each file's size and checksum.
- The old state directories may hold the only copy of a person's answer or
  stop: `act.ts` commits before it pushes and leaves the commit in its clone
  when the push fails. So before anything under a state directory is
  deleted, the item finds every Git repository under the old and the new
  state directory, wherever it sits (`work-next/`, the Rust service's
  `work/`, and any other), and in each lists the commits reachable from any
  ref, from `HEAD` or from a reflog that no branch of its remote holds.
- A repository with no such commit is deleted with the rest. One that has
  any is first saved as a Git bundle in the evidence directory, with a tag
  on each commit only a reflog held. The bundle counts as saved once `git
  bundle verify` passes and a scratch clone made from it shows every listed
  commit. Only then is the source deleted. The Result lists each repository,
  what was found, and where its bundle is.
- Order: take a card backup and an export; save the evidence, the bundles
  included; run the side-by-side comparison; edit the configuration and
  install; check the live server; only then remove the old install and the
  two files.
- Going back after this item: install the earlier build from its commit and
  copy the saved configuration back. `atelier-desk.service` cannot be
  brought back from what the host holds.

## Rules for tests and checks

- A test starts its own server on a port the system assigns, with a
  temporary configuration, state, data directory and token file. No test or
  manual check uses port `3780`, the real configuration directory or the
  live database.
- The installer is tested with `HOME` set to a temporary directory, with
  `--no-build` over stand-in files, and with stubs first on `PATH` for
  `systemctl` and `curl`. It is never run against the real home directory
  by an item's implementer or reviewer.
- A guard control in `ts/packages/server/test/controls.ts` is removed only
  with the guard it tests. Every guard that stays keeps a control that
  fails without it.
- Run the typecheck, the tests and the build one at a time. A full `bun
  test` in `ts/` is CI's job; locally run the files that cover the change.

## Shared files

Items touch these in turn, which is why one runs at a time:
`ts/packages/server/src/server.ts`, `config.ts` and `api.ts`,
`ts/packages/server/test/contract.test.ts`, `desk.test.ts`,
`config.test.ts` and `controls.ts`, `ts/service/install.sh`,
`ts/packages/cli/test/service-install.test.ts`,
`docs/architecture/server.md`, `docs/architecture/desk.md`,
`docs/upgrade.md`, `ts/README.md`, `AGENTS.md` and `CHANGELOG.md`.

## Documents

- `docs/architecture/server.md` is the server's page. After atelier-kvsh it
  holds, or links to a file beside it that holds, the reference for every
  route that stays, which today is in `docs/architecture/desk.md`.
- `docs/product/desk.md`, `desk/README.md` and
  `docs/architecture/private-notes.md` are deleted. `docs/design.md`, the
  one design record, gains what was removed and why, as it does for
  everything tried and removed.
- Each item from `atelier-z5cd` to `atelier-wyy7` deletes the sections
  about what it removes and adds a line to `CHANGELOG.md`'s `0.13.0 -
  Unreleased` entry. atelier-kvsh reads the whole against the tree.
- `ts/packages/cli/test/public-files.test.ts` names
  `docs/architecture/desk.md` as a file it must have read. atelier-kvsh
  points it at `docs/architecture/server.md` when it deletes the other.
- Every example uses placeholders: `<tailnet-host>`, an address from
  `192.0.2.0/24`, `~` for the home directory, `<repository>` for a
  checkout. `ts/packages/cli/test/public-files.test.ts` holds that.
