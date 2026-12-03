---
schema: atelier.review
schema_version: 3
round: 1
commit: c24d5adaf103cb6f91892acdafde318882b62b91
reviewers:
- thread:delegated-task:command%3Amcp%3Adcd8839e-79ab-46de-b95d-7fa872f3a861%3Adelegate-task%3A7a1e254c-df59-40b5-a842-6b7e30e00e53
model: gpt-6.2-astra
verdict: changes
created_at: 2026-12-03T22:50:41.122733550Z
---

## Summary

Complexity: high. The CLI, Desk, extension and eval graders share a new verdict and must agree on when its findings close.

Value: high. I counted 24 items with a single first-round fix-now finding and a second round. Of those, 22 received approval in round two. Both named regression cases received another blocking finding.

Risk of merging it: high. A mistaken discharge would let an item land and appear fixed in its history without another reviewer seeing it.

I checked the mission, both design documents and all five items at `c24d5ad`. I traced the review and merge commits, the CI ancestry rule and the extension's item display. `atelier check` validated 295 items and 19 missions, and `git diff --check origin/master...HEAD` passed. This commit contains a plan. Reviewer calibration and production outcomes remain unmeasured.

## Finding 1: Critical: Require the fix commit to follow the conditional verdict

Recommendation: fix now

The conditional-lifecycle criterion in `mission.md:33` requires a post-review fix commit. The test prescribed in `atelier-8y7q/item.md:26` admits the verdict commit itself. Atelier sets `review.commit` when the review opens (`crates/atelier-cli/src/review.rs:56`). The reviewer later commits the verdict and item status (`review.rs:388`). That second commit satisfies the proposed ancestry check even when it contains only those two records. Use the committed conditional verdict, which the plan already needs to recover the conditions, as the lower bound. Require a test where citing that verdict leaves the condition open and citing a subsequent fix allows merge once the other checks pass.

## Finding 2: Shrink: Limit the post-approval diff to the three surfaces the human selected

Recommendation: fix now

`mission.md:28` requires every named surface, including `status`, `log` and the T3 extension, to show post-approval branch changes. The human's Fork B decision in `decisions.md:46` asks for those changes in merge output, `show` and the Desk review. The visibility criterion at `mission.md:35` and the delivery items implement that narrower decision. Separate the two promises in the Outcome so open conditions are visible where approval is displayed and the branch diff appears in the three agreed places. This lets the lead close against the agreed scope.

## Finding 3: Useful: Check landed diffs when the base advances independently

Recommendation: defer

For `atelier-t7ry`, `architecture.md:48` names the landing merge's base parent. That parent can include changes the item never incorporated. Comparing the item-side parent with a baseline that includes those later changes would report a base-only file as an item change. Add a landed-item fixture in which the base gains an unrelated file after the item's last sync. Both the pre-merge and historical views should omit that file.

## Finding 4: Useful: Show open conditions on the extension's project home

Recommendation: defer

For `atelier-nct8`, `item.md:28` calls out the mission summary and history. The project home also renders a loose started item's stage directly from `row.status` (`t3-extension/src/home/ProjectHome.tsx:274` and line 289). An item outside a mission would still read simply “approved” with a fix outstanding. Include that row when testing the open-condition qualifier.
