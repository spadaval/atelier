---
schema: atelier.item
schema_version: 3
id: atelier-4g40
title: Build an Atelier frontend for the official T3 desktop with Desk-backed project and thread navigation
status: building
mission: null
labels: []
priority: medium
blocked_by: []
implementers:
- 7165f3a4-8e46-43ed-86cf-82ff587314d7
ready: null
trivial: null
caused_by: null
created_at: 2026-12-17T15:33:06.387Z
---

## Goal

Run Atelier in the official desktop's custom frontend slot. Keep the T3 backend and the Desk authority for writes. Build on a pinned official web checkout with small source patches, no injection or private runtime discovery.

## Ready for review

- [ ] The pinned web app builds into a selectable folder without tracking upstream sources. Document install, compatibility, update and recovery.
- [ ] Desk exposes only explicitly opted-in, bounded integration reads across origins. Test positive and negative paths and keep actions same-origin.
- [ ] A user can configure Desks, follow project and thread context, see waiting work, open projects and missions, and navigate records and linked threads.
- [ ] Chat references and draft suggestions work without mutating T3's rendered DOM or sending prompts. Automated checks exercise behavior and a packaged build.

## Scope

Add t3-frontend/, the Desk read boundary, related tests, build and CI documentation. Use a dedicated Atelier workspace, local preferences and manual updates. Keep the existing extension available during validation. Exclude changes to the installed desktop, running Desk instances, user settings and release publication.
