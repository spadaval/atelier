---
schema: atelier.item
schema_version: 3
id: atelier-7wah
title: Deliver planning, review, checkpoint, stewardship and gardening guidance through the latest workflow and a minimal discovery skill
status: building
mission: atelier-lbf7
labels: []
priority: medium
blocked_by:
- atelier-svrd
implementers:
- thread:delegated-task:command%3Amcp%3Adfd0b7ae-c174-43ae-9944-4cf45f5aac28%3Adelegate-task%3A3a795f96-6e2b-4c12-b57a-8e7779ba63ad
ready: null
trivial: null
caused_by: null
created_at: 2026-12-12T05:40:13.475329488Z
---

## Goal

Give agents the methodology the mission calls for from `atelier-next`, on demand and at the moment it is useful, so the skill an agent loads needs little more than discovery. atelier-svrd built the mechanism (bundled `default` and `latest` workflows, project guidance, trusted extensions, `guide`, `brief` and `validate`); this item supplies the content and wires it into the commands that already know the task.

## Done when

- [ ] The `latest` workflow serves roles, procedures and standards for planning (problem map, divergent designs and a solution tree, spikes, presenting a fork to the human), design-first review of items and plans, the lead's work and mission checkpoints with a fresh architect, product stewardship, backlog work and gardening. A reviewer's brief accounts for round-1 plan reviewers being able to read each other's committed review.
- [ ] `status`, `submit`, `review` and `lead` point at the role and brief that fit the caller, and an agent can ask for a role or procedure when no record exists yet. Each is exercised in a disposable repository: a design-first review, a planning fork with a spike, a mid-mission checkpoint and a gardening investigation that leads back to an item, with no mandatory new tracker stage.
- [ ] `docs/product.md` and `docs/product/agent-factory.md` carry the product and model thinking from the human's drafts (the lead holds them) as the final decisions read: the human owns direction and authorizes commitments, agent review judges work, the lead owns the technical outcome, product management and gardening are continuing responsibilities.
- [ ] A minimal discovery skill exists for the new tool, and `skills/agent-factory` keeps working for the installed Rust tracker until atelier-k2if retires it.

## Scope

Content and wiring only; the mechanism and its trust rules are atelier-svrd's. Port what still applies from `skills/agent-factory` instead of duplicating it. No new lifecycle state.
