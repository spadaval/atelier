---
schema: atelier.item
schema_version: 3
id: atelier-v01w
title: Say that the T3 custom frontend is verified live on atelier-server, which lets the deletions start
status: done
mission: atelier-w6hj
labels:
- needs-human
priority: high
blocked_by: []
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-26T14:22:30.639Z
---

## Goal

Record one fact that happens outside this repository: the T3 custom
frontend that Sumeet's T3 Code serves is the consolidated one, and it is
verified live on `atelier-server`. Every other item of atelier-w6hj is
blocked by this one, because the frontend that was live when the mission
was planned still called `POST /api/private-notes` and `POST /api/library`
and opened the web app in `desk/`.

It is labelled `needs-human` because Sumeet set the deletions aside until
then (his direction of 26 December 2026), and because no thread working in
this repository can see the fact. Only the lead of the wider programme
closes it. No thread starts it, takes it over, or closes it to get on with
the mission. Nothing here is built.

To close it, from a checkout of this repository:

```sh
atelier publish close atelier-v01w "<one line: what was verified, and the frontend commit that is live>"
```

## Ready for review

Nothing here is reviewed. The closing line says:

- The frontend that is live reads missions, programs and follow-up cards
  from `atelier-server` on loopback, through T3 Code's tunnel.
- It sends no request to `/api/private-notes` or `/api/library`, and no
  longer opens the web app or `/embed`.
- The commit of the `spadaval/t3code` fork that is live, so that the lead of
  atelier-w6hj can read the frontend's requests again at that commit before
  the first item starts (`architecture.md`, "What the frontend calls").

## Scope

No file changes but this record. The check itself is made in T3 Code and in
the frontend's repository, by the programme's lead.

## Report

Owner dropped the proof-card gate on 30 December 2026 and said to finish Phase 3. Live frontend commit 898d909b27 (branch graia/frontend) has served T3 Code since 26 December and has been loaded since; it does not call /api/private-notes, /api/library or /embed. Agents have written a card to Atelier Server since the cutover.
