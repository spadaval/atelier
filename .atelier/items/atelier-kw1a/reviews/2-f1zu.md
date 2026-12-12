---
schema: atelier.review
schema_version: 3
round: 2
commit: 118bb9efd33f1c09c5695b14c6f681b6fa5460f3
reviewers:
- thread:delegated-task:command%3Amcp%3Aa6b6ee84-f282-4590-bbf5-363a369f2ea6%3Adelegate-task%3A39e89de6-326a-4f71-a2ba-36c54717bd64
model: gpt-6.1-sol
verdict: approve
created_at: 2026-12-12T07:15:35.167255541Z
---

## Summary

The three round-1 findings are fixed. I reviewed the changes since
ef73da2a814ac1a5aee9af3aeefaec1894ac4c65 through
118bb9efd33f1c09c5695b14c6f681b6fa5460f3, concentrating on commit
1db2794395aac57e7bf7f6dbdc025a854c0414a5, its regression tests, the CLI
wording and the revised reproducibility claim. I checked the fixes against
the repository reader, record parser and counted-copy selection. I left the
earlier round's judgments of the unchanged scope and checklist in place.

In `ts/`, `bun run typecheck` passed. The focused patterns and CLI tests
passed (18 tests), and `bun test` passed with 200 pass, 1 skip and 0 fail.
The skipped test compares the reader with the Rust baseline binary;
`ATELIER_BASELINE` was not set. Independent disposable-repository checks
also verified the unread-review error in both JSON and text, the same
account at `--at`, quoted statuses at both the merge and its first parent,
and source revisions and text labels for a suggestion from an item's own
unmerged branch.

The real-history run at `a0d991ea9` reproduced 141 done items, 136
attributed, 5 unknown, no unread records and the 79-of-136 baseline. Its
two leading path rows and component totals matched the report. I found no
new blocking problems in the changes. I could not check PR CI: the T3 PR
reader returned "This thread's project has no recognised remote. Pass
host or url."

## Finding 1: [P2] Report unreadable records instead of silently removing their history
Recommendation: fix now
Was: 1-az74.1
Response: fixed in 1db2794395aac57e7bf7f6dbdc025a854c0414a5
Now: fixed

`patterns` now reads the base snapshot's item problems into `unread`, and
the text reports "Incomplete" with each file, field and error. The new
regression and an independent CLI check both show that an invalid review
at the base tip is exposed live and at the advertised historical revision.

## Finding 2: [P2] Parse carried items' statuses as record data
Recommendation: fix now
Was: 1-az74.2
Response: fixed in 1db2794395aac57e7bf7f6dbdc025a854c0414a5
Now: fixed

`statusAt` uses `parseItem` for the merge and first-parent versions.
The regression verifies identical attribution for plain, single-quoted
and double-quoted approved statuses, and another test leaves a merge
unattributed when a changed item's record cannot be parsed. I also checked
that editing an already completed item whose statuses are quoted does not
falsely mark the later merge as carrying it.

## Finding 3: [P2] The advertised rerun does not reproduce branch-derived follow-up evidence
Recommendation: fix now
Was: 1-az74.3
Response: fixed in 1db2794395aac57e7bf7f6dbdc025a854c0414a5
Now: fixed

The schema comments, README and text now distinguish the reproducible base
analysis from live branch suggestions. Each `bearsOn` entry records its
source and commit, and text labels branch-derived entries. The new test
checks an unmerged backlog suggestion and identical base analysis at
`--at`; my independent check covers an item's own unmerged branch as well.
