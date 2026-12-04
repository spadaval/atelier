---
schema: atelier.item
schema_version: 3
id: atelier-0c7j
title: Update Desk and T3 extension for advisory plan reviews and answered plan findings
status: changes_requested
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

The rule is core's. `plan_changes` in `crates/atelier-desk/src/read.rs` finds each branch that changes a plan and asks `PlanChange::read(..).standing(..)` for the round, which verdicts count, the answers and readiness. One step is restated: which branches change a plan and whether as an amendment. `merge`'s function for it, `plans_changed`, is private to `atelier-cli`, outside this item's Scope, so the Desk composes the same core calls (`plan_diff` from the branch's fork). atelier-lmwb, filed on this branch, moves that function into core so both call it.

Amendment detection changed with it. Before, an agreed mission's own unmerged branch counted as an amendment whatever it held. Now a branch amends only when it changes the plan, as `merge` reads it, and any branch can. An own branch that changes the record and none of the plan, such as the lead, is listed as a changed record.

Round 2 fixed the six findings of review 1-j3yp. They shared one cause: the pages read a plan change in different ways. `plan_changes` is now the one place that finds the branches changing a plan, and Proposed, Mission and Disputed all read from it.

- A planner's answer stays on the finding it addresses whatever a later round says. The later, advising finding is its own row, open until answered.
- Disputed lists a decline or a split round from an unmerged amendment's branch, and lists it once after the merge.
- A plan change on an item's own branch shows "cannot merge from this branch" with the reason (`refused` on the standing), and is never ready. The extension says the same in its sentence.
- A branch that changes only an item of a plan not yet agreed, such as an old draft's, gets a standing. The same edit to an agreed mission's item stays a record change.
- A proposed row shows the mission as the branch making the change holds it, so two amendments keep their own titles and branches.
- The proposed banner, the desktop notification and `docs/product/desk.md` no longer ask for two approvals. The banner says what the merge waits for, or that the plan can merge now.

Verified on this branch's head:

- `cargo fmt -- --check`: clean.
- `cargo clippy --all-targets --locked -- -D warnings`: clean.
- `cargo nextest run --locked -p atelier-desk`: 78 passed, 0 skipped. Five are new, in `crates/atelier-desk/tests/plans.rs`: a proposal from no review to merged with a later round keeping a declined finding, an amendment on a backlog branch, two retitled amendments with a decline on one, a plan change on an item's branch, and an item-only change to a draft and to an agreed mission.
- `desk/`: `pnpm install --frozen-lockfile`, `pnpm typecheck` clean, `pnpm test` 68 passed in 11 files, `pnpm build` built, `pnpm e2e` 140 passed.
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
