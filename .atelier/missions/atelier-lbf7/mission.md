---
schema: atelier.mission
schema_version: 3
id: atelier-lbf7
title: Rewrite Atelier in TypeScript and Effect with bundled, extensible workflows
status: open
labels: []
lead: thread:delegated-task:command%3Amcp%3Ad287ca6e-aac7-47e2-9a22-170662f725ce%3Adelegate-task%3Af33da437-46c3-4975-9036-2af0cddbfd6f
planners:
- f8cbc84e-4376-4c18-ad6e-b4a7fe1b9116
created_at: 2026-12-12T03:52:09.295140940Z
---

## Why

The human asked on 2026-12-11 for the TypeScript and Effect rewrite after trying the architecture on real work. Atelier should let one person and agents discover what to build, deliver it independently, and keep improving the project. Too much attention goes to navigating the tracker and reconciling advice scattered across commands, skills and repositories. The same information should orient the agent doing the work and the human supervising it.

## Outcome

Atelier is a Bun application with a shared TypeScript and Effect model. A new project gets an opinionated engineering workflow with minimal setup. Existing projects keep their Git records. An agent can find its responsibilities, plan competing solutions, deliver reviewed work and follow up across missions. A human can see what needs a decision in Desk. A project can change guidance and add validation without forking Atelier. The current Rust tracker can be replaced without requiring a second runtime stack.

## Success criteria

- Compare item identities and states, blockers, human decisions and next actions on real v3 histories and on synthetic live branches. Explain differences. Read historical records without rewriting them.
- In a disposable repository, start from setup and a proposed mission. Demonstrate independent plan review, assignment, implementation, request for changes, a second verdict, integration, verification and a mission result. Exercise a standalone item too. Demonstrate recovery from interruption, contention and a stale head. Verify that plan authorization, changes requested, unresolved objections and human questions reach their decision makers and that the Desk stop action works.
- Exercise the same tasks with no customization, the bundled latest workflow and a trusted project extension in the distributed build. Show where each instruction comes from. Confirm self-review, missing proof, unresolved objections and failed checks cannot silently pass. Confirm a proposed policy edit cannot relax its own review.
- Demonstrate a design-first review, a planning fork with a spike, a mid-mission checkpoint and a gardening investigation that leads back from an observation to real work. The agent can choose procedures without a mandatory new tracker stage.
- Verify the Desk and T3 client against the replacement backend and existing contracts. Run CI for the replacement, including the CLI, cross-repository history fixtures and a clean install outside the source tree. Rehearse a cutover and rollback on copies. Document intentional differences and untested paths.
- Test the final assembled result independently. Mechanical tests demonstrate behavior. No claim about better model judgment follows from replaying historical verdicts.

## Scope

Land an executable slice in atelier-9i5w. Develop live lifecycle operations in atelier-8ich and the methodology in atelier-svrd in that order. Integrate Git and forge delivery in atelier-2463, then use those operations in the replacement Desk service in atelier-9gat. Complete the switch and remove the old implementation in atelier-k2if. Adapt these assignments as evidence arrives. Keep existing tools usable while the replacement develops.

## Authority

The lead can simplify or remove tracker mechanics, reorganize packages and revise assignments. Keep independent review, shared memory, Git-backed ownership, continuity of intent, explicit limits on human delegation and safe delivery. Handle reversible engineering decisions independently. Surface consequential tradeoffs while they can still change. New commitments, credential changes, external spend and irreversible data loss require human direction.

No autonomous agent launcher, generic workflow language or new item taxonomy is required. Do not deploy, tag a release, replace installed host tools, migrate other repositories or publish private conversations. Ordinary reviewed Atelier branches and pull requests in this project are in scope.

## Plan responses

- 1-ir6t.1: fixed in b015c6221f715d86aac32596bde7906302ce67c7
- 1-ir6t.2: fixed in b015c6221f715d86aac32596bde7906302ce67c7

## Result
