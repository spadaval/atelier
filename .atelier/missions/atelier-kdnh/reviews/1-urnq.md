---
schema: atelier.review
schema_version: 3
round: 1
commit: 77232cdd92167ae5b8b3df7725db69f10f6b4164
reviewers:
- thread:delegated-task:command%3Amcp%3Ac773178b-7557-4a15-83b3-622c66abe869%3Adelegate-task%3Ad0584ee2-d378-4cba-9c0c-ea10aa5fca23
model: claude-fable-5-2
verdict: changes
created_at: 2026-12-10T21:34:43.843912890Z
---

## Summary

Size of the whole plan:

- **Complexity: high.** Four items change placement for seven commands, add three merge guards, a second checklist heading in the record format, and text in the CLI, the Desk, the extension, the docs and the live skill.
- **Value: high.** Both halves are the human's direction of 2026-12-10, and both name friction agents meet in normal use.
- **Risk of merging it: medium.** One installed binary and one live skill serve seven repositories on this host, so a mistake reaches all of them. The failures I could find are loud refusals, not silent wrong results.

The value is worth the cost, and I found nothing to shrink or reject. The human decided the widest part, `set` on another started item's base copy.

What I checked, at 77232cd, with a 0.11.0 binary built from this tree's sources (the installed one is 0.10.0):

- Read `mission.md`, `decisions.md`, `architecture.md`, the four items, and `atelier-en75` and `atelier-jz1b`.
- Read the code the plan names: `misplaced` and `Belongs` (`crates/atelier-core/src/plan.rs:170-237`), `set`, `drop`, `close`, `dropped_copy` and `added_there` (`crates/atelier-cli/src/plan.rs`), `merge`'s `read`, `started` and `plans_changed` (`crates/atelier-cli/src/merge.rs`), `cleanup::dropped_here`, `actions::requirements`, `validate_item`, and the `list` filter. The plan's descriptions of today's behaviour match the code. Both merge-order races are real, and item branches make them likelier because they live longer than a backlog branch.
- Ran the `list --needs-human` case of `atelier-ga71` in a scratch repository (Finding 1).
- Counted checklist headings, outside fences, in every item of the seven Atelier repositories under `~/projects`: all 1,109 items have exactly one, so the stricter `validate_item` of `atelier-hv2c` refuses no record on this host. The plan's count of 63 open items on local `master` (21 open, 5 ready, 37 draft) is right.
- Read `atelier-5q9j` and `atelier-fuzq`, which the plan closes as superseded, against the items that are meant to prove them (Findings 1 and 2).
- Confirmed `~/.claude/skills/agent-factory` resolves to `~/projects/atelier/skills/agent-factory`, the main checkout (Finding 3).

What I could not check: the work host's records and installed versions, whether the Desk and extension suites pass (nothing is built yet), and how agents read a skill whose terms differ from the CLI's, which only a live eval shows.

## Finding 1: Critical: `list --needs-human` hides an item on an unmerged branch, so the test `atelier-ga71` promises cannot pass inside its Scope
Recommendation: fix now

`atelier-ga71`'s third Done when line (`.atelier/items/atelier-ga71/item.md:26`) and the mission's `set-on-any-branch` criterion (`mission.md:31`) both say a test proves that `atelier new` plus `atelier set --labels needs-human` on an item's branch is visible to `atelier list --needs-human` from another clone. `decisions.md:34` uses that test to close `atelier-fuzq`.

It is not visible today, and the label is not the reason. In a scratch repository with the 0.11.0 binary I filed an item on `backlog/q`, set `needs-human` (which a backlog branch already allows), committed, and left the branch unmerged. `atelier list --needs-human` printed `No open work matches.`, and `atelier status` listed nothing as waiting on a human. Plain `atelier list`, `list --needs-human --proposed` and `list --label needs-human` each showed it under "Proposed, on branches not yet merged".

The cause is in the views: `list` keeps an item only when `e.proposed == filter.proposed` (`crates/atelier-core/src/work.rs:161`) and prints the proposed section only when `filter.proposed || !narrowed` (`crates/atelier-cli/src/views.rs:205-215`), and `--needs-human` counts as narrowing. The skill already states it: "adding `--needs-human` hides an item not yet merged" (`skills/agent-factory/procedures/garden.md:219`).

