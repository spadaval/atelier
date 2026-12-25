---
schema: atelier.item
schema_version: 3
id: atelier-6bt0
title: "Remove formal human approvals: act, make it easy to revert, and ask only before what a revert cannot undo"
status: approved
mission: null
labels: []
priority: medium
blocked_by: []
implementers:
- mcp:launch:5ce14e978491c7cc7aec2cc05310c22d51f4cfa11a16cadb591705ce9f302384
ready: null
trivial: null
caused_by: null
created_at: 2026-12-24T19:59:48.543Z
---

## Goal

Nothing in Atelier waits for a person to approve it. The human decided on 2026-12-24: "Nuke all of it. Change policies, change agent files, change guidelines, change implementations, change everything around this. That doesn't mean that asking a human about the plan is a bad idea. Mission planning is supposed to be an interactive process. But, formal approval processes are a cancer that must be excised." Approvals should exist only where a change is not easy to roll back.

The plan go-ahead was removed on 2026-11-13 and came back on 2026-12-12, because product principle 2 still said the human "authorizes each commitment". So the policy, the guidance and the code change together here, and tests hold them.

## Ready for review

- [x] A plan with two independent round-1 verdicts and its planner's answers merges with no human step, in core, in delivery, and through the compiled CLI end to end. Tests cover each.
- [x] `atelier authorize`, the Desk's go-ahead form and API fields, and the rules only the human could pass are gone. The old command is refused with an explanation, and a plan holding an `## Authorization` section still reads.
- [x] Independent agent review, the merge checks and the human's power to stop a mission are unchanged. A lead still passes rules only on its own mission's work.
- [x] Product principle 2, the constitution, `AGENTS.md`, the design record, the Agent Factory skill and the bundled guidance say: act, make it easy to revert, and ask first only before a step a revert cannot undo. Mission planning stays a conversation. A test fails when a served document asks for a person's approval.
- [x] A garden run files its proposals as ordinary open items instead of a `needs-human` list that waits for answers.
- [x] Each open `needs-human` item was judged by the same rule, and labelling an item so prints what the label is for.

## Scope

In: `ts/`, `desk/`, `skills/`, `docs/`, `evals/agent-factory/`, `scripts/cutover/agents/`, the top-level documents and the `needs-human` items' records.

Out: the T3 Code fork's leftover "Approve in Desk" label, which lives in another repository; installing this build on a host; removing or loosening agent review.

## Report

A reviewed plan now merges without waiting for anyone. The rule that replaces approvals is principle 2 in `docs/product.md`: act, make it easy to revert, and ask first only before lost data, money, credentials or anything sent outside.

**Who passes a rule now.** A mission's lead, or the thread holding work in no mission, or the human. A proposed plan has no lead, so one of its planners may pass its review rules with `ATELIER_SKIP` and a recorded reason; before, only the human could. A branch in no mission that breaks a rule about a mission's work needs that mission's lead. This is the loosest part of the change, and worth the closest read (`ts/packages/core/src/override.ts`, `ts/packages/delivery/src/merge.ts`).

**`needs-human` items.** Eleven were open. Closed: atelier-kmb9 (moot) and atelier-w3cd (kept as shipped). Dropped: atelier-j86z, whose ten recommendations are about the removed Rust tool. Label taken off: en75, oz72, pv58, yy4j, z7m8. Still labelled: atelier-f2ii (spends money), atelier-7w9s (a host only the human can reach) and atelier-n248 (the human set it aside).

**Trials.** The ygil trial's code depended on the removed calls. Its code is deleted, and `ts/trials/ygil/comparison.md` stays with the commit to rerun it at.

**Checks.** Typecheck clean. Tests: core and workflow 337, delivery 211, desk 145, cli 97, Desk app 74 unit and 140 browser. All eval fixtures pass on the build, `ts/scripts/rehearse.ts` passes, and the desk's 81 guard controls are each caught. The delivery and CLI guard controls were only checked for their texts here; CI runs them in full.

**After the review.** Finding 1 of review 1-lxg9 was deferred, and is fixed in 1cf2951be. Only a proposed plan's own planners may pass its rules, and `merge.test.ts` shows another thread refused. `close` of an agreed mission nobody leads stays open to its caller: by then the work is merged, and a revert undoes the close.
