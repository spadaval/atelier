---
schema: atelier.review
schema_version: 3
round: 1
commit: c24d5adaf103cb6f91892acdafde318882b62b91
reviewers:
- thread:delegated-task:command%3Amcp%3Adcd8839e-79ab-46de-b95d-7fa872f3a861%3Adelegate-task%3Adf30ac70-e30a-43ca-8e56-ca696d9519e0
model: claude-fable-5-2
verdict: changes
created_at: 2026-12-03T22:50:29.629589243Z
---

## Summary

I read `mission.md`, `architecture.md`, `decisions.md` and the five items at
c24d5ad, and checked them against the code at that commit.

What I checked, and how:

- **The human's direction.** I read the human's messages in the planning
  thread. They asked for a "fix this and then we're good" process, agreed to
  a conditional verdict, and asked to drop the item staleness rule. They
  answered Forks A to D as `decisions.md` records them (A: keep the narrow
  guard; B: clipboard visibility; C: light tool and brief; D: live eval run
  separately afterward).
- **The audit numbers.** A script over `.atelier/items/*/reviews/` gives 102
  reviewed items, 63 with two or more rounds, 24 of those with one `fix now`
  finding in round 1, and 17 items with a round after an approval. My crude
  count of those later rounds is 19 where the plan says 18; I did not chase
  the one. I did not re-read each round to confirm "0 of 18 caught a bug".
- **The cited seams.** I opened `actions.rs` (table, `approval()`,
  `verdict()`, `unmet()`, `stale()`, `next()`), `model/review.rs`
  (`Verdict`, `is_open`), `records/body.rs` (responses), `merge.rs`
  (`read`, `before_lock`, `counts`), `git::approved_at`, `log.rs`, `pace.rs`,
  `commands.rs::approved_needs`, `output.rs::review_file`, the Desk's
  `api.rs`, `Verdict.ts`, `Reviews.tsx`, and `t3-extension/src/mission/model.ts`.
  Each says what `architecture.md` says it does. One citation is off, in
  Finding 8.
- **Whether the flow works without `submit`.** `merge.rs:922-931` pushes the
  branch when the forge's tip is not the head, so CI runs on a fix made
  after approval without a second `submit`.
- **The eval harness.** `evals/agent-factory/test.sh` calls no model and
  walks the built binary, so `atelier-ck4r`'s criterion can be checked as
  written.

What I could not check: nothing was built or run, since the plan changes no
code. I did not verify line numbers in `architecture.md` beyond the seams
above, and did not read the two DACI threads.

Size of the whole mission:

- **Complexity: high.** It adds a verdict, a new merge rule with its own
  proof, removes a rule that six files read, and changes a record enum that
  three other readers must learn first.
- **Value: high.** The two causes it removes cost 40 or so review rounds
  across 102 items, at about 15 minutes each.
- **Risk of merging it: medium.** Code can now reach the base unreviewed
  after an approval. The human accepted that with CI and a visible trace in
  place of the gate, and the trace is what makes a failure show.

The value is worth it. Four findings need a plan change before the mission
starts. Five more are for the items' implementers and the lead.

## Finding 1: Important: atelier-8y7q is the whole core of both features, not a thin first slice
Recommendation: fix now

`atelier-8y7q` is called the Walking Skeleton, but its six Done when lines
hold all of the core and CLI work for two changes that do not need each
other's code: removing item staleness, and the conditional verdict with its
merge proof, plan refusal, `approved_at`, `log`, `pace`, both `status`
views, `show`, `verdict_recorded`, the discharged-finding display, the Desk
enum sync and the rewritten merge tests. `planner.md:72` asks for item 1 to
be an "end-to-end thin slice proving wiring early".

