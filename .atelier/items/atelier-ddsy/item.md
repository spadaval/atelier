---
schema: atelier.item
schema_version: 3
id: atelier-ddsy
title: Retire the T3 injector and patch build after moving the desktop integration into the T3 fork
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
created_at: 2026-12-17T16:36:03.753Z
---

## Goal

Keep the desktop integration in spadaval/t3code so developers edit the actual
web app. Retire the injector and generated web checkout from Atelier.

## Ready for review

- [ ] Remove both T3 clients, build scripts, release workflow, descriptors and their CI jobs. Leave the Desk service, embedding protocol, read grants and API types intact.
- [ ] Update active documentation and CI selection tests. Check the component map and Desk contract tests.
- [ ] Verify a direct fork checkout serves the migrated UI independently of these directories before submission.

## Scope

Atelier cleanup only. Keep historical records and release notes, the Pi
extension and project workflow extensions. The T3 fork owns desktop changes.
