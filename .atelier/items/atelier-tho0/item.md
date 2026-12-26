---
schema: atelier.item
schema_version: 3
id: atelier-tho0
title: Serve the follow-up cards API on the loopback listener, behind a token read from a 0600 file
status: approved
mission: atelier-5t88
labels: []
priority: high
blocked_by:
- atelier-t3ky
implementers:
- thread:delegated-task:command%3Amcp%3A07be927c-7c93-4dc4-99a4-254e9ec396e4%3Adelegate-task%3A92a95de2-5583-452b-939f-7ee867513ed8
ready: null
trivial: null
caused_by: null
created_at: 2026-12-26T07:07:31.269Z
---

## Goal

Put the card operations behind the HTTP API the T3 frontend already speaks,
so that the second step of the programme can point that frontend at this
server by changing its port and token file. Cards are the first thing on
this server that a caller can write through loopback from a web page's
tunnel, so the routes answer only on the loopback listener and only to a
caller that sends the token from a `0600` file.

## Ready for review

- [x] The seven card routes of `.atelier/missions/atelier-5t88/architecture.md`, "The cards API" (list, create,
  get, state, snooze, reply, delivered) answer with the bodies, statuses and
  error codes given there. Tests start a server on a port the system
  assigns and cover each route, each idempotent write sent twice, and each
  refusal.
- [x] A card in a response has every field of the shape there, with `thread`
  and `reply` null as it says and timestamps in `toISOString()`'s form. A
  test checks the fields one by one.
- [x] The create route takes exactly the body in "Operations", with its
  required and optional keys, defaults and the one-environment rule; reply
  and delivered refuse a `reply_id` that is not a UUID and store an
  upper-case one lower-case; and the reply and delivered rules apply in the
  order given there. Tests cover a retried reply after delivery (unchanged,
  200), a new reply to a settled card whose reply was delivered (409), and a
  reply to a card settled by hand (recorded, still settled).
- [x] A body over 1 MiB is refused with 413 before it is parsed, text that
  is not JSON with 400 `bad-json`, and both whatever `Content-Type` says.
- [x] A test starts the server as its own process, sends a reply over HTTP,
  kills the server with `SIGKILL` once the 200 has arrived, starts it again
  on the same data directory, and reads the reply from the API.
- [x] Two findings deferred from atelier-t3ky's review are fixed here, since
  the lead runs both paths on a host after this mission's last item:
  the restore commands in `docs/architecture/server.md` stop if stopping
  the unit fails, also when pasted into a shell without `set -e`
  (1-8jv1.1); and a backup does not fail when another backup's partial file
  disappears while it looks for stale ones, with a test (1-8jv1.2).
- [x] A request written as the T3 tunnel writes it (HTTP/1.0,
  `Connection: close`, over a raw socket), for one GET and one POST, gets a
  response whose `Content-Length` equals its body's byte length.
- [x] Token: the server creates the file at start when it is missing (mode
  `0600`, 64 hex digits) and never replaces one. Tests cover a missing
  token, a wrong one, a token in the query string (ignored: 401), a file
  readable by others or holding something else (503, every other route
  unaffected), and comparison that does not depend on where two tokens
  first differ.
- [x] On a listener that is not loopback, every card path answers 404 even
  with the right token. A test listens on two addresses.
- [x] Card responses carry no CORS grant and no card route answers a
  preflight.
- [x] A test fails if the token appears in anything the server logs or
  answers during the suite.
- [x] Every route that existed before answers as before: the contract tests
  pass with their assertions unchanged.
- [x] `docs/architecture/server.md` documents the routes, the errors, the
  token file and the loopback rule. `CHANGELOG.md` notes them.
- [x] `bun run typecheck` and the changed tests pass locally; CI passes on
  the pull request.

## Scope

The seven routes, the token and the loopback rule, in `ts/packages/server/`.
The configuration key `cards_token_file`. Not the export and import routes
(`atelier-hrym`) and not the CLI (`atelier-ue0o`). No other route gains or
loses anything. Tests never use port `3780` or the real configuration
directory.

## Report

`atelier-server` now answers the seven card routes on its loopback listener.
At its next start on a host it writes `cards-token` beside `config.toml`;
neither the installer nor an existing configuration needs a change.

### What the second step must know

The T3 frontend's client works against these routes with its port and token
file changed. I compared its request format, response parser and card check
with the answers here; I did not run the client itself. Some of its messages
also say "LoR" and "Port 3847", and will be wrong until they are edited.

### Where Life on Rails and architecture.md differ

architecture.md is followed in each:

- Life on Rails's token file ends in a newline. Here a file with anything but
  the 64 digits is unusable, so a token file copied from there gives 503.
- Its cards also open to its agent token. Here only the cards token does.
- It has no body limit. Here a body over 1 MiB is 413.
- It answers an unexpected failure with 500 `server-error`, a code
  architecture.md does not list. Here it is 503 `store-unavailable`, with the
  cause in the log.
- Its 409s carry a `detail` key, and one of them is `cards-moved`. Neither is
  in architecture.md or read by the client, so neither is here.
- Its 404s quote the path. Here no message does, since a caller may have put
  the token there. For this I changed the text of `not-found` in `cards.ts`.

### Choices the plan left open

- A body that is not valid UTF-8 is `bad-json`. Life on Rails replaces the bad
  bytes, which would store a reply other than the one sent.