The two halves are separable in one direction. Staleness removal stands
alone: it deletes `Condition::Stale`, `SinceApproval`, `stale()`,
`Repo::since_approval()` and `Repo::filed()`, keeps the `REQUIREMENTS`
comparison that `stale()` already makes (`actions.rs:1131-1136`), and
rewrites the staleness tests. By the plan's own audit it removes 18 wasted
rounds by itself, it is the half with the cleanest evidence (0 of 18), and
it can be reverted in one commit. Conditional approval then builds on it,
since a fix made after a conditional verdict would otherwise go stale.

As one item, a reviewer gets both in one diff, and a defect in the
conditional proof holds back the staleness removal that has nothing to do
with it. Split it: first an item that removes item code staleness and keeps
the narrow guard, then the conditional verdict item blocked by it. The
other items' blockers move to the second.

## Finding 2: Important: AGENTS.md, README.md and the Desk's architecture doc state the rules this mission changes, and no item may edit them
Recommendation: fix now

The `docs-and-evals` criterion asks that `docs/product.md`,
`docs/design.md`, `docs/product/agent-factory.md` and
`skills/agent-factory/` match the binary, and `atelier-7mw8`'s Scope lists
only those and `output.rs`. `atelier-nct8`'s Scope is `crates/atelier-desk/`,
`desk/`, `t3-extension/` and their tests. These files state the same rules
and sit in no item's Scope:

- `AGENTS.md:62`: a branch that changes code "needs an approving
  independent review of its head". After the mission the head may hold
  commits no reviewer saw. `AGENTS.md:31` says filing an item "makes no
  approval stale", and `AGENTS.md:48` gives the reviewer's verdicts as
  `approve` or `changes`. `CLAUDE.md` loads this file into every session,
  so it is the first statement of the merge rule each agent reads.
