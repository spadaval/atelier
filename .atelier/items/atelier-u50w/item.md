---
schema: atelier.item
schema_version: 3
id: atelier-u50w
title: Have atelier-server send each repository's snapshot when its state changes
status: open
mission: atelier-94jg
labels: []
priority: medium
blocked_by:
- atelier-vkxn
- atelier-fhxb
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-31T07:50:18.638Z
---

## Goal

On the first host, a change to any tracked repository's state reaches the
receiver with nobody doing anything. `atelier snapshot --send` posts the
snapshot to the receiver a file on the host names, with the care
`decisions.md`, 1, asks. `atelier-server`, which already fetches each
repository on a timer and already starts a host command on news, starts
the sender for a repository when its refs change. The server makes no
request and holds no token.

What this owes the Outcome: the **careful-send**, **on-change** and
**live** criteria.

## Ready for review

- [ ] The **careful-send** tests pass against local listeners.
- [ ] The **on-change** test passes, and a second change while a send is running does not start a second sender for that repository at the same time.
- [ ] The host's file is outside every repository, is refused when it is readable by others, and no tracked file names a receiver.
- [ ] `docs/architecture/server.md` says what the server starts and when, and that it sends nothing itself.
- [ ] The Report quotes the receiver's copy for each of the six tracked repositories, and shows an item sent to review in this repository appearing there with no command run for it.

## Scope

In: the sender, the server's trigger and its configuration key, the
server's document, the host's file.

Out: the receiver; CI; any change to `merge`.
\n