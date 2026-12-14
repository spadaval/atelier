---
schema: atelier.review
schema_version: 3
round: 3
commit: 7bdfba048c33628824f21cce6db7ee0c69677372
reviewers:
- thread:delegated-task:command%3Amcp%3Ab309f37e-45aa-449f-a14e-43ac48f75cd4%3Adelegate-task%3A9036e372-88ca-4c4a-a60e-34d1a2215b18
model: gpt-6.1-sol
verdict: approve
created_at: 2026-12-14T19:44:33.754744940Z
---

## Summary

Reviewed the changes from 2861b5652b3962fb1bb98c459485f1b7bb85dd9a
through 7bdfba048c33628824f21cce6db7ee0c69677372 against the three
carried findings. Checked the decoded-value boundary, codec and frozen
snapshot validation, shared bounded invariant evaluation, public docs and
new regression tests. All three findings are fixed; no new findings.

Ran `bun run typecheck`, `bun test packages/workflows/` (34 pass, 470
assertions), `atelier check` and `git diff --check`; all passed. The
focused tests exercise refused create, update and transition calls with
unchanged files/history, unsupported values decoded from stored records,
ordinary DateFromString/NumberFromString values, mutually dependent items
and recovery of previously pruned peers.

Read PR #447's checks at the reviewed head: five passed, five pending and
none failed. CI was not complete. I did not repeat earlier rounds' whole
change review or run a heavy local build.

## Finding 1: Critical: Successful writes can produce records their own schema cannot read
Recommendation: fix now
Was: 2-n3mt.1
Response: fixed in f6dd8c48ccb9a26db7c749aaf4aa6e2bafcc1583
Now: fixed

`validateDecodedValue` rejects unsupported containers before encoding,
cloning or writing, and stored reads apply the same boundary. The
round-trip comparison no longer treats distinct Map/Set instances as
equal. `prepareDataForState` checks the codec, YAML and frozen public
snapshot before publication. Regression coverage refuses the earlier
lossy Map codecs, preserves an existing item's bytes and history when a
Map/Set patch is refused, and keeps supported DateFromString and
NumberFromString values readable across subsequent calls. The explicit
supported-value limit is recorded in the delivery contract and README.

## Finding 2: Important: Current-state validation and mutation validation use different related-item views
Recommendation: fix now
Was: 2-n3mt.6
Response: fixed in f6dd8c48ccb9a26db7c749aaf4aa6e2bafcc1583
Now: fixed

Fresh reads and proposed writes now share `evaluateSnapshotInvariants`.
`evaluateCandidateInSnapshot` inserts the target into all schema-valid
records, including previously pruned peers, and requires it to survive
the same bounded pruning before writing. Create, update and transition
all use this check. The tests reproduce the mutually dependent pair,
refuse the write without changing files/history, and cover recovery of
peers made valid by a candidate. The documented single-target guarantee
does not require multi-item writes or preserve unrelated peers.

## Finding 3: Important: Snapshot cloning erases schema classes and makes subsequent valid edits fail
Recommendation: fix now
Was: 2-n3mt.8
Response: fixed in f6dd8c48ccb9a26db7c749aaf4aa6e2bafcc1583
Now: fixed

Candidate data and decoded stored data are checked for unsupported class
instances before `freezeClone` can erase their prototypes. Patch shapes
are also checked before spreading. The Schema.Class regression now
refuses creation with a diagnostic naming the class and Schema.Struct;
stored class records remain inspectable and unchanged. Supported plain
objects and codec-backed Dates retain their runtime values through a
fresh read, empty update and transition. The README states this boundary.