- `README.md:157` ("An independent review approves its head") and
  `README.md:202-204` (`merge` "checks first that the approval still covers
  the branch's head").
- `docs/architecture/desk.md`, the Desk's API contract: its tables for a
  review's `verdict`, `events[].verdict`, `approved_at` and the item stages
  (lines 752, 775, 782, 1022-1023) must gain the conditional verdict, the
  open-condition qualifier, the discharged finding and the item's
  `changed_since`. `docs/product/desk.md` describes what the Desk shows.

Add `AGENTS.md` and `README.md` to `atelier-7mw8`'s Scope and Done when,
add the two Desk documents to `atelier-nct8`'s, and name them in the
`docs-and-evals` criterion.

## Finding 3: Important: atelier-7mw8 documents the post-approval change summary before atelier-t7ry builds it
Recommendation: fix now

`atelier-7mw8`'s third Done when line asks `docs/product.md` and
`docs/design.md` to reflect "clipboard post-approval visibility". That
feature is `atelier-t7ry`'s, and `atelier-7mw8` is blocked only by
`atelier-8y7q` (`item.md:10-11`). So `atelier-7mw8` can merge first and
describe `merge` and `show` output that does not exist yet, written without
the real wording or the conflict and missing-history cases to match.
`atelier-t7ry`'s Scope holds no document, so nobody is asked to reconcile
them once it lands, and the criterion that the docs match the binary then
rests on luck.

Either add `atelier-t7ry` to `atelier-7mw8`'s blockers, or move that one
documentation line into `atelier-t7ry` and add the two files to its Scope.

## Finding 4: Important: the live eval the authoring rules ask for before a review passage ships is not filed, and the rollout order does not place it
Recommendation: fix now

`atelier-7mw8` adds a new review-guidance passage, the checkability
criterion, to every item review brief. `docs/product/agent-factory.md:224-235`
says to "require eval evidence before adding review passages", and gives
the reason: the "What to Judge" passage cut known-defect recall from 19/40
to 9/40. Putting the passage in the brief and not in `roles/reviewer.md`
keeps the letter of that rule. The reviewer still reads it on every review.

The human chose to run the paid matrix after the mission, which is theirs
to choose. The plan then leaves that run as a sentence in a mission that
will be closed: no item is filed for it, no criterion asks for one, and the
`rollout-plan` criterion's upgrade order does not say whether a host
installs the binary that prints the new brief before or after the run. As
written, the passage reaches every reviewer on the next install with its
proof neither run nor tracked.

File the follow-up now as an item of its own, blocked by `atelier-ck4r` and
labelled `needs-human` for the spend, holding the matrix and the
`caused_by` escape-rate tracking. In the `rollout-plan` criterion, have the
Result say where that run sits in the order: before the install on a host,
or after it by the human's word.

## Finding 5: Useful: a `fixed in <hash>` naming the reviewer's own verdict commit, or a merge of the base, passes the proof
Recommendation: defer

For `atelier-8y7q`. The proof asks that `review.commit` be a strict
ancestor of `<hash>` and `<hash>` an ancestor of the head
(`architecture.md`, section 2). The commit that records the conditional
verdict is itself a strict descendant of `review.commit`, since the
reviewer commits its file on the item's branch, and so is a later
`git merge origin/master` commit or the commit that only writes the
response. Each satisfies the rule with no fix made. Asking for a commit
after the verdict's commit closes the first case. The others are the
judgment the human left to the brief (Fork C), and the post-approval
summary of `atelier-t7ry` is what shows them.

## Finding 6: Useful: a condition whose fix edits Goal, Done when or Scope can never merge without a second round
Recommendation: defer

For `atelier-8y7q` and `atelier-7mw8`. A common small finding is "this Done
when line claims more than the change does; reword it". Under a conditional
verdict the implementer fixes it by editing Done when, and the narrow guard
then refuses `merge` because a requirement section changed since
`review.commit`. The plan states neither half of the answer: that the brief
tells the reviewer to use `changes` for such a finding, and that `merge`'s
refusal sends the holder to `atelier submit` and not round in circles.

## Finding 7: Useful: the narrow guard covers this item's requirements only; another item's record and `config.toml` lose their one review gate
Recommendation: defer

For `atelier-8y7q`, and perhaps the human. Today "any other change to
another item's record is stale" (`docs/product.md:636`), and so is a change
to `.atelier/config.toml`, which holds the merge checks every later merge
runs. After the mission an implementer can, after approval, edit another
open item's Goal, Done when or Scope, or `config.toml`, and merge with no
reviewer having seen it. Fork A's reason for the guard, that it "prevents
silent weakening of the acceptance contract after review", holds for
another item's contract as much as for this one's, and Fork A's question
named neither case. `atelier-t7ry`'s summary will show such a change, since
it filters only the item's own directory. Whether that trace is enough is
worth one sentence in `decisions.md` before `atelier-8y7q` is approved.

## Finding 8: Useful: an unticked Done when box does not block an ordinary `merge` today
Recommendation: defer

For `atelier-8y7q`. The mission says an unticked `Done when` box "still
blocks `merge`", and `architecture.md` section 3 cites `actions.rs:1018`
for it. That check runs only for `merge --trivial` (`actions.rs:1019-1024`)
and for `submit` (`actions.rs:972-976`). An ordinary `merge` is stopped
today only because unticking changes the Done when section, which
`stale()` compares. The section comparison the guard keeps gives the same
result, so the Outcome holds. The implementer should know the explicit
check is new, and that an item approved past an unticked box with
`ATELIER_SKIP` will now be refused at `merge` where it was not before.

## Finding 9: Useful: CI will not run the eval fixtures on atelier-8y7q
Recommendation: defer

For `atelier-8y7q`. Every scenario's `test_grade.py` walks the built
binary, but CI's `evals` job runs only when a change touches `evals/` or
the CI config (`scripts/ci-jobs.sh:49-52`). `atelier-8y7q` changes what
`merge`, `status` and `verdict` do and print, and touches neither. A
fixture it breaks stays red on the base, unseen, until `atelier-ck4r` runs
`test.sh`. Running `./evals/agent-factory/test.sh` belongs in
`atelier-8y7q`'s proof.
