---
schema: atelier.item
schema_version: 3
id: atelier-5asm
title: status may advise a start that is refused, for an item whose branch another checkout has out
status: draft
mission: null
labels:
- bug
priority: medium
blocked_by: []
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-11-22T10:17:47.603786187Z
---

## Goal

Three lines the Rust tool printed as the next step were refused when run.
Each was found by `atelier-zc9b`'s implementer and left, because that
item's Done when did not cover it. In the Bun tool, 2 and 3 cannot happen:
nothing under `ts/packages` prints a `git push` of the base, and `verdict`
commits its own change, so it prints no commit line. Case 1 is what is
left, not yet checked against the Bun tool.

1. Away from the base checkout, `status` says `atelier start <id>` for an
   item whose branch another worktree has checked out, and `start` refuses
   there. `atelier-zc9b` fixed the same advice in the base checkout only.
2. In a base checkout ahead of its remote, `status` says `Push with: git
   push origin master`, which pre-push refuses.
3. The commit line `verdict` prints after a skip carries the skip's
   trailers but not `ATELIER_SKIP="<reason>"`, so pre-commit refuses it
   until the reviewer adds the variable.

## Done when

- [ ] Case 1's printed line, run as printed away from the base checkout, succeeds or is replaced by one that does; a test runs it. If the Bun tool already gets it right, a test shows that and this item closes.
- [ ] `evals/agent-factory/test.sh` passes.

## Scope

In: `status`'s advice in `ts/packages/core/src/orientation.ts`, `start` in `ts/packages/core/src/lifecycle.ts`, and their tests.
