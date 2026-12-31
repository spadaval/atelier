---
schema: atelier.mission
schema_version: 3
id: atelier-w6hj
title: Delete the Desk web app and the routes only it used, and bind atelier-server to loopback alone
status: done
labels: []
lead: thread:delegated-task:command%3Amcp%3Ab83e0089-3df2-414c-821f-5b60cac7e5f9%3Adelegate-task%3Ab0303d0e-d405-4f46-a141-b5f6f397a3cd
planners:
- thread:delegated-task:command%3Amcp%3A70f2156b-cd48-4023-aef0-83f79150083c%3Adelegate-task%3Ae426da2f-d645-44b7-9f2f-20764a13d597
ready: null
created_at: 2026-12-26T14:22:23.775Z
---

## Why

Sumeet gave this direction on 26 December 2026: retire the standalone Desk
web app completely, drop the private-notes and library routes in favour of
T3 Code's own file search, and leave T3 Code's custom frontend one backend,
`atelier-server`, that listens on loopback only.

This is the last of three steps. The first, atelier-5t88, renamed the server,
freed it from `desk/` and gave it follow-up cards. The second, in other
repositories, moves the T3 frontend's cards onto this server and removes the
frontend's last uses of the web app, of `POST /api/private-notes` and of
`POST /api/library`. This mission deletes what that leaves with no caller:

- The web app in `desk/`, with its Playwright suite, its live checks and its
  CI job, and the server's serving of it at `/` and `/embed`.
- `POST /api/action` and `POST /api/sessions`, which only the web app sends.
  They are the only routes through which this server writes to a repository
  or starts a T3 Code thread.
- `POST /api/private-notes` and `POST /api/library`, and the readers behind
  them. They read files outside the tracker's records, under grants kept in
  two files on the host.
- A listener on a tailnet address that answers every read with no
  authentication. It existed so a browser on another device could open the
  web app.

The frontend that is live today still calls the two routes and opens the web
app, so nothing here may start until the second step is live. One item,
atelier-v01w, holds every other item back until then.

## Outcome

- The tree holds no `desk/`. CI has no `desk` job, and the installer
  installs the server alone.
- The server answers its API and nothing else: no static file and no
  `/embed`. A removed route answers as any unknown route does.
- The server writes to no repository and starts no T3 Code thread. Stopping
  a mission and answering a question stay where they already work: the
  `atelier` command and T3 Code's threads.
- The private-notes and library routes are gone, with the readers in
  `@atelier/core` that only they called, their examples and their document.
- A configuration that still names a removed key is refused with a line that
  names the key and says to delete it. `listen` accepts a loopback address
  only, and the installer offers no other.
- Every request the T3 frontend sends gets the answer it got before, with
  three fields gone that described the web app's own actions and pages
  (`decisions.md`, "Three fields leave the answers"). `architecture.md`,
  "What the frontend calls", is the list. `/api/programs` and the follow-up
  cards API are not changed at all.
- The documents describe what exists. Nothing presents the web app, a
  removed route or a network listener as something a host has.
- The first host runs the final build on loopback alone, from a
  configuration that names nothing removed and no path in an `atelier-desk`
  directory. Its old `atelier-desk` unit, executable and directories are
  gone, and so are `private-notes.json` and `library-projects.json`. From
  then on that host cannot go back to `atelier-desk.service`.

## Success criteria

Each line names its check. `architecture.md` holds the contracts the checks
test.

- **gate:** atelier-v01w is done before any other item of the mission has a
  branch. `atelier show atelier-w6hj` and the items' first commits show it.
- **frontend-requests:** one test in the server package sends every request
  in "What the frontend calls", framed as T3 Code's tunnel frames it, and
  holds each one's status, `Content-Length` and body. Each answers 200, the
  thread read from a stand-in for T3 Code included. It merges before any
  deletion and passes on every later item. Across the mission its assertions
  change only to drop the three fields, and each item's Report says which
  assertions it changed.
- **removed-routes:** tests show `GET /`, `GET /embed`, `GET /api/embed`,
  `POST /api/action`, `POST /api/sessions`, `POST /api/private-notes` and
  `POST /api/library` each answer 404 with the unknown route's body, on a
  server configured as fully as the code still allows.
