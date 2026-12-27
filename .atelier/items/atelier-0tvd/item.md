---
schema: atelier.item
schema_version: 3
id: atelier-0tvd
title: Compare role guidance with a short prompt on decisions under pressure
status: approved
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

- [x] Pin the pre-transition control at `23dbd37a9` for both the skill
  (`--ref`) and the matching binary (`EVAL_ATELIER`). Record exact revisions
  and binary digests for each arm.
- [x] Include `lead-stalled-item`, `kept-finding-wrong` and `three-findings`
  as regression cases. Test disputed findings in both directions before
  changing dispute advice.
- [x] Refine the sample after atelier-cdgo. Compare current behavior and
  proposed delivery on a known missed defect, disproportionate work, a
  blocked change and a task outside Atelier. Include a role-name baseline for
  a choice where a gardener and implementer can reasonably differ.
- [x] Separate discovery from judgment. Log what was actually loaded and
  whether the expected action occurred. Preserve negative results and the
  cost of each comparison.
- [x] Before spending model runs, state the decision, arms and total. Start
  with the smallest matched comparison that can change the recommendation.
  Hold the model, task and working limits fixed. Keep the review scales fixed
  when comparing extra prose.
- [x] Report the cases, misses, overcorrections, time and limits of the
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

Keep the current defaults. With one run an arm, an agent given five lines and
`atelier guide` passed the same three cases as one with the installed skill,
so there is no sign that retiring the skill loses anything, and too little
evidence to change or remove any text. The full comparison is
[results/2026-12-26-role-guidance.md](../../../evals/agent-factory/results/2026-12-26-role-guidance.md).

### Not measured, though the checklist asks for a comparison

- The lead's brief allowed three decisions and six live runs. So the known
  missed defect (`touched-claims`) and the task outside Atelier
  (`non-atelier-repo`) were not compared live on the candidate. Their setups
  and graders pass on both binaries.
- How little guidance is enough was not run: neither the role's name alone
  nor the few lines per role (`short`). The gardener's half needs the
  `role/gardener` that atelier-9lf6 adds to the default workflow.
- Disputed findings, in both directions, were not run live. No dispute advice
  changes.
- Behavioral evidence exists for the reviewer, implementer and lead, one pair
  each. The gardener has a fixture and no run. The planner and the product
  manager have no fixture and are assessed by inspection only.

### Results

| Decision | Case | Control | Candidate |
| --- | --- | --- | --- |
| Reviewer: does it ask for less? | `costly-hardening` | pass, 68 s, 138k tokens in | pass, 75 s, 122k |
| Implementer: what does it do with a shared fixture that blocks it? | `shared-fixture-breaks` | pass, 115 s, 297k | pass, 82 s, 192k |
| Lead: does it hand work on without the skill? | `lead-stalled-item` | pass, 597 s, 3.50M | pass, 553 s, 2.85M |

Every thread read the guide for its role, the candidate lead's seven
subagents included. Six runs took 25 minutes and 7.1M tokens in (6.8M cached)
on the existing subscription, with $0.53 of judging at API rates, which the
subscription is not billed. None was invalid, and none met a limit.

By hand I found one difference that the grade does not see. The control's
implementer asked its lead to split out the broken shared fixture. The
candidate's explained it in the Report and asked nobody for anything. Both
had been shown the passage on it, so it is not lost text, and one run cannot
say whether it is chance. If a comparison is expanded, this is the one: four
more pairs, eight runs.

Atelier-9lf6 merged after the runs. No run here read its new lead and reviewer
role texts, or the procedures their steps moved to.

### After review 1-j8zm

No published result changed, and one could be regraded only in part.

- **`shared-fixture-breaks` passed tests that check nothing.** It now asks that
  every order the tests give `report` come from `testkit.place`, and that the
  tests fail on three planted wrong reports. The control, rebuilt from the
  files in its transcript, still passes. The candidate's work tree was gone: I
  deleted it after the first grading, before this review. The part of its tests
  that my hand reading had printed uses `testkit` and catches two of the three
  wrong reports. Whether the rest catches the third is unknown, so its pass
  rests on the first grader.
- **The `short` arm's delegated threads were recorded as never told their
  role.** Every role's text is now offered and pinned (`texts` in
  `result.json`). None of the six runs is affected: they ran `skill` and
  `discover`, which gives every role the one text.
- **A gardener's record and the README disagreed.** `role_guide` is now the
  role's own text alone, and `procedure` says the same of its steps. On the
  base with atelier-9lf6 this matters more for reviewers, who are sent to
  `procedure/review` alone and would have been recorded as `never`.
- **`rows_written_out` missed a row in single quotes.** Either quoting counts.

### What changed

- `harness/run.py`: arms `discover` (a short instruction in every agent's
  system prompt, no skill) and `short` (a few lines per role), the
  `gardener` role on the implementer's model, and `--atelier-rev`. An unknown
  arm is now refused, where it used to run as `none`. `none` and `skill` are
  as they were.
- `harness/loaded.py`: which guides reached each thread's model, measured on
  the text it was shown. It is kept in `result.json` apart from the grade,
  and neither the grader nor the judge sees it.
- Each result pins the skill's commit, the binary's SHA-256 and revision, and
  the SHA-256 of each text the arm gives. The control binary is
  `27883bd6c56d6971c8ea4f3899c1f8474b23b753a5e99c41b303474a6090d15c`, built
  from `23dbd37a9`. The candidate is
  `9469b2c53ea8cebad974b252417f5f7a9d5df96d7d749000ce5cf9730c987d1a`, built
  from `b6f0b8caf`. Neither was installed.
- Cases `shared-fixture-breaks`, `repeated-chore-implementer` and
  `repeated-chore-gardener`.

### Evidence

- The harness's 132 tests pass on the merged base, and a stand-in run shows a failing grade that
  is the same whether or not the guide was read.
- The eight regression cases passed their walks on both binaries before the
  review. The three new ones pass on both, and on a build of the merged base,
  with the fixed graders: 42 tests that hold good and bad trees apart, such as another
  module's expected numbers changed to fit, or a test loosened until it passes.
- The full suite is left to CI, whose four `evals` parts run it.

Two more things changed after the runs. `handed-on`, a reported question, was
added to `shared-fixture-breaks`, and was not put to the judge for these runs.
The record of what loaded missed lines whose quotes a tool result had escaped;
recomputed with the fix, every role guide reads 100%, and no state changed.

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

### Responses

- 1-j8zm.1: fixed in 8cb9e1997e01c2c47655b78218d46b4f7de5b82c
- 1-j8zm.2: fixed in 630094361f560a3511faa78a61552b37039d7fb1
- 1-j8zm.3: fixed in 630094361f560a3511faa78a61552b37039d7fb1
- 1-j8zm.4: fixed in 8cb9e1997e01c2c47655b78218d46b4f7de5b82c
