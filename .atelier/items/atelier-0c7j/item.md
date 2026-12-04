---
schema: atelier.item
schema_version: 3
id: atelier-0c7j
title: Update Desk and T3 extension for advisory plan reviews and answered plan findings
status: approved
mission: atelier-wrwr
labels: []
priority: high
blocked_by:
- atelier-s3s8
- atelier-wurt
implementers:
- thread:delegated-task:command%3Amcp%3A5d096ad4-7f38-4d7e-ab43-e35a8e69fffc%3Adelegate-task%3Aa31f853c-398b-499f-9457-bbd8c0c6b53e
ready: null
trivial: null
caused_by: null
created_at: 2026-12-04T04:04:36.065039626Z
---

## Goal

Keep `atelier-desk`, the Desk web app (`desk/`), the T3 Code extension (`t3-extension/`), and Desk documentation aligned with `atelier-s3s8` and `atelier-wurt` so proposed missions accurately show round-1 review completion, answered/declined finding counts, and merge readiness, answered plan findings close cleanly rather than staying open forever on agreed missions, and Desk amendment detection matches core's policy.

## Done when

- [x] `atelier-desk` exposes shared plan-review eligibility, answered/declined round-1 finding counts, and declined plan findings in Proposed, Mission, and Disputed API responses, aligns amendment detection with core's shared policy, and renders answered plan findings as closed/discharged rather than permanently open on agreed missions.
- [x] Generated TypeScript API types (`desk/src/api/`), Desk UI views (`desk/`), T3 extension views (`t3-extension/`), `docs/architecture/desk.md`, and `docs/product/desk.md` are updated to match.
- [x] `cargo test -p atelier-desk`, `desk/` (`pnpm typecheck`, `pnpm test`, `pnpm build`, `pnpm e2e`), and `t3-extension` (`pnpm typecheck`, `pnpm build`, `node t3-extension/run-tests.mjs`) pass.

## Scope

`crates/atelier-desk/`, `desk/`, `t3-extension/`, `docs/architecture/desk.md`, and `docs/product/desk.md`.

## Report

The Desk now says whether each change to a plan can merge, in `merge`'s terms, and no longer shows an answered plan finding as open for good. The Proposed page lists every proposal and every amendment, including one on a backlog branch, with "ready to merge" or what it waits for: how many more reviews and how many answers. The mission page says the same above its plan reviews, with the reviews that do not count and why, the unanswered findings, and the declined ones with the planner's reason. A finding the planner answered shows as "Fixed in `<commit>`, by the planner's answer" or "Declined by the planner: `<reason>`". Disputed lists each declined plan finding beside the rebuttals and split rounds. In T3 Code, This thread and the mission page each add one sentence for every unmerged change to a plan.

The API changes only add fields: `standing` on a proposed plan, `plan_changes` on a mission page, `answer` on a finding and `declined` on Disputed. An extension from before this change reads the new Desk as before, and the new extension shows no plan sentences against an older Desk.

The rule is core's. `plan_changes` in `crates/atelier-desk/src/read.rs` finds each branch that changes a plan and asks `PlanChange::read(..).standing(..)` for the round, which verdicts count, the answers and readiness. One step is restated: which branches change a plan and whether as an amendment. `merge`'s function for it, `plans_changed`, is private to `atelier-cli`, outside this item's Scope, so since round 3 the Desk follows it step for step, branch by branch. atelier-lmwb, filed on this branch, moves that function into core so both call it.

Amendment detection changed with it. Before, an agreed mission's own unmerged branch counted as an amendment whatever it held. Now a branch amends only when it changes the plan, as `merge` reads it, and any branch can. An own branch that changes the record and none of the plan, such as the lead, is listed as a changed record.

Round 2 fixed the six findings of review 1-j3yp. They shared one cause: the pages read a plan change in different ways. `plan_changes` is now the one place that finds the branches changing a plan, and Proposed, Mission and Disputed all read from it.

- A planner's answer stays on the finding it addresses whatever a later round says. The later, advising finding is its own row, open until answered.
- Disputed lists a decline or a split round from an unmerged amendment's branch, and lists it once after the merge.
- A plan change on an item's own branch shows "cannot merge from this branch" with the reason (`refused` on the standing), and is never ready. The extension says the same in its sentence.
- A branch that changes only an item of a plan not yet agreed, such as an old draft's, gets a standing. The same edit to an agreed mission's item stays a record change.
- A proposed row shows the mission as the branch making the change holds it, so two amendments keep their own titles and branches.
- The proposed banner, the desktop notification and `docs/product/desk.md` no longer ask for two approvals. The banner says what the merge waits for, or that the plan can merge now.

