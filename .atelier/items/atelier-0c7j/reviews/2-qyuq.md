---
schema: atelier.review
schema_version: 3
round: 2
commit: 47d8b57be095b8aa708353023f63702e51f9f451
reviewers:
- thread:delegated-task:command%3Amcp%3A5d096ad4-7f38-4d7e-ab43-e35a8e69fffc%3Adelegate-task%3A3b1cebea-2de4-43f9-9475-ea8aae3173f1
model: gpt-6.2-astra
verdict: changes
created_at: 2026-12-04T07:19:33.842056937Z
---

## Summary

Request changes. Four of the six Round 1 findings are fixed. Two still affect the Mission page. I also reproduced an unanswered finding displayed as declined and a decline attributed to the wrong planner.

I reviewed the changes from the first verdict through `47d8b57be`, including the tests and both Desk documents. I compared the rebuilt CLI and the Desk HTTP responses on temporary Git branches and read the corresponding Mission pages in Chrome. The checks below ran in this checkout. The browser runs used fixture repositories.

`cargo fmt -- --check`, all-target Clippy with warnings denied, and all 78 Rust Desk tests passed. Both TypeScript checks and both production builds passed. The Desk passed 68 unit tests and 140 Playwright tests. All seven extension test files passed against the rebuilt Desk. The rebuilt CLI validated 306 items and 20 missions, with three existing empty Why notices.

## Finding 1: Critical: An advisory round can display an answered finding as open after merge
Recommendation: fix now
Was: 1-j3yp.1
Response: fixed in d32565c47ba84244c94f4347d4138f98ce39764b
Now: fixed

The original finding now displays its own fixed or declined answer even when a later reviewer keeps it. The Git fixture verifies the original decline and the separate open advisory finding after agreement. The inverse case has its own finding below.

## Finding 2: Critical: Disputed omits a declined finding from a pending backlog amendment
Recommendation: fix now
Was: 1-j3yp.2
Response: fixed in d32565c47ba84244c94f4347d4138f98ce39764b
Now: fixed

The backlog amendment test checks the finding title, reason and reviewer before merge. It finds one copy of each decline after merge, including the decline inherited from the base. Finding 8 covers a different case involving the planner of the amendment.

## Finding 3: Important: The proposed mission banner and notification still require two approvals
Recommendation: fix now
Was: 1-j3yp.3
Response: fixed in d32565c47ba84244c94f4347d4138f98ce39764b
Now: fixed

The banner, notification and product documentation no longer require two approvals. The desktop and phone tests show the ready banner for a split first round with all required answers.

## Finding 4: Important: An item branch can appear ready to merge a plan amendment
Recommendation: fix now
Was: 1-j3yp.4
Response: fixed in d32565c47ba84244c94f4347d4138f98ce39764b
Now: kept

The API, standing tag and extension now respect `refused`. The proposed mission banner still promises a merge once reviews and answers are complete. I put a new mission on item branch `atelier-fi01` and gave it two independent approvals. In Chrome the standing said “cannot merge from this branch” and “2 of 2 verdicts counted.” The banner on that same page still said “It merges once two reviewers have given a verdict.” At `desk/src/components/Actions.tsx:137`, a refused proposal takes the ordinary waiting path. Make the banner respect the proposal's branch restriction and cover a refused proposal. The existing browser case covers an amendment to an agreed mission, which uses a different banner.

## Finding 5: Important: An item-only change to a legacy draft has no review standing
Recommendation: fix now
Was: 1-j3yp.5
Response: fixed in d32565c47ba84244c94f4347d4138f98ce39764b
Now: kept

Editing a draft item's Done when now works. Two item-only changes still differ from the CLI. First, I moved an existing item from an agreed mission into a draft on `backlog/move`. Proposed showed 0 of 2 reviews for the draft. Its Mission API returned `plan_changes: []`. The call at `crates/atelier-desk/src/read.rs:349` passes only items whose selected record belongs to the mission, excluding this item because its base record still belongs to the other mission.

Second, I branched from a draft, changed only its item, and agreed the draft separately on the base. Proposed and Mission both omitted the branch. The prefilter at `crates/atelier-desk/src/read.rs:471` checks agreement at the base tip before it examines the fork. On both branches the rebuilt `atelier merge` named the changed item and required two reviews. Discover the candidates consistently across endpoints using item membership at the fork and tip, and decide agreement at the fork. Preserve the ordinary record change when the mission was already agreed at the fork.

## Finding 6: Important: A backlog amendment displays the base mission's title and branch
Recommendation: fix now
Was: 1-j3yp.6
Response: fixed in d32565c47ba84244c94f4347d4138f98ce39764b
Now: fixed

The two-amendment test checks each row's title, mission branch, standing branch and readiness against the branch that supplied the record. Proposed renders that title and branch.

## Finding 7: Critical: Answering only the advisory finding displays the required finding as declined
Recommendation: fix now

The first Done when line requires the Mission API to expose the shared plan-review eligibility and answered findings. With both round-1 verdicts counted, I used `atelier respond 2-cccc.1 --declined 'Advice only'` on an advisory finding that kept `1-bbbb.1`. The command succeeded. The rebuilt CLI then refused to merge until the planner answered `1-bbbb.1`. Mission listed that finding as unanswered in its standing, but both review rows in Chrome said “Declined by the planner: Advice only.”

At `crates/atelier-desk/src/read.rs:971` the item-review carry rule closes the original plan row, and `desk/src/lib/findings.ts:110` gives it the later finding's answer. The new assertion at `desk/src/lib/findings.test.ts:81` expects this incorrect result. Use the plan's own answer rule for a required finding's API state and label. Keep the advisory answer on its row and preserve the existing item-review carry behavior. Verify the original stays open until answered by name.

## Finding 8: Important: Disputed credits the previous planner for a new planner's decline
Recommendation: fix now

I started a backlog amendment of an agreed mission with an unanswered advisory finding. `atelier submit` recorded the new planner on the branch. That planner then ran `atelier respond --declined` on the inherited finding and committed the answer. Before merge, `/api/disputed` returned the new reason and the correct reviewer, but named the original planner as the person who declined it.

At `crates/atelier-desk/src/read.rs:1426`, the first mission copy containing the review is the base, because the advisory review predates the amendment. Line 1434 takes the planner from that copy. Keep the mission record supplying the decline with its response when building the row, and verify the pending decline credits the amendment's planner while inherited duplicates still appear once.