`atelier-ga71`'s Scope names `plan.rs`, `say.rs`, `repo.rs`, `merge.rs` and `output.rs`. No item or section of `architecture.md` covers `views.rs`, `work.rs` or `status`. So the line cannot be ticked as written, and the point of `atelier-fuzq`, that a question filed on an item's branch reaches the human before that branch merges, is not met by `set` alone.

Decide which is meant and write it down: either `list --needs-human` and `status`'s "Waiting on a human" show proposed items, with the view files in an item's Scope and a look at what the Desk's Inbox does, or the criterion names a command that already shows them and `atelier-fuzq` stays open for the rest.

## Finding 2: Important: half of `atelier-5q9j` is in no item, and the mission closes it as superseded
Recommendation: fix now

`atelier-5q9j` has two Done when lines. The first, refusing `new` on a dropped plan's branch, is in `atelier-ga71` (`item.md:24`) and `atelier-djql` (`item.md:25`). The second is: "Dropping a proposed plan names each item on its branch that is not one of the plan's, with how to carry it over. A test holds each."

Nothing builds the second. `drop_mission` prints `say::dropped_plan` (`crates/atelier-core/src/say.rs:920-928`), which names no item. `atelier-djql`'s fourth line extends `added_there()`, which runs only when a started item is dropped. Yet `mission.md:35` and `mission.md:47` have the lead close `atelier-5q9j` "once proven by landed items".

This mission also makes the loss larger. After it, a mission's branch can carry `set`, `drop`, `close` and finding settlements for items that are not the plan's, and this plan's own branch carries two such items (`atelier-en75`, `atelier-jz1b`). Dropping the plan strands all of it with no notice.

Add the line to `atelier-djql`, covering what a dropped plan's branch filed and changed outside the plan, or say that `atelier-5q9j` stays open, narrowed to that line.

## Finding 3: Important: the skill starts saying "Ready for review" in every repository on this host when `atelier-eegm` merges, while the installed binary keeps saying "Done when" until a human acts
Recommendation: fix now

`skills/agent-factory/` is live from the main checkout, so `atelier-eegm`'s fifth line (`item.md:30`) changes what agents read in all seven repositories here as soon as it merges. The binary they run stays 0.10.0 until `atelier-en75`, which waits on the human. The host is still on 0.10.0 two days after 0.11.0 merged, so the window is days, not minutes. The work host has the same split whenever its skill checkout moves before its binary.

In that window the brief says "check that it meets each Done when line", every item has `## Done when`, and the role file says "a Ready for review line does not hold". The plan's answer is a gloss in `roles/implementer.md` and `roles/planner.md`. The other four files that use the term get none: `roles/reviewer.md` (two uses: the Shrink test and the definition of Critical), `roles/lead.md` (four), `procedures/backlog.md` and `procedures/garden.md`. The plan forbids adding passages to `reviewer.md` without eval proof, which is right, but then the file whose wording has measured effects on review quality changes its key term with no gloss and no live eval, in the one state where the term matches nothing else the reviewer sees.

`atelier-8sic` met the same constraint and recorded how it handled it: its two new skill sentences "were written and reviewed to hold on a 0.10.0 binary" (`.atelier/missions/atelier-8sic/mission.md:117`). This swap does not hold on a 0.10.0 binary.

The same item also has `AGENTS.md` and `docs/product.md` describe `set` on an item's branch, which the installed 0.10.0 refuses. That one is loud and cheap, and I would not block on it alone.

The simplest fix is order: take the skill's swap out of `atelier-eegm` and land it after `atelier-en75`, in `atelier-jz1b` or an item beside it, so the skill and the binary change terms together. If the planner keeps the order, the plan should say what a reviewer and a lead on 0.10.0 read, and what shows it does not cost review quality.

## Finding 4: Useful: `atelier-en75` waits on `atelier-eegm`, not on the 0.12.0 release item
Recommendation: defer

This concerns `atelier-en75` and the lead's closing release item. `atelier-en75` is blocked only by `atelier-eegm` (`item.md:11-12`), but its first Done when line needs a binary built after the release item merges. Between those two merges `status` shows it as waiting on the human, and a build from `master` reports 0.11.0 while already writing `## Ready for review`. The release item is not filed yet, so the plan cannot name it as a blocker. When the lead files it, add it to `atelier-en75`'s `blocked_by` in the same commit.
