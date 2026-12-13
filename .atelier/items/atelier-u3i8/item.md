---
schema: atelier.item
schema_version: 3
id: atelier-u3i8
title: Try a real Atelier review through a project workflow and a fixed lifecycle
status: building
mission: atelier-ghx8
labels: []
priority: medium
blocked_by: []
implementers:
- thread:delegated-task:command%3Amcp%3A1b97153b-cc88-49d0-91cb-3f766a065c09%3Adelegate-task%3Ad58de7a7-d8f8-4156-9dfb-43f0949cad6a
ready: null
trivial: null
caused_by: null
created_at: 2026-12-13T07:02:45.475972310Z
---

## Goal

Let an author change a review rule and follow a real change between two agents. Build a thin slice of both designs in architecture.md against the same scenario. Write the consuming examples before extracting shared code.

## Done when

- [ ] An external fixture typechecks against the public imports. A single command drives the default, latest and custom variants using real Git and the standalone CLI.
- [ ] From another checkout, a reviewer discovers the allowed action, records a full assessment of a specific change and sees why an invalid action fails. Show the YAML diff and an independent read of the result.
- [ ] Tests distinguish adding a rule from replacing one. A proposed edit to a local import cannot judge itself. Demonstrate normal trusted execution and honest historical inspection with no project code.
- [ ] Publish the fixture runner, the preset source and a comparison of exceptions each design needed. Identify what is still simulated.

## Scope

Use disposable repositories. Keep imports, typed records and operations as small as this slice allows. Keep the production CLI and live records usable. Coordinate the runner contract with both following trials.
