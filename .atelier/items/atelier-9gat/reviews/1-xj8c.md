---
schema: atelier.review
schema_version: 3
round: 1
commit: 41764d33a0d6f3e2c7542d9007dad066b146bd2a
reviewers:
- thread:delegated-task:command%3Amcp%3A5e85c509-311d-4229-b158-a896bb454cf0%3Adelegate-task%3A8ab98026-7ce7-4707-b642-4b4f52d8b16f
model: gpt-6.1-sol
verdict: changes
created_at: 2026-12-12T09:19:56.024885940Z
---

## Summary

The reading routes, configuration, app serving, T3 unavailability and write refusals are present. The client suites pass, but unreadable records can disappear without an error, and an item-only change to an unagreed plan loses its standing. These need fixing before the service meets its reading contract.

I reviewed `master...41764d33a0d6f3e2c7542d9007dad066b146bd2a`, compared the new routes and response builders with the Rust service, generated API types and client usage, and checked the documentation and CI selector changes. Local checks passed: TypeScript typechecking; `bun test` (262 pass, one baseline test skipped); the Desk executable build; `scripts/ci-jobs.test.sh`; Desk app typechecking, build, 71 unit tests and 140 Playwright tests; and all seven extension tests with `ATELIER_DESK` pointing to the new executable. Additional disposable Git fixtures reproduced the findings below and confirmed a normal local-origin fetch succeeds.

I did not build or test Rust, run the negative-control script that temporarily rewrites source files, or independently verify the reported hosted CI logs. T3's PR tool could not resolve the repository, and GitHub required sign-in for logs. The extension's local run verifies its behavior against the new service, rather than the report's particular CI run. I treated the documented omissions assigned to the later slices as intentional.

## Finding 1: Surface errors found while core reads record bodies
Recommendation: fix now

`ts/packages/desk/src/read.ts:977` checks only `r.s.view.problems`. Core adds errors from parsing findings, responses and decisions to `r.s.work.problems` and excludes the affected record from `work.items` or `work.missions` (`ts/packages/core/src/orientation.ts:228`). Those errors therefore never reach the Desk's error check.

In a real Git fixture, an item with valid front matter and a review containing `## Finding 1: Broken` followed by `Recommendation: typo` makes `/api/repos` report `error: null` and zero work in progress. Its item page answers 404, falsely saying the item does not exist. Use core's complete problem collection and add coverage for body parsing failures, preserving successful reads of unrelated pages. The current review fixture at `ts/packages/desk/test/desk.test.ts:54` uses `### F1` under `## Findings`, which core does not parse as a finding, and asserts no finding fields. Give that fixture an actual finding and assert its returned values too.

## Finding 2: Refuse incomplete lists on repository routes
Recommendation: fix now

The repository list routes bypass the problem guard in `Desk.every`. `missions` (`ts/packages/desk/src/server.ts:346`), `launch` (`:449`) and `roadmap` (`:533`) call the builders directly, although core deliberately omits unreadable records from those builders' input.

With malformed item front matter, `/api/repos` correctly reports the record error, while `/api/repos/<repo>/missions`, `/api/launch?repo=<repo>` and `/api/roadmap?repo=<repo>` all answer 200 with incomplete lists and no warning. The project page can consequently show fewer items or nothing waiting instead of the read failure. This contradicts the report's claim that an unreadable record errors the lists. Check repository problems before building these lists and return the existing error response, with regression coverage for each route. Keep the intended ability to read an unrelated individual record.

## Finding 3: Count item changes when detecting an unagreed plan
Recommendation: fix now

`ts/packages/desk/src/read.ts:487` uses core's `planDiff`, which compares only the mission's sections and plan files. The empty-diff check at `:489` consequently skips a branch whose only change is to an item of an unagreed mission. The Rust service includes item-directory changes when the mission at the fork is unagreed (`crates/atelier-core/src/plan.rs:493`).

I committed a legacy `draft` mission on the base, then added an item of that mission on its own branch without editing `mission.md`. `/api/proposed` returns the mission with `standing: null`, and its mission page has no plan change standing. The branch still changes the proposed plan and needs the proposal's review and answer checks. Include item changes for unagreed missions when deciding whether the plan changed, including membership at either end of the diff, and cover this fixture in both reading routes.
