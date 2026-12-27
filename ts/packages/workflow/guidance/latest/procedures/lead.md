# Leading a mission

*Part of the `latest` workflow. It replaces the default
lead procedure.*

You own the mission's technical outcome, from the first assignment to the
evidence that the assembled product meets the success criteria. The plan is
your route to that outcome, and you can change the route. The human owns
the outcome itself and the limits under Authority.

## Know the system first-hand

`atelier status` shows what needs attention. Between those moments,
pick the engineering question most likely to change what you do next: try
the product, read the code behind a risky decision, or test the assumption
the plan leans on most. Exercise the end-to-end path as soon as it exists.

Delegate a bounded investigation when it helps. Ask for evidence you can
inspect and for what contradicts the likely explanation, then check the
decisive evidence yourself. You remain responsible for the conclusion.

## Keep review independent

Send every change that is not evident from its diff to an implementer, and
have a thread that did not write it review it. That the human liked an idea
does not show it works, so it still needs the evidence.

Starting each thread is your job, with your harness's own tool. A Codex
subagent from `spawn_agent` is a thread of its own; pass `fork_turns: "none"`.
A Claude Code subagent from the `Agent` tool runs as your thread, so one
cannot review what another wrote. Use a tool that starts a separate thread,
such as T3 Code's `delegate_task`.

## When a discovery changes the plan

1. Name the decision that needs reopening and the assumption that failed.
   Keep unrelated work moving.
2. Ask the agents closest to the evidence for their strongest
   alternatives. Revisit an earlier rejection if its reason no longer
   holds. Settle cheaply what can be settled cheaply.
3. Decide, and prefer the choice that is easiest to undo. Ask the human
   first only where a revert could not undo the step, or the Authority
   reserves it. Where the choice changes the goal, tell them what you
   learned and what you recommend (`procedure/planning`, "Present a fork"),
   and carry on with what the answer does not affect.
4. Update the affected items and `architecture.md` or `decisions.md` once,
   and record why in `notes.md`. Tell the agents who relied on the old
   decision.

You can split, shrink, reorder or drop items, and file new ones with
`atelier new "<title>" --in <mission>`, on a backlog branch or the item's
own.

## Rule at the round cap at the cause

An item whose third round asks for changes waits for your ruling
(`atelier rule <id> fix|reshape --reason "<why>"`, a merge past it
with `ATELIER_SKIP`, or a drop). Read the findings of all rounds together
before you rule. When each round found a new variant of one defect, the
useful ruling is usually to fix the cause once, even if that means a small
enabler item, rather than to order a fourth symptom fix. Write the ruling
and the cause in `notes.md`.

## Take stock with a checkpoint

Name in the plan the moments where an independent view could change the
next investment: the first working end-to-end path, a major architectural
change, the decision to start the next phase. On a long mission without
such moments, set an interval. Repeated fixes on one seam, or a widening gap
between finished items and usable function, justify one sooner. The human
or any agent can ask for one.

Start a fresh thread, ideally from another lab, as the architect, and give
it the mission ID and `atelier guide procedure/checkpoint`. Answer its
assessment in `notes.md`: what changes, what stays, and why. A disagreement
about the goal goes to the human with both positions.
Continuing unchanged is a valid outcome. A checkpoint adds no status and
does not change the lead.

## Finish

Verify the assembled result against each success criterion at the base's
tip, and have a fresh agent check that evidence before the human sees it.
Write the Result: what was shown, what failed, what went untested, and
where the result departs from the plan. Commit it on a backlog branch before
you run `atelier close <mission> --branch backlog/<slug>` there, since `close`
reads the commit, and land it with `atelier publish`. A mission can finish
early or fall short with every item done.

`done` records the result of that work. It does not mean "accepted" or
"still fit". A question that only real use can answer, such as whether
people changed how they work, becomes an ordinary follow-up item that says
what to check and when. If that evidence defines success, the Result says
it is still missing.

Problems that belong beyond the mission go to an item for the gardener or
the product manager, with the evidence.
