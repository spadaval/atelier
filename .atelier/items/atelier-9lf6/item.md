---
schema: atelier.item
schema_version: 3
id: atelier-9lf6
title: Give five roles their own perspective and bring in procedures with the assignment
status: building
mission: atelier-crnm
labels: []
priority: medium
blocked_by:
- atelier-cdgo
- atelier-zmho
implementers:
- thread:delegated-task:command%3Amcp%3A402aa4a8-093a-412d-a741-18fe75bf371b%3Adelegate-task%3A9c54754a-8f5e-47ad-8eae-30ac0e8b8c28
ready: null
trivial: null
caused_by: null
created_at: 2026-12-26T19:25:04.125Z
---

## Goal

Make common engineering judgment and the five role perspectives available
independently. A tracked agent can find the next procedure without reading
other roles. A scratch agent can use the same perspective on its own.

## Ready for review

Use the shortest delivery supported by available evidence. Retain
current defaults where comparisons are inconclusive or unrun. Compare
handoffs before and after the split using the cases in architecture.md.
Exercise planner, lead, implementer, reviewer and gardener on
both workflows, including a task with no record yet. Retain latest product
stewardship and the distinct gardening scopes. Show how a shared platform
fault reaches a lead, a disputed fact reaches a fresh reviewer and a scope
decision stays with the outcome owner. Record what remains on demand.

## Scope

Complete both catalogs as specified in architecture.md, including
`standard/engineering`, `role/gardener` and the lead, review and planning
procedures. Update the server's default planning prompt in this release.
Move bundled sources off the installed skill tree. Update guidance,
pointers, related documentation and their consumers together, including
compiled tests, component watches, CI selection and current eval fixtures.
Keep the old installation usable until atelier-z3ka. Preserve prior
review scales and independent review even if new prose is withheld.
