---
schema: atelier.item
schema_version: 3
id: atelier-kt87
title: Hold every request the T3 frontend sends in one test, before anything is deleted
status: in_review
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

- [x] A new test file in `ts/packages/server/test/` starts a server on a
  port the system assigns, over a fixture that holds at least one mission
  with items, one item with a review, one piece of news and one program
  source, and sends requests 1 to 18 of the list.
- [x] The server is configured with T3 Code through the existing stand-in,
  `test/t3-stand-in.ts`, which serves a thread whose identity the fixture's
  records name as a holder. No live T3 Code is used.
- [x] All eighteen answer 200. Request 14 answers with that thread's full
  read, not empty; the mission page and the item page carry the thread in
  their joins; and `t3` in each answer that has it says T3 Code was
  reached. A refusal or a missing record is a case of its own, never one of
  the eighteen.
- [x] Each is sent as T3 Code's tunnel sends it: a raw `GET <path>
  HTTP/1.0` with `Host: 127.0.0.1:<port>`, `Accept: application/json` and
  `Connection: close`. The test reads the bytes that come back and holds
  the status, that `Content-Length` equals the body's byte length, and the
  parsed body.
- [x] The body is held whole, apart from values that name a commit, a time
  or a temporary path, which the test names one by one. A field that
  appears or disappears fails it.
- [x] `can_stop`, `can_answer` and each news `link` are asserted by lines
  of their own, marked as the three that atelier-ey7h removes, so that item
  changes those lines and no other.
- [x] For each of the eighteen, the test holds whether a GET from an
  origin in `read_origins` is answered with `access-control-allow-origin`,
  as the server decides today.
- [x] One case holds what today's server answers to an unknown path under
  `/api/`: 404 and `{ "error": "No such route." }`. Later items point their
  removed routes at it.
- [x] The file imports nothing from `act.ts`, `sessions.ts`, `library.ts`,
  `private-notes.ts` or `desk/`, so it survives their deletion unchanged.
- [x] No route, type or source file under `ts/packages/server/src/` changes.
- [x] `bun run typecheck` and the new file pass in `ts/`, and CI passes.

## Scope

In: one new test file under `ts/packages/server/test/`, and fixture helpers
beside it if the existing ones do not serve. Not in: any change to the
server, the cards tests (which already send the tunnel's framing), or any
deletion.

## Report

A change to what the T3 frontend reads from this server now fails a test.
`ts/packages/server/test/frontend-requests.test.ts` starts `main.ts` in a
process of its own on a port the system assigns, sends the eighteen requests
as the tunnel frames them, and holds each answer's status, `Content-Length`
and whole body. It has 20 tests, one for each request and two for refusals,
and runs in about 2 seconds. No other file changed.

How it holds a body: each one is written out, with the fixture's own commits,
times, name and path in it, so a wrong commit or time fails too. Only three
values are left loose or read from outside the fixture, each named at the top
of the file: `AGE` (seconds since T3 Code was polled, or since an item moved)
is any number, `SEEN` (when the server first saw a piece of news) is any
timestamp, and `BUILT_FROM` is the checkout's `HEAD`.

What the fixture reaches: the thread stand-in lists the holder of `t-fire`, so
request 14 is that thread's full read, and the mission page, item page, inbox
and launch carry it. A stand-in for `gh` gives the mission and the item a pull
request. The news comes from the server's own first look, so its `link` is one
the server wrote.

For atelier-ey7h: the lines to delete are the four marked `atelier-ey7h
removes this line`: `can_stop`, `can_answer`, and a `link` in each of the two
pieces of news.

It can fail. I changed the server in 14 ways, one at a time, ran the file and
put the source back; none of these changes is committed.

| Change to the server | Tests that failed |
| --- | --- |
| `can_stop` left out | the mission page |
| `can_answer` left out | the item page |
| `link` left out of the news | the inbox |
| a field added to a live thread | the inbox |
| a field added to an item's row | the inbox, roadmap, mission page and item page |
| `incomplete` left out of the programs | `/api/programs?repo=` |
| no thread joined on the mission page | the mission page |
| the full thread read finds nothing | `/api/thread` |
| answers are 201 | the 16 requests outside `/api/programs`, whose answers that change does not reach |
| bodies streamed with their length unknown | all 20 |
| `missions?done=true` opened to a direct read | that request |
| the listener does not pass its address on | the two `/api/programs` requests |
| other words for an unknown route | the unknown route |
| bodies streamed from a `Blob` | none |

The last one is not a gap that I know of: the tests still found a matching
`Content-Length`, which I take to be because Bun knows a `Blob`'s size. A
stream of unknown size, the row for all 20, does fail.

`bun run typecheck` passes, and so does the new file, alone, in another time
zone, and in one run with `contract.test.ts` and `news.test.ts`. The full
suite is left to CI.

What it does not hold: a field that is there only in a state the fixture does
not have, such as `discharged_in` on a finding, `refused` on a plan's standing
or `error` on a repository in the sidebar. `contract.test.ts` checks answers
against the declared types, where these fields are optional.

A run with `--bail` skips `afterAll`, which left a server running when I tried
it. The server now ends when the test's process does, however that ends.
Such a run still leaves its temporary directories behind.
