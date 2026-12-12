---
schema: atelier.item
schema_version: 3
id: atelier-vl73
title: Make the shared model say what can happen next, how work ended and who owns a branch, so clients stop re-deriving it
status: changes_requested
mission: atelier-lbf7
labels: []
priority: medium
blocked_by:
- atelier-6tem
- atelier-xzg8
implementers:
- thread:delegated-task:command%3Amcp%3A3ecfc50f-7c6f-4e96-b45e-11041144400e%3Adelegate-task%3A3bda3fe8-74a7-4d7e-9755-6b107ad6e6f3
ready: null
trivial: null
caused_by: null
created_at: 2026-12-12T06:10:53.481118355Z
---

## Goal

One place in the shared model answers what a caller can do next, how an item ended and which record a branch belongs to, so the CLI, Desk, the T3 extension and Pi show the same answer.

## Done when

- [x] `next` and `unmet` agree with what the operations refuse. An item proposed on another branch, an item of an unagreed mission (atelier-uct9, including `start --new`) and a building item with no checklist no longer get a recommendation with nothing unmet. The record-dependent conditions are shared between `unmet` and the operation; checkout, draft and concurrency checks stay in the operation.
- [x] An item labelled `needs-human` is not recommended for implementation while the human decision is open, and claiming it is still allowed as today. Tests cover atelier-w3cd's and atelier-yy4j's shape.
- [x] A done item says how it ended where the records and history establish it (its own merge, an explicit close, carried on another branch) and says unknown otherwise. A drop that exists only on a branch appears in one of the two drop lists, not both.
- [x] The model exports the predicates clients copy today (started, finished, blocker satisfied, current round and pending reviewer, begun, waiting on a person) and one checkout-to-record lookup that honours a branch prefix. Only `done` satisfies a blocker.
- [x] The comparison script checks next actions with these negative cases, and the differences from the Rust tool are listed in the Report as intended.

## Scope

`@atelier/core` and the CLI renderer. Desk, the T3 extension and Pi adopt these facts in atelier-9gat. No new status, no acceptance state, and no change to how historical records read. From the architectural checkpoint of 2026-12-12.

## Report

The shared model no longer recommends work that its own operations refuse. It also says how a done item ended, and it exports the stage predicates the clients copy today. On this repository, master's model recommended `start` with nothing unmet for eight needs-human items (atelier-w3cd and atelier-yy4j among them) and for atelier-qf7u, which is proposed on `origin/atelier-0019`. Measured with the new comparison check, that is 18 differences. This branch has none.

### What landed

- `actions.ts`: `unmet("start")` now holds every record condition `claim` checks. Those are a proposal on another branch (`refused`/`proposed`), a blocker that is not done, the mission (`missionUnmet`: not found, unagreed, done or dropped), and an existing branch. `unmet("submit")` now holds `no checklist`. `next` is null for `start` and `take over` while an unfinished item is labelled needs-human. The exported predicates are `isStarted`, `isFinished`, `blockerSatisfied` (only `done`), `waitsOnHuman`, `missionBegun` and `pendingReview`. `NEEDS_HUMAN` moved here. The `mission not open` condition gains `agreed`.
- `lifecycle.ts`: `claim` reads `unmet("start")` and refuses everything except a blocker outright, so the lead's override passes only a blocker. `claimNew` reads `missionUnmet` with agreement taken from the base, which closes atelier-uct9 (closed on this branch). `submit` reads `unmet("submit")` alone.
- `repository.ts`: `unagreed` moved here from `lifecycle.ts` so that `Work` can read it.
- `endings.ts`, new: `endings(git, config, baseTip, items)` reads the base's first-parent history once (one `git log` and one `cat-file --batch`). It finds the change that made each done item read as done and labels it `merged` (a merge of the item's own branch, named by the `Atelier-Merge` trailer, else by kw1a's `mergedBranch(subject)`), `closed` (not started, then stored `done` without its own merge), `carried` (a merge of another named branch that brought a started copy) or `unknown`. `openSession` passes the result to `Work`.
- `orientation.ts`: `Entry.waitsOnHuman`, `Entry.ended`, `MissionSummary.begun`, `Work.missionFact`, `Work.ofBranch` (an item, mission or backlog branch, by the configured prefix) and `Work.reviewsHeld`. `droppedWhileStarted` now requires the drop on the base, so a drop that exists only on a branch is listed only in `droppedOnBranch`. The needs-human decision is listed while the item is unfinished, not only while it is open. `ORIENTATION_VERSION` is 5.
- CLI: `list` uses `isFinished`, `heldReview` uses `reviewsHeld`, and `submit`, `respond` and `validate` find the checkout's record with `ofBranch`. The renderer shows how a done item ended.
- `scripts/parity.ts`: checks next actions. `contradictions()` reads the record itself, not `unmet`, and flags any action the model recommends with nothing unmet in one of the negative cases, both for a thread that holds nothing and for each started item's holder. For open items, "start with nothing unmet" is compared with Rust's "can start now". Intended differences are reported separately under `intended`.
- `ts/README.md`: what `next` means, the version 5 changes, and a table of which exported value replaces each client copy named at the checkpoint, for atelier-9gat.

