---
schema: atelier.item
schema_version: 3
id: atelier-zmho
title: Rewrite the Agent Factory skill for the Bun tool's commands once hosts run it
status: open
mission: atelier-lbf7
labels: []
priority: medium
blocked_by:
- atelier-k2if
- atelier-en75
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-12T14:34:37.130200414Z
---

## Goal

Agents on hosts that run the Bun tool read guidance that matches its commands. The skill is linked into every project from this repository, so it changes only once hosts run the Bun tool; until then it must keep matching the installed 0.10.0 tool.

## Done when

- [ ] `skills/agent-factory` is a small discovery skill that names the Bun commands and sends the agent to the role, procedure and standard texts the tool prints, with no command the Bun tool refuses.
- [ ] The workflow sections of `AGENTS.md` describe the Bun commands.
- [ ] A test fails when the skill or `AGENTS.md` names a command the built `atelier` refuses.

## Scope

`skills/`, `AGENTS.md` and the workflow guidance in `ts/packages/workflow`. Start only after the hosts have installed the Bun tool (atelier-en75 or its successor).
