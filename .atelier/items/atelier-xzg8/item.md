---
schema: atelier.item
schema_version: 3
id: atelier-xzg8
title: Amend an agreed plan and settle deferred findings with the new CLI
status: in_review
mission: atelier-lbf7
labels: []
priority: medium
blocked_by:
- atelier-gz5j
implementers:
- thread:delegated-task:command%3Amcp%3A66eaf391-6cfe-4fa5-9c0f-fae109757699%3Adelegate-task%3Afbdbd880-ce43-4ccc-8583-5d6aa8f3ca96
ready: null
trivial: null
caused_by: null
created_at: 2026-12-12T05:33:11.635307809Z
---

## Goal

Let a planner or lead change an agreed plan under review, and let anyone settle a deferred finding, with the new CLI.

## Done when

- [x] An amendment to an agreed plan on a backlog branch needs one independent verdict and answers to its fix-now findings before `mergeGate` passes, and `respond` works on an agreed mission. The amender's own verdict is refused.
- [x] An edit to Why, Outcome, Success criteria, Scope or Authority leaves the human's go-ahead open again. An edit elsewhere does not.
- [x] A deferred finding of a done item can be taken into a new item or dropped, once, on the branches the current tool allows.
- [x] Disposable-repository tests cover each operation with negative controls that fail when the guard is removed, and every branch they write passes the Rust `atelier check`. Record the operations in `ts/README.md`.

## Scope

Record operations only. Split out of atelier-gz5j. Pushes and merges belong to atelier-2463.

## Report

A lead or planner can now amend an agreed plan on a backlog branch, and anyone can take a done item's deferred finding into a new item or drop it, with `atelier-next` alone. The delivery item gets one gate for any branch's plan changes, `planGate`, and one plan-standing value that `authorizePlan`, the orientation and the gate all read. As the lead asked at the 2026-12-12 checkpoint, the orientation also shows each done item's unsettled deferred findings.

### What landed

