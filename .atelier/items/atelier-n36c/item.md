---
schema: atelier.item
schema_version: 3
id: atelier-n36c
title: Decide whether records may hold home directory paths, and clean the finished ones and the scorecard baseline if not
status: open
mission: null
labels: []
priority: low
blocked_by: []
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-26T07:12:20.804Z
---

## Goal

Settle whether this public repository's records may name a home directory.
Mission atelier-5t88 took one host's tailnet address, host names and home
paths out of the documents and the installer, and left two places alone:
finished records under `.atelier/` (83 files hold a home directory path,
mostly reviewers' links to files in their own checkouts, and 5 hold a host
name) and `docs/architecture/quality/scorecard-baseline/`, whose manifest
holds such paths on about 4,100 lines as the keys the scorecard scripts
read. Neither holds a tailnet address or DNS name.

Cleaning them once would not last: agents write checkout paths into new
reports and reviews every day. So the question is the rule first. Either
records may hold such paths, and this item is dropped with that reason, or
they may not, and then the pre-commit check refuses them, the brief tells
reviewers to link by repository-relative path, and the finished records and
the baseline are rewritten.

## Ready for review

- [ ] The rule is written in `docs/design.md` with its reason.
- [ ] If paths are refused: `atelier check --staged` refuses a record that
  holds one, the review brief says how to link instead, the finished records
  hold none, and the scorecard scripts and their tests pass against the
  rewritten baseline.

## Scope

The rule, the check, the brief and the two places named. Rewriting an
agreed mission's plan sections is an amendment and needs its own review.
Git history is not rewritten.
