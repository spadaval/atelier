---
schema: atelier.item
schema_version: 3
id: atelier-7wah
title: Deliver planning, review, checkpoint, stewardship and gardening guidance through the latest workflow and a minimal discovery skill
status: approved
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

- [x] The `latest` workflow serves roles, procedures and standards for planning (problem map, divergent designs and a solution tree, spikes, presenting a fork to the human), design-first review of items and plans, the lead's work and mission checkpoints with a fresh architect, product stewardship, backlog work and gardening. A reviewer's brief accounts for round-1 plan reviewers being able to read each other's committed review.
- [x] `status`, `submit`, `review` and `lead` point at the role and brief that fit the caller, and an agent can ask for a role or procedure when no record exists yet. Each is exercised in a disposable repository: a design-first review, a planning fork with a spike, a mid-mission checkpoint and a gardening investigation that leads back to an item, with no mandatory new tracker stage.
- [x] `docs/product.md` and `docs/product/agent-factory.md` carry the product and model thinking from the human's drafts (the lead holds them) as the final decisions read: the human owns direction and authorizes commitments, agent review judges work, the lead owns the technical outcome, product management and gardening are continuing responsibilities.
- [x] A minimal discovery skill exists for the new tool, and `skills/agent-factory` keeps working for the installed Rust tracker until atelier-k2if retires it.

## Scope

Content and wiring only; the mechanism and its trust rules are atelier-svrd's. Port what still applies from `skills/agent-factory` instead of duplicating it. No new lifecycle state.

## Report

Agents using `atelier-next` now get the methodology at the moment it is useful. Each command that knows the caller's task points at the role, procedure or brief that fits it, and a thread holding nothing is told which roles it can ask for. Under the `latest` workflow a reviewer reads the goal before the author's evidence, a plan reviewer is told the other round-1 review sits on the same branch, and planning, checkpoints, stewardship and gardening each have a short document. The product docs state the mission's final decisions. A new discovery skill sits beside the unchanged `skills/agent-factory`.

### What changed

- `ts/packages/workflow/guidance/latest/`: roles `lead`, `planner`, `product-manager`, `gardener`; procedures `planning` (problem map, competing designs and a solution tree, spikes on `spike/<slug>` branches, presenting a fork), `design-first-review` (now for items and plans, with the round-1 rule), `checkpoint` (a fresh architect reads intent, then the running system, then the history), `garden` (an investigation from an observation to items and a follow-up), `backlog`; standards `plan` and `writing`. A `latest` document at a default address replaces the skill's; implementer, reviewer and readiness stay the skill's, since the reviewer's scales are eval-backed and the constitution asks for evidence before changing them.
- `bundled.ts`: `SEATS` maps each seat (implementer, reviewer, lead, planner, unassigned) to its documents per workflow; `guide.ts` `pointers` keeps the ones the project's guidance has. Both workflows' plan briefs carry the round-1 note, naming the other review's file once it exists (`PlanTask` gains `round` and `peers`). `latest`'s plan brief also says an agent's approval does not stand in for the human's go-ahead.
- CLI: `status` appends a `Guidance` block; `plan`, `lead`, `start` and `review` print it after acting; `submit` names the reviewer's brief. `review` prints the workflow's brief, and core's review text no longer copies the Goal, checklist, Scope and Report, so under `latest` the checklist and Report wait for `--details`. The pointers read only the policy's Markdown, never import an extension, and say so in place of failing the command when the policy cannot be read. `main.ts` exports `COMMANDS`.
- `guide`/`brief --json` give `base: { branch, tip, anchored, reason? }`, which fixes atelier-egxc; that item is closed on this branch.
- `skills/atelier/SKILL.md`: the discovery skill. `skills/agent-factory/` is untouched, so the installed tracker and the `default` workflow keep reading it.
- `docs/product.md` (intro, Why, principles 2, 4, 5, 8 and a new 10, Words, the mission lifecycle), `docs/product/agent-factory.md` (plan review, authority, the lead, continuing responsibilities, roles, procedures and standards), one `docs/design.md` decision row recording that the replacement reverses "A mission has no go-ahead", and `ts/README.md`.

