---
schema: atelier.item
schema_version: 3
id: atelier-ddsy
title: Retire the T3 injector and patch build after moving the desktop integration into the T3 fork
status: in_review
mission: null
labels: []
priority: medium
blocked_by: []
implementers:
- 7165f3a4-8e46-43ed-86cf-82ff587314d7
ready: null
trivial: null
caused_by: null
created_at: 2026-12-17T16:36:03.753Z
---

## Goal

Keep the desktop integration in spadaval/t3code so developers edit the actual
web app. Retire the injector and generated web checkout from Atelier.

## Ready for review

- [x] Remove both T3 clients, build scripts, release workflow, descriptors and their CI jobs. Leave the Desk service, embedding protocol, read grants and API types intact.
- [x] Update active documentation and CI selection tests. Check the component map and Desk contract tests.
- [x] Verify a direct fork checkout serves the migrated UI independently of these directories before submission.

## Scope

Atelier cleanup only. Keep historical records and release notes, the Pi
extension and project workflow extensions. The T3 fork owns desktop changes.

## Report

Removed the installed T3 script, the separate checkout and patch build,
their release and CI jobs, and both component descriptors. The Desk server,
embedding protocol, origin grants and response types remain here. Active
instructions point to apps/web/src/atelier in spadaval/t3code. Historical
rollback steps still describe their named checkout.

The routing script passed its fixture cases. The Bun typecheck passed and
atelier check verified three components. The component brief, Desk contract,
configuration, Desk HTTP and prune tests passed. Local prune fixtures needed
Git's initial branch set to master, TMPDIR=/private/tmp to match Git's
canonical paths on macOS, and a 30-second test timeout.

The standalone fork built and served on loopback without either old client.
Eleven unit tests and seven browser tests passed. Vite signed the desktop
endpoints and sent a hot update after an edit in the fork's settings view.
