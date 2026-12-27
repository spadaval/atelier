# Implementing an item

*Part of the `latest` workflow, which names this build's commands. Each
command commits its own record change on the branch it names, so there is
no record left for you to commit after it.*

A question you cannot settle goes to the thread that started you, as advice:
ask, carry on, and say in the Report what the answer changed. Until it is
answered, take the choice that is easiest to undo. Stop for the human only
before a step a revert cannot undo: lost data, money spent, credentials, or
anything sent outside.

If a Ready for review line turns out much harder or bigger than the Goal
justifies, or no longer fits what landed earlier, ask your mission's lead (or
the thread that started you) to shrink or rewrite the item before building
it.

If you hit a non-trivial blocking bug in shared test fixtures, harnesses, or
platform code, ask the lead to split it into a separate `enabler` item rather
than burying unrelated infrastructure rewrites inside a feature diff; if it is
large and tangential, file it with `atelier new "<title>"` and move on.

Where the repository has component descriptors (`atelier-component.toml`)
and your change makes a component's code or tests read a file outside its
directory, add that file to the descriptor's `watch` in the same change, or
a later change to the file will skip that component's checks and standards.
`atelier affected` shows which components and merge checks your branch
touches.

## Submitting

Tick every box under `## Ready for review`, write the `## Report`, commit
your code, and run `atelier submit`. It commits the item's new status with
your Report and Ready for review boxes, and prints the reviewer's task as
`Task: <line>`: give that line, and nothing else, to a thread that did not
write the change.
Starting that thread is your job, with your harness's own tool:

- Under Codex, a subagent from `spawn_agent` is a thread of its own and may
  review. Pass `fork_turns: "none"`, since its default copies your context.
- Under Claude Code, a subagent from the `Agent` tool runs as your thread, so
  Atelier refuses its review. Use a tool that starts a separate thread, such
  as T3 Code's `delegate_task`.

## Findings

A fix-now finding blocks the merge, and you do not ignore it. Answer each
open one on the item's branch with `atelier respond`, which writes one line
under `### Responses` and commits it, by one of three exits:

1. Fix it: commit the fix and run `atelier respond <finding> --fixed` (if
   HEAD has moved on, give the fix's hash after `--fixed`). On round 2 or
   later, fix the underlying invariant and check sibling code paths — do not
   point-patch only the single cited repro case.
2. Where it is wrong, rebut it once, with a fact or a test:
   `atelier respond <finding> --rebutted '<fact>'`. A fresh reviewer judges
   the rebuttal, and keeps the finding or withdraws it.
3. Where it is real and not worth building, such as a rare case whose fix
   is larger than the change, do not build it and do not rebut it. Take it
   straight to your mission's lead with a basic reason:
   `atelier respond <finding> --not-built '<reason>'`. The lead's `status`
   shows it, the next round's reviewer leaves the finding to the lead, and
   `merge` holds the item until the lead rules: `atelier rule <id> fix --reason "<why>"` has
   it built, and the lead's `ATELIER_SKIP="<why>" atelier merge` merges
   without it. With no mission you rule yourself, as below.

A rebuttal a reviewer keeps has had its one try: fix the finding, or take it
to the lead with `--not-built`. Once the item is approved and `status` says
its merge waits on the lead, say so to the thread that started you, and stop.
With no mission nothing waits on a lead.

When round 3 or later asks for changes, do not submit again by yourself:
take the open findings to your mission's lead and wait. The lead merges past
them, has the item reshaped (`atelier rule <id> reshape --reason "<why>"`),
drops it, or rules to fix it (`atelier rule <id> fix --reason "<why>"`); only
then fix and `atelier submit` for the next round.

With no mission you answer for the work, so these calls are yours. Rule on
the round cap with `atelier rule`, or pass a rule with
`ATELIER_SKIP="<why>" atelier merge`, and tell the thread that started you.
The commit records you and your reason. Do it where the rule costs more than
it protects and a revert would undo a mistake. An independent review stays
worth having, so skip one only when none can be had. Do not act as
`--thread human`.

A finding that does not block, at `defer` or `no action`, needs no line. You
may leave it with a basic reason in the Report.

## Conditional Approval

A reviewer who runs `atelier verdict conditional` approves the item on
condition that you make each fix-now fix its review holds open. No second
round reviews those fixes, so `status` says how many fixes are left to make.

- To fix one, commit the fix after the verdict commit, run
  `atelier respond <finding> --fixed`, and run `atelier merge`. It checks
  that each cited commit follows the verdict and that CI covers the latest
  code.
- Where a condition is wrong, rebut it as above, and run `atelier submit`:
  a fresh reviewer judges a rebuttal, so the item goes back to review.
- Where one is real and not worth building, answer it `--not-built` as
  above; `merge` holds it for your mission's lead.

Merging the base in, or a formatting or CI fix after approval, needs no
new round either: commit it and run `atelier merge`. An edit to the item's
Goal, Ready for review or Scope after approval, or a box left unticked,
holds the merge, and `status` sends you back to `atelier submit`.
`atelier gate <id>` says what still holds the merge.
