---
schema: atelier.item
schema_version: 3
id: atelier-i72a
title: Let the thread holding work with no mission pass a rule with ATELIER_SKIP
status: building
mission: null
labels: []
priority: medium
blocked_by: []
implementers:
- mcp:launch:5ce14e978491c7cc7aec2cc05310c22d51f4cfa11a16cadb591705ce9f302384
ready: null
trivial: null
caused_by: null
created_at: 2026-12-24T06:17:55.990Z
---

## Goal

Let an agent act on a ruling the human has just given on work in no mission, with the record naming the thread that acted. Today `ATELIER_SKIP` and `atelier rule` refuse every thread there but `human`, so the only way through is `--thread human`, which records the human as the one who acted. That happened to `cosplay-studio-zc6c` on 2026-12-24.

## Ready for review

- [ ] On work in no mission, the thread holding it passes a rule with a reason on `start`, the merge gate, a failed check it names and CI it names, and the commit records that thread. Another thread, and an empty reason, are refused.
- [ ] `atelier rule` at the round cap takes the same holder on an item in no mission.
- [ ] Unchanged, with tests: in a mission only its lead or the human passes rules, including rules about a mission's work met on a branch in no mission; a decision marked as the human's is passed only by the human.
- [ ] The messages, help, documents and implementer guidance that stated the old rule state the new one.

## Scope

Who may pass a rule in the Bun build (`ts/`) and the text that says so. Whether `--thread human` needs a confirmation is atelier-kmb9.
