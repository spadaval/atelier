---
schema: atelier.item
schema_version: 3
id: atelier-zmho
title: Rewrite the Agent Factory skill for the Bun tool's commands once hosts run it
status: open
mission: atelier-crnm
labels: []
priority: medium
blocked_by:
- atelier-pm0z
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

## No longer blocked (2026-12-26)

The home host, whose installed tool goes with the linked skill, runs the Bun
0.13.0 since 2026-12-24, and astromech's CI builds 0.13.0. The work host has
not been through the cutover: it keeps its older tool, skill and records
until atelier-7w9s converts it, so it does not hold this back. atelier-pm0z
changes the checklist's name in the same skill, so whoever starts either
should look at the other first.
