---
schema: atelier.item
schema_version: 3
id: atelier-u50w
title: Have atelier-server send each repository's snapshot when its state changes
status: building
mission: atelier-94jg
labels: []
priority: medium
blocked_by:
- atelier-vkxn
- atelier-fhxb
implementers:
- thread:delegated-task:command%3Amcp%3A4c660756-7c53-4737-a6f6-3a388126e820%3Adelegate-task%3A004f4000-4d6b-4a4c-8cad-ceadf9d891bf
ready: null
trivial: null
caused_by: null
created_at: 2026-12-31T07:50:18.638Z
---

## Goal

On the first host, a change to any tracked repository's state reaches the
receiver with nobody doing anything. `atelier snapshot --send` sends the
snapshot to the receiver a file on the host names, by the contract and
with the care `decisions.md`, 1, sets out. `atelier-server`, which already
fetches each repository on a timer and already starts a host command on
news, starts the sender for a repository whose refs differ from those of
its last successful send (`decisions.md`, 2). The server makes no request
and holds no token.

What this owes the Outcome: the **careful-send** and **on-change**
criteria. The lead checks **live** on the host after this merges and the
build is installed, and writes it in the mission's Result.

## Ready for review

- [ ] The **careful-send** tests pass against local listeners.
- [ ] The **on-change** tests pass, the one that holds the first request open included: the later state reaches the receiver with no third change and no two senders at once.
- [ ] The host's file is outside every repository, is refused when it is readable by others, and no tracked file names a receiver.
- [ ] `docs/architecture/server.md` says what the server starts and when, and that it sends nothing itself.

## Scope

In: the sender, the server's trigger and its configuration key, the
server's document, the host's file.

Out: the receiver; CI; any change to `merge`.
