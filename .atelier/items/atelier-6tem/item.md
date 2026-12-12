---
schema: atelier.item
schema_version: 3
id: atelier-6tem
title: Record a lead's override and hold round 3 for the lead's ruling in the new CLI
status: approved
mission: atelier-lbf7
labels: []
priority: medium
blocked_by:
- atelier-gz5j
implementers:
- thread:delegated-task:command%3Amcp%3A66eaf391-6cfe-4fa5-9c0f-fae109757699%3Adelegate-task%3A8a16f313-b97a-4652-9c60-3900846c01e0
ready: null
trivial: null
caused_by: null
created_at: 2026-12-12T05:33:11.699003675Z
---

## Goal

Let a lead depart from a rule on the record, and make repeated review rounds wait for the lead.

## Done when

- [x] A lead can pass a refused operation with a reason, recorded as the `Atelier-Skip` trailer the current tool writes, and a history view prints it. Someone who is not the lead of the mission, or an empty reason, is refused.
- [x] A reason passes a failed check only when it names the check's command, as the current tool's rule does. Expose that as a typed function for atelier-2463's merge.
- [x] Round 3 or later asking for changes waits on the lead's ruling: the next submit is refused until the lead rules to fix, merge past it, reshape the item or drop it. The tests show each ruling's outcome.
- [x] Disposable-repository tests include negative controls that fail when the guard is removed. Record the operations in `ts/README.md`.

## Scope

Record operations and the history view. Split out of atelier-gz5j. Running checks and merging belong to atelier-2463.

## Report

A lead can now pass a rule on the record, and an item whose third review round asks for changes stops at its next submit until the lead rules. `ATELIER_SKIP` passes rules for `start`, a mission's `close` and the merge gate, and only the lead of the work's mission or the human can use it. Each passed rule becomes an `Atelier-Skip` trailer, which both `atelier log` and the new `atelier-next log` print. `passChecks` is atelier-2463's rule for failed merge checks. The round-cap condition is one function, `roundCap`, which both `next` and `submit` read.

### What landed

- `ts/packages/core/src/override.ts`: `override` (who may pass what, and why not), `withTrailers`, `namedChecks` and `passChecks` (ported from skip.rs with its unit tests), and the `## Rulings` record (`rulingLine`, `parseRulings`, `rulingOn`). `HUMAN` moved here; `planning.ts` re-exports it.
- `ts/packages/core/src/rulings.ts`: the `rule` operation (`fix` or `reshape`) and `history`/`logLine`, the history view.
- `actions.ts`: `cappedRound` and `roundCap`, the one round-cap condition (kind `round cap`, a decision for the lead, or for the human when there is no mission). `unmet("submit")` includes it, so `next`, `needs` and `submit` agree. The orientation's round-cap decision uses it too, and drops once ruled. `ORIENTATION_VERSION` is 3.
- `lifecycle.ts`: `Session.skip` and `Done.overridden`. `claim`, a mission's `close` and `mergeGate` take the override. `submit` refuses a draft that changes `## Rulings`. `requirement` is exported for `rule`.
- `atelier-next`: `ATELIER_SKIP` on every command, `rule <id> fix|reshape --reason`, `log [<id>]`, and `gate` saying what an override passed. `ts/README.md` documents the override, the check rule, the round cap and the ruling record.

### Evidence

In `ts/`, with `ATELIER_BASELINE` set to a Rust 0.11.0 debug build of this repository: `bun run typecheck` passes, `bun test` gives 95 pass and 0 fail, and `bun run build` succeeds. `atelier-next check --repo ..` says every record reads.

