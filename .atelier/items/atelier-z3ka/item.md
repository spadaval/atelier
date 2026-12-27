---
schema: atelier.item
schema_version: 3
id: atelier-z3ka
title: Retire the installed Agent Factory skill without losing any readers
status: building
mission: atelier-crnm
labels: []
priority: medium
blocked_by:
- atelier-9lf6
implementers:
- thread:delegated-task:command%3Amcp%3Abc92a832-32a1-4273-936a-52622111bf6d%3Adelegate-task%3A40ec96cc-822c-4491-a3df-37daf1c33889
ready: null
trivial: null
caused_by: null
created_at: 2026-12-26T19:25:12.246Z
---

## Goal

An agent can start work with one short discovery instruction and no
installed Agent Factory skill. Keep every affected reader able to find
the guidance it needs, including people working outside an Atelier project.

## Ready for review

After atelier-9lf6, the lead enumerates active installations and readers
and installs the release containing the split. Demonstrate the command,
migration and undo on the maintained home setup. Run a fresh scratch
task, a configured engineering handoff and a non-engineering feedback
task. Record the starting prompt and guide reads without private content.
Reproduce the Codex setup in atelier-5zmb. Put the explicit request to
start fresh agents for assigned handoffs in the applicable AGENTS.md.
Show a Codex agent starting the reviewer named by submit without asking
in the `sol` setup on a no-skill `loop` fixture with that instruction.
Keep the original fixture as a control. Record the result against
atelier-5zmb.
Keep the pinned bridge if the handoff cannot be demonstrated.

## Scope

Update active references, installation docs and global discovery in their
own homes. Coordinate changes in other repositories through their own
workflows. Preserve personal and project rules for their original audience.
After verifying the live switch, remove `skills/agent-factory/` from
the repository with the remaining test and CI consumers listed in
architecture.md. Keep the previous pair available for rollback. Report
unreachable hosts explicitly. Work-host conversion stays with atelier-7w9s.
