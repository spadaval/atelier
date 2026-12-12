---
schema: atelier.item
schema_version: 3
id: atelier-3dnm
title: Have Pi read identity and role from structured status, and carry guidance pointers in status --json
status: approved
mission: atelier-lbf7
labels: []
priority: medium
blocked_by: []
implementers:
- thread:delegated-task:command%3Amcp%3A8774df84-6084-4c73-b8c5-69477ab862ff%3Adelegate-task%3A42edc8ed-beba-4cc8-a2dc-80dab901d96e
ready: null
trivial: null
caused_by: null
created_at: 2026-12-12T08:48:25.953770543Z
---

## Goal

Pi and other JSON clients take a thread's identity, role and next guidance from the model's structured output instead of parsing prose or branch names.

## Done when

- [x] `atelier-next status --json` carries the guidance pointers the text output prints, as runnable commands, and the orientation version is bumped.
- [x] The Pi extension reads identity, role and the item a branch belongs to from structured status. A configured branch prefix no longer breaks its lookup, and the reviewer tool restriction no longer depends on the first role word found in prose. It keeps its local draft checklist.
- [x] Pi keeps working against the installed Rust tracker's output until cutover, and its Report lists each fallback for atelier-k2if to remove. Tests cover both, with a control that fails when the structured path is removed.

## Scope

`pi-extension/`, the CLI's JSON output and the orientation. From the architectural checkpoint of 2026-12-12; split out of atelier-9gat.

## Report

Pi no longer guesses who a thread is from prose and branch names. `atelier-next status --json` now says which record the caller's checkout belongs to and carries the guidance commands the text prints, and Pi reads its identity, role, item and led mission from that. A branch prefix such as `x/` now finds the item, and a thread that implements one item and reviews another is restricted only in the checkout of the one it reviews.

### What changed

- Core (`orientation.ts`): `ORIENTATION_VERSION` is 6. `Orientation.checkout` is `{ branch, record }`, with the record from `work.ofBranch` (so by the configured prefix), or null when no checkout was read (`--at`, a bare `Work`). `Orientation.guidance` (`OrientationGuidance`) is null from the model, since core does not read the workflow. `orient(caller, checkout?)` takes the checkout as an optional second argument, so Desk and other callers compile unchanged.
- CLI: `guidancePointers` (`workflow.ts`) returns `{ workflow, from, seats: [{ seat, id, commands }] }` or `{ error }`. `pointerLines` now renders that value, so the text and the JSON come from one source. `status` fills `checkout` from the session and `guidance` from the policy, for both text and `--json`.
- Pi (`lib.ts`, `index.ts`, `log.ts`): `readStatus` runs `atelier status --json` first. `standingFromOrientation` accepts only an `atelier.orientation` of version 6 or later. It gives `caller`, the item or mission of the checkout's record, the led mission, and the role. The role is the caller's on the checkout's record. Elsewhere, a thread that reviews and holds no item is a reviewer, and one that holds an item is an implementer. The text is still run and shown to the model. `groundTruth` takes `{ item, mission }` and still reads the item from the checkout's own file, so the local draft checklist counts. The `settled` log row gains `statusSource` and `item`. The package version is 0.8.0.
- CI: the `ts` job now also sets up Node 24, installs tmux if it is missing, and runs `node --test test.mjs` in `pi-extension/`. That is 6 lines. The job runs for any change outside Markdown and records, which includes `pi-extension/*.ts` and `test.mjs`.
- Docs: `ts/README.md` (version 6, `checkout`, `guidance`, and that Pi reads JSON) and `pi-extension/README.md` (structured reading, and the fallbacks below).

### Evidence for Done when

Run locally: in `ts/`, `bun run typecheck` passes and `bun test` gives 241 pass, 1 skip (handoff-guard is not on PATH here) and 0 fail. In `pi-extension/`, `node --test test.mjs` gives 17 pass on Node 26.

