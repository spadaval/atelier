---
schema: atelier.item
schema_version: 3
id: atelier-jr1b
title: Stop the T3 extension's startNote printing "cannot start until" with nothing after it
status: dropped
mission: null
labels: []
priority: medium
blocked_by: []
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-11-22T19:03:02.628221248Z
---

## Goal

Taken from deferred finding atelier-rme3/1-0xrz.1, in .atelier/items/atelier-rme3/reviews/1-0xrz.md:

> Finding 1: Branch-name suffix heuristic misclassifies an adding branch ending with the item ID, and `startNote` has no empty-condition fallback
>
> Recommendation: defer
>
> Location: `desk/src/lib/mission.ts:20`, `t3-extension/src/mission/model.ts:215-217`
>
> Both `cannotStartUntil` (`desk/src/lib/mission.ts:20`) and `startNote` (`t3-extension/src/mission/model.ts:215`) distinguish an unmerged branch that adds an item from the item's own branch with `!on.name.endsWith(row.id)`. If an open item is added on an unmerged backlog branch whose slug ends with the item's ID (for example `backlog/<id>` or `origin/backlog/fix-<id>`, valid under `Config::named` in `crates/atelier-core/src/model/config.rs:84-88`), `endsWith(row.id)` is true, so `added` is empty while `row.cannot_start` is also empty. In that case `cannotStartUntil` returns `[]` (no reason shown on the Desk's mission page or Mission Control) and `startNote` falls through to `` `cannot start until ${row.cannot_start.join("; ")}` ``, rendering `"cannot start until "` with a trailing blank. Because `atelier new` allocates random IDs after `start --backlog <slug>`, this is rare in practice; a follow-up can either expose `proposed` on `ItemRow` in `atelier-desk` or check for own-branch naming without matching `backlog/` prefixes and fall back to `"waits"` in `startNote` when `row.cannot_start` is empty.

Most of this has landed since it was filed. `ItemRow` has `proposal`
(`desk/src/api/ItemRow.ts`), the Bun Desk service fills it, and
`cannotStartUntil` and `startNote` read it and no branch name;
`desk/src/lib/mission.test.ts` covers `cannotStartUntil` with a proposed
item. What is left: `startNote` has no test, and with no blocker, no
proposal, no human decision and no unmet condition it still prints
"cannot start until " with nothing after it.

## Done when

- [ ] `startNote` in `t3-extension/src/mission/model.ts` never prints
  "cannot start until" with nothing after it.
- [ ] A test of `startNote` covers that case and an item proposed on
  `backlog/<its id>`, which it names as what the item waits on.

## Scope

`startNote` and its test in `t3-extension/`. The field is in place.

## Report

Dropped: The need is gone. 0b0651a21 (atelier-ddsy) deleted t3-extension/ on 2026-12-17; T3 Code's Atelier interface now lives in the spadaval/t3code fork. The fork's startNote (apps/web/src/atelier/mission/model.ts) names the proposing branch from the row's proposal and ends in 'not ready to start' when nothing else is known, so it never prints 'cannot start until' with nothing after it.