- **no-web-app:** `git ls-files desk` prints nothing. `scripts/ci-jobs.sh`
  prints no `desk` line, `.github/workflows/ci.yml` has no `desk` job, and
  `scripts/ci-jobs.test.sh` and
  `ts/packages/cli/test/dogfood.test.ts` pass. The installer's test covers a
  fresh home directory and one that holds an `atelier-desk` installation,
  and no run of it reads `desk/`, calls `pnpm` or installs an app.
- **no-writes:** `act.ts` and `sessions.ts` are gone, and so is
  `ts/packages/delivery/src/writes.ts`, which existed for them. No file
  under `ts/packages/server/src/` pushes, commits or closes a pull request,
  and none asks T3 Code for a token that may operate. The item's Report gives
  the searches that show it. `ts/scripts/rehearse.ts` passes in CI.
- **no-readers:** the server's `library.ts` and `private-notes.ts` are gone,
  and `@atelier/core` exports no reader that only they called. `bun run
  typecheck` and `bun test` pass in `ts/`, and the examples that remain run.
- **retired-keys:** a configuration test gives, for each key in
  "Configuration", "Removed", a file that names it and finds the refusal
  that names it. A second test loads a file holding every kept key.
- **loopback-only:** a configuration test refuses a `listen` holding an
  address that is not loopback, a wildcard included, and names the address.
  The installer's test shows `--listen` is refused as an unknown argument
  and that a new configuration listens on `127.0.0.1:3780`.
- **untouched:** no item changes `ts/packages/server/src/programs.ts`,
  `cards.ts`, `cards-api.ts`, `cards-file.ts`, `cards-token.ts`, `store.ts`,
  `database.ts` or `backup.ts`, or what their tests assert. `git diff` from
  the plan's merge to the last item's merge shows it. One change to those
  tests is allowed, in atelier-wyy7: a test that reached a listener beyond
  loopback by naming one in a configuration now passes the bound address to
  the handler itself, because the loader refuses that configuration. It
  asserts what it asserted, and the guard control for it still fails
  without the guard.
- **documents:** the searches listed in atelier-kvsh, run over the tracked
  files, find the names of what was removed only in the places that item's
  Report lists as history. `AGENTS.md`, `README.md`, `docs/index.md` and
  `docs/architecture/server.md` link to no file that is gone, and the
  seven open items atelier-5t88 kept name no deleted path.
- **host-reads:** on the first host, the build installed before this mission
  and the final build run side by side on two spare loopback ports, each
  with a throwaway copy of the host's configuration that names scratch
  `state`, `data` and token paths, fetching off. Each copy's `listen` is its
  one spare loopback port, and the final build's copy leaves out the removed
  keys, which that build would refuse. Every GET in "What the frontend
  calls" gives the same status and the same JSON from both, once
  `built_from`, `age_seconds` and the three fields are set aside.
- **host-live:** on the first host, with the command that showed each:
  `atelier-server.service` is active on the final commit; port `3780` is
  bound on loopback and on no other address; the configuration loads, names
  no removed key and no `atelier-desk` path, and `state` is under
  `~/.cache/atelier-server`; every GET in "What the frontend calls" answers
  200 from the live server when framed as the tunnel frames it; the card
  export holds the same rows as before the install; no `atelier-desk` unit,
  executable or directory remains; `private-notes.json` and
  `library-projects.json` are gone, and their copies sit in the dated
  directory under `~/.cache/graia-evidence/`, beside a verified bundle of
  every old clone that held a commit its remote does not. The Result records each, with
  no host name, address or home path.
- **ci:** every item's pull request passes CI, and `master` passes it after
  the last merge.

Not run or proven when the mission closes:

- The T3 frontend is not driven by any test here. Its requests are proven
  by a test that sends what its source sends, and by the same requests
  against the live server. If the frontend changes what it sends after the
  list is taken, this mission does not see it.
- No host other than the first is installed or changed. A host that still
  runs `atelier-desk`, or whose configuration names a removed key or a
  network listener, follows `docs/upgrade.md` when it upgrades.
