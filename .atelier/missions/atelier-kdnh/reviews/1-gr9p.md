---
schema: atelier.review
schema_version: 3
round: 1
commit: 77232cdd92167ae5b8b3df7725db69f10f6b4164
reviewers:
- thread:delegated-task:command%3Amcp%3Ac773178b-7557-4a15-83b3-622c66abe869%3Adelegate-task%3Ac234c712-f252-4035-8f70-b5204fa826a7
model: gpt-6.2-astra
verdict: changes
created_at: 2026-12-10T21:34:23.649906534Z
---

## Summary

I read the mission, its decisions and architecture, all four implementation items, both rollout items and the two records slated for closure. I traced branch selection, listing, approval checks and publishing in the current source. The installed Atelier 0.10.0 accepted the plan records with `atelier check`. Implementation tests and the host upgrade remain future work.

Complexity is high. Writing another branch's item introduces a contract between independently merging branches.

Value is high. An implementer can file and label a question in the same commit, and the new checklist heading names the point at which the work can be reviewed.

Merge risk is high for the planned behavior. A successful command on a branch that Atelier cannot land can leave an update invisible to everyone working from the base.

## Finding 1: Critical: The proposed human question stays hidden from the second clone
Recommendation: fix now

`.atelier/items/atelier-ga71/item.md` line 26 requires plain `atelier list --needs-human` to show an item filed and labelled on an item branch. Line 34 leaves the list implementation outside the item's scope. In `crates/atelier-cli/src/views.rs` lines 205–216, that flag suppresses the proposed section. The base listing also excludes proposed entries in `crates/atelier-core/src/work.rs` lines 158–163. Even a fresh clone with the pushed branch and the correct label misses the question. Include the list behavior in ga71's scope and run the assertion after push and fetch, before the filing branch merges. Keep the item identified as proposed and ineligible to start.

## Finding 2: Critical: Closing atelier-5q9j would discard its proposed-plan recovery requirement
Recommendation: fix now

`.atelier/missions/atelier-kdnh/mission.md` line 35 requires closing atelier-5q9j once proven. Its second checkbox at `.atelier/items/atelier-5q9j/item.md` line 32 requires dropping a proposed **mission** to name each unrelated item previously filed on that branch and explain how to recover it. The tests assigned to djql at lines 25–29 of its item cover refusing new writes after the mission was dropped and recovering writes from a dropped **item** branch. Neither covers filing an unrelated item before dropping the proposed mission. Add this scenario to djql or keep atelier-5q9j open for its outstanding criterion.

## Finding 3: Critical: A changed checklist must still be eligible for a fresh review
Recommendation: fix now

`.atelier/items/atelier-hv2c/item.md` line 26 says editing a bullet or adding prose blocks submit, merge and trivial merge. Under that rule, a holder who changes a requirement and meets it cannot submit it for a fresh review, the recovery explicitly required by `architecture.md` line 51. The current action logic selects submit for an approved item with changed requirements (`crates/atelier-core/src/actions.rs` line 1239). Specify separate observable results. An unticked box blocks submission and either merge path. A changed, fully ticked requirement invalidates the prior approval and permits resubmission. A trivial merge has no reviewed revision to compare. Include the case where base adds an unticked box after the trivial item branch forks, so the merged checklist also meets the existing trivial-merge gate.

## Finding 4: Important: A custom branch can accept an update that Atelier cannot land
Recommendation: fix now

`.atelier/items/atelier-ga71/item.md` line 24 explicitly accepts unrecognized custom branches. On a branch such as `scratch`, `commands::records_branch` returns None (`crates/atelier-cli/src/commands.rs` line 880), and `Repo::current` returns None too. Consequently `atelier merge` refuses (`crates/atelier-cli/src/merge.rs` line 724). Promising that a successful update lands with this branch's merge recreates the lost-work case the placement rule addresses. Specify what happens on an unrecognized branch in the mission decision and test the ordinary recovery path. Refusing the write and pointing to `atelier start --backlog` fits the three branch kinds named in the Outcome.

## Finding 5: Important: The host upgrade becomes eligible before version 0.12.0 exists
Recommendation: fix now

`.atelier/items/atelier-en75/item.md` line 12 makes the host upgrade depend only on eegm. Once eegm lands, the writer emits the new heading but the workspace version still reads 0.11.0. The same rollout item requires a build from master after the release commit (line 28). Make the release-prep item an actual blocker of en75, either now or by assigning the lead to wire it before eegm lands. The human should see the upgrade become eligible when the requested revision is available.

## Finding 6: Useful: Some immediate-publish suggestions cannot run
Recommendation: defer

For atelier-djql, `.atelier/items/atelier-djql/item.md` line 25 asks for a publish alternative even for `new --from`. The publish parser accepts only set, drop, close and lead (`crates/atelier-cli/src/main.rs` lines 197–202 and 252–293). Likewise ga71 line 26 suggests `publish set` for an item just filed on the current branch. Its private publish checkout starts from fetched base (`crates/atelier-cli/src/publish.rs` line 120), which lacks that item. Make guidance conditional on the command and the target being available there. For a branch-only item, committing and landing the filing branch carries its labels too.
