---
schema: atelier.item
schema_version: 3
id: atelier-f3ax
title: Say atelier-yclc was dropped where the documents and the Desk still wait on it
status: dropped
mission: null
labels: []
priority: low
blocked_by:
- atelier-x5al
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-11-14T07:04:06.812167380Z
---

## Goal

Sumeet dropped atelier-yclc on 2026-11-14: the Desk will not publish the stop of an agreed mission, and the mission's page keeps showing the commands. The documents and the Desk still say that stop waits on atelier-yclc, which sends a reader to a dropped item.

What is true has moved since this was filed. The Bun Desk service (`stop` in `ts/packages/desk/src/act.ts`) writes an agreed mission's drop on a backlog branch, `backlog/drop-<id>`, and pushes it, and leaves landing that branch to delivery; a proposed plan it drops on its own branch and closes its pull request. The Rust service's `stop.rs` and `api.rs` left with `crates/` (last at 694df136d). The places that still name atelier-yclc on 2026-12-12: `docs/design.md:1096`, `docs/architecture/desk.md:1220`, `:1535` and `:1720`, `docs/product/desk.md:301`, and `desk/src/api/MissionPage.ts:48`.

## Done when

- [ ] Each place above says what the Bun Desk does now with an agreed mission's stop, as `ts/packages/desk/src/act.ts` does it, without naming a wait.
- [ ] `docs/architecture/desk.md`'s reason for one `POST /api/action` (line 1720 on 2026-12-12) stays and no longer rests on atelier-yclc.
- [ ] `git grep atelier-yclc` outside `.atelier/` finds nothing.

## Scope

In: the files named. Out: any change to what the Desk does; atelier-to83's mission record, whose criterion `stop-is-effective` names this stop and is its lead's to settle.

## Context

Line numbers are as of 2026-12-12.

## Report

Dropped: The standalone Desk web app is being retired (the human's direction of 2026-12-26, mission atelier-5t88): the sentences are about the Desk's stop action, which is deleted with its documents once the T3 frontend has switched over.
