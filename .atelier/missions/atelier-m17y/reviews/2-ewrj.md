---
schema: atelier.review
schema_version: 3
round: 2
commit: 14a6000983db39393c4e0cbffb42d1d398f7a02b
reviewers:
- thread:delegated-task:command%3Amcp%3Adcd8839e-79ab-46de-b95d-7fa872f3a861%3Adelegate-task%3Aac79f903-f88b-4965-9d9a-e9499570a39f
model: claude-fable-5-2
verdict: approve
created_at: 2026-12-03T23:00:32.898741687Z
---

## Summary

I read the plan's diff from c24d5ad to 14a6000 (`mission.md`, the five
changed items, the new `atelier-ds10` and `atelier-f2ii`, `architecture.md`
and `decisions.md`), both round 1 reviews, and every item in full as 14a6000
holds it. All six carried findings are fixed, and I found nothing that
blocks the mission. Two new findings are deferred to the items and the lead.

What I checked, and how:

- **Each carried finding against the files it named.** The lines under each
  finding below say where the fix is.
- **The code the fixes rest on.** `review.rs:56-65` sets `review.commit`
  from the branch tip when the review opens, and `review.rs:374-390` writes
  the verdict for a later commit, so the verdict commit is the right lower
  bound. `actions.rs:176-181` lets `submit` run from `approved`, so the
  guard's "route back to `atelier submit`" can be built. `actions.rs:1019-1024`
  and `1131-1136` match what `architecture.md` section 3 now says about the
  unticked-box check and the `REQUIREMENTS` comparison. `scripts/ci-jobs.sh:49-54`
  runs the `evals` job only for `evals/` and the CI config.
  `t3-extension/src/home/ProjectHome.tsx:274,289` renders a loose item's
  stage from `row.status`. `Cargo.toml:18` is at 0.8.0.
- **The blockers.** `atelier-ds10` has none; `atelier-8y7q` waits on it;
  `atelier-t7ry` on `atelier-8y7q`; `atelier-nct8` and `atelier-7mw8` on
  `atelier-8y7q` and `atelier-t7ry`; `atelier-ck4r` on `atelier-8y7q` and
  `atelier-7mw8`; `atelier-f2ii`, outside the mission, on `atelier-ck4r`.
  The mission's Scope lists the same order.
- **Whether the live eval can have a control.** `evals/agent-factory/README.md:352-360`
  shows the harness already runs a scenario with the binary before and
  after a change to the brief, so `atelier-f2ii`'s "with and without the
  new passage" can be run.
- **The records.** `atelier check` validates 297 items, 19 missions and
  `config.toml`, and `git diff --check origin/master...HEAD` is clean.

What I could not check:

- The human's side chat. The planning thread's last 30 messages hold other
  work, and I did not find the side chat itself, so I rely on round 1's
  reading of Forks A to D. `decisions.md` now adds a sentence to Fork A's
  rationale, under the human's heading, that post-approval edits to
  `.atelier/config.toml` or another item's record are not blocked. I could
  not confirm the human saw that sentence. It answers round 1's deferred
  finding 1-w4rd.7, and it follows from the decision the human did make
  (any code may change after approval, with CI and the trace in place of
  the gate), so I record no finding.
- Nothing was built or run beyond `atelier check`, since the plan changes
  no code. I did not re-verify the line numbers in `architecture.md` beyond
  the seams above.

## Finding 1: Critical: Require the fix commit to follow the conditional verdict
Recommendation: fix now
Was: 1-ht1c.1
Now: fixed

The `conditional-lifecycle` criterion, `atelier-8y7q`'s third Done when
line, `architecture.md` section 2 and `decisions.md` decision 2 now all
bound the fix commit below by the committed conditional verdict commit, as
a strict ancestor. The criterion and the item both ask for the test where
citing the verdict commit leaves the condition open. No text still uses
`review.commit` as the lower bound for the proof.

## Finding 2: Shrink: Limit the post-approval diff to the three surfaces the human selected
Recommendation: fix now
Was: 1-ht1c.2
Now: fixed

The Outcome now makes two promises. Every surface that shows approval
distinguishes open conditions and discharged findings. The post-approval
branch changes appear on the three surfaces of Fork B: `atelier merge`
output, `atelier show` and the Desk's `ChangedSince` slot. The
`clipboard-visibility` criterion and `atelier-t7ry` and `atelier-nct8`
match that.

