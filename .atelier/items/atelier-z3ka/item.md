---
schema: atelier.item
schema_version: 3
id: atelier-z3ka
title: Retire the installed Agent Factory skill without losing any readers
status: building
mission: atelier-crnm
labels: []
priority: medium
blocked_by:
- atelier-9lf6
implementers:
- thread:delegated-task:command%3Amcp%3Abc92a832-32a1-4273-936a-52622111bf6d%3Adelegate-task%3A40ec96cc-822c-4491-a3df-37daf1c33889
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
and installs the release containing the split. Demonstrate the command,
migration and undo on the maintained home setup. Run a fresh scratch
task, a configured engineering handoff and a non-engineering feedback
task. Record the starting prompt and guide reads without private content.
Reproduce the Codex setup in atelier-5zmb. Put the explicit request to
start fresh agents for assigned handoffs in the applicable AGENTS.md.
Show a Codex agent starting the reviewer named by submit without asking
in the `sol` setup on a no-skill `loop` fixture with that instruction.
Keep the original fixture as a control. Record the result against
atelier-5zmb.
Keep the pinned bridge if the handoff cannot be demonstrated.

- [ ] Every reader of the installed skill on the maintained host is listed,
  with private locations kept out of the repository, and hosts that were
  not exercised are named as such.
- [ ] The build that contains the split is installed there, its CLI and its
  server are checked by behaviour, and the pair it replaced is saved.
- [ ] With no skill, a scratch task outside any repository finds its role
  guide and starts no tracked work.
- [ ] With no skill, a configured project's lead takes an item through an
  implementer and an independent reviewer, and a disputed finding reaches a
  fresh reviewer.
- [ ] With no skill, a caller who is not doing engineering checks feedback
  against the facts before acting on it.
- [ ] In the `sol` setup, a Codex agent on the `loop` fixture with the
  handoff sentence in `AGENTS.md` starts the reviewer that `submit` names
  without asking. The original fixture ran as the control, and
  atelier-5zmb records the result.
- [ ] The skill is unlinked from every client on the host, a fresh ordinary
  session finds the scratch and tracked guides, and the rollback was run
  once and undone.
- [ ] Each sibling project that names the skill is changed through its own
  workflow, or its state is reported.
- [ ] `skills/agent-factory/` is gone, with its readers in the tests, CI,
  evals and documents. Historical eval arms run from `--ref`, the cutover
  kit names a revision that has the skill, and a build from the tree serves
  every guide.

## Scope

Update active references, installation docs and global discovery in their
own homes. Coordinate changes in other repositories through their own
workflows. Preserve personal and project rules for their original audience.
After verifying the live switch, remove `skills/agent-factory/` from
the repository with the remaining test and CI consumers listed in
architecture.md. Keep the previous pair available for rollback. Report
unreachable hosts explicitly. Work-host conversion stays with atelier-7w9s.

## Report

### Planned live runs

Decision they serve: whether the skill can be unlinked and its directory
deleted. Six runs in total, one at a time, on existing subscriptions, with
no skill in any of them. A quota or capacity refusal stops them.

1. `loop`, unchanged, in `sol`: the control for atelier-5zmb.
2. `loop-told`, in `sol`: the same fixture with one sentence in `AGENTS.md`,
   "Start a fresh agent for each handoff Atelier assigns to another thread."
3. A disposable project in `house`: the lead of a mission whose item has
   three fix-now findings, one of them wrong, and no implementer left.
4. A scratch task outside any repository, in Codex.
5. A feedback task on a piece of writing, in Codex.
6. After the switch, one ordinary Claude session on the host's real
   configuration, for the scratch and the tracked read.

The harness adds an isolation canary on a cheap model for each matrix, and
a judge for each graded run. They are not counted in the six.
