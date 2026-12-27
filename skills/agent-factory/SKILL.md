---
name: agent-factory
description: Use in repositories tracked with Atelier, to plan or shape work, lead a mission, implement an item, review a change or a plan, go over, sweep or reorder a backlog, or garden or audit a repository. `atelier guide` says how to decide; `atelier status` says what to run.
---

# Agent Factory

Run `atelier status` first. If your session started in a different
repository from your task, run it again in the task's checkout.

If `atelier` is not found, or `status` says that this is not a Git
repository, has no commit, or has no `.atelier/config.toml`, the project is
not tracked with Atelier. Stop using this skill and do the task directly,
with no tracker commands, records or handoffs. Any other failure is a fault
in a tracked project: report it, and do not work around it.

## Your Role

`atelier guide <address>` prints the guidance this project selected, with its
own additions, and `atelier guide` lists every address. `status` and the
commands name the ones for what you hold. Read one role, then follow what
`status` prints:

- the implementer of an item: `atelier guide role/implementer`, and
  `procedure/implementation` where the list has it;
- the reviewer of an item or a plan: `atelier guide procedure/review` where
  the list has it, and `atelier guide role/reviewer` where it does not;
- the lead of a mission: `atelier guide role/lead`, and `procedure/lead` where
  the list has it.

Asked to plan or shape work, such as a mission or an item, or to go
over, sweep or reorder the backlog, read `atelier guide role/planner`, and
`procedure/planning` where the list has it, whatever `status` suggests you
start.

Holding nothing else, read the role your task gives you: a task to start an
item makes you its implementer, and one to lead a mission its lead. A garden
or audit task reads `atelier guide procedure/garden`, and `role/gardener`
where the list has it. Only a planner works with the human in conversation;
every other started role runs unattended.

`atelier` 0.13.0 carries an older copy of the default guidance, which names
commands it refuses. Where a guide's first line names a file under
`skills/agent-factory/`, such as [roles/lead.md](roles/lead.md), read that
file beside this one in its place. Text the guide prints after it is the
project's own, and still applies.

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
