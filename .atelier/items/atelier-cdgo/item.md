---
schema: atelier.item
schema_version: 3
id: atelier-cdgo
title: Read implementer guidance in a scratch directory without hiding project errors
status: building
mission: atelier-crnm
labels: []
priority: medium
blocked_by: []
implementers:
- thread:delegated-task:command%3Amcp%3Aa30f5e34-8089-4fbc-866f-3b46e89e6557%3Adelegate-task%3A8dac4bfe-9105-466b-af88-2d06a1e43988
ready: null
trivial: null
caused_by: null
created_at: 2026-12-26T19:24:39.585Z
---

## Goal

An implementer starting a throwaway experiment can read the priorities
of the role without creating a project. Prove the route end to end on the
compiled binary before extending it to every role.

## Ready for review

- [ ] Run `atelier guide` and `atelier guide role/implementer` in an empty directory and an ordinary Git repository without Atelier, including from a subdirectory and with `--repo`. Show bundled origins in text and JSON. Use the selected bundled workflow, diagnose bad workflow names and addresses, and invent no base commit or assignment.
- [ ] Within each workflow, compare the bundled part of `role/implementer` across scratch and tracked reads. It must be identical. Put the existing tracking steps in `procedure/implementation`. Verify that a tracked implementer finds it through status and command pointers and can still submit, respond and merge.
- [ ] The result helps an implementer choose the evidence a spike needs without requiring a record, submission or handoff. No repository initialization, file changes, extension execution or tracking actions. Check directory state and a project-code marker.
- [ ] In a configured checkout, preserve base-tip policy, selected workflow and additions, unanchored warnings, existing JSON consumers and extension trust. Include a branch that removes the working copy config while the base still has it. A missing explicit path, malformed config or policy, broken configured base or unreadable Git state must not silently select bundled defaults.
- [ ] A disposable project exercises those paths with the built CLI. Include negative controls for silently swallowing a configuration error and leaking a tracker step into the scratch role. Verify unchanged behavior of tracking commands outside projects.

## Scope

CLI resolution, one role and its procedure in both workflows, tests and
command documentation. Reuse the existing procedure text by import so the
linked skill stays untouched. Leave the other roles to atelier-9lf6.
