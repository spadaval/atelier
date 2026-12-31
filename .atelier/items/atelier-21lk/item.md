---
schema: atelier.item
schema_version: 3
id: atelier-21lk
title: Give this repository's components and one application repository's their design and threat-model contracts
status: building
mission: atelier-a7yt
labels: []
priority: medium
blocked_by:
- atelier-4xxn
- atelier-ekqo
implementers:
- thread:delegated-task:command%3Amcp%3A2937d292-5107-4b5b-b20b-02d919dbc48a%3Adelegate-task%3Acfe2adab-c8b5-45f2-81a8-0150216c9656
ready: null
trivial: null
caused_by: null
created_at: 2026-12-31T07:47:01.212Z
---

## Goal

Two real repositories use what the mission built, which is what shows it
is useful inside a repository and not only to a reader outside it.

This repository declares its components with a design document each, and a
threat model for `atelier-server`, which has a real boundary: a loopback
listener, a bearer token and a tunnel. One application repository does the
same for its parts, with `DESIGN.md` and `THREAT_MODEL.md`. The planner's
choice is the private repository that serves the owner's notes vault: it
already has a threat model its reviewers used, it has a user-facing part,
and it has no Atelier records, so it also shows that the checks need none
(`decisions.md`, 9). Its lead adopts it under that
repository's own rules.

What this owes the Outcome: the **adopted** criterion, and an honest
account of what the contracts cost to write.

## Ready for review

- [ ] `atelier check` passes on this repository's base with every component's documents declared, and `atelier docs` shows no declared document behind its component at the commit this lands.
- [ ] Each document here was written or corrected from the code, and the Report says how long the contracts took and which required heading, if any, had nothing true to say.
- [ ] The review brief of a change to `atelier-server` in this repository names its threat model, and the Report quotes the line.
- [ ] The application repository's lead reports the commit at which its `atelier.ts` declares its components and `atelier check` passes there. That repository has no items, so `atelier` shows its threat model to no reviewer; its own review instructions point at the file, as they do today.

## Scope

In: this repository's `atelier.ts` and documents; the report from the
second repository.

Out: writing the second repository's documents from here.