- A wrong method on a card path is 404 `no-such-endpoint`, as there. The token
  is checked first, so a caller without it cannot tell which paths exist.
- A body over the limit is read to its end and thrown away before the 413. In a
  trial, answering early broke the connection of a client sending 50 MiB.
- The token file is read only at start, and only its digest stays in memory.
- Upper-case and lower-case hex digits both count, as they do for the client.

### Known limits

- Bun refuses a body over 128 MiB itself, before any route sees it: 413 with no
  JSON body and no `Content-Length`. Changing that limit would change the other
  routes too.
- `Content-Length` is set by Bun, which replaces one the code sets. The tests
  read it from a raw socket, so a Bun that stopped would fail them.

### Evidence

Run one at a time, on Linux, with Bun 1.5.0 (CI pins 1.4.5):

| Check | Result |
| --- | --- |
| `bun run typecheck` | exit 0 |
| `bun test packages/server/test/cards-api.test.ts` | 31 pass |
| The other 15 test files of `packages/server`, one by one | 0 fail; `contract.test.ts` is not edited |
| `dogfood.test.ts` and `public-files.test.ts` of `packages/cli` | 9 pass |
| The 12 guards added to `packages/server/test/controls.ts` | each caught by a test when removed; every guard's text still matches its source |
| `bun run build`, then `dist/atelier-server` on a temporary directory | token file mode 600, a create 200, a request without the token 401 |

Not run here: the older guards of `controls.ts`, and the full suites, which are
CI's.

### The CI failure after approval

CI's `ts` job failed on the approved head in one test of
`packages/core/test/private-notes.test.ts`, which counts the process's open
descriptors before and after its reads: 15, then 14. The cause is in
`packages/core`, is older than this item, and is fixed here.

- **Cause.** `Git.exec` (since 2026-12-11) and the bounded Git read in
  `project-source.ts` gave their input to `Bun.spawn` as bytes. Bun 1.4.5 and
  1.5.0 both hold such bytes in a descriptor that stays open after Git exits,
  until garbage collection. Earlier tests left some open, and a collection
  during this test closed one.
- **Not this item's code.** `packages/core` was the same as on `master`. With
  only core's own test files in one process and a collection forced inside the
  failing test, it fails in the same way: 11 then 10 after two of the files, 16
  then 10 after three others. A record of every descriptor after every test
  showed no server, SQLite or token-file descriptor left open by
  `cards-api.test.ts`. Its new tests can only have changed when a collection
  falls, which I infer: CI's log does not say which descriptor closed.
- **Without a forced collection it did not fail here**, with either Bun version.
- **Fix.** Both now write to a pipe and close it (`packages/core/src/feed.ts`).
  A running server gains too, since it used the same code. The failing test is
  not changed.
- **Checks, with CI's Bun 1.4.5.** `packages/core/test/feed.test.ts` finds 7 and
  10 descriptors left open without the fix and none with it, also in 1.5.0. It
  also covers more input than a pipe holds, and a Git that exits without reading.
  The forced collection no longer fails the test. `bun run typecheck` exits 0;
  the core and server tests in one process: 464 pass, with none of these
  descriptors open after any test; the delivery tests: 211 pass, 4 skipped.

### The second reading of that fix

0a547e2f2 was made after the approval, so the lead had a second reviewer
(gemini-4-neon) read it. Atelier gives an approved item no further verdict, so
what it found is here and not in a review file. It confirmed the cause and that
a pipe removes it. 7792a5be8 answers all three points:

1. **An error lost or unhandled in the bounded read** (`project-source.ts`). A
   failed write could end the process as an unhandled rejection, or replace the
   read's own error. The failure is now held from the start, and thrown only
   when the read itself succeeded.
2. **A Git left waiting** (`feed.ts`, `git.ts`). After a failed write, stdin
   stayed open: the bounded read took its full 10 seconds, and `Git.exec` left
   Git running. `feed` now closes stdin on every path, `Git.exec` kills Git and
   waits for it when any read fails, and a thrown value need not be an object.
3. **The same leak in `packages/cli/src/hooks.ts`.** `feed` fitted, so the
   clone's own pre-push hook gets its input that way too. A hook that cannot be
   run is now reported as "could not be run", since it may have started.

One thing differs from the reviewer's proposal: `feed` kills the child before
it closes stdin. Closing alone would tell Git that a shortened input is
complete. In a trial, `git update-ref --stdin` cut off at a line's end exited 0
and moved the first ref alone, and Atelier relies on that command to move a
branch and its claims together or not at all.

Each has a test that fails without it, in `packages/core/test/feed.test.ts` and
`packages/cli/test/pre-push.test.ts`.

CI's `ts` job on 0a547e2f2 passed `bun test`, then failed in
`packages/server/test/controls.ts`: no test caught the removal of this item's
guard "a body over the limit read to its end". The server was right and the
test weak. It waited for an early answer to break the connection, which here
happened in 3 of 6 runs, so the earlier claim that each guard is caught held
for this one only by luck. 3d9192f1b looks for the early answer itself, and
caught the removal in 8 of 8 runs.

Run one at a time with CI's Bun 1.4.5: `bun run typecheck` exits 0; core 245
pass, server 229 pass, delivery 211 pass and 4 skipped; of the CLI's tests,
`hooks`, `pre-push`, `forms`, `install` and `integration` 37 pass. With
3d9192f1b, the typecheck and `cards-api.test.ts` (31 pass) ran again.
