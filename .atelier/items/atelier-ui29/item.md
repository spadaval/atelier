---
schema: atelier.item
schema_version: 3
id: atelier-ui29
title: Read a project’s published programs and linked inquiries from the Desk
status: building
mission: null
labels: []
priority: medium
blocked_by: []
implementers:
- mcp:launch:e9fd244112c42dcde85e76e38a0073026a3389a12d8f90eb1edace5496b91051
ready: null
trivial: null
caused_by: null
created_at: 2026-12-18T03:02:06.587Z
---

## Goal

Let someone returning to a connected project see what a published program is exploring, why it paused and which questions, experiments, decisions and missions belong to it.

## Ready for review

- [ ] A typed GET /api/programs?repo= response reads standard opt-in programs at the served repository's accepted base and distinguishes unavailable, unpublished, empty and incomplete results.
- [ ] Only validated summary fields and safe links leave the Desk. A read never runs project code or follows paths from the request or records.
- [ ] Tests cover real workflow records, broken or missing data, privacy, repository selection, the read-origin gate and the JSON contract. Document how to publish and read the summaries.

## Scope

The TypeScript Desk, its shared API types, and any pure workflow reader it needs. No client UI, new write operation, deployment or changes to served projects.
