---
schema: atelier.item
schema_version: 3
id: atelier-z3ka
title: Retire the installed Agent Factory skill without losing any readers
status: open
mission: atelier-crnm
labels: []
priority: medium
blocked_by:
- atelier-9lf6
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-26T19:25:12.246Z
---

## Goal

An agent can start work with one short discovery instruction and no
installed Agent Factory skill. Keep every affected reader able to find
the guidance it needs, including people working outside an Atelier project.

## Ready for review

After atelier-9lf6, the lead enumerates active installations and readers
and names the version being exercised. Demonstrate the installed command,
migration and undo on the maintained home setup. Run a fresh scratch
task, a configured engineering handoff and a non-engineering feedback
task. Record the starting prompt and guide reads without private content.
No task should depend on a dangling skill link or a second copy of a role.

## Scope

Update active references, installation docs and global discovery in their
own homes. Coordinate changes in other repositories through their own
workflows. Preserve personal and project rules for their original audience.
Retire the installed entry only after its readers have moved. Report
unreachable hosts explicitly. Work-host conversion stays with atelier-7w9s.
