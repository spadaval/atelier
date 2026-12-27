---
schema: atelier.item
schema_version: 3
id: atelier-9lf6
title: Give five roles their own perspective and bring in procedures with the assignment
status: in_review
mission: atelier-crnm
labels: []
priority: medium
blocked_by:
- atelier-cdgo
- atelier-zmho
implementers:
- thread:delegated-task:command%3Amcp%3A402aa4a8-093a-412d-a741-18fe75bf371b%3Adelegate-task%3A9c54754a-8f5e-47ad-8eae-30ac0e8b8c28
ready: null
trivial: null
caused_by: null
created_at: 2026-12-26T19:25:04.125Z
---

## Goal

Make common engineering judgment and the five role perspectives available
independently. A tracked agent can find the next procedure without reading
other roles. A scratch agent can use the same perspective on its own.

## Ready for review

- [x] Use the shortest delivery supported by available evidence. Retain current defaults where comparisons are inconclusive or unrun.
- [x] Compare handoffs before and after the split using the cases in architecture.md.
- [x] Exercise planner, lead, implementer, reviewer and gardener on both workflows, including a task with no record yet. Retain latest product stewardship and the distinct gardening scopes.
- [x] Show how a shared platform fault reaches a lead, a disputed fact reaches a fresh reviewer and a scope decision stays with the outcome owner.
- [x] Record what remains on demand.

## Scope

Complete both catalogs as specified in architecture.md, including
`standard/engineering`, `role/gardener` and the lead, review and planning
procedures. Update the server's default planning prompt in this release.
Move bundled sources off the installed skill tree. Update guidance,
pointers, related documentation and their consumers together, including
compiled tests, component watches, CI selection and current eval fixtures.
Keep the old installation usable until atelier-z3ka. Preserve prior
review scales and independent review even if new prose is withheld.

## Report

One seat departs from "point each agent at its role". `status` and `review` do
not send a tracked reviewer to `role/reviewer`. They send it to
`procedure/review`, which is the text it read before under a new address. The
constitution asks for eval evidence before a review passage is added, because
the last one tried found 9 of 40 known defects where the scales alone found
19. Nothing has compared the new role text yet (atelier-0tvd). A project that
adds to `role/reviewer` still has its reviewers sent there. To send every
reviewer, add `role/reviewer` to two lines of `SEATS` in
`ts/packages/workflow/src/bundled.ts`.

### What moved, and what is new

- **Moved, default workflow.** The skill's roles are now
  `procedure/{planning,lead,implementation,review}`, and its four procedures
  keep their addresses. The build embeds them from
  `ts/packages/workflow/guidance/default/`. The edits are the titles, one
  pointer in `backlog.md` and the `## Result` fix below.
- **Moved, `latest`.** `implementation`, `lead` and `review` are its old roles.
  The planner's "Who decides" and its steps became section 6 of
  `procedure/planning`. The gardener's authority and its duty to coordinate
  with a lead went into `procedure/garden`. The product manager, plan and
  writing texts are unchanged. Design-first review changed one cross-reference.
- **New prose, untested on any model.** `role/planner`, `role/lead`,
  `role/reviewer`, `role/gardener` and `standard/engineering`, 194 to 285 words
  each. The planner's and gardener's openings come from `latest`'s old roles.
  Both workflows serve one text of each role.
- **A line I added to `guide`.** In a project, `atelier guide role/<name>` ends
  with the command for that role's procedure, and `--json` gives it as
  `steps`. The pinned skill sends its readers to `role/lead` and the like,
  where a newer build no longer holds the steps.

### What stays on demand

- `role/reviewer` and `standard/engineering`: no seat names them.
- `procedure/checkpoint`: a lead was pointed at it from the start of a mission.
  Now `procedure/lead` says when to take one and names the guide.
- `procedure/readiness` (default), and `procedure/backlog` and
  `standard/writing` (`latest`), as before.

### Handoffs, before and after

`evals/agent-factory/harness/handoffs.py` sets up `loop-changes`,
`three-findings` and `lead-stalled-item` with the real binary, acts as each
thread, runs the commands `status` prints and compares the sentences given by
a build of `0fe4f3fb5` and by this branch. The output is in
[artifacts/handoffs.md](artifacts/handoffs.md). `test_handoffs.py` holds this
build to it in CI.

- **Default.** The implementer, reviewer and planner get every sentence they
  got before. Of the lead's 74, 50 are still given, 23 are in the checkpoint
  guide its procedure names, and one is the corrected closing step.
- **`latest`.** The reviewer and implementer lose nothing but a
  cross-reference. The planner and gardener texts are partly reworded, and
  the artifact lists each sentence.
- **Shared fault.** The implementer is told to report it with enough to
  reproduce it and to ask the lead for an `enabler`. The lead is told to ask
  for those steps. In the trace the filed item shows in the lead's `status`,
  and its record holds the reproduction. An item filed on a feature's branch
  cannot start until that branch merges, so a fault that blocks the feature
  has to go to the lead as a question.
- **Disputed fact.** The rebuttal is in the fresh reviewer's brief, and that
  reviewer withdraws the finding and approves.
- **Scope.** A finding answered `--not-built` shows as the lead's decision, and
  `merge` holds the approved item until the lead rules. The lead's text still
  sends a change of goal to the human.
- **Another round.** The round 3 stop, `atelier rule`, and the return to review
  after a rebuttal are each in the texts of the role that needs them.
- **No record yet.** A thread holding nothing is pointed at planner and
  planning, and at gardener and garden, in both workflows.

### Other evidence

- `guide.test.ts` runs the compiled CLI outside the source tree. Each role
  reads the same in scratch and in a project, under both workflows, and holds
  no tracker word. It also moves a project's step from a role to its procedure.
- `guidance.test.ts` runs every command that both workflows' guides, the skill
  and `AGENTS.md` name. It also holds the skill's copies equal to the served
  procedures.
- `repository-checks.test.ts` typechecks a copy of `ts/` with no skill tree.
- Five guards were each removed and each was caught, three of them new.
- **Collisions.** None of the 25 Atelier checkouts beside this one on the host
  has project guidance in its working tree. `ts/README.md` says how to find a
  collision and how to move steps.

### Leftovers fixed

- atelier-zmho/1-2nvs.1: both lead procedures, the skill's copy and `AGENTS.md`
  now say to commit `## Result` before `atelier close`. A test runs the close
  both ways.
- The outdated comment in `bundled.ts` is gone. No guide names
  `merge --trivial`.

### Changes to the skill

`SKILL.md` names each procedure "where the list has it", so it works with this
build and with 0.13.0 as installed. The pinned live copy was not touched.

### Not tested, or uncertain

- No model has read any of this. The trace shows what a reader can find, not
  what it does.
- The binary lets a reviewer from an earlier round take over a round that
  judges a rebuttal. Only `procedure/review` tells it to stop. That was so
  before this item.
- `status` for a thread holding nothing prints five guide commands where it
  printed three.
- T3 Code's fork names neither the skill nor a guide in its Atelier directory in
  the checkouts on this host. I did not search the rest of the fork.
- macOS and Windows were not run.
