---
schema: atelier.mission
schema_version: 3
id: atelier-crnm
title: Give agents portable role guidance from Atelier, even outside a repository
status: open
labels: []
lead: mcp:launch:fec49bbe8fd284ff13397b9e7db8a5debb5d30a2aa8e369f7ff7665f062605c0
planners:
- 238e7073-5427-4678-82c0-9e11221341e6
ready: null
created_at: 2026-12-26T19:23:31.790Z
---

## Why

On 26 December 2026 the project owner asked us to plan the move from the
installed Agent Factory skill to Atelier. “A spike is just a standard
`implementer` role task.” Today the same agent loses its guidance outside
a repository. Inside one, a direct skill read can miss the project's
chosen workflow. We also mix the priorities of a role with the commands
for running an assignment.

The owner described role philosophy as “nudges for busy/overwhelmed
agents”. A gardener and an implementer may write the same repair for
different reasons. The writing spike found no clear gain from loading
longer role text. Preserve the judgment and test how much needs to reach
each agent. The owner also asked us to “provide a way for projects to
override if they really want to.” No local project inspected in review
needed replacement yet. Keep that work separate from role delivery.

## Outcome

An agent can get a useful perspective from `atelier guide role/implementer`
anywhere the CLI is installed. A tracked assignment supplies the strategy,
procedure and standards it needs. Projects can extend or deliberately
replace the defaults. A short instruction can replace the installed skill
without losing the independent challenge of a reviewer or the engineering
principles now scattered across instructions.

## Success criteria

- The compiled CLI lists and reads planner, implementer, gardener, lead
  and reviewer, plus common engineering guidance, outside Git, inside a
  plain repository and in both configured workflows. Text and JSON show
  where the answer came from. Disposable fixtures show no writes or
  project code execution on a guide read. Broken configured projects
  remain visible as errors.
- On the accepted base, an existing addition still appends, an explicit
  replacement affects only its address, and a branch changing policy
  cannot choose its own review guidance. Tests demonstrate this through
  the CLI and preserve the unanchored warning and extension trust rules.
- A fresh scratch task finds its role without starting tracked work. In
  a configured fixture, trace a planner, lead, implementer and independent
  reviewer through their handoffs, including a disputed finding. Show a
  gardener can investigate and improve a shared problem without taking a
  pending feature. No role requires reading all the others.
- Publish reproducible comparisons and distinguish observed results,
  unrun cases and what the evidence justifies. Keep the existing review
  scales and retain the proven review path where evidence for new
  guidance is weak. An agent can use a shared method without acquiring
  another role's assignment.
- On the maintained home setup, fresh agents find the right guides after
  the skill is unlinked. Inventory callers, verify the installed version,
  exercise rollback and check that feedback guidance still reaches a
  non-engineering caller. Record the results without private settings.
  The build, active evaluations and prompts have no dependency on the
  retired installation.
- Show `atelier check`, applicable Bun tests and typecheck, the compiled
  CLI smoke cases, deterministic eval fixtures and repository CI passing
  on the delivered work. Report separately what the trials cannot show,
  including long-term judgment, UX quality and untested hosts.

## Scope

### Start now

- [Portable implementer guide](../../items/atelier-cdgo/item.md) proves the
  whole read path on the built tool.
- [Bun discovery bridge](../../items/atelier-zmho/item.md) isolates the
  live skill from checkout changes and fixes commands and checklist
  wording in one pass. It absorbs atelier-pm0z.

### Delivery

- After the portable slice, [project overrides](../../items/atelier-xusp/item.md)
  and [behavioral comparisons](../../items/atelier-0tvd/item.md) can proceed
  independently. Neither blocks the split.
- [Role and procedure split](../../items/atelier-9lf6/item.md) needs the
  portable read and discovery bridge. Use available results, keeping
  the current defaults where the evidence is missing. Keep the shared
  rationale in product documentation and actionable advice with each role.
- [Installation and retirement](../../items/atelier-z3ka/item.md) moves
  callers, checks the fresh experience and removes the old entry point.

See [decisions](decisions.md) and [integration boundaries](architecture.md).
Leave the design skill and Astromech changes to later work. No new tracker
seats, permission system, lead-review refusal, work-host conversion or
adoption of programmable engineering workflows. Preserve the current
product manager guidance.

## Authority

The lead may change the implementation and shrink what loads by default
as evidence arrives. Keep product direction with the owner. Ask about a
changed deliverable while alternatives are live and continue unaffected
work. No formal sign-off. Independent review stays.

This plan authorizes no new model spend. Use deterministic fixtures first.
For live comparisons, use only existing authorized capacity. State the
decision and total up front. Limit the first trial to one matched pair
per decision. Expand only when a result could change the choice. If capacity
is unavailable or uncertain, publish the fixtures and unrun cases, keep
unproven prose optional and continue the split. Keep the working entry
point until actual handoffs have been demonstrated.

Use reversible trials and ordinary repository delivery. Stay within
authorized model, host and publishing access. Before an irreversible
step involving loss, new spend, credentials or external disclosure,
obtain explicit permission or verify restoration where that can undo the
loss. Do not publish personal instructions, paths, raw prompts or private
records. No changes to a separate installation without its own access and
scope.

## Result

## Plan responses

- 1-dhls.1: fixed in dd3f6b9f3b1d54ba5f4062fedb36d5df40ae0f3e
- 1-dhls.2: fixed in dd3f6b9f3b1d54ba5f4062fedb36d5df40ae0f3e
- 1-dhls.3: fixed in dd3f6b9f3b1d54ba5f4062fedb36d5df40ae0f3e
- 1-dhls.4: fixed in dd3f6b9f3b1d54ba5f4062fedb36d5df40ae0f3e
- 1-zmou.1: fixed in dd3f6b9f3b1d54ba5f4062fedb36d5df40ae0f3e
- 1-zmou.2: fixed in dd3f6b9f3b1d54ba5f4062fedb36d5df40ae0f3e
- 1-zmou.3: fixed in dd3f6b9f3b1d54ba5f4062fedb36d5df40ae0f3e
- 1-zmou.4: fixed in dd3f6b9f3b1d54ba5f4062fedb36d5df40ae0f3e
- 1-zmou.5: fixed in dd3f6b9f3b1d54ba5f4062fedb36d5df40ae0f3e
- 1-zmou.6: fixed in dd3f6b9f3b1d54ba5f4062fedb36d5df40ae0f3e
