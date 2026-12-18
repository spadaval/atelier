---
schema: atelier.item
schema_version: 3
id: atelier-em7n
title: Keep the review handoff readable when submit finds 65,996 untracked files
status: open
mission: null
labels: []
priority: medium
blocked_by: []
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-18T03:41:55.230Z
---

## Goal

Keep the review task and pull request visible when a checkout has many untracked files. Submitting atelier-ui29 printed every one of 65,996 paths under an old target directory, over 6 MB of text. The command succeeded, but the review handoff was easy to lose to output limits. Publishing a record-only follow-up from that checkout refused the same paths one per line, over 11 MB of text.

## Ready for review

- [ ] A short warning still names the uncommitted files the reviewer will miss.
- [ ] A large set produces a bounded warning with the omitted count and a way to inspect all paths. The review task and pull request remain visible. The publish refusal also stays bounded and keeps its recovery command.
- [ ] Tests exercise small and large sets without modifying or hiding the caller's files.

## Scope

Look at uncommittedElsewhere and the submit message in ts/packages/core/src/lifecycle.ts. The message evaluates the same Git query twice when the list is nonempty. Preserve the current exclusions and avoid changing the caller's ignore rules.
