---
schema: atelier.item
schema_version: 3
id: atelier-8ich
title: Let agents plan, claim, submit and independently review work through the new CLI
status: building
mission: atelier-lbf7
labels: []
priority: medium
blocked_by:
- atelier-9i5w
implementers:
- thread:delegated-task:command%3Amcp%3A92b205c9-eceb-4fcb-a632-12735304ff40%3Adelegate-task%3Aee88d630-1556-4982-8318-37c38726e045
ready: null
trivial: null
caused_by: null
created_at: 2026-12-12T03:52:37.860326432Z
---

## Goal

Make mission planning, assignment, review and completion real operations on durable shared records.

## Done when

- [ ] Exercise new and existing projects through an actual mission and a standalone item, including distinct plan authorization, lead, implementation and review responsibilities. Preserve intent, design, evidence, omissions and recoverable handoffs.
- [ ] Persist independent review writeups and answers. Test changes, resubmission, prior findings, conditional approval, competing claims, wrong actors, stale submissions and unfinished outcomes. Show the next useful action to each agent.
- [ ] Test historical decisions, malformed inputs and deliberate negative controls. Supply the commands and typed operations needed by the delivery and workflow items.
- [ ] Exercise allocation on unmerged branches (atelier-jk0s), agent session hooks, Pi and the existing handoff-guard interface.

## Scope

Use existing Git-backed data where possible. Coordinate command registration and integration tests with the lead.
