---
schema: atelier.item
schema_version: 3
id: atelier-fhxb
title: Say that the notes vault's server accepts and serves a repository's snapshot
status: done
mission: atelier-94jg
labels: []
priority: medium
blocked_by: []
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-31T07:50:17.107Z
---

## Goal

Record one fact that happens outside this repository: the server of the
owner's notes vault accepts a repository's snapshot, keeps it outside the
notes, and serves it to an agent in bash and to the viewer.
`decisions.md`, 4, says what the sender needs of it. That server is in a
private repository with its own rules, so nothing here is built, and no
thread working in this repository can see the fact.

This is a handoff to another repository, not a step for a person: agents
build and review the receiver there. No thread starts this item or takes
it over, although `status` lists it as open, because there is nothing here
to build. The lead of the wider programme closes it, once that
repository's change is merged and live:

```sh
atelier publish close atelier-fhxb "<one line: what was verified, and the commit that is live>"
```

## Ready for review

Nothing here is reviewed. The closing line says:

- A snapshot sent as `decisions.md`, 1, "The contract between sender and receiver", says is stored and acknowledged as it says.
- One whose slug does not match its address, or that is over 64 KiB, is refused and the one before is kept.
- Bash reads it under `/live/atelier/`, and the viewer has one read that lists every repository's.
- That repository's documents describe the route and its threat model names it.

## Scope

In: the closing line. Out: any file of this repository.

## Report

Verified on the live receiver on 31 December 2026 (its commit 4d5399c, one independent review): a snapshot PUT under this repository's slug was stored and acknowledged with the slug and revision sent; one whose slug differed from its address was refused with 400 and one over 64 KiB with 413, and the one before was still served after both; bash reads it under /live/atelier/ and one read lists every repository's; that repository's README and threat model describe the route.
