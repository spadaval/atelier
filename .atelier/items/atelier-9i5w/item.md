---
schema: atelier.item
schema_version: 3
id: atelier-9i5w
title: Read real Atelier work and orient a thread from one typed TypeScript model
status: building
mission: atelier-lbf7
labels: []
priority: medium
blocked_by: []
implementers:
- thread:delegated-task:command%3Amcp%3A966b00be-31b9-48a4-a051-2265a912e027%3Adelegate-task%3A38cecab5-3178-486f-8355-d594a23c3e33
ready: null
trivial: null
caused_by: null
created_at: 2026-12-12T03:52:37.717298080Z
---

## Goal

Give agents and human clients one reliable account of work in a Git repository.

## Done when

- [ ] An executable TypeScript and Effect CLI reads v3 item, mission and review records at committed revisions, including legacy checklists and merged states. It orients a thread on its own work and across a mission, with a structured interface for other clients.
- [ ] Compare against the current tool on real project history and include reproducible fixtures for branch precedence, proposals, blockers, inactive missions, roles and invalid data. Distinguish unresolved decisions from readiness.
- [ ] A locked Bun install, type check, tests and executable build run from a fresh checkout. Record the shared API and give downstream items a usable entry point.
- [ ] Use the baseline in decisions.md and record binary versions and branch fixtures.

## Scope

Land beside the current CLI until cutover. Keep repository-specific interpretation out of client renderers.
