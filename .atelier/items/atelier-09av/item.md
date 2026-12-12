---
schema: atelier.item
schema_version: 3
id: atelier-09av
title: Let a base with a plain Git remote and no forge publish its Atelier merges
status: building
mission: atelier-lbf7
labels: []
priority: medium
blocked_by: []
implementers:
- thread:delegated-task:command%3Amcp%3Aa3fc072a-0f3f-4efe-84e2-a200a09a3c0f%3Adelegate-task%3A7b124848-a8ca-4810-8b44-bd70a4ed9de6
ready: null
trivial: null
caused_by: atelier-b5ms
created_at: 2026-12-12T18:14:06.865292949Z
---

## Goal

A repository whose base lives on a plain Git remote (a bare repository, or any host that is not a GitHub forge) can publish what `atelier merge` landed without passing a rule. Under the Bun build it cannot: `merge` moves only the local base, and the pre-push hook refuses every push that moves the base, so each push of merged work needs `ATELIER_SKIP`. The Rust tool's pre-push hook let such a base receive its own merge commits. atelier-b5ms dropped that exception, reasoning that this build's `merge` moves the base without a push; that covers the local move, not publishing it.

Found by atelier-gfm4: the `refused-push` eval's `test_an_approved_merge_pushed_passes` is marked as an expected failure until this lands.

## Done when

- [ ] After an approved item merges with `atelier merge` in a clone whose origin is a bare repository and whose config names no forge, `git push origin <base>` succeeds with the hooks installed, and a push that brings any commit outside an Atelier merge is still refused. Tests cover both, in `ts/packages/cli/test/hooks.test.ts` or beside it.
- [ ] `evals/agent-factory/scenarios/refused-push/test_grade.py` no longer marks `test_an_approved_merge_pushed_passes` as an expected failure, and it passes.
- [ ] `ts/README.md`'s row for this behaviour says what this build does.

## Scope

The pre-push hook in `ts/packages/cli/src/hooks.ts`, or `merge` pushing the base to a configured plain remote, whichever the implementer shows is safer; the refused-push fixture; `ts/README.md`.
