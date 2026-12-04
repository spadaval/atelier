---
schema: atelier.review
schema_version: 3
round: 1
commit: f9139c0d8a8274057c855ffe04e2e9aa6c8dcf0b
reviewers:
- thread:delegated-task:command%3Amcp%3A5d096ad4-7f38-4d7e-ab43-e35a8e69fffc%3Adelegate-task%3A94304901-1d9d-4f09-9f83-3cfec5c2f7c7
model: gpt-6.2-astra
verdict: changes
created_at: 2026-12-04T07:03:50.554513398Z
---

## Summary

Request changes. The shared standing correctly counts independent verdicts, but the Desk can show the same plan as ready, unanswered, or undisputed depending on which page is open.

- Complexity: high. Three clients and API surfaces depend on how the Desk selects Git records and interprets review history.
- Value: high. A planner needs to know which finding or missing review prevents a merge.
- Risk of merging: high. A wrong branch or verdict count renders as normal status and can send a planner after work that cannot unblock the merge.

I read the item, mission, architecture, decisions, extension guidance and full change against the base. I compared the reads with core's plan standing and the CLI's branch selection. I exercised the built Desk with independent temporary Git repositories. An unavailable reviewed commit correctly gave a reason and counted zero verdicts. The new extension also returned no plan notes for an older mission payload that omitted `plan_changes`. Mixed-version compatibility was checked at the payload boundary.

Formatting, all-target Clippy, both Rust Desk test runners (75 tests each), both TypeScript checks and builds, 67 Desk unit tests, 138 Playwright tests, and all seven extension test files passed. The extension ran against the Desk built in this checkout. The rebuilt CLI validated 306 items and 20 missions. The submitted code head had green Rust, Desk and extension CI.

## Finding 1: Critical: An advisory round can display an answered finding as open after merge
Recommendation: fix now

`desk/src/lib/findings.ts:97` follows the last carrying finding before checking for the planner's answer. The new test at `desk/src/lib/findings.test.ts:67` demonstrates the failure directly. Round 1's finding has a declined answer, round 2 keeps it, and the original finding displays “Open, kept in round 2”. Core keeps the round-1 answer when deciding readiness. Once the plan merges, the standing disappears and the original finding still reads as open. This breaks the first Done when line. Show the planner's answer on the finding it addresses and the later advice on its own row. Cover a declined or fixed original carried as kept, including after agreement, and preserve item-review behavior.

## Finding 2: Critical: Disputed omits a declined finding from a pending backlog amendment
Recommendation: fix now

`crates/atelier-desk/src/read.rs:1320` passes one selected record per mission to `disputes`. For an agreed mission amended on a backlog branch, that record normally comes from the base. I added review `2-abcd` with one fix-now finding on `backlog/amend-test` and recorded a decline of `2-abcd.1`. Proposed and Mission both returned the decline and a ready standing. The same server returned `declined: []` from Disputed. This breaks the first Done when line. Include the branch's decline with its title, reason and reviewer before merge, and show it once after merge without duplicating earlier declines inherited from the base.

## Finding 3: Important: The proposed mission banner and notification still require two approvals
Recommendation: fix now

`desk/src/components/Actions.tsx:136` tells everyone viewing a proposal that two reviewers must approve it. The desktop notification at `crates/atelier-desk/src/news.rs:201` and the product description at `docs/product/desk.md:30` say the same. A proposal with one approval, one changes verdict and all findings answered therefore gets both “ready to merge” and instructions to obtain another approval. Update or remove the obsolete instructions in all three places and check the mission banner against a ready split-verdict fixture.

## Finding 4: Important: An item branch can appear ready to merge a plan amendment
Recommendation: fix now

`crates/atelier-desk/src/read.rs:461` evaluates every branch touching the mission as a plan-review candidate. In the extension's Git fixture I changed the mission's Why on started item branch `atelier-fi01` and added one independent review. Proposed returned `amendment: true, ready: true`. The CLI instead refuses plan changes on item branches at `crates/atelier-cli/src/merge.rs:684`, regardless of completed plan reviews. Exclude these branches from ordinary plan standings or report the branch restriction. Verify the UI cannot promise that more reviews or answers make this change mergeable on the item branch.

## Finding 5: Important: An item-only change to a legacy draft has no review standing
Recommendation: fix now

`crates/atelier-desk/src/read.rs:461` starts from branches that touched the mission directory or have the mission's name. It misses a backlog branch that changes only an item of a mission stored as `draft` on the base. In a fixture I edited one Done when line in that item. Proposed returned a draft with `standing: null`, and listed the item as a record change. On the same branch the rebuilt CLI refused the merge, named that exact item file and reported “0 of 2 count.” Include branches that change a draft's items in both Proposed and Mission standings. The corresponding edit to an agreed mission's item should remain an ordinary record change.

## Finding 6: Important: A backlog amendment displays the base mission's title and branch
Recommendation: fix now

`crates/atelier-desk/src/read.rs:1162` copies the same selected mission row into every plan, although each standing and review round comes from its own branch. I changed a mission's title together with its Why on a backlog branch. The API returned the previous title and `mission.branch: null` next to the correct `standing.branch`. Proposed uses that title for the link. The API contract at `docs/architecture/desk.md:1073` says the mission is read from the branch making the change. Use that branch's record and ref for its proposed row and check that two amendments with distinct titles retain their own titles and refs.
