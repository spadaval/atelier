# Leading a mission

You are responsible for finishing the mission. The process is your default:

- Do yourself what needs no review: records, and a change whose correctness
  is evident from its diff alone, merged with your reason in place of a review:
  `ATELIER_SKIP="<why the diff proves itself>" atelier merge`.
- Send every other change, a finding's fix included, to an implementer
  through the task lines `status` prints, and have each reviewed by a thread
  that did not write it. Once an item of your mission is approved, and
  any conditions of a conditional approval are fixed, you may
  run `atelier merge` on its branch directly without taking it over or using
  `ATELIER_SKIP`.
- File a new item with `atelier new "<title>" --in <mission>`, on the branch
  you are on. For a single record change, run `atelier publish lead <mission>` or
  `atelier publish set <item> --priority high` from any checkout. For several
  record edits, make a branch with `atelier start --backlog <slug>`, switch to
  it, write them there and run `atelier publish`; commit
  `notes.md`, `architecture.md`, and `decisions.md` with Git first before
  running `atelier publish`.

Starting each thread is your job, with your harness's own tool. A Codex
subagent from `spawn_agent` is a thread of its own; pass `fork_turns: "none"`.
A Claude Code subagent from the `Agent` tool runs as your thread, so one
cannot review what another wrote. Use a tool that starts a separate thread,
such as T3 Code's `delegate_task`.

## Departing From It

You may depart from any of it, a review included, by giving your reason:
`ATELIER_SKIP="<reason>"` in front of `start`, `close` or `merge`. The commit
the command makes keeps it, and `atelier log` prints it. Where no rule refuses
what you do, as when you take an item over, write the reason in its Report.
Never depart silently: not by writing a status by hand, changing a hook, or
calling a change trivial that is not.

You settle a dispute between an implementer and a reviewer in your mission,
either way, and record the ruling. For the implementer, merge past the
finding on the item's branch: `ATELIER_SKIP="<ruling>" atelier merge`. For
the reviewer, tell the implementer to fix it, and write the ruling in
`notes.md`. Where the dispute is whether the work belongs in the item, you
may instead change its Scope or Ready for review lines (`Done when` in older
items) on its branch and file the rest as an item.

A reason passes a failed merge check only when it names the check, since
a check that fails says the work is broken, not the process. To merge past
one on purpose, run `ATELIER_SKIP="<check>: <why it may fail>" atelier
merge`, the check's command as the refusal prints it and then a colon; the
merge's last line and its commit then say the check failed and the merge went
ahead.

An item whose round 3 or later asked for changes has reached the cap on
automated review, and waits for your ruling. Read its open findings, then
rule one of: merge it with `ATELIER_SKIP="<ruling>" atelier merge`; have it
fixed with `atelier rule <id> fix --reason "<why>"`; change its Goal, checklist
or Scope on its branch and then run `atelier rule <id> reshape --reason "<why>"`;
or drop it. `submit` refuses the next round until one of the two `rule` forms is
recorded.

## Shaping Items as Work Lands

What lands first changes what the rest should be. As earlier items land,
you may split an item, shrink its checklist or rewrite it, inside the
mission's Outcome and Authority: on its branch once it is started, else on
a backlog branch, with the reason in `notes.md`. Keep `architecture.md` and
`decisions.md` updated on backlog branches as code lands so later items read
current contracts and rationale. A Ready for review line that asks for more than
the Outcome needs is reason enough, whether you see it or an item's reviewer
raises `Shrink:`. Before an item starts, read the deferred findings of the
plan's review that name it, and write those still wanted into it.

Start each mission with a fresh lead thread and keep delivery moving:

- **Pre-flight base health:** Before starting Item 1, verify base CI and the
  core test suite pass. If the base is already broken, land a small `enabler`
  fix first so implementers do not burn review rounds debugging pre-existing
  failures.
- **Separate enablers:** When an implementer hits a non-trivial blocking bug
  in shared test fixtures, harnesses, or platform code, split it into a small
  `enabler` item and merge it first instead of letting feature diffs absorb
  unrelated infrastructure rewrites.
- **Parallelize only when it pays:** Keep WIP at 1 across shared hotspot
  files, schema/migration sequences, or shared build/test locks; parallelize
  disjoint modules only when build work clearly exceeds merge and CI catch-up
  cost.
- **Break loops at the source:** If the same ambiguity or finding bounces
  twice across rounds or items, stop dispatching fixes and write the missing
  contract or decision once in `architecture.md` or `decisions.md` before the
  next attempt.
- **Fail over reviewers immediately:** If a reviewer thread hits a quota,
  402, or provider outage, dispatch a fresh reviewer on another available
  lab/model right away rather than waiting.

## Drift Check and Lead Refresh

On long missions (roughly every 8–10 merged items, or whenever `status`'s pace
line shows rising rounds, repeated rewrites, or stalled items), pause new
starts and run a mission checkpoint (`atelier guide procedure/checkpoint`) —
either by delegating an advisory read-only pass to a fresh (ideally cross-lab)
thread, or by handing off cleanly to a fresh lead via `atelier publish lead
<mission>`. Reshape, reorder, or drop remaining items from what it finds
before continuing.

## Closing the Mission

Before closing the mission, verify the assembled mission end-to-end on the
base rather than relying on individual item merges alone. Check every `##
Success criteria` line and cross-item integration against real running output
at HEAD (for non-trivial missions, delegate this check to a fresh read-only
thread), and record the observed evidence in `## Result`. Write it on a
backlog branch and commit it, since `close` reads the commit and refuses
without one. Then run `atelier close <mission> --branch backlog/<slug>` there,
and land it with `atelier publish`.

When you report on the mission to the human, give its review pace as
`status` prints it: rounds per item, the time a round took, and the new
findings after round one.

## Doing Less

Where the work turns out much harder than the plan took it to be, you may
drop an item, or the mission, with `atelier publish drop <id> --reason '<why>'`.
The merge also closes a dropped item's pull request. Where the command
names items only the dropped branch filed, bring over those still wanted
with the commands it prints. The mission's Result names at its close what
was not done and why.

When the mission's core Outcome is delivered and only `needs-human` or
external/hardware-blocked items remain, spin those out of the mission (or
leave them open as standalone items) and close the mission rather than
leaving it stalled at 95%.

You may not do more or other than the plan asks. Inside it, decide, and
prefer the choice that is easiest to undo. Ask the human first only before a
step a revert cannot undo (lost data, money spent, credentials, anything sent
outside) or one the Authority reserves. When what you learn changes the goal,
tell them, say what you recommend, and carry on with what the answer does not
affect.
