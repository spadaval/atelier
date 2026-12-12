---
schema: atelier.item
schema_version: 3
id: atelier-gz5j
title: Let leads, planners and implementers change and end work with set, drop and close in the new CLI
status: in_review
mission: atelier-lbf7
labels: []
priority: medium
blocked_by: []
implementers:
- thread:delegated-task:command%3Amcp%3Add30f13f-a8af-4a7f-b464-e4deb81d1afc%3Adelegate-task%3A8781316b-c7d2-48e2-985e-448b9a2a024a
ready: null
trivial: null
caused_by: null
created_at: 2026-12-12T05:31:05.908153596Z
---

## Goal

Let a lead, planner or implementer change an item's or mission's fields, end work that will not be done, and close an open item with the new CLI, so the daily flow no longer needs the Rust tool's `set`, `drop` and `close`.

## Done when

- [x] `set` changes an item's title, priority, labels, mission, blockers and cause, and a mission's title and labels, as a typed operation and an `atelier-next` command, on the branches the current tool allows: an item on any branch that will merge (its own started branch edits its working copy, another branch its base copy), an agreed mission on a backlog branch and a proposed one on its own branch. Moving an item into or out of a proposed mission is refused off that plan's branch.
- [x] `drop` ends an open item, a started item on its own branch or carried on another branch that will merge (including one already dropped on its branch), an agreed mission on a backlog branch and a proposed plan on its own branch, with `Dropped: <reason>` first in its Report or Result. A drop of a started item or a plan names each other item its branch adds or changes, with the command that carries it over.
- [x] `close` of an open item works on any branch that will merge, and is refused for an item with a branch.
- [x] Wrong actors, done or merged items, finished or dropped carrier branches, the base, and stale branch tips are refused before anything is written. Each refusal has a test that fails when its guard is removed.
- [x] Every branch the tests write passes the Rust `atelier check`. `ts/README.md` records the operations.

## Scope

Record operations only: `set`, `drop` of items and missions, and `close` of an open item. The lead split atelier-gz5j on 2026-12-12: plan amendments and deferred findings (including `drop` of a finding) are atelier-xzg8, and the lead's override and the round cap are atelier-6tem. Pushes, pull requests and merges belong to atelier-2463. Simplify a mechanic where the old shape served no user outcome, and say so in the Report.

## Report

Leads, planners and implementers can now change fields, end work and close an open item with `atelier-next set`, `drop` and `close`, without the Rust tool's record commands. The lead split atelier-gz5j into three items on 2026-12-12. Plan amendments and deferred findings, including `drop <item>/<finding>`, are atelier-xzg8. The lead's override and the round cap are atelier-6tem. This item is the first slice.

### What landed

- `ts/packages/core/src/planning.ts` adds `set` (item and mission fields) and `drop` (open item, started item on its own branch or carried on another, an item dropped on its branch carried to the base, agreed mission, proposed plan). A started item's or plan's drop returns `leftBehind`: each other item its branch adds or changes, local or fetched, with the command that carries it over.
- In `lifecycle.ts`, `merging` is the one rule for where a record change may go: a backlog branch, a started item's branch, or a mission's branch that is not dropped. It refuses the base, an unnamed branch, a landed branch, a finished item's branch, a dropped plan's branch, and a local branch the forge's copy is ahead of. `file` (`new`) and item `close` now use it. Item `close` works on any such branch and is refused for an item with a branch.
- A fix to atelier-8ich's `submit`: it read only the holder's branch copy, so after a carried drop landed it still accepted the item. It now refuses an item the counted record says is dropped or done.
- `atelier-next set` and `drop`, and `ts/README.md` (the command table and the rules).

### Evidence

Run in `ts/` with `ATELIER_BASELINE` set to a Rust 0.11.0 build: `bun run typecheck` passes, `bun test` gives 78 pass and 0 fail, and `bun run build` succeeds. `atelier-next check --repo ..` says every record reads.