### Evidence for Done when

Run in `ts/`: `bun run typecheck` passes; `bun test` gives 184 pass, 0 fail. `ATELIER_BASELINE=<installed atelier 0.10.0> bun test packages/workflow/test/moments.test.ts` gives 8 pass.

1. Guidance served by `latest`. `packages/workflow/test/moments.test.ts` asserts the planning steps, the design-first item and plan sections, the checkpoint read order, the gardener's procedure and each document's source comment. "latest's documents name only commands atelier-next has, and only addresses it serves" checks every `atelier-next <command>` and every `role/`, `procedure/` and `standard/` reference in the latest documents, and that every file under `guidance/latest/` is bundled. The round-1 rule: "of a plan" checks the first reviewer is told the other's file will be on the branch and the second is given its path with "(no verdict yet)".
2. Pointers and the four moments, each in a disposable repository driven through the CLI:
   - Planning fork with a spike: a thread holding nothing gets the role list; `guide procedure/planning`; a `spike/digest` branch leaves `status` and `list` byte-for-byte unchanged and `check` passing; `plan` points at `role/planner, procedure/planning, standard/plan` under latest and at the skill's planner under default.
   - Design-first review: of a plan by two round-1 reviewers, and of an item under both workflows. Under latest `review` shows the goal and not the checklist or Report; under default it shows both.
   - Mid-mission checkpoint: `lead` and the lead's `status` point at `role/lead, procedure/checkpoint`; an architect with no record reads `procedure/checkpoint`, a project addition prints after it with its own source, and a `checkpoints/<date>.md` assessment merged beside the mission leaves `show` unchanged and `check` passing, including the Rust 0.10.0 `atelier check`.
   - Gardening: a thread with no record reads `role/gardener` and `procedure/garden`, files an item with `new --branch backlog/garden-availability`; after the merge another thread sees it under can start now, `start` points it at `role/implementer`, and `submit` prints the reviewer's task and names the brief.
   - Negative controls, each guard removed in turn: no round-1 note (1 fails), peers never named (1), core's review printing the checklist and Report again (1), reviewer not pointed at design-first (2), `status` printing no pointers (4), a document naming `atelier-next merge` (1), a document naming an unknown address (1), JSON always anchored (1).
3. Product docs: the sections listed above. They state that the human owns direction and authorizes commitments with a recorded go-ahead, that agent review judges work and neither approval stands in for the other, that the lead owns the technical outcome, that `done` is the recorded result and not acceptance, and that product management and gardening are continuing responsibilities without a lifecycle. Where the installed tracker still differs, the page says so.
4. `skills/atelier/SKILL.md` exists. `git diff master -- skills/agent-factory` is empty, and the existing test "the compiled executable carries the bundled guidance..." still finds the skill's `role/lead` under default. Nothing installed or linked on this machine was changed.

### Limitations and departures

- Nothing here shows that agents judge better with this guidance. The tests show which command delivers which text, and from where.
- `status --json` is unchanged: the pointers are text only, so `ORIENTATION_VERSION` did not move. A client that wants them can call `pointers`.
- `latest` serves the skill's implementer and reviewer roles, which still name the installed tracker's `atelier` commands (`merge`, `publish`); `next` does the same until atelier-2463. The new documents name only commands `atelier-next` has; where a step is not ported yet, such as a merge, they name no command.
- The gardening procedure points at `atelier-next log` and says to count by hand until a history view lands (atelier-kw1a, noted in `ts/README.md`).
- The checkpoint assessment's place, `.atelier/missions/<id>/checkpoints/<date>.md`, is a convention the guidance sets; no reader treats it specially.
- `review` under the default workflow prints the same sections as before, now through the workflow's brief, with its source line.
- atelier-egxc was closed with `atelier-next close --branch atelier-7wah`, because the installed 0.10.0 refuses to close another item on an item branch.

### Responses

- 1-uibu.1: fixed in fd60bf358620edec1b985e69d98d6ac008a08824
- 1-uibu.2: fixed in fd60bf358620edec1b985e69d98d6ac008a08824
- 1-uibu.3: fixed in fd60bf358620edec1b985e69d98d6ac008a08824
