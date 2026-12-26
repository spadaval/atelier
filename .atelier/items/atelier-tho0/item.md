---
schema: atelier.item
schema_version: 3
id: atelier-tho0
title: Serve the follow-up cards API on the loopback listener, behind a token read from a 0600 file
status: building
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

- [ ] The seven card routes of `.atelier/missions/atelier-5t88/architecture.md`, "The cards API" (list, create,
  get, state, snooze, reply, delivered) answer with the bodies, statuses and
  error codes given there. Tests start a server on a port the system
  assigns and cover each route, each idempotent write sent twice, and each
  refusal.
- [ ] A card in a response has every field of the shape there, with `thread`
  and `reply` null as it says and timestamps in `toISOString()`'s form. A
  test checks the fields one by one.
- [ ] The create route takes exactly the body in "Operations", with its
  required and optional keys, defaults and the one-environment rule; reply
  and delivered refuse a `reply_id` that is not a UUID and store an
  upper-case one lower-case; and the reply and delivered rules apply in the
  order given there. Tests cover a retried reply after delivery (unchanged,
  200), a new reply to a settled card whose reply was delivered (409), and a
  reply to a card settled by hand (recorded, still settled).
- [ ] A body over 1 MiB is refused with 413 before it is parsed, text that
  is not JSON with 400 `bad-json`, and both whatever `Content-Type` says.
- [ ] A test starts the server as its own process, sends a reply over HTTP,
  kills the server with `SIGKILL` once the 200 has arrived, starts it again
  on the same data directory, and reads the reply from the API.
- [ ] Two findings deferred from atelier-t3ky's review are fixed here, since
  the lead runs both paths on a host after this mission's last item:
  the restore commands in `docs/architecture/server.md` stop if stopping
  the unit fails, also when pasted into a shell without `set -e`
  (1-8jv1.1); and a backup does not fail when another backup's partial file
  disappears while it looks for stale ones, with a test (1-8jv1.2).
- [ ] A request written as the T3 tunnel writes it (HTTP/1.0,
  `Connection: close`, over a raw socket), for one GET and one POST, gets a
  response whose `Content-Length` equals its body's byte length.
- [ ] Token: the server creates the file at start when it is missing (mode
  `0600`, 64 hex digits) and never replaces one. Tests cover a missing
  token, a wrong one, a token in the query string (ignored: 401), a file
  readable by others or holding something else (503, every other route
  unaffected), and comparison that does not depend on where two tokens
  first differ.
- [ ] On a listener that is not loopback, every card path answers 404 even
  with the right token. A test listens on two addresses.
- [ ] Card responses carry no CORS grant and no card route answers a
  preflight.
- [ ] A test fails if the token appears in anything the server logs or
  answers during the suite.
- [ ] Every route that existed before answers as before: the contract tests
  pass with their assertions unchanged.
- [ ] `docs/architecture/server.md` documents the routes, the errors, the
  token file and the loopback rule. `CHANGELOG.md` notes them.
- [ ] `bun run typecheck` and the changed tests pass locally; CI passes on
  the pull request.

## Scope

The seven routes, the token and the loopback rule, in `ts/packages/server/`.
The configuration key `cards_token_file`. Not the export and import routes
(`atelier-hrym`) and not the CLI (`atelier-ue0o`). No other route gains or
loses anything. Tests never use port `3780` or the real configuration
directory.