1. `set`: the "set" tests in `packages/core/test/planning.test.ts`. They cover every field and clearing with an empty value. On a started item, the holder edits the working copy on its own branch and the lead the base copy on a backlog branch. An item only on its branch is refused elsewhere. A proposed mission's membership changes only on the plan's branch. A mission takes title and labels, by its lead or a planner, on a backlog branch once agreed and on its own branch while proposed.
2. `drop`: the "drop" tests. They cover an open item, with the reason put first in an existing Report, and a started item dropped on its own branch, whose left-behind report names a new item and a changed one. The drop is then carried by another thread with the branch's reason. A started item can be carried from a backlog branch, after which `submit`, `start` and `mergeGate` refuse it. An item only on its branch is carried with just its Goal, checklist and Scope. A merged item is refused. An agreed mission is dropped on a backlog branch, after which its items cannot start. A proposed plan is dropped on its own branch, naming the item it filed outside the plan.
3. `close`: works on another item's branch, and refuses a second close and an item with a branch.
4. Refusals and negative controls. Each refusal is asserted by its reason. I checked 25 guards by removing each in turn (a script that comments out the guard and runs `planning.test.ts`). Every removal failed at least one test. Three guards first passed without a test, so I added cases for them: the base-branch message, `set` on an item dropped on its branch, and a second carried drop onto the same branch. Stale tips: a write after another thread moved the item's branch is refused `moved` for `drop` and `set`, and the other commit stays. A local carrier or own branch behind the forge's copy is refused `behind`. Wrong actors: another thread on a started item, the lead on a standalone started item, and a non-lead on a mission.
5. The Rust `atelier check` (0.11.0) reads every branch each `planning.test.ts` test writes. The CLI test covers flag parsing, clearing, a missing `--reason`, and exit codes 0 and 1.

### Simplifications and departures

- Who may act is narrower than in Rust, where any thread could set or drop any item. Here a started item is changed or dropped only by its holder, its mission's lead or planners, or the human. A mission is changed or dropped only by its lead, a planner or the human. Another thread takes the item over first. The Done-when asks for wrong actors to be refused, and Rust had no actor rule to port, so this is my reading. The lead can widen it.
- An item already dropped on its branch is carried to the base by anyone, with the reason written on the branch, as Rust does.
- `set` and `drop` default to the checkout's Atelier branch, else to `backlog/set-<id>` or `backlog/drop-<id>`, so a thread on the base needs no `--branch`.
- The left-behind report reads committed changes on the branch, local and fetched. Unlike Rust, it does not read a checkout's uncommitted files, since these operations commit their own changes.

### Limitations

- An item's `close` keeps the default `backlog/close-<id>`, as before.
- The race test injects the move on the item's own branch, whose tip the session reads. A carrier branch's tip is read when the operation runs, and the copy there is judged at that tip. The compare-and-swap still refuses a move between that read and the write, but no test reaches that window.

### Questions

- Is the actor rule for started items and missions the one the lead wants? See the first departure above.

### Round 1

Each finding was fixed at its cause, and the "round 1 review of atelier-gz5j" tests in `planning.test.ts` fail on the reviewed commit and pass now. `bun test` gives 81 pass, 0 fail with the Rust 0.11.0 baseline.

- 1-m4k1.1: `merging` now also reads the item's counted status, so an item whose drop reached the base refuses writes on its branch, including through `new` and `close`.
- 1-m4k1.2: `leftBehind` reads the forge's copy first when it is strictly ahead, as Rust does.
- 1-m4k1.3: one rule, `unagreed`, treats a legacy `draft` mission on the base as unagreed. It now decides where `set` and `drop` go, and the membership check. The same gap affected the go-ahead, plan review and plan responses, so they use it too.

### Round 2

- 2-jltw.3: `unagreed` read the counted copy, which is the branch's. A legacy mission can be `draft` on the base and `open` on its branch, the shape Rust's `submit` writes. It now reads agreement from the base record, keeping a final base copy first. `authorizePlan` uses it, so such a plan no longer reads as authorized under the earlier rule. `claim` refuses an item whose mission is unagreed, as Rust's `start` does. The legacy-draft regression now runs with both `draft` and `open` on the branch. It covers set, drop, membership, plan review, the go-ahead, authorization and claim. The `open` variant fails on the round 2 commit. `bun test` gives 82 pass, 0 fail.

### Responses

- 1-m4k1.1: fixed in e3b939d975b7c4f6f740594cd4f4aba968c335d3
- 1-m4k1.2: fixed in e3b939d975b7c4f6f740594cd4f4aba968c335d3
- 1-m4k1.3: fixed in e3b939d975b7c4f6f740594cd4f4aba968c335d3
- 2-jltw.3: fixed in c16323982ef02aca935ac3e277654d83aac4c530