Round 3 fixed the four findings review 2-qyuq left open.

- `plan_changes` goes through each unmerged branch as `plans_changed` does: the missions of each item the branch touches, as its fork and its tip hold the item, with agreement read at the fork. An item moved into a draft changes that draft's plan, and so does an item edited on a branch that forked before the base agreed the plan. Proposed and Mission call the one function and list the same changes. In a scratch repository `atelier status` named the same missions on `backlog/move`, `backlog/item` and `backlog/later` as the new test asserts.
- A plan finding the planner owes an answer is open until it is answered by name, and says "Open, no answer from the planner". An answer to a later round's finding stays on that finding. Plan findings have their own fate rule in `desk/src/lib/findings.ts`; an item's findings read as before.
- A proposed plan's banner follows the standing of the branch its page is read from. A plan proposed on an item's branch is told `merge` refuses it there, and not that reviews would merge it. A branch named for an ID that is no item or mission is refused too, as `merge` does.
- Disputed keeps each decline with the record that supplies it, so a decline on an amendment's branch is that branch's planner's. A branch adds only what it holds beyond its fork from the base, so a stale branch brings back nothing the base has since changed.

One cost: the mission page now reads every item's branches a second time (`Repo::everything`), because a branch can change a plan through an item the mission does not hold on the base.

Verified on this branch's head:

- `cargo fmt -- --check`: clean.
- `cargo clippy --all-targets --locked -- -D warnings`: clean.
- `cargo nextest run --locked -p atelier-desk`: 81 passed, 0 skipped. Eight are new, in `crates/atelier-desk/tests/plans.rs`. Round 3 added three and extended one: an item moved into a draft and an item edited before the base agreed the plan, a finding open until answered by name, a decline credited to its branch's planner with a stale branch declining nothing anew, and a proposal and a no-record branch refused beside the item-branch amendment.
- `desk/`: `pnpm install --frozen-lockfile`, `pnpm typecheck` clean, `pnpm test` 71 passed in 11 files, `pnpm build` built, `pnpm e2e` 140 passed.
- `t3-extension/`: `pnpm install --frozen-lockfile`, `pnpm typecheck` clean, `pnpm build` built, and `ATELIER_DESK=$PWD/target/debug/atelier-desk BROWSER=/usr/bin/google-chrome node t3-extension/run-tests.mjs` after `cargo build --locked -p atelier-desk -p atelier-cli`: all 7 test files passed. The run names the binary with `ATELIER_DESK`, because `run-tests.mjs` reads `DESK` as the URL of a running Desk, not a path.
- `target/debug/atelier check`: exit 0, every record valid (306 items, 20 missions), with the three existing empty Why sections reported as before.

Nothing was installed: the extension in T3 Code and the Desk on this host are as they were. The host's installed Desk predates `verdict: conditional` and cannot read reviews that hold it, which I saw when a screenshot run reached it by mistake; it needs the reinstall that follows this mission, with the extension released together.

### Responses

- 1-j3yp.1: fixed in d32565c47ba84244c94f4347d4138f98ce39764b
- 1-j3yp.2: fixed in d32565c47ba84244c94f4347d4138f98ce39764b
- 1-j3yp.3: fixed in d32565c47ba84244c94f4347d4138f98ce39764b
- 1-j3yp.4: fixed in d32565c47ba84244c94f4347d4138f98ce39764b
- 1-j3yp.5: fixed in d32565c47ba84244c94f4347d4138f98ce39764b
- 1-j3yp.6: fixed in d32565c47ba84244c94f4347d4138f98ce39764b
- 2-qyuq.4: fixed in 5f96070b075eb0dc0d6b92e08ae4edf105d88f0c
- 2-qyuq.5: fixed in 5f96070b075eb0dc0d6b92e08ae4edf105d88f0c
- 2-qyuq.7: fixed in 5f96070b075eb0dc0d6b92e08ae4edf105d88f0c
- 2-qyuq.8: fixed in 5f96070b075eb0dc0d6b92e08ae4edf105d88f0c
- 3-ovk0.5: fixed in b1d5059ae