### Evidence

In `ts/`, after merging master at 46e27ccad (atelier-7wah, atelier-kw1a), with `ATELIER_BASELINE` set to a Rust 0.11.0 debug build: `bun run typecheck` passes, `bun test` reports 227 pass and 0 fail, and `bun run build` succeeds. `atelier-next check` and the Rust `atelier check` both accept this branch.

1. `next` agrees with the operations (`packages/core/test/next.test.ts`). Each case reads the entry and then runs the operation. A refusal must list the same conditions the recommendation shows unmet, and no ref may move. The cases are an item proposed on `backlog/ideas`; atelier-uct9's shape (a mission that is a draft on the base and open on its branch), for both `start` and `start --new`; `start --new` in a proposed, missing, done or dropped mission (refused, no ref moved) and in an agreed mission or none (succeeds); a building item with a Report and an empty checklist (`submit` refused with `no checklist`, which another thread sees in `needs`); and the lead's override, which passes a blocker but not an unagreed mission.
2. needs-human: for t-w3cd (open, no mission) and t-yy4j (legacy `ready`, agreed mission, blockers done), `next` is null, `readiness` is `needs human`, `waitsOnHuman` is true, and the decision belongs to the human. Neither appears in `startable`; both appear in `waitingOnHuman`. `claim` succeeds. Once started, another thread gets no take-over recommendation and the decision stays open.
3. Endings: an own merge with the trailer gives `merged`; a close on a backlog branch gives `closed`; a started copy brought by `t-own2` gives `carried`; a record approved by a direct commit gives `unknown`, as does a merge whose subject names no branch; a later edit keeps `merged`; a `Work` without history gives `unknown`; a branch prefix `x/` is honoured. On this repository, 139 done items read `merged` and 6 read `closed`. I spot-checked atelier-5q9j: it was closed on `backlog/kdnh-refine-eegm-close-5q9j`. Drop lists: a branch-only drop appears only in `droppedOnBranch`, and a base drop of a started item only in `droppedWhileStarted`.
4. Predicates: `blockerSatisfied` is true only for `done`, so a dropped blocker leaves its item `blocked`. Also tested: `isStarted`, `isFinished`, `missionBegun`, `waitsOnHuman` (false once finished), `MissionSummary.begun`, the round and pending reviewer (null until a review opens), `reviewsHeld`, and `ofBranch` with prefix `x/` (item, mission, backlog; nothing for an unprefixed name, an unknown record, the base or null).
5. Comparison. `baseline.test.ts` adds t-nocheck and t-old's open plan branch to the Rust fixture. It now expects 0 differences and exactly one intended difference (t-drafty). The fake-baseline control now also catches a needs-human item that a baseline calls startable. A new control feeds `contradictions` a model that recommends every action with nothing unmet, and it reports all four negative cases. Real histories on read-only mirrors with `bun scripts/compare.ts` all give 0 differences and 0 intended differences: atelier at 46e27ccad (347 items, 349 next actions checked), astromech at 0a5afbeed (286), buildbook at 1883ca7dd (158), cosplay-studio at e92456daf (38), demiurge at d2543f8da (90) and life-on-rails at 92a7c6560 (132). The same script run against master's model at 36a6e47d0 gives the 18 differences above.
6. Negative controls: a script removed each new guard in turn and ran `next`, `baseline` and `planning` tests. All 21 removals fail at least one test. The list: the proposal in `unmet("start")`, only `done` satisfying a blocker, an unagreed mission, a done mission, `claimNew`'s mission rule, `no checklist` in `unmet("submit")`, needs-human for start and for take-over, `claim`'s outright refusal, the base drop in `droppedWhileStarted`, an own merge needing its own branch, `closed`, `carried` needing a named branch, the newest transition only, `ofBranch`'s prefix, the decision on a started needs-human item, `waitsOnHuman` ending at finish, `missionBegun` counting done, the parity comparison with the baseline, and the parity contradiction check. That last one was the only survivor on the first run; the `contradictions` control above was added for it.