1. `status --json` carries the guidance as runnable commands, and the version is bumped. `cli.test.ts` "status --json names the checkout's record by the branch prefix and carries the guidance status prints" uses a fixture with `branch_prefix = "x/"`. On `master`, `checkout` is `{ branch: "master", record: null }`. On `x/t-a` it is the item `t-a`, and `guidance.seats` is `[implementer, t-a]`. Its commands match, line for line, the commands the text prints under `As implementer of t-a:`, and each one runs through the CLI with exit 0. `--workflow latest` is kept in every command. `--at` gives `checkout` and `guidance` null. The version test now expects 6.
2. Pi reads identity, role and the checkout's item from structured status.
   - `test.mjs` "structured status gives identity, role and the checkout's record" checks the reviewer on the checkout's record when the caller also holds another item, the implementer on its own item's branch, a reviewer-only thread off-branch for items and plans, a lead's `caller` and `ledMission`, and a mission branch. Text, another schema and a version 5 orientation are not read as structured.
   - "with structured status, a prefixed branch finds its item..." uses a checkout on `x/demo-1` whose text names the implementer role first. The greeting shows demo-1's goal and unticked lines, `edit` is blocked, and a local draft that ticks a line drops it from the next reminder.
   - `integration.test.ts` runs Pi's `standingFromOrientation` on real `atelier-next status --json` output. It reads the implementer, item reviewer, plan reviewer, nobody, the lead and the checkout's item. A new case with `branch_prefix = "x/"` checks a thread that implements `t-a` and reviews `t-r`, in the checkout of `x/t-r`. The text fallback says implementer, and structured status says reviewer of `t-r`, with its ground truth found.
3. The Rust fallback and the negative controls.
   - "against the Rust tracker, which has no status --json" uses a stand-in that exits 2 on `--json`, as `atelier` 0.10.0 does (checked: `error: unexpected argument '--json' found`). The text gives the reviewer role, the item from the branch and the edit block.
   - The existing tests keep a fake that prints text for every argument, so they also exercise the fallback, and the log test now shows `statusSource: "text"`.
   - Controls: a script removed each guard in turn and ran the suite that covers it. All 10 removals fail: Pi's structured path, the checkout-record rule for the reviewer, the reviewer-only rule off-branch, the item taken from the checkout's record, the version gate, the text fallback, `guidance` in `status --json`, the checkout passed to `orient`, `ofBranch` in `checkout.record` (replaced by the raw branch name), and the kept `--workflow`.

### Fallbacks for atelier-k2if to remove at cutover

All of these are in `pi-extension/`, and are listed in its README under "Until the cutover":

- `standingFromText` and its use in `index.ts` `readStatus`, when `--json` is refused or gives no version 6 orientation.
- `roleFromStatus`: the first `You are the reviewer|implementer of` line.
- `ledMissionFromStatus`: the `You lead mission` line, or a `led by <thread>` line.
- The item and mission taken as the whole branch name. A branch prefix breaks this lookup.
- The identity from `T3CODE_THREAD_ID`, also used by the log when no status has been read.
- The comment in Rust's `view_output.rs` saying Pi reads `You lead mission`, which goes with the Rust tree.

### Limitations

- At cutover Pi needs `atelier` to be the TypeScript CLI. It calls `atelier`, never `atelier-next`, so until then the structured path is exercised only by tests and by anyone who puts `atelier-next` on PATH as `atelier`.
- Each status read now runs two commands: `status --json`, then the text for the model. Against Rust the `--json` call fails fast, and a `git branch` call follows, as before.
- The `settled` log row uses the item from the last status read, not the live branch. A `git checkout` made outside an `atelier` command shows the old item until the next read. This saves one `atelier status --json` per stop.
- A thread that reviews one item and implements another, in a checkout of neither, counts as an implementer and may edit. The text path did the same, since implementer lines print first.
- The edit block is still a nudge: `bash` can write files.
- Nothing installed was changed. The global Pi extension still points at whatever checkout it was installed from.

### Round 1

Review 1-fgtk asked for one fix. The role now depends on the checkout's record, but Pi re-read status only after `atelier` commands, so a plain `git switch` left the edit block on the previous item. Pi now remembers the branch it read status on. Before an `edit` or `write` check, it re-reads status when the live branch differs. The new test "a checkout switched outside any atelier command moves the reviewer's restriction with it" keeps one extension instance and a dual-role thread. It switches the real checkout with `git switch`, with no bash event, from the implementer's branch to the reviewer's and back. `edit` and `write` are blocked only on the reviewer's branch, and nothing is sent. With the refresh removed, that test fails (17 pass, 1 fail).

### Responses

- 1-fgtk.1: fixed in 1484999b762c6cb4bf574a8212e11a7d66e404ad
