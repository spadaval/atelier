---
name: atelier
description: Use in repositories tracked with Atelier's TypeScript tool, `atelier-next`, to find your role, the next command, and the guidance for planning, leading, implementing, reviewing, product stewardship, backlog work or gardening. `atelier-next status` says what to run; `atelier-next guide` says how to decide.
---

# Atelier

Run `atelier-next status` in the task's checkout. It says who you are, what
you hold, the next command, and which guidance fits each role you hold.
Every lifecycle command prints the same pointers after it acts. If
`atelier-next` is not installed, use the `agent-factory` skill and
`atelier status` instead. If `status` says this is not an Atelier
repository, do the task directly.

## Guidance

`atelier-next guide` lists the roles, procedures and standards this
repository's workflow serves, and where each comes from: the bundled
workflow, or the project's own files under `.atelier/guidance/`.
`atelier-next guide <address>` prints one, such as `role/lead` or
`procedure/planning`. Read the one a command points you at, when it points
you at it.

You can ask for a role or procedure before any record exists. Asked to plan
or shape work, steward the product, go over the backlog or garden the
repository, read the role `status` lists for a thread holding nothing, and
follow it.

## Independent review

A thread that did not write a change reviews it. When a command prints
`Task: <line>`, start a fresh thread and give it that line and nothing
else: not a fork of your context, and none of your reasoning.

- Under T3 Code, `delegate_task` starts a new thread, whatever the
  provider.
- Under Codex, `spawn_agent` with `fork_turns: "none"` starts one.
- Under Claude Code, a subagent from the `Agent` tool runs as your thread,
  and a review from it is refused.
