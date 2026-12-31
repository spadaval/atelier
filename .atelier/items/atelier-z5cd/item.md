---
schema: atelier.item
schema_version: 3
id: atelier-z5cd
title: Delete the web app in desk/, its CI job and its half of the installer, and stop the server serving it
status: in_review
mission: atelier-w6hj
labels: []
priority: high
blocked_by:
- atelier-v01w
- atelier-kt87
implementers:
- thread:delegated-task:command%3Amcp%3Ab83e0089-3df2-414c-821f-5b60cac7e5f9%3Adelegate-task%3Ab0303d0e-d405-4f46-a141-b5f6f397a3cd
- thread:delegated-task:command%3Amcp%3A03c8c9a6-06d7-4993-b2ab-3c762437ae11%3Adelegate-task%3A9d5d98b8-c143-485f-86ae-c7dc45be13b2
- thread:delegated-task:command%3Amcp%3A5d5934b1-ae63-4ce7-abf5-0e19c8f2b976%3Adelegate-task%3A1aedcd26-3435-40f1-a407-8d2c23ffbc39
ready: null
trivial: null
caused_by: null
created_at: 2026-12-26T14:22:39.939Z
---

## Goal

Delete the web app and everything that exists to build, test, install or
serve it. After this item the tree has no `desk/`, CI has no `desk` job, the
installer installs the server alone, and the server answers its API and
nothing else.

`architecture.md` in atelier-w6hj's directory lists what goes with this item
("What goes, and with which item"), the routes afterwards, the two removed
configuration keys and how a removed key is refused, and the installer's
contract.

## Ready for review

- [x] `git ls-files desk` prints nothing.
- [x] `.github/workflows/ci.yml` has no `desk` job and its `changes` job no
  `desk` output. `scripts/ci-jobs.sh` prints `evals` and `ts` lines only,
  and no longer routes anything by `desk/` or by
  `ts/packages/server/src/api/` alone. `scripts/ci-jobs.test.sh`,
  `ts/atelier-component.toml` and `ts/packages/cli/test/dogfood.test.ts`
  agree with it and pass. The comment in `.atelier/config.toml` that says
  `desk/` reads the response types is corrected.
- [x] A path outside `/api/` answers 404 with the unknown route's body,
  after the Host check, whatever the configuration. `GET /api/embed`
  answers 404. `appFile` and `EmbedResponse` are gone. Tests hold `GET /`,
  `GET /embed`, `GET /assets/x.js` and `GET /api/embed`.
- [x] A configuration that holds `app` or `embed_origins` is refused with a
  line that names the key, says the web app was removed, and says to delete
  the line. It is not the sentence for an unknown key. A test holds each.
- [x] `ts/service/install.sh` builds and installs nothing from `desk/`,
  calls no `pnpm`, and writes a new configuration with no `app` and no
  `embed_origins`. Its test, `ts/packages/cli/test/service-install.test.ts`,
  covers a fresh home directory and one that holds an `atelier-desk`
  installation, follows "Rules for tests and checks", and has no case with
  a built web app.
- [x] `ts/packages/server/test/no-desk-dependency.test.ts` is deleted, and
  the item's Report says so: the directory it guarded is gone.
- [x] `ts/scripts/rehearse.ts` and every other script under `ts/` and
  `scripts/` that named a path in `desk/` no longer does, or the Report
  says why a mention stays.
- [x] atelier-kt87's test passes with no assertion changed.
- [x] The guard controls in `ts/packages/server/test/controls.ts` pass:
  none is removed by this item unless its guard is.
- [x] `AGENTS.md`, `README.md`, `docs/index.md`, `ts/README.md` and
  `docs/architecture/server.md` link to no file under `desk/` and give no
  command that runs there. `docs/product/desk.md` and
  `docs/architecture/desk.md` stay for atelier-kvsh, with no broken link.
- [x] `CHANGELOG.md`'s `0.13.0 - Unreleased` entry says the web app, `/embed`
  and the two keys are gone.
- [x] The Report lists every tracked file outside `.atelier/` that still
  says `desk/`, with why.
- [x] Every Ready for review line of atelier-ey7h, atelier-zhj8 and
  atelier-wyy7 holds on this branch, and the Report answers each of the
  three items under a heading of its own.

