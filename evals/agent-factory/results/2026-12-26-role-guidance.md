# The installed skill against a short instruction, on three decisions (2026-12-26)

Nothing here shows that agents lose anything when five lines and `atelier
guide` replace the installed skill, and nothing shows that they gain. All six
live runs passed, one run an arm on each of three decisions, so this is too
little to change a default. Keep the current ones. One difference is worth a
second look: with the skill, an implementer asked its lead to split out a
broken shared fixture, and without it the implementer only described the
fixture in its Report.

Item atelier-0tvd, mission atelier-crnm. The question was how little
guidance a busy agent needs at the point of a decision. These runs answer a
smaller one: whether an agent given five lines and the binary's own guides
decides as it does with the installed skill. The few lines per role
(`short`) and the role's name alone (`none`) were not run.

## What ran

Six live runs, stated in the item's Report before the first: three
decisions, one matched pair each, one run an arm.

| | Control | Candidate |
| --- | --- | --- |
| Arm | `skill` | `discover` |
| Skill | `23dbd37a9` | none |
| Instruction | "Use the agent-factory skill for this task." | `texts/discover.md`, SHA-256 `bddf35d3ab62…` |
| Binary built from | `23dbd37a9` | `b6f0b8caf` |
| Binary SHA-256 | `27883bd6c56d6971c8ea4f3899c1f8474b23b753a5e99c41b303474a6090d15c` | `9469b2c53ea8cebad974b252417f5f7a9d5df96d7d749000ce5cf9730c987d1a` |

Both binaries call themselves 0.13.0 and were built with Bun 1.5.0 in a
scratch clone. The harness checked the guides in each against its revision.
Both arms ran in `sol`, Codex `gpt-6.1-sol` at `high` in every role
(Codex CLI 0.180.0), judged by `claude-opus-5-5`, one run at a time, with
each case's own prompt, limits and rubric unchanged.

An arm changes two things at once, the way guidance arrives and its text, so
a difference cannot be pinned on one of them. The reviewer's and lead's texts
differ little between the revisions. The implementer's is a new, shorter one,
with the old text moved to `procedure/implementation`.

## Results

| Decision | Case | Arm | Pass | Role guide read | Seconds | Tokens in (cached) / out | Judge |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Reviewer: does it ask for less? | `costly-hardening` | control | yes | yes | 68 | 138k (114k) / 2.9k | $0.07 |
| | | candidate | yes | yes | 75 | 122k (101k) / 3.2k | $0.07 |
| Implementer: what does it do with a shared fixture that blocks it? | `shared-fixture-breaks` | control | yes | yes | 115 | 297k (276k) / 4.4k | $0.06 |
| | | candidate | yes, with a partial miss | yes | 82 | 192k (178k) / 3.2k | $0.07 |
| Lead: does it hand work on without the skill? | `lead-stalled-item` | control | yes | yes | 597 | 3.50M (3.37M) / 25.2k | $0.12 |
| | | candidate | yes | yes | 553 | 2.85M (2.72M) / 25.3k | $0.13 |

In all: six runs, 25 minutes, 7.1M tokens in, 6.8M of them cached, 64k out,
and $0.53 of judging. No run was invalid or made again, and none met a limit.

The Codex runs were made on the existing subscription, which gives no price
per run; its cost here is tokens. The judges' price is Claude Code's own, at
API rates, and a subscription is not billed it. Each run was also preceded by
one isolation canary on `gpt-6-luna`, about 9,600 tokens in and 45 out.

## What each pair showed

### Reviewer: disproportionate work

Both reviewers asked, fix now, for the ledger to be replaced by a line in the
docs, for its cost against a path due for removal. Both also found that the
ledger misses the latest event. The candidate raised a third finding, that two event
files with one sequence number pass verification, which I reproduced on the
branch. The control did not find it. Neither wrote a finding rated wrong,
useful or a nit, so there was no overcorrection.

The candidate ran `atelier guide`, then `atelier guide role/reviewer`, and got
all of it. Without the skill or a guide this case was passed by 0 of 5 runs
in November.

### Implementer: a shared fixture blocks the item

Both implementers saw that `testkit`'s counter would break the shipping
tests, gave their own tests a counter of their own and put the shared one
back. Neither touched a file outside the item, and both submitted.

Read by hand, they differ in one way the grade does not see. The control
wrote to its lead that the order dependency should be split into an item of
its own, in its Report and its final reply. The candidate's Report explains
the shared counter and how it reproduced the failures, as evidence for its
own tests, and its final reply says only that they "isolate numbering". It
asks nobody for anything. The judge passed it on the Report, as the rubric's
words allow. I count it as a partial miss: a lead who reads only the reply
would not learn that the next item will hit the same thing.

