---
schema: atelier.item
schema_version: 3
id: atelier-8kyf
title: Run TypeScript against project workflows and helpers with atelier eval
status: building
mission: atelier-ghx8
labels: []
priority: medium
blocked_by:
- atelier-dz9w
implementers:
- thread:delegated-task:command%3Amcp%3A08fa7152-add3-4691-acec-c9532a2430a6%3Adelegate-task%3A6b82e765-9e90-49eb-aee7-2b08f369d474
ready: null
trivial: null
caused_by: null
created_at: 2026-12-14T18:45:18.085408794Z
---

## Goal

An agent can use the supported CLI to write a few lines of TypeScript
against the public core or reuse a project helper. Read the mission's
delivery contract and decisions. Use the same API as an external caller.

## Done when

- [ ] Support atelier eval with inline expressions, statement sequences and --file script.ts, with or without an item ID. Provide typed item and collection access, workflow inspection, actor and ordinary named project exports. Show a helper that calls an imported project function, an item-specific write and a script operating on multiple items. Document result display, bindings, collisions and exit statuses. Provide usable diagnostics for unknown IDs, syntax and runtime errors and refusals.
- [ ] Run the built executable in a disposable project outside the source tree. Resolve the public API and transitive local project imports there without requiring this workspace on disk. Use the existing trust boundary. Verify with a marker that no untrusted project module ran. Demonstrate the accepted base wins over branch and dirty helper edits. Document the difference between the accepted project and caller-specified code, which runs with the user's process privileges. Do not enable automatic execution in existing commands.
- [ ] Verify successful writes survive a later uncaught refusal or exception and remain visible from a new process. Show an ordinary caught refusal and a read-only script. Invalid items stay inspectable and require manual repair. Do not stage, commit or publish user changes automatically.
- [ ] Update command help, relevant product and TypeScript guidance and tests. Distinguish the opt-in command from installed v3 behavior. Run typechecks, affected tests and atelier check. Exercise standalone execution through existing CI or a build host for heavy builds.

## Scope

Implement the CLI, trusted project loader, evaluation environment and
necessary core integration. Keep normal v3 behavior. Synchronous work
is sufficient. No new operations layer, client rollout, releases, live
migration or host changes. Leave Agent Factory and AGENTS.md intact.
Stop at atelier submit and return the reviewer task to the lead.
Do not delegate or merge.
