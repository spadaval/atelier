---
schema: atelier.item
schema_version: 3
id: atelier-vayu
title: Stop atelier card from sending its token to whatever localhost resolves to
status: open
mission: null
labels: []
priority: low
blocked_by: []
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-31T13:53:16.810Z
---

## Goal

`atelier card` sends the server's token only to a loopback host, and counts
the name `localhost` as one (`ts/packages/cli/src/card.ts`, the check on
`ATELIER_SERVER_URL`). A name goes wherever the host's resolver says, so a
hosts file or a resolver that answers `localhost` with another address
would send the token off the machine. `atelier snapshot --send`
(atelier-u50w) accepts loopback written as an address only, `127.0.0.0/8`
or `[::1]`, for that reason, and its implementer found this older check
while writing it.

Make `card` hold to the same rule, or say in `card.ts` why the name is
safe there.

## Ready for review

- [ ] `atelier card` refuses `ATELIER_SERVER_URL` with the host `localhost`, naming the address to write in its place, and a test shows no request is made; or `card.ts` says why the name stays and a test pins that.
- [ ] Whatever documents `ATELIER_SERVER_URL` says what counts as loopback.

## Scope

In: the check in `card.ts`, its test, its help text and documents.

Out: the sender, the server, and the server's own `hosts` setting.
