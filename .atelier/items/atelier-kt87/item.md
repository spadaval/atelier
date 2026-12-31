---
schema: atelier.item
schema_version: 3
id: atelier-kt87
title: Hold every request the T3 frontend sends in one test, before anything is deleted
status: building
mission: atelier-w6hj
labels: []
priority: high
blocked_by:
- atelier-v01w
implementers:
- thread:delegated-task:command%3Amcp%3A03c8c9a6-06d7-4993-b2ab-3c762437ae11%3Adelegate-task%3A5b7b133d-f469-4c80-a342-11bee1c1cf8e
ready: null
trivial: null
caused_by: null
created_at: 2026-12-26T14:22:38.488Z
---

## Goal

Give every later item one thing to be judged against: a test that sends each
request the T3 frontend sends and holds what comes back. It merges while the
web app, the action routes, the private-notes and library routes and the
network listener all still exist, so a deletion that changes an answer the
frontend reads fails a test that was written before the deletion.

The list is `architecture.md`, "What the frontend calls", in atelier-w6hj's
directory. The lead brings it up to date when atelier-v01w closes; build to
the list as it stands when this item starts.

## Ready for review

- [ ] A new test file in `ts/packages/server/test/` starts a server on a
  port the system assigns, over a fixture that holds at least one mission
  with items, one item with a review, one piece of news and one program
  source, and sends requests 1 to 18 of the list.
- [ ] The server is configured with T3 Code through the existing stand-in,
  `test/t3-stand-in.ts`, which serves a thread whose identity the fixture's
  records name as a holder. No live T3 Code is used.
- [ ] All eighteen answer 200. Request 14 answers with that thread's full
  read, not empty; the mission page and the item page carry the thread in
  their joins; and `t3` in each answer that has it says T3 Code was
  reached. A refusal or a missing record is a case of its own, never one of
  the eighteen.
- [ ] Each is sent as T3 Code's tunnel sends it: a raw `GET <path>
  HTTP/1.0` with `Host: 127.0.0.1:<port>`, `Accept: application/json` and
  `Connection: close`. The test reads the bytes that come back and holds
  the status, that `Content-Length` equals the body's byte length, and the
  parsed body.
- [ ] The body is held whole, apart from values that name a commit, a time
  or a temporary path, which the test names one by one. A field that
  appears or disappears fails it.
- [ ] `can_stop`, `can_answer` and each news `link` are asserted by lines
  of their own, marked as the three that atelier-ey7h removes, so that item
  changes those lines and no other.
- [ ] For each of the eighteen, the test holds whether a GET from an
  origin in `read_origins` is answered with `access-control-allow-origin`,
  as the server decides today.
- [ ] One case holds what today's server answers to an unknown path under
  `/api/`: 404 and `{ "error": "No such route." }`. Later items point their
  removed routes at it.
- [ ] The file imports nothing from `act.ts`, `sessions.ts`, `library.ts`,
  `private-notes.ts` or `desk/`, so it survives their deletion unchanged.
- [ ] No route, type or source file under `ts/packages/server/src/` changes.
- [ ] `bun run typecheck` and the new file pass in `ts/`, and CI passes.

## Scope

In: one new test file under `ts/packages/server/test/`, and fixture helpers
beside it if the existing ones do not serve. Not in: any change to the
server, the cards tests (which already send the tunnel's framing), or any
deletion.
