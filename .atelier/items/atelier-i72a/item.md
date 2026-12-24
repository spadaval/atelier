---
schema: atelier.item
schema_version: 3
id: atelier-i72a
title: Let the thread holding work with no mission pass a rule with ATELIER_SKIP
status: in_review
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

- [x] On work in no mission, the thread holding it passes a rule with a reason on `start`, the merge gate, a failed check it names and CI it names, and the commit records that thread. Another thread, and an empty reason, are refused.
- [x] `atelier rule` at the round cap takes the same holder on an item in no mission.
- [x] Unchanged, with tests: in a mission only its lead or the human passes rules, including rules about a mission's work met on a branch in no mission; a decision marked as the human's is passed only by the human.
- [x] The messages, help, documents and implementer guidance that stated the old rule state the new one.

## Scope

Who may pass a rule in the Bun build (`ts/`) and the text that says so. Whether `--thread human` needs a confirmation is atelier-kmb9.

## Report

On work in no mission, the thread holding it can now pass a rule with `ATELIER_SKIP="<reason>"`, or rule at the round cap with `atelier rule`, and the commit names that thread. Before, only `--thread human` got through, which recorded the human as the one who acted. An empty reason and any other thread are still refused.

This also means a holder can merge its own unreviewed item in no mission by giving a reason. The tool records that and does not stop it. The implementer guidance says to do it only on a ruling from the human or the thread that started it.

### What changed

- `core/src/override.ts`: `mayRule` is the one test of who may pass rules: the mission's lead, the `holder` of work in no mission, or the human. `rule()` uses it too.
- `core/src/lifecycle.ts`: `itemScope` says whom an item answers to. An item its branch takes out of a mission still answers to that mission, so a holder cannot detach an item to pass its rules.
- Work nobody holds: for `start` on a blocked item it is the thread starting it, and for a backlog branch the thread merging it.
- `delivery/src/merge.ts`: where a branch in no mission breaks a rule about a mission's work (a mission's item claimed or finished since, an unreviewed plan amendment), its holder may not pass it. Before, only the human could, and that stays so.
- The round cap on an item in no mission is now a decision owed by the "lead" and not the "human", the same as a finding `not built` already was. Its message says the holder rules on the word of the human or the thread that started it.
- The refusal there is now `not holder` and names the holder. Help text, `README.md`, `ts/README.md`, `docs/product.md`, `docs/design.md` (a decision row), `docs/rust-differences.md`, the eval notes and both copies of the implementer role say the new rule.

### Evidence

- `bun run typecheck` passes. In `ts/`, core's override, reader, next, lifecycle and amendment tests with all of delivery: 303 pass, 4 skip, 0 fail. The new CI case in `forge.test.ts` passes. `packages/desk`: 159 pass. `packages/cli` and `packages/workflow`: 203 pass, 1 fail, fixed below. The rest of core was left to CI.
- `evals/agent-factory/test.sh ts/dist/atelier loop refused-push` passes. No model was run against the changed guidance.
- The case that prompted this is `merge.test.ts`, "with no mission, the holder merges past a finding not built and a failed check it names".
- Controls: with each of these removed in a copy, at least one of the new or extended tests failed, and the unmodified copy passed: the holder match, the human's-decision guard, the detached-item guard, and the guard on a mission's rules met from a branch in no mission.

### Also fixed

`cli/test/e2e.test.ts` failed every time under Bun 1.5.0, on the base commit too: the fake `gh` meant to hang exited at once. CI pins 1.4.5, so it did not show there. A timer now keeps it alive, in its own commit.

### Limits

- The skill in `skills/agent-factory` is read live from this repository's main checkout on the work host, so its new paragraph takes effect before the installed binary does. Until the binary is replaced, a holder following it gets the old refusal and nothing is written.
