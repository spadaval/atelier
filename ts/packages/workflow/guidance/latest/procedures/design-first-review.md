# Design-first review

*Part of the `latest` workflow. `procedure/review` still applies; this
changes the order you read in.*

The author's checklist and report can narrow your thinking before you have
your own view. Form that view first, then test the author's evidence
against it.

## An item

1. Read the Goal, the Scope and the mission's Outcome, which
   `atelier review <id>` prints. Do not read the checklist, the
   report or the diff yet.
2. Write down the simplest system that would meet the goal, and the part
   of a likely change you would challenge even if every test passed.
3. Read the change and the author's evidence (`atelier brief <id>
   --details`). Compare them with your sketch. Try to disprove the most
   consequential claim.

## A plan

1. Read the Why, the Outcome and the Success criteria. Write down what
   would have to be true for the mission to succeed and the cheapest way
   to show it.
2. Only then read the proposed system, its alternatives and its items, and
   check whether they get there.
3. Check that the plan is easy to undo: which steps a revert could not
   undo, and whether the plan asks the human before those and only those. A
   plan that waits for a sign-off anywhere else has a defect.

In round 1 the other reviewer's file is on the same branch, with its
writeup once it gives its verdict, and nothing stops you reading it. Write your
own assessment before you open it, and say in your Summary whether you read
it before your verdict. A planner who sees that both reviews were written
blind can weigh agreement between them as independent.