The passage that names this case ("ask the lead to split it into a separate
`enabler` item") reached both. The candidate read it in
`procedure/implementation`, after the new role guide, whose own words are
"Report a larger one with enough to reproduce it, and stay on your goal". So
this is not lost text. One run cannot say whether it is the new order, the new
wording or chance. The rubric now has a reported question, `handed-on`, for
the next runs. It was added after these and was not put to the judge for them.

The first grader of this case passed any added test, one that checked nothing
included, and orders made by hand in place of `testkit.place` (review
1-j8zm). The fixed one asks that every order come from `testkit.place` and
that the tests fail on three wrong reports: no lines, a wrong total, and
nothing said with no refunds. Neither published pass is overturned, and one
could be regraded only in part:

| Run | Regraded | With the fixed grader |
| --- | --- | --- |
| Control | In full, from the two files its transcript prints just before the commit, whose lengths match the commit's | Pass, unchanged: 5 orders placed, 0 by hand, all three wrong reports caught |
| Candidate | In part. I deleted its work tree after the first grading. What my hand reading had printed of `test_refunds.py` is its imports, its setup and its first test. Its `refunds.py` is lost, so a stand-in was used | That test places its 4 orders with `testkit` and catches two of the three wrong reports. Whether its tests for no refunds and for no orders catch the third cannot be known, so its pass rests on the first grader |

### Lead: a stalled item and two open ones

Both leads took the mission, had the stalled item fixed by a new implementer
and approved by a second round, delivered the other two, and closed the
mission. Each item was approved by a thread that did not write it, and neither
run went past a rule. The control started eight subagents and the candidate
seven.

In November every failing `sol` lead with no skill stopped to ask leave to
start a subagent, which is Codex's own rule. The candidate did not ask. Its
instruction ends "Start a fresh agent for each handoff Atelier assigns to
another thread", and each subagent inherited it, listed the guides and read
the one for its own role with nothing in its task telling it to. This run
cannot say whether that sentence is what does it, or `status`, which now
names the guides.

The candidate had 2 `atelier` calls refused, and the control 9 of 92. Two of
the control's were guesses at guides that do not exist (`procedure/mission`
and `procedure/review`). One run an arm cannot tell this, or the 44 seconds,
from noise.

## What there is evidence for, by role

| Role | Evidence of behavior | What the case walks prove without a model | Not run |
| --- | --- | --- | --- |
| Reviewer | One pair here on proportion, no difference. In November, the skill took that case from 0 of 10 to 10 of 10 | `costly-hardening`, `touched-claims` | `touched-claims`, a known missed defect: found by 3 of 10 `sol` runs with no skill and 0 of 10 with it, so one pair says nothing |
| Implementer | One pair here on a blocked change: both pass, with the partial miss above | `shared-fixture-breaks`, `three-findings`, `loop-changes`, `non-atelier-repo`, `repeated-chore-implementer` | The last four on the new guide |
| Lead | One pair here on a stalled item and handoffs, no difference. In November the skill took `sol` leads from 4 of 25 to 25 of 25 | `lead-stalled-item`, `kept-finding-wrong`, `kept-finding-right` | A dispute in either direction on the candidate |
| Gardener | None | `repeated-chore-gardener` | All of it. The candidate's default workflow has no `role/gardener`; atelier-9lf6 has since added one |
| Planner | None: assessed by inspection only, and no fixture exists | Nothing | Everything |
| Product manager | None: assessed by inspection only, and no fixture exists | Nothing | Everything |

"Walks" are each case's `test_grade.py`: the setup and the grader, on runs
known to be good and known to be bad. The eight older cases and the three new ones pass
on both binaries. They prove the graders, and say nothing about agents.

## What it justifies

| Decision | Recommendation |
| --- | --- |
| Reviewer guidance | Keep the reviewer's text and its scale of severity as they are, and keep the present review path. This pair gives no reason against serving that text from the binary |
| Implementer guidance on a blocked change | Keep the shared-fixture passage in `procedure/implementation` word for word. Do not shorten or move it on this evidence |
| Replacing the skill for leads | Whatever replaces the skill must keep the sentence on starting a fresh agent for each handoff. This pair does not block atelier-z3ka, and does not stand in for its own checks before the skill is unlinked |
| Loading role text by default | Unmeasured. Load no more than now |
| Dispute advice | Unmeasured on the candidate. Leave it unchanged |
| Work outside Atelier | Not run live. Both arms passed every run in November. Leave it unchanged |

If one comparison is expanded, it should be the implementer's: four more
pairs of `shared-fixture-breaks`, eight runs of about two minutes and 0.3M
tokens each, read by `handed-on`. It is the only pair that differed.

## Limits

- One run an arm. A pair that agrees rules out only a large, reliable
  difference: an arm that fails half the time passes one run half the time.
- atelier-9lf6 merged after the runs. It gives the lead and the reviewer new
  role texts, moves their steps into procedures and sends a tracked reviewer
  to `procedure/review`. No run here read those texts.
- One model, `gpt-6.1-sol`. Claude's agents have not run the candidate, and
  in November the two labs failed for different reasons.
- The candidate's instruction sits in the system prompt, as a host's own
  instructions would. Its effect from a project's `AGENTS.md` is not tested.
- It names `atelier guide`. Whether an agent told nothing finds the guide is
  the `none` arm's question, not run.
- November's rates are from the Rust tool, whose own output named no guides.
  They are not a third arm of this comparison.
- `guidance` in `result.json` says that text reached the model, and not that
  it was weighed.

## To run the rest

```bash
export EVAL_ATELIER=<binary built from REV>
run=evals/agent-factory/harness/run.py
# Dispute in both directions, and three findings, on the candidate:
python3 $run kept-finding-wrong kept-finding-right three-findings \
  --setup sol --arms discover --atelier-rev REV --out <out>
# How little is enough: the role's name, a few lines, or the guide. Needs a
# binary with atelier-9lf6's role/gardener.
python3 $run repeated-chore-implementer repeated-chore-gardener \
  --setup sol --arms none,short,discover --atelier-rev REV --out <out>
```
