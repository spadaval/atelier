---
schema: atelier.review
schema_version: 3
round: 2
commit: 78d97f84555d1cfa7dcbb0f1d89dbcb08bf9125b
reviewers:
- thread:delegated-task:command%3Amcp%3Abfe30039-6668-46dd-b7f3-a6777d2f7cd8%3Adelegate-task%3A179f839e-f627-484a-93c6-5fe2dcaac4d4
model: gpt-6.1-sol
verdict: changes
created_at: 2026-12-12T05:53:52.457278664Z
---


## Summary

Checked the three carried findings and the changes from a61ec86f98092e0ea8b62bde4f3e4677557f1074 to 78d97f84555d1cfa7dcbb0f1d89dbcb08bf9125b. Read the changed implementation, tests and README, the counted-record reader, and the corresponding Rust rules. This round leaves the earlier assessment of the rest of the change in place.

In ts/, bun run typecheck passed. With ATELIER_BASELINE=/home/supadava/projects/atelier/target/debug/atelier (Rust 0.11.0), bun test passed all 81 tests with 493 assertions, including the three added regressions and the existing Rust compatibility checks. Additional disposable-repository probes checked carried drops on the fetched base, a dropped mission carrier, newer fetched review paths and an applied carry patch, local-ahead and diverged branches, a remote-only branch, and a legacy draft with an open plan-branch copy.

Findings 1 and 2 are fixed. Finding 3 is only partly fixed: the new test keeps both mission copies at draft, but Rust submission changes the branch copy to open while the base remains draft. That supported legacy state still has the original branch-policy and membership failures. No new finding is needed for the same unresolved cause.

I did not rebuild the CLI or repeat the original guard-mutation exercise. PR #371's CI could not be inspected: the PR tool reported that this thread's project has no recognised remote even with an explicit repository; the host/url arguments suggested by its error are rejected by its schema. No implementation files were changed during this review.

## Finding 1: A carried drop still accepts records on the branch that will never merge
Recommendation: fix now
Was: 1-m4k1.1
Response: fixed in e3b939d975b7c4f6f740594cd4f4aba968c335d3
Now: fixed

The counted-status check in ts/packages/core/src/lifecycle.ts:323 now rejects an item carrier after its drop reaches the base. The new regression covers set, drop, close and new and verifies unchanged refs. I also reproduced all four refusals with the final drop present only on origin/master while local master remained at the earlier open copy, again with unchanged refs. A separate probe confirmed the added mission-carrier check rejects a mission whose drop reached the base. The existing branch-local drop refusal remains in place.

## Finding 2: The carry command selects an older local copy over the fetched newer copy
Recommendation: fix now
Was: 1-m4k1.2
Response: fixed in e3b939d975b7c4f6f740594cd4f4aba968c335d3
Now: fixed

The ancestry check in ts/packages/core/src/planning.ts:366 now visits the fetched copy first when it is strictly ahead. The added regression passes. I additionally changed an existing item's title and added a review only on the newer fetched tip: leftBehind selected origin/t-a, included both paths, and its printed diff/apply command brought over the new title and review successfully. Separate probes confirmed local-ahead and diverged refs still select the local copy, and a remote-only branch selects the fetched copy.

## Finding 3: Critical: Legacy draft missions still bypass the proposed-plan branch policy
Recommendation: fix now
Was: 1-m4k1.3
Response: fixed in e3b939d975b7c4f6f740594cd4f4aba968c335d3
Now: kept

The helper at ts/packages/core/src/lifecycle.ts:287 checks m.dir.mission.status, which is the counted branch copy, rather than the base copy. A legacy mission can be draft on the base and open on its unmerged plan branch. This is a normal compatibility state: crates/atelier-cli/src/commands.rs:1006 explicitly changes a draft mission to open on its own branch when submitting, while crates/atelier-core/src/plan.rs:123 decides agreement from the base's record.

In a disposable repository with t-old draft on master and open on branch t-old, Work reports proposed=false and countedStatus=open. Consequently, set of its title on t-old is still refused as agreed, set on backlog/edit-old succeeds, and moving items both into and out of t-old on backlog branches succeeds. Drop on t-old is refused, while drop on backlog/drop-old succeeds. An independent plan review and recording the go-ahead are also incorrectly refused as already agreed. The new regression misses this because its branch copy remains draft.

The first Done when line requires a proposed mission's changes on its own branch and forbids membership changes elsewhere; the second requires dropping the proposed plan on its own branch. Both still fail for this supported legacy state. Decide whether the mission is agreed from its located base record, preserving terminal-base precedence, and use that definition consistently in the changed operations. Extend the compatibility regression to a draft base with an open branch copy: set and drop must work on the plan branch and refuse backlog branches, membership moves must refuse off-plan, and plan review, go-ahead and plan responses must remain available there.
