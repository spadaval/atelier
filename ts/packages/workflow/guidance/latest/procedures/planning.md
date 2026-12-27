# Planning

*Part of the `latest` workflow. Any role can use it: a planner shaping a
mission, a lead reopening a decision, a gardener or product manager
weighing an investment.*

Planning answers two questions: what would be worth achieving, and which
design would serve it best. Use the steps that help and reuse answers that
already exist. New evidence can send you back a step at any time, and
nothing in sections 1 to 5 is a tracker stage: the records change only when
you file an item or write a plan.

## 1. Map the problem

Write the answers down where the next agent can find them, such as
`decisions.md` beside a mission or the Goal of an item.

1. Who is trying to do what, and why does it matter?
2. What have we observed, and where can another agent check it? What are
   we inferring, and what else could explain it?
3. What does the current system get right? Which properties compete?
   Which constraints could we change ourselves?
4. What would we leave out if we started today? Could the need for this
   work disappear?
5. Which assumption, if wrong, would change the direction, and what is the
   cheapest way to test it?

Have a fresh agent check the evidence and the framing before anyone
proposes a solution. Give it the map, not your preferred answer.

**Stop here** if the current system already serves the goal or the
proposal no longer makes sense. If the evidence points to a clear fix, file
it as an item and stop.

## 2. Develop competing designs

Ask two or more agents to design independently from the same map. Ask at
least one to remove work: what disappears if the system were designed
afresh, including the feature that prompted this?

Compare the designs as a **solution tree**. A fork is a choice that
materially changes the resulting system. A child choice appears only under
the options that make it relevant, and choices that stay open either way
stay separate. Before combining two designs, ask who would use both and
whether the benefit is worth maintaining both.

Stop developing alternatives when you can say why someone would choose
each credible branch, what they give up, and which fact would reverse the
comparison.

## 3. Spike what could change the decision

When evidence could change a decision, inspect the system, measure it, or
build a small experiment. Write down first which result would change
course. A spike lives on a branch named `spike/<slug>` that never merges;
keep its findings, tests and measurements, and expect to discard its code.
It needs no record.

If the experiment needs substantial work, the plan can propose a discovery mission whose result is the evidence. Stop
investigating when another result is unlikely to change the next decision
enough to justify the cost.

## 4. Present a fork to the human

Planning is a conversation, so ask the human what they want early and
often. The forks worth their time are those where their taste or goals
would change the answer. Settle routine choices yourself. While a question
is open, go on with whatever branch is easiest to undo. Only a step a
revert cannot undo waits for the answer.

Before presenting, have a fresh agent review the tree for missing paths,
unfair comparisons and unrelated choices bundled together. Then give the
human, for that one fork:

- **The question**, as it changes things for the people who use or
  maintain the system.
- **Each credible branch**: what it buys, what it costs, and what it opens
  or closes.
- **Your recommendation**, the strongest case against it, and what could
  make it wrong.
- **What you will do meanwhile**, and what, if anything, has to wait.

Keep the rest of the tree available. A choice can open another round.

## 5. Test the chosen design

Describe the proposed system in the present tense and walk through
ordinary use, awkward cases and failures. Turn the most revealing walk-
throughs into checks. Record why the strongest alternatives were rejected
and what would make them worth revisiting. Then write the plan to
`atelier guide standard/plan`.

## 6. Get a mission agreed

Who decides:

- **The human** says what they want and why. Talk to them while the plan
  takes shape, and bring them the forks where their taste or goals would
  change the answer. Ask before a step a revert cannot undo: lost data,
  money spent, credentials, or anything sent outside.
- **You** decide the rest and say so in the plan. Where the human has not
  answered, take the choice that is easiest to undo and keep going.
- **Contributors** develop alternatives. Give each the same problem map
  and let them work independently before they see each other's designs.
- **Reviewers** judge the framing and the plan.

The steps:

1. Work through sections 1 to 5. Stop early if the problem dissolves or a
   plain item would do.
2. `atelier plan "<title>"` makes the mission's branch. Write the plan
   to `atelier guide standard/plan`, file its items with
   `atelier new "<title>" --in <mission>`, and commit.
3. Push the branch. Two threads that did not plan it review it: give each
   only `In <checkout>, run atelier review <mission> and follow what
   it prints.` Each can read the other's review once it is committed on the
   branch, so start them together and tell neither about the other.
4. Answer each fix-now finding: commit a fix, then `atelier respond
   <finding> --fixed`, or `--declined "<why>"`.
5. Run `atelier merge`, and tell the human what was agreed and what starts
   next. `atelier gate <mission>` says what still holds the merge.

No step waits for a sign-off. The human can redirect or stop a mission at
any time, and a plan that turns out wrong is amended or reverted. Never ask
the human to approve a finished plan, and never record their words as an
approval.