- `ts/packages/core/src/amendment.ts`: `planDiff`, `amendment` (one amendment's standing on its branch), `amendmentOn`, and `openAmendmentReview`, `amendmentVerdict`, `respondAmendment`, `recordAmendmentGoAhead`, which `review`, `verdict`, `respond` and `authorize` call for an agreed mission. `planGate(session, branch)` checks every agreed plan a branch changes. A backlog branch needs the amendment's verdict, its answers and, where a covered section changed, the go-ahead. An item's or a mission's branch that changes an agreed plan is refused, as Rust's merge refuses it.
- `standing.ts`: `PlanStanding`, computed by `planStanding` from records alone, with the Git checks passed in. It holds the independent verdicts it has and needs, each review with why it does not count, pending reviews, fix-now findings with their answers, the go-ahead state (`covered`, `missing`, `stale`, `unchecked`, `not needed`, `earlier rule`) with the sections it must cover, and each outstanding requirement as a `Condition`, the go-ahead's being the human's decision. `authorizePlan` returns it as `standing`. `Work.planned` builds the same value: `openSession` reads each proposed plan's go-ahead against Git (`checkGoAhead`) and hands it to `Work`.
- `deferred.ts`: `takeFinding` (`new --from <item>/<finding>`) and `dropFinding` (`drop <item>/<finding>`), which `drop` now calls for a finding's name.
- `orientation.ts`: `Entry.deferred` and `Orientation.deferred` list unsettled deferred findings (`ItemFacts.unsettled()`). `Planned.standing` was added, and `ORIENTATION_VERSION` is 4 (atelier-6tem took 3). `status` prints the first five deferred findings and `show` prints an item's.
- CLI: `--branch` on `review`, `verdict`, `respond` and `authorize`, `new --from`, and `gate <branch>`. `gate <item>` now adds the item branch's plan changes.
- `ts/README.md`: the commands, the rules, `planGate` and `PlanStanding`, and orientation version 4.

### Evidence

Run in `ts/` with `ATELIER_BASELINE` set to the Rust 0.11.0 build at `target/debug/atelier` (Dec 10). `bun run typecheck` passes and `bun test` gives 190 pass, 0 fail, after merging master (atelier-6tem, atelier-lg09 and atelier-svrd). `bun run build` succeeds, and both `atelier-next check` and Rust `atelier check` pass on this branch.

1. Amendments (`packages/core/test/amendment.test.ts`). The first test amends the Scope of a mission that was agreed under the earlier rule. `planGate` first reports `too few plan reviews` and `no go-ahead`, while `authorizePlan` still reads the agreed plan as `merged under the earlier rule`. A blind reviewer opens round 2 on the branch and sends it back with a fix-now finding. The planner answers it with a commit of the branch, the lead relays the human's go-ahead, and the gate passes. Editing the Why afterwards makes the gate report `stale go-ahead`, and putting the Why back and writing a Result line passes again. The second test covers reviews that do not count: one by the lead, one of the base commit, one of a commit outside the branch's history, and a second verdict by the same reviewer. The reviewer's own review takes the fixed suffix `aaaa`, so the duplicate `2-zdup` always sorts after it; this fixes deferred finding 2-4xmx.4, whose random suffix could sort last and fail the test. The third covers a branch that edits only notes, `architecture.md`, the Result and the labels, which is no amendment, and a branch that adds a plan file, which needs a review but no go-ahead. It also covers finding the branch automatically when exactly one backlog branch changes the mission, and a `declined` answer. The fourth covers an item branch that changes the plan and a finished mission.
2. The amender's own verdict. A planner, the lead and the human are each refused `review` (`planner reviews`). A review held by the lead is refused at `verdict` (`self review`). A hand-approved review by the lead does not count in the gate.
3. Plan standing. "a fully reviewed proposal with no go-ahead, then a stale one" checks that `authorizePlan(...).standing` equals the orientation's `planning[].standing` when the go-ahead is missing and again when it is stale. It also checks that a `Work` read without Git shows the go-ahead `unchecked` and does not report the plan ready.
4. Deferred findings (`deferred.test.ts`). Taking a finding writes the new item and the `Taken:` line in one commit. The new item's Goal quotes the finding, a fenced `Recommendation:` line included, and the rest of the review is unchanged. A second settlement is refused on the same branch, on another unmerged branch, after the first lands, and where only the remote-tracking copy of a diverged branch holds it, with the local copy unmerged or merged. Those two tests delete the claim ref first, as for a settlement Rust made or one fetched from another clone, so only the remote-copy checks can refuse. Two threads whose sessions read the finding before either writes settle it once: the commit moves a claim ref, `refs/atelier/settlements/<item>/<finding>`, in the same atomic `update-ref --stdin` as its branch. A test makes another thread win in the window before that update and checks that the loser is refused `claimed` and that neither its branch nor its claim moves. A claim whose branch was deleted unmerged is replaced; one that some branch still holds refuses. Dropping a finding writes `Dropped by <thread>: <reason>`. The refusals each have a test: a bad name, an unknown item or finding, an item that is not done, a fix-now or no-action finding, the base branch, an unknown mission or blocker, a multi-line title or reason, and a branch that left the base before the review landed. The orientation's `deferred` list empties as settlements land. On this repository, `status --json` lists the same 37 findings as Rust's `atelier list --deferred`.
5. Negative controls. I wrote a script that disables each guard in turn and runs the amendment, deferred, planning and lifecycle tests. It covered 56 guards. The first run left 7 alive. I added tests for 4 (a review of a missing commit, a conditional verdict, findings of reviews that do not count, and a settlement on the base seen from a stale branch), removed 2 guards that other checks already covered, and narrowed the base-branch check in `takeFinding` to a detached checkout, which now has a test. On the rerun every remaining guard fails a test. The sweep ran before the merge with master; the merge touched no guard. For round 2 I disabled each new guard by hand (the claim in the update, the `claimed` refusal, the live claim check, stale-claim replacement, the claim on take and on drop, both copies of a diverged branch, the unmerged copy of a branch whose other copy merged, and the reader's conditional plan review): each fails a test.
6. The Rust `atelier check` reads every local branch of every fixture in `amendment.test.ts` and `deferred.test.ts` when each test ends (`checkAndDispose` in `test/harness.ts`), and every branch a test deletes or resets, before it does so. Setting `ATELIER_BASELINE=/bin/false` fails all 9 of those tests, so none skips the check. It reads each branch's final state, not every intermediate commit. Turning the check on found a hand-committed `conditional` plan review that Rust rejects and the TypeScript reader accepted. The reader now rejects it as Rust's `validate.rs` does, `planStanding` no longer needs its own guard for it, and `reader.test.ts` covers it.

### Simplifications and departures

- Who may not review an amendment: its lead, a planner (as the base or the branch names them) and the human. Rust refuses only planners. The actor rule lets the lead, a planner or the human change a mission, and nothing records which of them wrote an amendment. Excluding all of them is what makes the amender's own verdict refused without new metadata. The cost is that a lead who is not a planner cannot review a planner's amendment.
- `planGate` is a new Effect function beside `mergeGate`, not a change to `mergeGate`. `mergeGate` is synchronous and item-shaped, a backlog branch has no item, and atelier-6tem is editing `mergeGate`. The Done-when names `mergeGate`. The delivery item should call `planGate` for every branch, as the README now says, and `gate <item>` already reports both.
- An amendment is evaluated against its branch: the plan sections and plan files changed since the branch left the base, and the branch's own reviews. As in Rust, an edit after the counted review needs no new review, but a covered section changed after the go-ahead makes it stale.
- A proposal's standing keeps the TypeScript rule that its fix-now findings of every round need answers. Rust asks only round 1's. An amendment uses Rust's rule: the findings of its counted reviews. A conditional plan verdict no longer counts toward a proposal's two, as in Rust; `verdict` never wrote one.
- `Planned.firstRoundVerdicts` now counts independent verdicts only, from the standing.

### Limitations

- The orientation does not list open amendments or an amendment review a thread holds. A reviewer is told the mission and branch in its brief, and `verdict` without an ID does not find an amendment review.
- `planGate` skips a proposed plan changed on another branch (Rust's "changes the proposed plan"), since `authorizePlan` judges a proposal on its own branch.
- Amendment reviews are judged by `verdictConditions` with no decisions or responses, as proposals are.
- Settlement claim refs are local. Threads on this machine share them through the repository's worktrees, but separate clones do not until something pushes `refs/atelier/settlements/*`, which belongs to the delivery item atelier-2463. Rust's `settle` neither makes nor reads them. Where two clones each settle a finding, both settlement lines insert after the same Recommendation line, so the second branch's merge conflicts, and a review that keeps both lines does not read in either checker.

### Questions

- Should the lead be allowed to review an amendment it did not write? That would need a record of the amender, for example adding the amender to `planners` on the branch.
- The change is larger than one slice (about 1,400 lines, half of them tests) because of the checkpoint's three additions. Item 3, deferred findings in the orientation, is about 30 lines; I kept it here rather than move it to atelier-vl73.

### Responses

- 1-x4fu.1: fixed in e353a05d27f49018402888bf29de1e6fbcfea8ed
- 1-x4fu.2: fixed in e353a05d27f49018402888bf29de1e6fbcfea8ed
- 1-x4fu.3: fixed in e353a05d27f49018402888bf29de1e6fbcfea8ed
- 2-4xmx.2: fixed in ab81275bd8a3d514fecf29fff8973da44847dcc7
- 2-4xmx.3: fixed in ab81275bd8a3d514fecf29fff8973da44847dcc7