## Scope

In: `desk/`, the CI workflow, `scripts/ci-jobs.sh` and its test, the two
component descriptors, `ts/packages/server` (the app's serving, the embed
route, the two keys, their tests and types), `ts/service/install.sh` and
its test, and the links and commands in the documents named above.

Not in: `POST /api/action`, `POST /api/sessions` and their code, which
atelier-ey7h removes; the private-notes and library routes; `listen`; the
rewrite of the Desk's documents, which is atelier-kvsh's.

This branch also carries atelier-ey7h, atelier-zhj8 and atelier-wyy7, one
after another, each in commits of its own, and one review reads the four
together (atelier-w6hj's `decisions.md`, "Pace, 30 December 2026"). Their
Scope lines add to the ones above. The lead closes the three with this
branch's merge as their result. The second review by another model family
that the plan asked for is dropped, for the reason given there.

## Report

The server answers its API on loopback and nothing else. The branch removes
the web app, the routes that wrote or read files outside the records, and any
listener beyond loopback, and a configuration that names one of them is
refused with a line that names it. Two implementers built it: the first
delivered atelier-z5cd and atelier-ey7h, its thread ended, and a second took
the branch over for atelier-zhj8 and atelier-wyy7.

**A host must edit its configuration before it installs this build**, or the
server does not start: delete the seven keys in `docs/architecture/server.md`,
"Removed keys", and take every address but `127.0.0.1` and `[::1]` out of
`listen`. One start names every removed key above the tables. `[t3]`
`session_message`, and then the first address refused, are named only once
the ones before are gone.

Commands run from the repository's root unless a line says otherwise.

### atelier-z5cd

| Ready for review | How it holds | Command |
| --- | --- | --- |
| No `desk/` | 63 files deleted | `git ls-files desk` prints nothing |
| No `desk` CI job | The job and its `changes` output are gone; `ci-jobs.sh` prints `evals` and `ts` only; `.atelier/config.toml`'s comment is corrected. `ts/atelier-component.toml` named nothing in `desk/` and needed no change | `bash scripts/ci-jobs.test.sh`: every case `ok`. `bun test packages/cli/test/dogfood.test.ts` in `ts/`: passes |
| Paths outside `/api` are 404 | After the Host check, every other path answers `{"error":"No such route."}`. `appFile` and `EmbedResponse` are gone | `bun test packages/server/test/desk.test.ts` ("a path that is no route": `/`, `/embed`, `/assets/x.js`, `/x/repos`, `/api/embed`, `/api/nothing`, and 403 on a wrong Host) |
| `app`, `embed_origins` refused by name | One table, `REMOVED` in `src/config.ts`, keyed by table and then by key; the next three keys are three more entries. It is read before the unknown-key check. The line reads `<file>: the configuration still has app, but the web app was removed: delete the line` | `bun test packages/server/test/config.test.ts` ("a removed key is refused by name, with what was removed and what to do") |
| Installer | Builds and copies nothing from `desk/`, calls no `pnpm`, writes neither key. The test covers a fresh home and one with an `atelier-desk` installation; no case has a built app | `bun test packages/cli/test/service-install.test.ts` |
| `no-desk-dependency.test.ts` deleted | The directory it guarded is gone | `git ls-files ts/packages/server/test/no-desk-dependency.test.ts` prints nothing |
| Scripts name no path in `desk/` | None under `ts/scripts`, `ts/service` or `scripts/*.sh` does. `scripts/cutover/agents/atelier.md` stays; see the list below | `git grep -nE "(^\|[^a-z-])desk/" -- 'scripts/*.sh' ts/scripts ts/service` prints nothing |
| atelier-kt87's test, no assertion changed | At this item's own commit, `33b0f9cb9`, all 20 pass with the file untouched. On the head they pass with only the four lines atelier-ey7h deletes gone | See "The frontend's requests" |
| Guard controls | Two removed, both with their guard: "an app file inside the app" and "an embedding origin". At `ecbff7f78` all 80 left are caught | `bun test/controls.ts` in `ts/packages/server`. Run split three ways in throwaway clones: 27, 27 and 26 `caught`, no `MISSED` |
| Documents | The five named link to nothing in `desk/` and run nothing there. Every relative link in the repository was checked: four do not resolve, all on `master` before this branch (`ts/README.md` to `Decision.md`, and three in `ts/examples/decision-notes/`) | `git grep -nE "(^\|[^a-z-])desk/" -- AGENTS.md README.md docs/index.md ts/README.md docs/architecture/server.md` prints nothing |
| `CHANGELOG.md` | 0.13.0 says the web app, `/embed` and the two keys are gone | |
| Files that still say `desk/` | Below. The list follows this table | |

#### Tracked files outside `.atelier/` that still say `desk/`

From `git grep -n "desk/" -- ':!.atelier'`, without `atelier-desk/`:

- `CHANGELOG.md`: history of earlier releases, and this release's note of the
  installer's move from `desk/service/`.
- `docs/architecture/desk.md`: atelier-kvsh rewrites it.
- `docs/design.md` (3 lines): the crate layout and two dated decisions, which
  record what was decided then.
- `docs/product.md`: an invented path in the descriptor example.
- `docs/upgrade.md`: the rollback to the Rust service runs
  `desk/service/install.sh` from a checkout of `e7d88f83a`, where it exists.
- `scripts/cutover/agents/atelier.md`: the `AGENTS.md` for a checkout of
  `694df136d`, where `desk/` exists. Open item atelier-1sqp rewrites it.
- `ts/packages/delivery/test/{components,prune,repository-checks,worktree}.test.ts`:
  invented paths in fixtures.
- `ts/trials/ygil/comparison.md`: `ts/packages/desk/`, the server package's
  earlier name, in a finished trial's record.

Other files say `atelier-desk/`, the old installation's directories, which the
installer and the move steps still have to name.

### atelier-ey7h

| Ready for review | How it holds | Command |
| --- | --- | --- |
| `act.ts`, `sessions.ts` and their tests, types and controls gone | 48 controls went with their guards; 80 remain, one renamed ("the read token for polling") | `git ls-files ts/packages/server \| grep -E "/act\.\|/sessions\.\|stop-forge\|Action(Request\|Response)\|(Stop\|Answer)Action\|Session"` prints nothing. `MissionAction.ts` stays: a mission's history uses it |
| Both routes 404 | With and without `x-atelier-desk: 1`, the unknown route's body | `bun test packages/server/test/desk.test.ts` |
| `writes.ts` gone, dependency gone | The server was its only caller. `@atelier/delivery` is out of the server's `package.json`, one line out of `ts/bun.lock` | `git grep -n "ForgeWrites" 3cdab498d -- ts` named only `writes.ts`, the server's `act.ts` and `forge.ts`, and `ts/README.md`. `git grep "@atelier/delivery" -- ts/packages/server` prints nothing. `bun install --frozen-lockfile`: "no changes". `git diff --stat 3cdab498d HEAD -- ts/packages/delivery/src/forge.ts` prints nothing |
| Nothing pushes, commits, closes or operates | Searches below | |
| Three fields gone | Only kt87's marked lines change | See "The frontend's requests" |
| An older `news.json` | Read, told of nothing twice, written back without `link` | `bun test packages/server/test/news.test.ts` |
| Notify command | Title and text only; the text names no page | `news.test.ts` counts the arguments; `bash ts/service/notify-mail.test.sh`: `notify-mail: ok` |
| `url`, `[t3] session_message` refused; the installer writes neither | Two more entries in `REMOVED` | `config.test.ts`; `grep -nE "session_message\|^# url" ts/service/install.sh` prints nothing. The installer's test asserts no top-level `url`; none asserts the absence of `session_message` |
| `rehearse.ts` | Exits 0 here after `bun run build`, with its server step reading only. The Rust rollback step is skipped without `--rust`. CI's `ts` job runs it too | `bun scripts/rehearse.ts` in `ts/` |
| Stopping revokes the read token | | `bun test packages/server/test/t3.test.ts` ("run as a process, it polls T3 Code, logs no token, and revokes its token when stopped") |
| Documents and `CHANGELOG.md` | The sections on both routes, the stop and the planning session are deleted. What a reader still sees of a stop (`stopped`, `stop_pending`) is kept in `docs/architecture/desk.md`, "When a stop is published" | The link check above |

#### The searches, in `ts/packages/server`

`grep -rnEi '"push"|"commit"|commit-tree|update-ref|"merge"|"close"|closePullRequest|createPullRequest|git push' src`
prints nothing.

`grep -rn "orchestration:" src` prints one line:

    src/t3.ts:10:export const READ = "orchestration:read"

`grep -rnE 't3_thread_[a-z]+' src` names three things: `t3_thread_list`,
`t3_thread_read`, and the cards' `t3_thread_id` column. No launch.

Git still writes to a served repository in one way, as before: `src/fetch.ts:144`
runs `git fetch --prune`, which moves remote-tracking refs.

#### What became of four things

- `forge.writes`: gone. The server's `Forge` is
  `Pick<SharedForge, "listPullRequests" | "checks">`, so its type offers no write.
- `Client.launch`: gone, with the operating scope and the token lifetime
  parameter only it used.
- `Threads.projects`: gone, with `Client.projects`. Only a launch looked for a
  project.
- The in-flight bookkeeping in `close`: gone (`inFlight`, `closing`, `acted`).
  Nothing the server accepts now needs a stop to wait for it. `Desk.close()` is
  one line that closes `Threads`, which revokes the read token.

### atelier-zhj8

| Ready for review | How it holds | Command |
| --- | --- | --- |
| Both routes 404 | Unknown route's body for POST, GET and OPTIONS on a loopback listener, and 403 on a wrong Host first | `bun test packages/server/test/desk.test.ts` in `ts/` ("on a loopback listener the removed private-notes and library routes...") |
| The server's files gone | `private-notes.ts`, `library.ts`, their two tests, and `Library.ts` and `PrivateNotes.ts` under `src/api/` | `git ls-files ts/packages/server \| grep -iE "librar\|private"` prints nothing |
| Core's readers gone | See "What left core" | `git grep -nE "ProjectLibrary\|PrivateNotesReader\|PrivateRoot\|pinPrivateFile" -- ts` prints nothing |
| Examples | Both directories are gone, and the others run | `bun examples/run.ts` in `ts/`: 9 of 9 sections. `bun test examples/examples.test.ts`: 2 pass |
| Three keys refused by name | Three more entries in `REMOVED`. A file that serves nothing is refused as before | `bun test packages/server/test/config.test.ts` in `ts/` |
| Documents | `private-notes.md` and the sections on the routes and readers are deleted. `docs/product.md` had none. `docs/design.md`, "Tried and removed", says what went and why | Every relative link and heading link outside `.atelier/` was checked: only the four named under atelier-z5cd do not resolve |
| atelier-kt87's test and `/api/programs` | `frontend-requests.test.ts` as above. `programs.test.ts` was untouched by this item and passes | `bun test packages/server/test/frontend-requests.test.ts packages/server/test/programs.test.ts` in `ts/` |
| `CHANGELOG.md` | Says what went, the three keys to delete, and that the files they named are no longer read | |

#### What left core

Before the removal, `git grep -lE
"ProjectLibrary|PrivateNotesReader|PrivateRoot|pinPrivateFile|markdownCitations"
ed54f9f45 -- ts` named the readers, their tests, the server's two transports
and their tests, the two examples, `ts/README.md`, and the decision-notes
example. Only the last remains, and it called only `markdownCitations`.

- `markdownCitations` moved into `ts/examples/decision-notes/notes.ts`, its one
  caller left, so `@atelier/core` no longer depends on
  `mdast-util-from-markdown`. The root `package.json` still has it for the
  example.
- `project-source.ts` stays for `atelier open`, less what only the library
  reader used: input to its bounded Git read, a smaller file limit, the binding
  file's raw text, and the failure kinds `stale_revision`, `sources_changed`
  and `invalid_query`. `feed.test.ts` lost its tests of that Git read's input.
  Its tests of `feed` and of `Git.text`, which the tool uses, assert what they
  did.
- `project-links.ts` is unchanged.

Two done records link to what is gone: atelier-8o79's item to a section of
`ts/README.md` and one of `docs/design.md`, and atelier-23pi's mission to
`private-notes.md`. They record finished work and were left as they are.

### atelier-wyy7

| Ready for review | How it holds | Command |
| --- | --- | --- |
| Loopback only | Accepts `127.0.0.1:<port>` and `[::1]:<port>`. Refuses `0.0.0.0`, `[::]`, `127.0.0.2`, `192.0.2.10`, `[2001:db8::1]` and `[::ffff:127.0.0.1]`. The line reads `<file>: listen holds "192.0.2.10:3780", but the server listens on loopback only: take it out, or use 127.0.0.1 or [::1]` | `bun test packages/server/test/config.test.ts` in `ts/` ("only a loopback address is listened on...") |
| Default | `127.0.0.1:3780` | The same file, its first test |
| Installer | `--listen` prints the usage line and exits 2, as `--branch` does. A new configuration listens on `127.0.0.1:3780` | `bun test packages/cli/test/service-install.test.ts` in `ts/` |
| Unit and documents | The unit's words on a network address are gone, and `Conflicts=` and `UMask=` stay. What still says "tailnet" says that the old installer added one | The installer's test holds both lines. `git grep -n tailnet -- docs ts/service README.md` |
| Checks in `handle` | Unchanged, and the control is caught. See "Tests that named a network listener" | `git diff origin/master HEAD -- ts/packages/server/src/server.ts` changes neither condition. `bun test/controls.ts` in `ts/packages/server` |
| `server.md` and `upgrade.md` | Both say to take a network address out first, and that a frontend elsewhere comes through T3 Code's tunnel | |
| atelier-kt87's test | Passes, unchanged by this item | `bun test packages/server/test/frontend-requests.test.ts` in `ts/` |
| `CHANGELOG.md` | Says so in the 0.13.0 entry and in its steps for a host | |

#### Tests that named a network listener

Four did, found with `git grep -nE "192\.0\.2|0\.0\.0\.0|listen(:| =)"` over
the packages' tests and `ts/scripts`:

- `programs.test.ts`: its helper's configuration no longer names `192.0.2.1`.
  Its tests already gave the address to `Desk.handle`, and no assertion
  changed.
- `cards-api.test.ts`, "on a listener that is not loopback...": it started a
  server on `0.0.0.0`. It now gives `Desk.handle` that address, with a store
  and token file of its own, and asserts what it did: each card path answers
  as an unknown route with and without the token, and nothing was written.
- `config.test.ts`: the file written for `atelier-desk` now lists `[::1]` where
  it listed `192.0.2.10`.
- `service-install.test.ts`: its `--listen` test is gone, with the flag.

### The frontend's requests

`git diff origin/master HEAD -- ts/packages/server/test/frontend-requests.test.ts`
shows four lines deleted and nothing else: a `link` in each of two pieces of
news, `can_stop: true` and `can_answer: false`. Nothing took their place. On
the head: 20 pass, 0 fail.

`git diff --stat origin/master HEAD -- ts/packages/server/src/{programs,cards,cards-api,cards-file,cards-token,store,database,backup}.ts`
prints nothing.

### Checks run on the final code

In `ts/` unless said otherwise:

- `bun run typecheck`: passes.
- The server's 13 test files: 0 fail. `service-install`, `dogfood`,
  `public-files`, `guidance`, `open` and `card` of the CLI, `feed` and
  `project-links` of core, and the decision-notes example: 0 fail.
- `bun test/controls.ts` in `ts/packages/server`, split three ways in throwaway
  clones: all 80 guards caught, "card routes on a loopback listener alone"
  among them.
- `bun run build`, then `bun scripts/rehearse.ts`: exit 0. The Rust rollback
  step is skipped without `--rust`.
- The built `atelier-server` on a configuration with five removed keys and a
  network address: exit 1, one line for each key. With the keys deleted: exit
  1, and a line naming the address.
- `bash scripts/ci-jobs.test.sh` and `bash ts/service/notify-mail.test.sh` from
  the root: pass. `atelier check`: every record reads.

Not run here: the whole suite, delivery's and the CLI's guard controls, and the
evals, which CI's jobs cover. The installer was run only by its test, in a
temporary home. No host was changed.
