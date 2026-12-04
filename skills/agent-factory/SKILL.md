---
name: agent-factory
description: Use in repositories tracked with Atelier, to plan or shape work, lead a mission, implement an item, review a change or a plan, go over, sweep or reorder a backlog, or garden or audit a repository. It says how to decide; `atelier status` says what to run.
---

# Agent Factory

Run `atelier status` first. If your session started in a different
repository from your task, run it again in the task's checkout.
If `atelier` is not found, or `status` fails
because this is not a Git checkout or has no Atelier config, this is not an
Atelier repository: stop using this skill and do the task directly.

## Your Role

Read one role file, then follow what `status` prints. Where `status` names
your role, read that role's file:

- the implementer of an item: [roles/implementer.md](roles/implementer.md);
- the reviewer of an item or a plan: [roles/reviewer.md](roles/reviewer.md);
- the lead of a mission: [roles/lead.md](roles/lead.md).

Asked to plan or shape work, such as a mission or an item, or to go
over, sweep or reorder the backlog, read [roles/planner.md](roles/planner.md),
whatever `status` suggests you start.

Holding nothing else, read the file of the role your task gives you: a task
to start an item makes you its implementer, and one to lead a mission its
lead. A garden or audit task also reads
[procedures/garden.md](procedures/garden.md). Only a planner works with the
human in conversation; every other started role runs unattended.

## Independent Review

Every non-trivial change is reviewed before it merges by a thread that did
not write it. A change is trivial only when its correctness is evident from
the diff alone, such as a typo; rewording a document is not trivial. An item's
author cannot approve it or settle a disputed item finding.
A planner answers the independent first-round findings and decides whether
the revised plan warrants another look. A reviewer may
approve on conditions (`atelier verdict conditional`): it has judged what
each remaining fix must be, so the implementer makes those fixes and merges
with no second round. A mission's lead
may depart from process rules with `ATELIER_SKIP="<reason>"`.

## Starting Another Thread

Atelier never starts an agent. When a command prints a task for another
thread, start that thread yourself with fresh context, and give it that task
line and nothing else: not a fork of your context, and none of your
reasoning.

- Under T3 Code, `delegate_task` starts a new thread, whatever the provider.
- Under Codex, a subagent from `spawn_agent` is a thread of its own and may
  review. Pass `fork_turns: "none"`; its default copies your
  context.
- Under Claude Code, a subagent from the `Agent` tool runs as your thread and
  is refused.
