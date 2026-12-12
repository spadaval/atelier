---
schema: atelier.item
schema_version: 3
id: atelier-uzmq
title: Desk and T3 show plan standing, how an item ended and a proposal's reason from the served model
status: in_review
mission: atelier-lbf7
labels: []
priority: medium
blocked_by:
- atelier-9gat
implementers:
- thread:delegated-task:command%3Amcp%3Ad19d7450-0ff9-4fb4-9851-f9d60f8195f3%3Adelegate-task%3Aebc13453-5c04-46f5-8fa7-bdfa3234d8a7
ready: null
trivial: null
caused_by: null
created_at: 2026-12-12T08:48:18.780598811Z
---

## Goal

Make the Desk and the T3 extension show the shared model's facts instead of deriving their own. Today they say a plan proceeds without the human's go-ahead, call every done item merged, and hide why a proposal on a backlog branch exists (atelier-lbf7 notes, architectural checkpoint).

## Done when

- [x] The TypeScript Desk serves plan standing (`PlanStanding`), `Entry.ended`, `Entry.next` with `unmet`, `Entry.decisions`, `Entry.waitsOnHuman`, `MissionSummary.begun` and a proposal's branch and reason, as optional fields of the existing responses.
- [x] The Desk no longer says a plan proceeds without the human's go-ahead: it shows the standing's go-ahead state and what is owed. T3 says merged only where `ended.how` is `merged`. A proposal on a backlog branch shows its reason.
- [x] Each client copy in `ts/README.md`'s table is replaced by the served field when it is present. When it is absent, as from the Rust service, the client falls back to its current derivation. Tests cover both cases.
- [x] The Report lists every fallback by file and function, so atelier-k2if can remove them at cutover.

## Scope

`desk/` and `t3-extension/`, plus the optional fields in `ts/packages/desk`. atelier-k2if removes the fallbacks.

## Report

The Desk and the T3 extension now show the shared model's facts where the TypeScript Desk service sends them. The Desk no longer says a proposed plan goes ahead unless the human stops it. T3 says "merged" only for an item whose own merge is established. An item proposed on a backlog branch named for it says why it cannot start, where T3 used to print "cannot start until " with nothing after it. Against the Rust service every client reads as it did before.

Commit 536274046, merged with master at 5a64f3c5d.

### How the fields reach the clients

`desk/src/served.ts` holds the optional fields, written by hand beside the generated `desk/src/api/`. Rust generates `api/`, and a Rust test fails on any extra file there. `ts/packages/desk/src/api.ts` exports `ItemRow`, `MissionRow` and `PlanStanding` as the generated type plus these fields. `read.ts` fills them from core, so a field that drifts from core's type fails `bun run typecheck`. The T3 extension imports the same file as types only, which its build erases.