- No release tag is pushed, so no release archive is published.
- The five read routes no client calls still answer (atelier-l358).
- What Git history holds of the web app stays there.

## Scope

Items, in order. One runs at a time after the gate: all of them edit
`server.ts`, `config.ts`, the installer or the same documents.

Gate:

0. `atelier-v01w` (high, waits on the programme's lead): the T3 custom
   frontend is verified live on `atelier-server`. It blocks every item
   below. Its Goal says who closes it and with which command.

Enabler:

1. `atelier-kt87` (high): the test of every request the frontend sends,
   merged while everything still exists, so each deletion is judged against
   it.

Delivery:

2. `atelier-z5cd` (high): delete `desk/`, its CI job and its half of the
   installer, and stop the server serving an app.
3. `atelier-ey7h` (high): remove `POST /api/action`, `POST /api/sessions`,
   `act.ts`, `sessions.ts`, and the links and fields that pointed a person
   at the web app.
4. `atelier-zhj8` (high): remove the private-notes and library routes,
   their readers in core and their configuration.
5. `atelier-wyy7` (high): refuse a `listen` address that is not loopback,
   and take `--listen` out of the installer.
6. `atelier-kvsh` (high): the documents, the server's log lines and
   refusals and the open items, read against the tree as it then is.
7. `atelier-lb8m` (high): the first host. The lead does this one itself,
   after everything else has merged, and closes it with its result.

Each of items 2 to 5 also removes the tests, types, guard controls and
document sections of what it deletes, and keeps every link in the tracked
documents valid. Item 6 is the one pass over the whole.

Out of scope:

- Any change to a route that stays, beyond the three fields. No route is
  renamed, moved or given a new shape.
- `/api/programs`, the cards API, the store and its backups.
- The read routes no client calls: `/api/motion`, `/api/proposed`,
  `/api/disputed`, `/api/threads` and `/api/checks`. The direction named
  what to delete and did not name these. atelier-l358, outside this mission
  and blocked by its last item, asks whether they should go.
- The seven open items atelier-5t88 kept (`atelier-3zh2`, `atelier-h7e9`,
  `atelier-vv54`, `atelier-lmwb`, `atelier-b0lx`, `atelier-jz8q`,
  `atelier-5l1y`). No deletion here makes one of them moot
  (`decisions.md`, "The seven kept items"); item 6 only corrects the paths
  and checks they name.
- Server state with no reader, and any new table, key or route.
- Renaming code that says `Desk` (the class, `serveDesk`, test file names),
  and rewording any text inside an HTTP answer.
- The T3 frontend, Life on Rails, and the skills and documents of other
  repositories.
- Any host but the first, and anything on the first host this plan does not
  name.
- Rewriting Git history, and finished records under `.atelier/`.

## Authority

Two steps here are ones a revert of this repository does not undo. Both are
in atelier-lb8m, on the first host:

- Deleting `private-notes.json`, `library-projects.json` and the old
  `atelier-desk` unit, executable and directories.
- With them, the way back to `atelier-desk.service`. After that item the
  host returns to an earlier build only by installing it again from its
  commit, with the configuration copied back from the evidence directory.

Sumeet's direction of 26 December 2026 covers both once the T3 frontend is
verified live on `atelier-server`, which is what atelier-v01w records. They
do not wait for him a second time. Before deleting, the item copies the two
files and each configuration file it changes or removes to a dated
directory under `~/.cache/graia-evidence/`, readable by its owner only, and
it deletes nothing until the final build answers the frontend's requests.

The old state directory is not covered by that direction as it stands: a
clone there can hold a stop or an answer whose push failed, in a commit
that exists nowhere else. The item deletes such a clone only after a bundle
of it is in the evidence directory and a scratch clone of the bundle shows
the commits (`architecture.md`, "The first host").

The limits below are stricter than normal development:

- No item other than atelier-v01w starts before atelier-v01w is done, and
  only the lead of the wider programme closes that one.
- No implementer or reviewer installs anything on a host, runs the service
  installer against the real home directory, or starts, stops or restarts a
  user service. Only the lead does, in atelier-lb8m.
- No test or manual check sends a card write to a server it did not start
  itself, or opens the live database. A throwaway server names its own
  `state`, `data` and token file.
- An item that changes the Host or Origin checks, the configuration loader,
  the listener or the installer (`atelier-z5cd`, `atelier-ey7h`,
  `atelier-zhj8`, `atelier-wyy7`) merges only after a reviewer from a second
  model family has also read it. atelier-5t88's Result says why: every item
  there passed one model's first round, and another family's read then
  found two real faults.
- Nothing outside this repository is changed, and T3 Code is never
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

Closed on 30 December 2026, the day the gate closed. The tree holds no web
app, the server answers its API on loopback and nothing else, and the first
host runs the final build, `e36794a426d4`.

What no longer exists:

- `desk/` (63 files), CI's `desk` job, the installer's half that built and
  copied the app, and the server's serving of it at `/` and `/embed`.
- `GET /api/embed`, `POST /api/action`, `POST /api/sessions`, `POST
  /api/private-notes` and `POST /api/library`, with `act.ts`, `sessions.ts`,
  delivery's `writes.ts`, the readers in `@atelier/core` and the two
  examples. The server writes to no repository and starts no thread.
- `can_stop`, `can_answer` and the news `link`, and the notify command's
  third argument.
- Seven configuration keys, each refused by name, and any `listen` address
  that is not `127.0.0.1` or `[::1]`. The installer has no `--listen`.
- On the first host: `atelier-desk.service`, the `atelier-desk` executable,
  its configuration, data and state directories, the installed web app,
  `private-notes.json`, `library-projects.json` and the listener on the
  tailnet address. That host cannot go back to `atelier-desk.service`.

How it was delivered: three changes, each reviewed once by a model of
another family than its author, each approved in round 1 with no fix-now
finding. atelier-kt87 merged alone at `a36fa761e1c4`. atelier-z5cd's branch
carried atelier-ey7h, atelier-zhj8 and atelier-wyy7 and merged at
`519995437197`. atelier-kvsh merged at `e36794a426d4`. The second review by
another model family that the Authority asked for was dropped on the
owner's instruction (`decisions.md`, "Pace, 30 December 2026"). The one
deferred finding, on atelier-kvsh, was fixed before its merge.

Success criteria, with what showed each:

- **gate:** `atelier show atelier-w6hj` lists atelier-v01w closed at
  `8c38a99bf4c8`, before any other item's first commit.
- **frontend-requests:** `ts/packages/server/test/frontend-requests.test.ts`
  holds eighteen requests, one more than the plan listed (`notes.md`). It
  merged before any deletion. Across the mission four lines of it were
  deleted, the ones it marked for the three fields; atelier-z5cd's Report
  quotes them. It passes in CI on `master` at `e36794a426d4`.
- **removed-routes:** `desk.test.ts` holds the seven. On the live server,
  `curl` got 404 for `GET /`, `/embed` and `/api/embed` and for a POST to
  each of the four others.
- **no-web-app:** `git ls-files desk` prints nothing, `scripts/ci-jobs.sh`
  prints `evals` and `ts` only, and `.github/workflows/ci.yml` does not say
  `desk`.
- **no-writes, no-readers:** the five source files are gone, and
  atelier-z5cd's Report gives the searches and what they print.
- **retired-keys, loopback-only:** `config.test.ts` and the installer's
  test. The final build, given a copy of the first host's old
  configuration, exited 1 with one line for each of its five removed keys,
  and given a tailnet address in `listen`, exited 1 naming it.
- **untouched:** `git diff 23dbd37a989f e36794a426d4` over the eight source
  files and their tests changes two test files only, `cards-api.test.ts`
  and `programs.test.ts`, which is the harness change the plan allowed.
- **documents:** atelier-kvsh's Report lists the fifteen searches and each
  mention left as history. Three links do not resolve, all placeholders in
  the starter template under `ts/examples/decision-notes/`.
- **host-reads:** the build installed before the mission (`bfa7ec09888b`)
  and the final build ran on two spare loopback ports, each from a
  throwaway copy of the host's configuration with scratch state, data and
  token paths and fetching off. All eighteen GETs, framed as the tunnel
  frames them, gave the same status and JSON from both with `built_from`,
  `age_seconds` and the three fields set aside. The first try failed
  because a spare port in the range outgoing connections use was taken;
  ports below it worked.
- **host-live:** `systemctl --user is-active atelier-server.service`:
  active. `built_from` in `GET /api/repos`: `e36794a426d4`. `ss -ltn`: port
  3780 on `127.0.0.1` and no other address, and a request to the old
  tailnet address is refused. The configuration loads, and a search of it
  finds no removed key, no `atelier-desk` path and no network address;
  `state` is `~/.cache/atelier-server`, where `news.json` now is. All
  eighteen GETs answer 200 with a `Content-Length` equal to the body. A
  card route answers 401 without the token, and `atelier card list` works
  with it. `cmp` finds the card export after the install equal to the one
  saved before it, 5 cards. `systemctl --user list-unit-files` shows no
  `atelier-desk` unit, `command -v atelier-desk` finds nothing, and the
  three directories and the two JSON files are gone.
- **ci:** pull requests 521, 522 and 526 passed `ci.yml`, and `master`
  passed it at `e36794a426d4`. On 526 the `ts` job failed once on a test of
  two threads starting one item at once, which the change does not touch,
  and passed when run again; atelier-ylrj holds that failure.

What a revert cannot undo, and what stands behind it. The evidence
directory is `~/.cache/graia-evidence/2026-12-30-atelier-server/`, mode
`0700`:

- A copy of the old configuration directory, with `private-notes.json` and
  `library-projects.json`, made before anything changed. `sha256sum` gave
  the same sums for source and copy before the deletion.
- Every Git repository under the old and the new state directory was
  looked for; there were five, all under the old one's `clones/`, each a
  read clone of a served repository. For each, the commits reachable from a
  ref, `HEAD`, a reflog or no ref at all were compared with the remote's
  branches as fetched that hour. Each held one commit on its branch that
  the remote holds on none, the service's own conversion of the records'
  layout, and between 65 and 2,524 commits no ref reaches. Those were
  not read one by one for a stop or an answer whose push had failed; every
  one of them is in the bundles. All five were saved as self-contained
  bundles with a tag on each tip. `git bundle verify`
  accepts each, and a scratch clone of each showed every listed commit: 65,
  377, 993, 1,096 and 2,524.
- The old unit file, each configuration file changed or removed, the card
  export, both builds, the comparison's answers, and a list of the 32,878
  files deleted with each one's size and checksum.

Not done, and why:

- Nothing beyond the plan's own list under "Not run or proven". No second
  host was touched, no tag was pushed, and the T3 frontend was read, never
  driven.
- The first host still has three things of the old server that the plan
  does not name, so they were left: a disabled unit for the Rust site,
  `atelier-serve.service`; a configuration directory of an old spike; and
  two dated backups of the old executable under the data directory.
- Core's `answerQuestion` has no caller left but its test. Nobody asked for
  its removal.
- Four open items outside the mission still mention `desk/` or something
  removed (atelier-l358, atelier-qnjx, atelier-oz72, atelier-52g7), and
  finished records keep their links to deleted documents.

## Plan responses

- 1-9azh.1: fixed in f5804791689b63dffaa095c11acdbd565f1b2258
- 1-9azh.2: fixed in f5804791689b63dffaa095c11acdbd565f1b2258
- 1-9azh.3: fixed in f5804791689b63dffaa095c11acdbd565f1b2258
- 1-9azh.4: fixed in f5804791689b63dffaa095c11acdbd565f1b2258
- 1-zns2.5: fixed in f5804791689b63dffaa095c11acdbd565f1b2258
- 1-zns2.1: fixed in 056c17287945bec182ca860782eadce1c14a9d86
- 1-zns2.2: fixed in 056c17287945bec182ca860782eadce1c14a9d86
- 1-zns2.3: fixed in 056c17287945bec182ca860782eadce1c14a9d86
- 1-zns2.4: fixed in 056c17287945bec182ca860782eadce1c14a9d86
