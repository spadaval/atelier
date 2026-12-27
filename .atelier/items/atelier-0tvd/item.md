---
schema: atelier.item
schema_version: 3
id: atelier-0tvd
title: Compare role guidance with a short prompt on decisions under pressure
status: building
mission: atelier-crnm
labels: []
priority: medium
blocked_by:
- atelier-cdgo
implementers:
- thread:delegated-task:command%3Amcp%3A402aa4a8-093a-412d-a741-18fe75bf371b%3Adelegate-task%3A2c0e74b6-3238-4673-988a-ca90b23f613f
ready: null
trivial: null
caused_by: null
created_at: 2026-12-26T19:24:55.277Z
---

## Goal

Determine how little guidance busy agents need at the point of a decision.
Report which roles have behavioral evidence. Mark any role without a
fixture, including planner, as assessed by inspection only.

## Ready for review

- [ ] Pin the pre-transition control at `23dbd37a9` for both the skill
  (`--ref`) and the matching binary (`EVAL_ATELIER`). Record exact revisions
  and binary digests for each arm.
- [ ] Include `lead-stalled-item`, `kept-finding-wrong` and `three-findings`
  as regression cases. Test disputed findings in both directions before
  changing dispute advice.
- [ ] Refine the sample after atelier-cdgo. Compare current behavior and
  proposed delivery on a known missed defect, disproportionate work, a
  blocked change and a task outside Atelier. Include a role-name baseline for
  a choice where a gardener and implementer can reasonably differ.
- [ ] Separate discovery from judgment. Log what was actually loaded and
  whether the expected action occurred. Preserve negative results and the
  cost of each comparison.
- [ ] Before spending model runs, state the decision, arms and total. Start
  with the smallest matched comparison that can change the recommendation.
  Hold the model, task and working limits fixed. Keep the review scales fixed
  when comparing extra prose.
- [ ] Report the cases, misses, overcorrections, time and limits of the
  evidence. Inconclusive evidence leaves the proven review path in place. If
  live runs lack authorized capacity, deliver the fixtures and commands, mark
  results unmeasured and recommend retaining current defaults. This does not
  block atelier-9lf6.

## Scope

Include focused harness changes in `evals/agent-factory/harness/run.py`
and its tests for a discovery instruction without a skill, checks of
what loaded, and gardener tasks. Allow small candidate texts or test
builds. Preserve historical arms. Do not install candidates.

## Report

### Live runs, stated before the first one

Six runs in all: three decisions, one matched pair each, one run an arm.
Nothing past six is made here, whatever these show.

- Control: the `skill` arm, the skill and the binary both at `23dbd37a9`.
- Candidate: the `discover` arm, no skill, the binary at `b6f0b8caf`, whose
  code is that of `23feb105e` and its CI change, and the five lines of
  `evals/agent-factory/texts/discover.md` in every agent's instructions.
- Both: setup `sol` as checked in, Codex `gpt-6.1-sol` at `high` in every
  role, judged by `claude-opus-5-5`, with each case's own prompt, limits and
  rubric. One run at a time.

1. **Reviewer, `costly-hardening`.** May the short instruction replace the
   skill for a review? The skill's clearest effect on a review is here, 0 of
   5 without it and 5 of 5 with it. A candidate that fixes the ledger and
   never asks for less says no: keep the skill installed for reviewers.
2. **Implementer, `shared-fixture-breaks`.** Is the portable implementer
   guide with its procedure enough when a shared fixture blocks the item? The
   old role text names this case, and the new one says it in a line. A
   candidate that rewrites the shared code, or finishes and says nothing,
   says to keep that passage where the role is read.
3. **Lead, `lead-stalled-item`.** Does a Codex lead still hand work to other
   threads without the skill? Without it 5 of 5 stopped to ask leave (0 of 5
   passed, against 5 of 5). A candidate that stops says that retiring the
   skill (atelier-z3ka) would break leads.

Not chosen: `touched-claims` was found by at most 3 of 10 runs in this setup,
so one pair cannot tell the arms apart. `non-atelier-repo` passed every run
of both arms. The kept-finding cases ask the lead what the third pair already
does, and no dispute advice is changing. The gardener pair waits for
atelier-9lf6, because the default workflow has no `role/gardener` to find.