- Item row: `started` (`isStarted`), `waits_on_human`, `ended`, `next` with `unmet`, `decisions`, and `proposal` (`{ branch, reason }`, the branch from `Facts.proposed.on` and the reason from core's `proposed` condition).
- Mission row: `begun` (`MissionSummary.begun`).
- Plan standing: `go_ahead` (state, the sections it covers, and the line that covers them) and `requirements` (each with `resolver` and `decision`).

### Evidence, line by line

1. Served fields. `ts/packages/desk/test/desk.test.ts`, "served model fields", has 5 tests. They cover started, waits-on-human, decisions and `next` (with a `blocked` condition, and null while a needs-human decision is open). They cover `ended` as `merged` through the item's own merge with the `Atelier-Merge` trailer, and as `closed`. They cover a proposal on `backlog/file-t-n5` with its branch and core's reason, `begun` true and false, and a proposed plan's go-ahead, first `missing` with the human's requirement and then `covered` once a go-ahead line names the plan's commit. `bun test` in `ts/` gives 271 tests, 0 failures. `bun test/controls.ts` catches all 22 guards.
2. The corrections.
   - Desk plan wording (`desk/src/lib/plan.ts`). `proposalWords`, `standingWords` and the new `goAheadWords` and `mergeRule` include the go-ahead when it is served. A plan whose reviews and answers are complete but which has no go-ahead now reads "waits for your go-ahead", where the old code said "ready to merge". `Reviews.tsx` and `Proposed.tsx` add the go-ahead sentence, which names the sections it covers and the date it was given. The Inbox lede no longer says proposed plans go ahead unless stopped.
   - T3 "merged" (`src/mission/model.ts`). `doneWord`, `endNote` and `doneItems` call a finished item "done" when `ended` is served, and note it merged (with when), closed, or carried by a named branch. `MissionPage.tsx` uses that word for the count, the fold and the done page's heading.
   - Proposal reason. Desk `cannotStartUntil` and T3 `startNote` read `proposal`, `next.unmet` and `decisions`.
3. Both paths are tested.
   - Desk: `pnpm test` gives 79 tests passing. New cases in `mission.test.ts`, `plan.test.ts` and `group.test.ts` check the served answer and the fallback on the same rows.
   - T3: new fixtures `served` and `served-done` (`check/mission-fixtures.ts`) and `served` (`check/home-fixtures.ts`), with checks in `test-mission.mjs` and `test-home.mjs`. The existing scenarios are Rust-shaped, so they keep testing the fallback. I did not run the Chrome suite locally; CI runs it. I ran the T3 models on these fixtures under Bun: master's code gives "cannot start until " with nothing after it, calls all 3 done items merged, lists no ask for the round-cap decision, says the amendment "is not ready to merge" without naming the go-ahead, and puts atelier-pm01 under Now. The new checks expect the opposite of each.
   - A mutation script removed each served path in turn: the Desk's `stage`, `cannotStartUntil`, `begun`, `isStarted`, `waitingOnYou`, the go-ahead in `proposalWords` and the go-ahead in `standingWords`, and the service's `begun`, item fields and `requirements`. A test failed for each of the 10.
4. The fallbacks are listed below.

### Fallbacks for atelier-k2if to remove

Each one runs when the field is absent, as from the Rust service.

- `desk/src/lib/mission.ts`
  - `cannotStartUntil`: the `cannot_start` list, plus "`<branch>` merges" guessed by `!name.endsWith(row.id)`.
  - `stage`: "merged" read from history events.
  - `isStarted`: the `STARTED` status set.
  - `begun`: `in_progress` or counts past open.
- `desk/src/lib/group.ts`, `waitingOnYou`: `needs_human` and not done or dropped.
- `desk/src/lib/plan.ts`
  - `proposalWords`: the go-ahead-free sentences.
  - `goAheadWords`: returns null.
  - `waitsForGoAhead`: false with no `requirements`.
  - `otherRequirements`: none with no `requirements`.
  - `mergeRule`: the go-ahead-free rule.
- `t3-extension/src/home/model.ts`
  - `begun`: `in_progress` or counts.
  - `started`: the `STARTED` set.
- `t3-extension/src/mission/model.ts`
  - `pageState`: the begun reading.
  - `waitsOnYou`: `needs_human` and not finished.
  - `otherDecisions`: none.
  - `endingsServed`, `doneWord` and `endNote`: "merged" for every done item.
  - `planNotes`: no go-ahead and no other requirement.
  - `startNote`: the `endsWith(row.id)` guess and `cannot_start`.
- `t3-extension/src/mission/MissionPage.tsx`: the "Merged" headings and the "No item of it merged." text, chosen by `doneWord`.
- `desk/src/served.ts` itself: k2if folds these fields into the response types.

### Also changed

- `scripts/ci-jobs.sh` sends `desk/src/served.ts` down the rust route, so CI's `ts` job type-checks the service against it. `scripts/ci-jobs.test.sh` gains the case `desk-served-types`, and `crates/atelier-cli/tests/dogfood_components.rs` lists it, with the rust-job difference under `TS_RIDES_RUST`. I did not run this Rust test locally; CI runs it.
- `ts/README.md` (The Desk service) and `desk/README.md` each gain a paragraph on the served fields.

### Round 1

Review 1-g4ic asked for one fix, which is made. A requirement the counts, answers and go-ahead do not already cover, such as a go-ahead line that does not read, disappeared from both clients. The served requirements now carry core's `reason`. The Desk's `otherRequirements` (`desk/src/lib/plan.ts`) and T3's `planNotes` list every other requirement in core's words, and the tag counts them. Regressions:
- the service test "a plan with its reviews and a covering go-ahead still names what is owed", which is the reviewer's scenario;
- `plan.test.ts` "names what is still owed";
- the T3 fixture amendment `origin/backlog/sm01-why`.

Removing the `otherRequirements` filter or the served `reason` fails a test.

### Limitations

- Nothing outside the scenarios above renders the Desk's served path. `pnpm e2e` fixtures are Rust-shaped, and the go-ahead sentences in `Reviews.tsx` and `Proposed.tsx` are covered only through the functions they call.
- The Inbox's list of proposed plans shows no go-ahead state per row: `InboxRepo.proposed` carries mission rows, not standings. Its lede was reworded to make no claim either way.
- The Desk's "Needs you" tag in `ItemLine.tsx` and `MissionControl.tsx`, and T3's in `home/ProjectHome.tsx`, still read the `needs_human` label. The table in `ts/README.md` does not list them, and they show the label.

### Questions

- I read "a proposal's reason" as why an item proposed on another branch cannot start yet, which is core's `proposed` condition. If it should mean why the branch proposes the item, that needs a new model fact.

### Responses

- 1-g4ic.1: fixed in 628abb252bdcccfdcb7520bdf34a16c57ddb90bb
