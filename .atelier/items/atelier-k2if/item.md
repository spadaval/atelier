---
schema: atelier.item
schema_version: 3
id: atelier-k2if
title: Validate the cutover, ship the Bun CLI and retire the Rust implementation
status: approved
mission: atelier-lbf7
labels: []
priority: medium
blocked_by:
- atelier-femt
- atelier-65c9
- atelier-2k5x
- atelier-r56m
- atelier-kv6l
- atelier-tjyv
implementers:
- thread:delegated-task:command%3Amcp%3Aa220163b-847d-43b7-b343-96de02717dde%3Adelegate-task%3Aadb8f788-6d39-42ba-aa0a-0c80ec8873df
ready: null
trivial: null
caused_by: null
created_at: 2026-12-12T03:52:38.405579830Z
---

## Goal

Make the TypeScript implementation the one Atelier users build, test and install. The removal and switch landed as atelier-43ls, atelier-dmqp, atelier-b5ms, atelier-gfm4, atelier-nuag, atelier-zsqd and atelier-wlkl; this item proves the result and says how a host crosses over and back.

## Done when

- [x] Rehearse on disposable copies with the installed build under a PATH with no Rust and no Bun: a clean install, `setup`, a full mission and a standalone item, both workflows and a trusted project extension, the Desk serving the copy with a human action, Pi and session hooks, and a copy of this repository's history read without rewriting; then roll back to the Rust tool and show the records the Bun tool wrote still read and `check` passes. The rehearsal is a committed script, run in CI where it fits.
- [x] Compare next actions as well as states with the Rust tool, on real history and the recorded fixture, with the negative cases from atelier-vl73, and list every intended behaviour difference in one document, among them the human's go-ahead on plans, who may set or drop work, and the per-clone trust of a project extension.
- [x] Upgrade notes say how a host moves from Rust 0.10.0 or 0.12.0 to the Bun build and back: hooks finding `atelier` on PATH, the Desk's `work-next/` clones, pinned source installs such as atelier-pv58, the cutover kit and Rust source at 694df136d, the version 0.13.0 with no tag yet, the known limits, and what was not tested.
- [x] Each "For atelier-k2if" line in the mission's notes.md is closed or listed as a limitation.

## Scope

`ts/scripts/rehearse.ts`, its CI step, `docs/upgrade.md`, `docs/rust-differences.md` and the docs that point to them. No public release, host installation or destructive migration. Keep historical evidence accessible.

## Report

A host can now move to the Bun build with a documented path back, and the move is rehearsed on every CI run. The rehearsal found one thing the plan had wrong: the path back is Rust 0.12.0, not the hosts' 0.10.0. The Bun tool writes an item's checklist as `## Ready for review`, which 0.10.0 refuses in `check`, the pre-commit hook and `merge`.

### What landed

- `ts/scripts/rehearse.ts` installs both executables with `scripts/install.ts` into a temporary prefix. It then drives them on disposable repositories under a PATH of that prefix, a stand-in `gh`, `/usr/bin` and `/bin`, after checking that no `cargo`, `rustc`, `rustup`, Rust `atelier` or `bun` is on it. The forge is the end-to-end test's controlled `gh` over a local bare repository, run on Bun by its absolute path. HOME and Git's global configuration are temporary too. Each step prints `ok - ...`, and a JSON evidence line ends the run.
- CI's `ts` job runs it after Pi's tests, with a full-history checkout. It takes about 30 seconds. Its rollback step runs only with `--rust <binary>`, which CI cannot give since atelier-zsqd, so CI skips it and says so.
- `docs/upgrade.md`: the upgrade, the rollback, pinned installs, the known limits, what the rehearsal covers and what was not tested.
- `docs/rust-differences.md`: every intended difference, grouped, each pointing to its detail and tests.
- Pointers in `docs/index.md`, `ts/README.md` and a 0.13.0 (unreleased) entry in `CHANGELOG.md`. Two stale lines were fixed: `ts/README.md` still listed the Desk's answer as atelier-r56m's, and `docs/product/desk.md` left the post-approval comparison to atelier-b5ms, which dropped it.

### Evidence

