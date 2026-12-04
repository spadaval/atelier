---
schema: atelier.review
schema_version: 3
round: 2
commit: 8498fb0d1e3775251309a7a81e024f42611e0494
reviewers:
- thread:delegated-task:command%3Amcp%3Aeefa48db-cf27-4c62-ae3a-5b3701a6e7ae%3Adelegate-task%3Acb1b0c70-4040-4696-8f27-69f72a6e15f2
model: gpt-6.1-sol
verdict: approve
created_at: 2026-12-04T00:25:28.845994802Z
---

## Summary

Reviewed the four carried findings and the changes from 2d2b3de to 8498fb0,
including the shared annotation path, anchored lead holds, approval labels,
review pace, their CLI regressions and the Desk call-site update. All four
findings are fixed. No new blocking problem found in these changes.

Validation in this worktree:

- `TMPDIR=/home/supadava/.cache/atelier-tmp cargo nextest run -j 4 -p atelier-cli --test conditional`: all 12 scenarios pass.
- `TMPDIR=/home/supadava/.cache/atelier-tmp cargo nextest run -j 4 -p atelier-core -p atelier-cli -p atelier-desk`: 497 tests pass, one is skipped, including TypeScript type generation consistency.
- `cargo fmt -- --check` passes. `target/debug/atelier check` validates all records; it also reports the three existing empty mission Why sections.
- An independent temporary-repository scenario confirms that the lead sees both the pending-condition label and the request for a ruling. It then changes the condition to a rebuttal, submits, obtains a later review's approval and merges; the completed item is excluded from the conditional-merge count.

I did not repeat the 12-minute eval harness or run the Desk app's JavaScript
checks. PR #317's checks were still pending when read; none had failed.

## Finding 1: Critical: Keep an anchored not-built condition blocked after its review is edited
Recommendation: fix now
Was: 1-dkqm.1
Response: fixed in d36196f
Now: fixed

`conditional::unmet` now returns `WaitsOnLead` for the anchored term itself.
The regression lowers the current review's recommendation to defer, answers
the original finding not built, and confirms merge refuses and keeps the
branch. The hold no longer depends on the mutable review's open findings.

## Finding 2: Critical: Check condition commits before show and overview report an item approved
Recommendation: fix now
Was: 1-dkqm.2
Response: fixed in d36196f
Now: fixed

Core `annotate` obtains the selected branch tip's committed item and uses
`Repo::approved_requirements` to replace unchecked conditional fixes. The
CLI annotates held, other-started and led entries, and item and mission
views use the same path. The new scenario confirms that both local and
other-worktree `show`, and another thread's status, retain the fix qualifier
when the answer cites the verdict commit, then clear it for a valid fix.

## Finding 3: Critical: Qualify an approval while one of its conditions waits on the lead
Recommendation: fix now
Was: 1-dkqm.3
Response: fixed in d36196f
Now: fixed

`Condition::is_condition` includes `WaitsOnLead`, so `Entry::fixes` retains
these conditions and `say::fixes` qualifies the approval with their count.
The committed regression verifies holder status and show; the independent
scenario also verifies the lead's pending-condition label and ruling prompt.

## Finding 4: Important: Do not report unfinished conditions as fixes merged without another round
Recommendation: fix now
Was: 1-dkqm.4
Response: fixed in d36196f
Now: fixed

`pace` counts only done items whose latest approving review is conditional,
and its output now describes items merged on a conditional approval. The
regression checks absence before merge and presence after a direct merge.
The independent scenario confirms absence after a rebuttal, another review
round and an unconditional approval's merge.
