---
schema: atelier.review
schema_version: 3
round: 1
commit: 36cc9f49901675a8118fad52766e27f71e89944b
reviewers:
- thread:delegated-task:command%3Amcp%3A51d8a71f-8e85-4dd3-bf61-519d84ed7d34%3Adelegate-task%3Ac225a38c-12af-42ec-9fc5-00f8d0830531
model: gpt-6.1-sol
verdict: changes
created_at: 2026-12-31T07:55:37.074Z
---


## Summary

Reviewed the plan at `36cc9f49901675a8118fad52766e27f71e89944b`, its
architecture and decisions, all eight mission items, and the four separate
investigation items filed with it. I did not read the other round-1 review
before this verdict.

- **Complexity: high.** This introduces an executable policy contract shared
  by every command, both hooks and the server, then converts seven repositories.
- **Value: high.** One policy reader and repository-local component contracts
  deliver the stated goal; keeping drift and usability observations out of
  merge gates limits the cost.
- **Risk of merging it: high.** The plan makes routine reads execute
  unaccepted branch code while promising containment the proposed mechanism
  does not provide.

The consolidation is worth doing, and the separate workflow-model spike is
a reasonable boundary. I checked the current base resolver, trust loader,
component selection, hooks, merge gate and record rules against the proposed
contracts. The old merge implementation does choose checks from the base;
that supports the proposed replacement in place. A scratch Bun child-process
probe wrote a marker before hanging; killing the child on timeout left the
write intact. The probe was removed. This tests the proposed containment
mechanism, not an implementation of this unbuilt plan. I did not inspect the
private charter, the other repositories or the live host, and did not run a
host conversion. `atelier check` passed: every record reads and both
component descriptors validate.

The two findings below need answers before this plan becomes the next
lead's authority.

## Finding 1: Important: A timeout does not contain branch policy code to its own command

Recommendation: fix now

`architecture.md`, Contracts, and `decisions.md`, 2, evaluate a branch's
`atelier.ts` in a child process to obtain data. The mission's
**chosen-before-run** criterion then promises that a throwing or hanging
file refuses that branch's command "and nothing else"; Recorded disagreement
makes effects beyond that branch's commands the condition for changing the
design. The planned proof in `atelier-sff0` only throws at import time.

An import executes top-level statements before there is any data to extract.
The current loader explicitly permits Node/Bun built-ins
(`ts/packages/cli/src/eval-loader.ts`, `materializeGraph`). A child process
with the caller's privileges can write shared repository or Git state, or
leave another process running, before it throws or times out. The scratch
probe confirmed the filesystem case. A different process and a time limit
do not undo those effects. Not calling an exported function does not make
this a data-only read.

This expands the existing execution boundary: today's loader imports the
anchored accepted base after trust, whereas this plan also imports an
unaccepted branch during routine reads. The observation that a reviewer may
later run its tests does not make those two boundaries equivalent.

Settle that boundary in the plan and its tests. Either avoid executing
unaccepted modules for these reads, or state explicitly that trusting the
clone also trusts those branch imports with the caller's privileges and
remove the unsupported isolation promises. If confinement is retained as a
requirement, name a mechanism that actually restricts shared file and
process effects and test an effect before a throw or timeout. Do not present
the throwing-only test as proof of confinement.

## Finding 2: Important: The records-preservation proof excludes the records needed to land a conversion

Recommendation: fix now

The mission Outcome says every item, mission and review remains byte for
byte unchanged. `atelier-mob2` makes the proof stricter still: its Ready for
review checklist requires `git diff --stat` across each repository's
conversion to show nothing under `.atelier/items/` or `.atelier/missions/`.
The same plan requires the conversions to follow each repository's ordinary
reviewed delivery workflow.

In this repository those requirements conflict. `AGENTS.md` requires a code
change on an item's branch, a Report, and an independent review.
`changeConditions` in `ts/packages/core/src/changes.ts` refuses code on a
non-item branch, and `gate` in `ts/packages/delivery/src/merge.ts` applies
`mergeGate` to the item. The conversion item and its review therefore add or
change records in exactly the directories the proposed empty diff forbids.
The interval starts before the first conversion commit and ends after the
reviewed conversion lands, so it includes that ordinary delivery evidence.

Preserve the actual invariant: converting policy must not rewrite delivery
records or their format. Define the comparison to exclude explicitly named
conversion-item and review records, while checking all other records for
unintended edits. Align the mission Outcome, **records-untouched** criterion
and the cutover checklist with that proof. This needs no bypass of review
and no extra migration phase.