1. The rehearsal, run here with `bun scripts/rehearse.ts --rust <0.12.0> --rust <installed 0.10.0>` from a clean `ts/dist` (27.5 s, 243 MB peak). Every step passed:
   - Install and PATH: `atelier 0.13.0`, with neither Rust nor Bun on the PATH.
   - `setup`, `setup claude` and `setup codex` in a new project. The three session hook commands from `.claude/settings.json` and `.codex/hooks.json` run through `sh` and exit 0, and SessionStart prints the orientation. The pre-commit hook refuses a staged broken record.
   - A mission from `plan` to `close`:
     - A planner cannot review its own plan.
     - There are two plan reviews: one asks for a change, one approves.
     - The plan's merge is refused until the finding is answered and the human's go-ahead is recorded. Then it merges through the forge.
     - `publish lead` lands the lead.
     - An implementer cannot review its own item. Round 1 asks for changes, the implementer is told so, and the merge is refused with the base unmoved.
     - The fix is answered, approved in round 2 and merged.
     - The Result and the close are published, and `show` reads the mission as done.
   - Both workflows and an extension. The mission ran on the default workflow (`guide --json` says `default`). A standalone item then lands `.atelier/workflow.toml` (`latest`) and `.atelier/extension.ts`. The next item:
     - Its brief comes from latest and says the extension is not loaded.
     - `validate` is refused as untrusted. After `atelier trust`, the brief carries the extension's guidance, and `validate` finds the missing transcript in the committed review.
     - Its approval without the transcript is recorded, but `merge` refuses it and the base does not move.
     - A third item, approved with the transcript, validates and merges.
   - Pi: `pi-extension/lib.ts`, on Node, runs the installed `atelier status --json` in the implementer's checkout. It reads `role: implementer` and the item.
   - The Desk: the installed `atelier-desk` serves the project on loopback. A needs-human item's page offers `can_answer`. `POST /api/action` with the human's answer is taken, and the forge's `backlog/answer-<id>` holds the answer with the label removed.
   - History: a full clone of this repository's base (dc1b9be12, 132 refs) passes `check`, and `list`, `list --done` and `status` read it. Every ref, the working tree and HEAD are the same afterwards.
   - Rollback with Rust 0.12.0, once the install was removed: `check` passes on every record the Bun tool wrote, `show` reads the mission as done, and `list --done` lists the three merged items. The hooks `setup` installed run 0.12.0: post-checkout on `git worktree add`, a broken record refused at commit, and a clean commit passing.
   - Rollback with Rust 0.10.0: `check` refuses exactly the 4 items the Bun tool created, each for "the item has no `## Done when` section", and nothing else. The step expects that refusal and records it.
2. Comparison with the Rust tool:
   - `bun scripts/compare.ts` on a read-only mirror of this repository at 4c777431c, against the installed 0.10.0 and again against 0.12.0. Each found 370 items, 5 thread statuses, 372 next actions checked, 0 differences and 0 intended differences.
   - `packages/core/test/baseline.test.ts` compares the recorded Rust fixture answers. Its controls report a disagreeing baseline and a recommendation the operation refuses.
   - `packages/core/test/next.test.ts` holds atelier-vl73's negative cases: a proposal on another branch, a draft mission open on its branch, `start --new` in a proposed, missing, done or dropped mission, a missing checklist, needs-human items, and the override.
   - All 21 tests in those two files pass here.
   - `docs/rust-differences.md` lists the differences, the three decisions first.
3. Upgrade notes: `docs/upgrade.md`, covering each topic in the checklist line.
4. Notes lines:
   - Desk differences: closed or listed, in atelier-dmqp and `docs/rust-differences.md`.
   - Linux and macOS only: listed.
   - Port or drop list and `schema_version = 3.0`: atelier-b5ms.
   - Removal order: atelier-nuag, then atelier-zsqd.
   - Client fallbacks: atelier-dmqp.
   - Parity evidence: `ts/parity/`, atelier-zsqd.
   - Guard-removal controls: CI's `controls` job, atelier-b5ms.
   - `setup` missing from the end-to-end test: now in the rehearsal.
   - Known limits: `docs/upgrade.md`.
   - `latest` roles naming the tool's commands and the gardening procedure naming `atelier patterns`: done in `packages/workflow/guidance/latest/`.
   - The intermittent delivery test and the `extension` timeout: not seen in this item's runs.
   - The old tool landing the switch: atelier-nuag's Report shows 0.10.0 merging under the Bun-only checks, and atelier-zsqd merged with it. This item has its record checklist under `## Done when`, so 0.10.0 can land it too.

### Limitations and untested paths

- The rollback cannot run in CI. It needs a Rust binary, and CI stopped building one at atelier-zsqd. The 0.12.0 used here is the `atelier-baseline` artifact CI built in run 49015537588 from 694df136d's crates. GitHub expires it on 2026-12-19, after which a rollback rehearsal needs a build from 694df136d.
- Not tested:
  - macOS: darwin-arm64 runs only in the release workflow, and darwin-x64 is never run.
  - The release's publish job.
  - `desk/service/install.sh` and the systemd unit on a real host.
  - A real forge.
  - T3 Code itself, beyond the `extension` job's stand-in.
  - Live model runs.
  - The pinned-install recipe for astromech.
  - The cutover kit adopting a host.
- Pi ran as its library on Node, not inside Pi. The Desk's stop was not rehearsed here, only the answer. The stop is covered by `packages/desk/test/act.test.ts`.
- Pi needs a Node that runs TypeScript. This host's `/usr/bin/node` (22.22) is built without it, so the rehearsal uses the first `node` on the caller's PATH.
- The rehearsal's merge check uses only `run`, which 0.10.0 needs. A project whose `config.toml` uses `name`, `cwd` or `paths` cannot roll back to 0.10.0, as `docs/upgrade.md` says.

### Responses

- 1-xvki.1: fixed in 57b72ffcf9221ffadb72cd0174c1cc715e6e8f3b
