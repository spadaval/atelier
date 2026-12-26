# Gardening investigation

*Part of the `latest` workflow. It replaces the default garden run. It
needs no record until it finds work worth doing, and a gardener holds none
of its own.*

An investigation starts from an observation, such as a recurring review
finding, a slow step, a rule agents keep working around, or a change ahead
that will strain the design. It ends in one of three places: real work
filed as items, a proposed mission, or a written reason to leave things
alone.

## 1. Pick what matters

Start from the work the team expects to do and the properties it must
protect. A component's maturity, the cost of its failure and its likely
future can point in different directions. Choose the observation whose
cause, if fixed, would most change later work.

## 2. Trace it to examples

Find specific cases. `atelier patterns` counts which paths and components
merged items changed most often and how many of those items needed more
than one review round, and names for each an item to inspect and a
smoother one to compare it with; it prints the `--at <tip>` command that
reproduces every count, so cite that. `atelier log [<id>]` lists the
record commits behind an item or a mission, and each item's reviews,
Report and `### Responses` show what went wrong and what was fixed. Read
the code and, where you can, the threads of the agents who did the work.
A count of rounds says how a review went, not why: what you conclude
about a cause comes from the cases you read.

Nothing private goes into a record: no copied transcript, no home path, no
personal detail. Name a thread by its ID and describe what happened in
your own words.

## 3. Test competing explanations

When the cause is unclear, write down at least two explanations and the
evidence each predicts. Two modules that change together might duplicate a
rule, or an awkward fixture might force edits to both; each suggests a
different experiment. Run the cheapest one that tells them apart.

## 4. Decide what to change

Use `procedure/planning` for a consequential choice, and include leaving
the system alone. Weigh the cost of the transition, the ongoing cost to
everyone affected, and what else the effort could buy. For a change to
shared guidance, try the old and new instructions on past tasks where you
can: does a fresh agent now handle the case that went wrong, and does it
still handle the cases that went right?

## 5. File the work

File what you will do as ordinary items with `atelier new "<title>"`
on a backlog branch, with the evidence in the Goal, and pick them up. Carry
each through to a verified result, with independent review. Work too large
for an item becomes a mission, planned as any other. A bug you found but
will not fix is filed too.

Do it, make it easy to revert, and tell the human what you did. Ask first
only before a step a revert cannot undo: lost data, money spent,
credentials, or anything sent outside. Coordinate any change that touches an
active mission with its lead.

## 6. Check that it helped

If the decision depends on later evidence, file a follow-up item that says
what effect to expect and when to check it: after the next release, how
often did the new check catch a real mistake, and how much waiting did it
add? When you survey the project, revisit open follow-ups and keep, revise
or undo the change.

Put lasting knowledge where the next agent will need it: if two similar
modules stay separate on purpose, the architecture documentation says why
and what would warrant revisiting it.
