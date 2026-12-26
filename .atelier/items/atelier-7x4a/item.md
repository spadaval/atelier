---
schema: atelier.item
schema_version: 3
id: atelier-7x4a
title: Answer a slow read instead of dropping the connection after 10 seconds
status: open
mission: null
labels: []
priority: medium
blocked_by: []
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-26T07:22:10.104Z
---

## Goal

A read that takes the server longer than 10 seconds gets no answer at all:
Bun closes the connection, the client sees an empty reply, and the log says
`Bun.serve() timed out a request after 10 seconds. Pass idleTimeout to
configure.` Seen on 2026-12-26 while planning atelier-5t88: the first
`GET /api/repos/<repo>/missions/<id>` and `.../history` for a finished
mission with many items each ended that way (`curl: (52) Empty reply from
server`), and the same reads answered 200 a few seconds later, once the
server had the repository's view in memory. The T3 frontend reads these
routes, so a person opening a mission after a restart or a fetch can get a
failed page.

Either the read should be fast enough or the server should keep the
connection open until it has an answer. Find which reads are slow cold and
why before choosing.

## Ready for review

- [ ] The cause of the slow cold read is named, with timings.
- [ ] A cold read of a mission page and its history for the largest
  finished mission in this repository gets an answer, and a test holds
  whatever makes that so.

## Scope

The server package. Not the clients.
