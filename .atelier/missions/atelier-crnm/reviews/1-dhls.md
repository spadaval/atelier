---
schema: atelier.review
schema_version: 3
round: 1
commit: 77a74eac7f507de6537c009cdb8aa83526f81422
reviewers:
- thread:delegated-task:command%3Amcp%3A5f74b616-d6c9-4beb-aac4-7ca36409c4bc%3Adelegate-task%3A16810fc3-7980-4fdf-b577-530102aa016e
model: claude-opus-5-6
verdict: changes
created_at: 2026-12-26T19:29:08.706Z
---

## Summary

The direction is sound and the order (portable read, then text, then
retirement) is right. Four gaps should be closed first. Moving the sources
can break the home skill before its replacement is ready, and retiring it
brings back a known Codex failure. The behavioral trials have no clear
permission to spend. One item builds a feature no project uses, and it
blocks the rest.

- **Complexity: high.** The work changes the CLI's repository resolution,
  policy format, bundled documents, evals and the instructions of several
  other repositories.
- **Value: high.** `atelier guide role/implementer` in an empty directory
  fails today with Git's "not a git repository", and the owner asked for it.
- **Risk of merging it: medium.** A lost guide is quiet, because an agent
  carries on without it, but every step can be undone if the old files are
  kept.

I read the mission, `decisions.md`, `architecture.md`, its five new items
and the two that join it at 77a74eac7. I checked them against the guide,
policy and base-resolution code, the eval README, the constitution, the
open backlog, and the skill links and project configurations on this host.
I ran `atelier guide` with the installed 0.13.0 in an empty directory and
in a Git repository with no commit; both refuse, as the plan says. The
integration points I checked in `architecture.md` are accurate. I ran no
build, tests or model evals, and could not see any other host.
I did not read the other round-1 review before my verdict.

## Finding 1: Important: Moving the sources in atelier-9lf6 breaks the live home skill before atelier-z3ka

Recommendation: fix now

On this host `~/.claude/skills/agent-factory` and
`~/.codex/skills/agent-factory` both resolve to
`skills/agent-factory` in this repository's primary working checkout. They serve whatever branch is out there, which
during this review was `atelier-crnm`. There is no install step between a
merge and the home skill: updating that checkout is the switch.

The plan does not say this, and three of its instructions depend on it:

- atelier-9lf6 moves the bundled sources off the skill tree and also keeps
  "the old installation usable until atelier-z3ka". If the files move, the
  links lose their roles at the next checkout update. If they are copied,
  there are two sources, and the plan names no owner for keeping them equal.
- atelier-zmho asks to verify "in an isolated copy before switching any
  shared link", but its edits go live with no link switched.
- `architecture.md` saves the prior pairing for rollback. Relinking to the
  same path does not restore it once the files there have changed.

Record the link's real target in `architecture.md`. Before the first item
that edits the linked files, point the home links at a fixed copy matched to
the installed binary, and say which item does it. That copy is then also the
rollback target, and atelier-9lf6 can move the sources with no second
maintained copy.

## Finding 2: Important: Retiring the skill brings back the Codex handoff failure in atelier-5zmb

Recommendation: fix now

The open item atelier-5zmb records that Codex starts no subagent unless the
user, an `AGENTS.md` or a skill explicitly asks, and does not accept a
command's output as that request. Without the skill, 1 of 2 `sol` leads
stopped to ask its user for leave. "With the skill the rule is met, since
the skill asks." This mission makes every Codex thread one with no skill.

No document or item in the plan mentions atelier-5zmb. atelier-zmho keeps
the launch advice reachable only during the transition, and advice
moved into `atelier guide` is command output again. A lead could meet every
criterion with Claude agents and leave Codex threads stalled at review.

Name atelier-5zmb in the plan and settle where the request lives after
retirement. The short discovery instruction in the global or project
`AGENTS.md` is a place Codex's rule accepts. Have atelier-z3ka show a Codex
thread, with the skill unlinked, starting the reviewer that `submit` names
without asking. The `loop` case in `sol` with no skill is that test.

## Finding 3: Important: atelier-0tvd can stall the mission because nobody has said whether its model runs may start

Recommendation: fix now

atelier-0tvd blocks atelier-9lf6, which blocks atelier-z3ka. It runs live
models. The Authority section allows "authorized model" access and also
requires explicit permission before "new spend", without saying which one
covers these trials. The precedent points to waiting: atelier-f2ii, a live
matrix on the same harness, is held as `needs-human` because its first line
requires the human to agree to the spend.

An unattended lead must therefore guess, and either stops the mission's
middle or spends without the permission the plan asks for. Settle it now,
while the owner is in the conversation. State in Authority that the trials
may run on existing subscriptions up to a named number of runs, or that they
wait. Also say that if they do not run, atelier-9lf6 continues with the
existing text, so that retirement does not depend on them.

## Finding 4: Shrink: Take explicit replacement (atelier-xusp) out of this mission or off its critical path

Recommendation: fix now

No Atelier project on this host has a `.atelier/workflow.toml` or any file
in `.atelier/guidance/` on its default branch. I checked each repository
under `~/projects` with an Atelier config. Projects do not yet use the
addition that exists, so none needs to replace a document. The feature
adds a policy key that older clients refuse, a minimum version,
rejection rules for five kinds of bad target, an unanchored case and a
migration guide. The constitution says not to build machinery "whose only
justification is a possible future".

It also blocks atelier-9lf6, though splitting the bundled documents and
retiring the skill need nothing from it. The Why quotes the owner on
spikes and role philosophy, and neither quote asks for replacement.

Drop atelier-xusp and its half of the second success criterion, keeping the
half that protects additions and base-only policy. Refile it when a project
has text it must replace. If the owner did ask for it, quote that in the Why
and remove it from atelier-9lf6's blockers.

## Finding 5: Useful: Compare handoffs before and after the role and procedure split

Recommendation: defer

Splitting a role from its procedure makes a tracked agent do a second read
to learn, for example, the three ways to answer a finding. The cases
`architecture.md` lists for atelier-0tvd test extra prose, not that split,
and the mission asks for one trace of the handoffs, which cannot show a
regression. The existing `loop-changes`, `three-findings` and
`lead-stalled-item` cases exercise those steps. When the lead refines
atelier-9lf6, it should run them on the combined and split documents.

## Finding 6: Useful: Start atelier-z3ka's inventory from the readers already visible here

Recommendation: defer

The `AGENTS.md` files of astromech, life-on-rails, worldcrafter, demiurge
and cosplay-studio say Agent Factory is "loaded as `/agent-factory`".
buildbook tells agents to read its own vendored copy in
`.agents/skills/agent-factory`, which unlinking the home skill does not
touch. `ts/packages/server/src/config.ts:12` also tells planning sessions to
load the skill. Listing these in `architecture.md` lets the lead size the
work in other repositories early. The plan should also say
which hosts the "maintained home setup" covers and which it reports as
untested.