1. Override: `packages/core/test/override.test.ts`, "the lead's override". A blocked start is refused. It is refused again with a reason given by the implementer or a planner (`not lead`), and with a blank reason (`invalid input`). With the lead's reason it goes ahead, and the commit reads `Start t-a` followed by `Atelier-Skip: blocked by t-b, which is open: t-b lands after` and `Atelier-Skip-By: lead-thread`. Git parses those as trailers. `history` and `logLine` print the skip, and the Rust `atelier log t-a --all` prints the same `skip ... (by lead-thread)` line. A merge commit that records an override is listed, and a plain merge is not. A start that nothing refused writes no trailer. On a standalone item only the human overrides. A mission's close passes two open items with one trailer each. The merge gate of an item with no branch is refused `not a rule` despite the lead's reason. The CLI test covers the same flow through `ATELIER_SKIP`, `start` and `log`.
2. Check naming: "a failed merge check". `passChecks` passes `npm test` for "npm test: flaky on CI". It refuses a reason that names another rule, `make desk` instead of `desk`, only one of two failed checks, a caller who is not the lead, and a blank reason. The ported skip.rs tests of `named` all pass against `namedChecks`.
3. Round cap: "the round cap". The item is at round 3 with changes requested and every finding answered. The `recommendation` helper reads `entry.next` and then runs `submit`, and asserts that they agree. Before a ruling: `submit` with `round cap` unmet, refused for `round cap`. `rule` is refused for the implementer, a planner, a blank reason, a second ruling on the same round, an item not at the cap, and an unknown item. A forged ruling in the implementer's uncommitted draft is refused. Each ruling's outcome:
   - fix: the record holds `- Round 3: fix, by lead-thread, <time>: <reason>`. Submit is recommended with nothing unmet and goes to round 4. Round 4 asking for changes is held again until a ruling on round 4.
   - reshape: refused until the Scope on the branch changed. Then submit is recommended and goes ahead.
   - merge past it: `mergeGate` is refused for the lead without a reason and for the implementer with one. With the lead's reason it passes and returns the two rules. Submit stays held.
   - drop: after the lead's drop lands, nothing recommends a submit and `submit` is refused.
   - No mission: the cap is the human's to resolve. The lead is refused and the human's ruling lets the submit through.
   The Rust `atelier check` reads every branch these tests write, `## Rulings` included.
4. Negative controls. A script removed each guard in turn and ran `override.test.ts` and `reader.test.ts`. All 17 removals failed a test: empty reason, not lead, not a rule, an unnamed check, the cap in submit, a ruling lifting the cap, a ruling's round matching, the draft guard, `rule`'s actor, reason, already-ruled, at-cap and reshape checks, the gate's refusal, the merge filter in `log`, and the override in `start` and `close`.

### Simplifications and departures

- Only the lead of the work's mission, or the human, may override. In Rust anyone could, as the Done-when asked. On work with no mission only the human may, because the model cannot name "the thread that started the implementer", which is who Rust names.
- In Rust the cap was advisory: `status` warned and `submit` still opened round 4. Here `submit` is refused until a ruling is recorded under `## Rulings` (a new section the Rust reader accepts). Merging past the cap is the override on the merge gate, as in Rust. Dropping is `drop`.
- `reshape` is ruled after the reshape is committed, not before. That way the ruling alone decides whether submit may go ahead, and `next` and `submit` can share one condition (the lead's checkpoint asked for that).
- The round-cap decision on an item with no mission now says `human`. `reader.test.ts` was updated to match.
- `log` lists each record commit with its subject and overrides. It does not port the Rust log's derived actions, summary or filters.

### Limitations

- `ATELIER_SKIP` reaches only `start`, a mission's `close` and the merge gate. Other operations refuse as before, even with a reason.
- A ruling line is trusted as written, like the go-ahead line. `atelier-next` refuses a draft that adds one, but a plain `git commit` could forge one. A malformed line counts as no ruling, so it holds the item rather than releasing it. `check` does not report it.
- The installed `atelier` 0.10.0 cannot read `## Ready for review`, so the Rust checks here ran against the 0.11.0 debug build at `target/debug`. CI builds its own baseline.

### Questions

- Should the human also be able to override on items in a mission that has a lead? I allowed it, matching the actor rule that `set` and `drop` already use.

### Round 1

- 1-52eg.1: a mission's `close` let only its lead or a planner through, so the human never reached the override. The human now passes that guard too, and `overridden` still refuses an empty reason. The "passes a mission's close" test closes a blocked mission as the human with a reason, asserting both trailers, and is refused with no reason or a blank one. Removing the guard change fails that test.

### Responses

- 1-52eg.1: fixed in 4de667cc6587e813fdecd6417f8705c810edcea4
