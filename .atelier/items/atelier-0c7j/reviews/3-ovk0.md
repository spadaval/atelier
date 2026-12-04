---
schema: atelier.review
schema_version: 3
round: 3
commit: 03c9630afd1c1a5bd76dee95d901a516f75c7700
reviewers:
- thread:delegated-task:command%3Amcp%3A5d096ad4-7f38-4d7e-ab43-e35a8e69fffc%3Adelegate-task%3A7c110c17-485b-4665-be3f-5ba839c1088e
model: gpt-6.2-astra
verdict: conditional
created_at: 2026-12-04T07:38:16.257493276Z
---

## Summary

Conditional approval. The four Round 2 cases now behave as requested. One related case remains. Disputed shows different declines for identical amendment commits depending on the branch name. Finding 5 gives the fixture and the expected rows.

I reviewed the changes from `b69d0e441` through `03c9630af`. I compared the Desk's branch discovery with the CLI's `plans_changed`, including the changed paths, membership at both ends of an item move, and agreement at the fork. I checked the refusal banner and finding labels against the API tests, and exercised Disputed against a separate temporary Git repository served by the rebuilt Desk.

Formatting, all-target Clippy with warnings denied, and all 81 Rust Desk tests passed. Both TypeScript checks and both production builds passed. The Desk passed 71 unit tests and 140 Playwright tests. All seven extension test files passed. The rebuilt CLI validated 306 items and 20 missions and reported the three existing empty Why sections.

## Finding 1: Important: An item branch can appear ready to merge a plan amendment
Recommendation: fix now
Was: 2-qyuq.4
Response: fixed in 5f96070b075eb0dc0d6b92e08ae4edf105d88f0c
Now: fixed

A proposal on an item's branch has two counted approvals and a refused standing in the API fixture. The banner uses the displayed branch's refusal. The desktop and phone tests both cover the refused proposal.

## Finding 2: Important: An item-only change to a legacy draft has no review standing
Recommendation: fix now
Was: 2-qyuq.5
Response: fixed in 5f96070b075eb0dc0d6b92e08ae4edf105d88f0c
Now: fixed

Proposed and Mission now find the item moved into the draft and the item edited before the base agreed the draft. The same item edit after agreement stays an ordinary record change. The Git fixture checks both endpoints.

## Finding 3: Critical: Answering only the advisory finding displays the required finding as declined
Recommendation: fix now
Was: 2-qyuq.7
Response: fixed in 5f96070b075eb0dc0d6b92e08ae4edf105d88f0c
Now: fixed

Answering only the advisory finding leaves the required finding open and unanswered in the API. Its label says the planner still owes an answer. Answering the original by name closes its row. The advisory row keeps its own answer.

## Finding 4: Important: Disputed credits the previous planner for a new planner's decline
Recommendation: fix now
Was: 2-qyuq.8
Response: fixed in 5f96070b075eb0dc0d6b92e08ae4edf105d88f0c
Now: fixed

The pending decline of the inherited finding on the backlog amendment now names the amendment planner. I also verified that this new decline keeps the correct planner on a mission-named branch. Finding 5 concerns the other decline, which the branch inherited already answered.

## Finding 5: Important: A mission-named amendment brings back a decline the base has fixed
Recommendation: fix now

I ran the same amendment commit under two branch names. On `backlog/amend`, Disputed credited the inherited decline of `1-base.2` to original planner `p1` and the new decline of `1-base.1` to amendment planner `p2`. Renaming that branch to the mission ID, `demo-aaaa`, credited both to `p2`. After I fixed `1-base.2` on the base, the mission-named branch still showed it as declined. Renaming the stale branch back to `backlog/amend` made that row disappear. Neither rename changed a commit.

At `crates/atelier-desk/src/read.rs:1442`, the initial rows come from `records.missions`. For an open agreed mission, that collection selects the mission's own unmerged branch when it exists. Its inherited rows therefore enter Disputed before the fork comparison at line 1462 can filter them. Use the actual base record for an agreed mission's initial rows and apply the fork comparison to the mission's own branch just as for a backlog branch.

The condition is that the existing stale-branch test in `crates/atelier-desk/tests/plans.rs` passes the same assertions for both branch names. Before the base fix, expect exactly `1-base.2/p1` and `1-base.1/p2`. After it, expect only `1-base.1/p2`. The Rust Desk suite run by PR CI verifies this condition.
