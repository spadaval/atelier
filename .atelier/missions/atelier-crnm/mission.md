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

An agent now reads its role from `atelier guide role/<name>` in any
directory, and a tracked assignment names the procedure that holds its steps.
The installed Agent Factory skill is unlinked on the home host and
`skills/agent-factory/` is gone from the repository. What the trials do not
show is how a model chooses with the new guides over time.

A fresh agent that wrote none of it checked master at `bfa7ec09888b` against
each criterion on 27 December 2026, with a build of its own whose digest
matched the installed CLI.

- **Portable reads: met.** 504 guide reads through the compiled CLI covered
  the five roles and `standard/engineering`, text and JSON, both workflows,
  `--workflow` and `--repo`, outside Git, in plain repositories (committed,
  unborn, a subdirectory) and in configured projects, with 42 more in an
  empty directory. Recursive listings before and after were identical and no
  extension or preload marker appeared. Malformed config or policy, damaged
  Git, a missing `--repo` path and a deleted `.atelier/` with nothing naming
  the base stayed errors.
- **Additions and replacement: met.** An addition still appends. `replace =
  ["role/lead"]` on the base replaces that guide alone. A branch that edits
  policy, a replacement or review guidance does not change what is read for
  it. An unanchored read exits 0, keeps bundled text and additions, and says
  what it skipped. Roles and standards can be replaced and procedures cannot,
  which is narrower than the plan's "one bundled document": every procedure
  names tracker commands and `procedure/review` holds the reviewer's scales.
- **Roles and handoffs: met as a deterministic trace.** In both workflows
  distinct threads went from plan through two plan reviews, lead, start,
  submit, a `changes` verdict, a rebuttal, a fresh reviewer's withdrawal,
  approval and merge, each reading only what `status` and the commands
  named. A gardener improved a shared document through its own item and left
  a pending feature alone. This shows what a reader can find, not what a
  model does.
- **Published comparisons: partly met.**
  `evals/agent-factory/results/2026-12-26-role-guidance.md` keeps observed
  results, unrun cases and conclusions apart. Six live runs, one per arm on
  one model: agents with a five-line instruction and no skill passed the same
  three cases as agents with the skill. That is too little to shorten any
  guidance, so the reviewer's text and scales are unchanged and a tracked
  reviewer is still sent to `procedure/review`. One candidate pass cannot be
  regraded with the grader a review strengthened, because its work tree was
  deleted, and the six invocations are not published as one recipe.
- **Home setup: partly met.** The CLI and server installed there are built
  from `bfa7ec09888b`, no client lists the skill, the saved pairs pass their
  checksums, and a rollback to the earlier pair and forward again was run
  once. Six more live runs, all passing, covered a scratch task, a handoff
  with a disputed finding, a non-engineering feedback task and the Codex
  case of atelier-5zmb with its control. The control passed too, so the
  handoff sentence is shown compatible, not necessary, and atelier-5zmb
  stays open. The feedback caller got its guidance from the owner's global
  instructions and never read `standard/engineering`. The discovery line was
  added to the owner's global instructions after the last run, and the
  rollback script was repointed at the final build after it was last run, so
  neither is exercised in its final form.
- **Checks: met at the head, with one red run on the way.** `atelier check`,
  the typecheck and the targeted tests pass. CI passed on the merges of
  atelier-zmho, atelier-cdgo, atelier-8miw, atelier-9lf6, atelier-0tvd and
  atelier-z3ka. On atelier-xusp's merge the `ts` job failed on a trial's
  compiler test that ran close to Bun's 5 second default; atelier-joa3 gave
  it 60 seconds, and CI passed on that merge, run 52042250619.

Two items were added. atelier-8miw moved the server's guard controls into
their own CI job, because `ts` was cancelled at its 20 minute limit with
every step passed. atelier-joa3 is above. The lead merged both without a
reviewer, each with its reason in the merge commit. Sibling projects
cosplay-studio, demiurge (with worldcrafter) and life-on-rails name `atelier
guide` in their own instructions, each through its own workflow.

Not done, and why:

- Astromech's instructions and one project's vendored copy of the skill
  still name it. The first belongs to another conversation and the second
  has its own owner.
- The Windows machine, the Mac and the work host were not reached. Their
  copies of the global instructions do not have the discovery line.
- Live runs were held to fifteen (three in atelier-zmho, six in
  atelier-0tvd, six in atelier-z3ka, besides three isolation checks on
  cheap models and the judge calls): no gardener, planner or product manager
  case, no Claude agents in the comparison, no role-name baseline, and no
  disputed finding in either direction under comparison.
- atelier-poa2, filed from atelier-xusp, is open outside the mission: a base
  whose workflow policy does not parse blocks the merge that would fix it.

Review pace: seven items, each approved or conditionally approved in round
one. Three of the six reviewed items had findings to fix before the merge
(atelier-0tvd, atelier-xusp, atelier-z3ka), and atelier-cdgo had two deferred
findings the lead had fixed first. No item needed a second round.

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
