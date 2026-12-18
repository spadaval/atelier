---
schema: atelier.item
schema_version: 3
id: atelier-ui29
title: Read a project’s published programs and linked inquiries from the Desk
status: approved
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

- [x] Only loopback listeners serve discovery and detail. A local allowlist can include a workflow-only checkout without adding it to other Desk routes. The ordinary repository summary gives the tracker slug when known.
- [x] A typed GET /api/programs?repo= response reads standard opt-in programs at the served repository's accepted base and distinguishes unavailable, unpublished, empty and incomplete results.
- [x] Only validated summary fields and safe links leave the Desk. A read never runs project code or follows paths from the request or records.
- [x] Tests cover real workflow records, broken or missing data, privacy, repository selection, the read-origin gate and the JSON contract. Document how to publish and read the summaries.

## Scope

The TypeScript Desk, its shared API types, and any pure workflow reader it needs. No client UI, new write operation, deployment or changes to served projects.

## Report

A local integration can discover opted-in projects and resume a program, including a program in a checkout without v3 records. The Desk uses the listener's bind address to keep both reads off the network. The regular repository index now gives clients the tracker slug.

Only the local Desk's `[[program_repos]]` list opts a checkout in. An explicit branch selects its local tip. Otherwise Atelier resolves the accepted base. The reader uses Git objects and the bundled workflow definitions. It shares schema validation and link checks with the store and never opens a project module or a body. Incomplete results have a warning flag. The limits and the publication boundary are in docs/architecture/desk.md.

A loopback bind allows local processes. Keep the endpoint behind authenticated integration access when connecting remotely. The path filter cannot detect arbitrary secrets in published summaries.

The frozen install, typecheck and 125 tests passed across the core reader, workflow suite, Desk configuration, program reads, Desk reads and JSON contract. A disposable Desk serving synthetic records on two local addresses returned 200 on 127.0.0.1 and 404 on 127.0.0.2 for both program reads. Ordinary discovery worked on both without listing the private checkout. No live service or project configuration changed.

I reproduced review finding 1-dk2c.1 before merge. A whitespace-only type cannot identify an unrelated workflow, so the reader now flags that record as incomplete. A new route test failed before the fix and passed afterward. The updated run passed all 126 tests and both listener checks.