### Intended differences from the Rust tool

- An item of a mission that is a draft on the base and open on its unmerged branch: Rust's `list` and `status` say "can start now" while its `start` refuses it. The reader says `mission inactive` and `start` with the mission unmet. The comparison lists it under `intended`, and it occurs in the fixture only, not in the six repositories.
- `next` is null for an item labelled needs-human. Rust has no per-item next, and its listing already says "waits on a human", so the comparison shows no difference.
- Not compared with Rust, because Rust prints no per-item next: `submit` with an empty checklist (Rust's submit refuses it too), the needs-human decision on a started item, `ended`, and the drop lists.

### Simplifications and departures

- `next` for a needs-human item is null rather than `start` with a decision unmet. The decision is in `decisions` and `waitsOnHuman`, and `unmet` holds only what the operation refuses, so a recommendation never lists something `start` would let through.
- `start` of an item whose mission is done, and the lead's override of a dropped or unagreed mission, are now refused outright. Before this change, a dropped mission's condition went through the override, and a done mission did not block `start`. `start --new` already refused both. The rule is now one rule.
- "Carried on another branch" means a merge of another named branch that brought a started record. A record made started or done by a direct base commit, or by a merge that names no branch, reads `unknown`. Only the first-parent line is read.
- `start` claimed with a reason in `ATELIER_SKIP` on a proposed item: now refused outright, with no override, as before.

### Limitations

- `endings` reads history only through `openSession`. `atelier-next status --at REV` and a bare `new Work(openRepository(...))` show `unknown` for every done item.
- A merge subject in the form `Merge remote-tracking branch 'origin/<b>'` names no branch, because kw1a's parser does not read it. I kept one parser rather than two.
- kw1a's `patterns` attributes merges by subject only, not by the `Atelier-Merge` trailer that `endings` reads first. Both now read a subject's item ID through the branch prefix (`mergeBranchOf`).
- While I was resolving a merge conflict, `atelier-next close` committed onto this branch. Its commit was kept, but an operation can move a branch whose checkout is mid-merge. Only the files it writes are checked for uncommitted changes. That deserves an item of its own (see Questions).

### Questions

- Should an operation refuse to write on a branch whose checkout has a merge, rebase or cherry-pick in progress? I can file it as an item if the lead agrees.

### Round 1

Review 1-msxj asked for two fixes. Both are made at their cause, each with a regression that fails when the fix is reverted.

- 1-msxj.1: Atelier's item merge names the item's ID, not its branch, in its trailer and subject, so with a branch prefix an item's own merge read as `carried`. `mergeBranchOf(config, trailer, subject)` now keeps a name that is an Atelier branch and turns a bare item ID into the item's prefixed branch. The new test merges `x/t-a` with the message Rust writes (`Merge t-a: ...` and `Atelier-Merge: t-a`): `t-a` reads `merged` from `x/t-a`, and `t-c`, carried by the same merge, reads `carried` by `x/t-a`. The same gap was in kw1a's `patterns` (`mergesByRecord`). It now reads through `mergeBranchOf` too, with a prefixed regression, and `mergedBranch` moved into `endings.ts` so the model keeps one subject parser.
- 1-msxj.2: `storedStatus` read the status line with a regular expression. It now reads the front matter as YAML and takes only `status`, so an old record still says its status. The reviewer's scenario is a test: a merged item, then a comment added to its status line on the base, then the comment removed through `backlog/tidy`'s merge. Each step keeps the original merge's kind, branch and commit.

### Responses

- 1-msxj.1: fixed in 903547d17317e2cbf62263b997353dec414d9e01
- 1-msxj.2: fixed in 903547d17317e2cbf62263b997353dec414d9e01