## Finding 3: Important: atelier-8y7q is the whole core of both features, not a thin first slice
Recommendation: fix now
Was: 1-w4rd.1
Now: fixed

`atelier-ds10` is a new first item with no blocker that removes item code
staleness, keeps the narrow guard and the CI check, and rewrites the
staleness tests. `atelier-8y7q` is blocked by it, holds only the
conditional verdict, and lists staleness removal as out of scope. Neither
item's Done when repeats the other's work.

## Finding 4: Important: AGENTS.md, README.md and the Desk's architecture doc state the rules this mission changes, and no item may edit them
Recommendation: fix now
Was: 1-w4rd.2
Now: fixed

`AGENTS.md` and `README.md` are in `atelier-7mw8`'s Scope and third Done
when line. `docs/architecture/desk.md` and `docs/product/desk.md` are in
`atelier-nct8`'s Scope with a Done when line of their own. The
`docs-and-evals` and `desk-and-extension` criteria name all four.

## Finding 5: Important: atelier-7mw8 documents the post-approval change summary before atelier-t7ry builds it
Recommendation: fix now
Was: 1-w4rd.3
Now: fixed

`atelier-7mw8` is now blocked by `atelier-t7ry`, and its Done when line
asks the documents to match the shipped binary for `atelier-t7ry`'s
summary.

## Finding 6: Important: the live eval the authoring rules ask for before a review passage ships is not filed, and the rollout order does not place it
Recommendation: fix now
Was: 1-w4rd.4
Now: fixed

`atelier-f2ii` is filed outside the mission, labelled `needs-human` and
blocked by `atelier-ck4r`, and holds the matrix and the `caused_by`
tracking. The `rollout-plan` criterion asks the Result to say where that
run sits: before the install of the binary that prints the new brief, or
after it by the human's explicit word.

## Finding 7: Useful: atelier-7mw8 and atelier-t7ry change what the eval fixtures drive, and neither runs them
Recommendation: defer

For `atelier-7mw8` and `atelier-t7ry`. Round 1's finding 1-w4rd.9 was
answered for `atelier-ds10` and `atelier-8y7q`, whose Done when now ask for
a local `./evals/agent-factory/test.sh`. The same gap is open in two more
items. `atelier-7mw8` changes the item review brief and
`skills/agent-factory/`, which are the two things the eval scenarios exist
to guard (`evals/agent-factory/README.md:146-152` says the later-round
scenarios "guard the brief the binary prints"). `atelier-t7ry` changes what
`merge` and `show` print. Neither touches `evals/`, so CI's `evals` job
skips both (`scripts/ci-jobs.sh:49-54`), and neither item's Done when
names `test.sh`. A fixture one of them breaks stays red on `master`,
unseen, until `atelier-ck4r` runs the suite. The mission still reaches its
Outcome, because `atelier-ck4r` and the `docs-and-evals` criterion run
`test.sh` at the end. Each of the two items should run it locally as part
of its proof, as the first two do.

## Finding 8: Useful: on this host the skill is published the moment atelier-7mw8 reaches master, before any binary is installed
Recommendation: defer

For the lead, in the closing rollout item and the Result. `decisions.md`
decision 5 orders the rollout as readers first, then the binary that writes
`conditional` "or publishing the updated skill on a host", and the mission
installs no binary while it is active. On this host the skill is not a
separate publish step: `~/.claude/skills/agent-factory` and
`~/.agents/skills/agent-factory` are symlinks to
`/home/supadava/projects/atelier/skills/agent-factory`, a checkout on
`master`, and the installed binary is 0.8.0. So once `atelier-7mw8` merges
and that checkout is pulled, every agent here reads the new
`roles/implementer.md` and `SKILL.md` while `atelier` still refuses
`verdict conditional` and still applies item staleness. That covers the
agents that implement and review `atelier-ck4r`, and `atelier-nct8` if it
lands later. The harm is small, since the old binary never writes a
conditional verdict and `status` still names the next command. The
`rollout-plan` criterion asks for the exact order on this host, so the
Result should count the merge of `atelier-7mw8` as the skill's publication
here, and the lead should expect the skill and the binary to disagree from
that merge until the install.
