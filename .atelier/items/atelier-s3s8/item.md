---
schema: atelier.item
schema_version: 3
id: atelier-s3s8
title: Add atelier respond for item and plan findings
status: changes_requested
mission: atelier-wrwr
labels: []
priority: high
blocked_by:
- atelier-7xbs
implementers:
- thread:delegated-task:command%3Amcp%3A5d096ad4-7f38-4d7e-ab43-e35a8e69fffc%3Adelegate-task%3A57116ed4-5672-4320-9849-f46c89e690f5
ready: null
trivial: null
caused_by: null
created_at: 2026-12-04T04:04:35.838331189Z
---

## Goal

Give implementers and planners a dedicated `atelier respond` command that writes canonical Markdown response lines and validates them immediately, eliminating hand-formatted malformed-response failures on items and establishing the backward-compatible `## Plan responses` section on missions needed for advisory round-2+ plan reviews. See `.atelier/missions/atelier-wrwr/architecture.md` and `decisions.md`.

## Done when

- [x] `atelier respond <finding>` supports item findings (`--fixed [<commit>]`, `--rebutted <fact>`, `--not-built <reason>`) on item branches and mission plan findings (`--fixed [<commit>]`, `--declined <reason>`) on mission or backlog branches, refusing flags that do not apply to the target kind.
- [x] `--fixed` defaults to the current `HEAD` commit; running `atelier respond` with an identical answer leaves the file untouched; answering a previously answered finding replaces only that finding's valid line without clobbering malformed lines for other findings.
- [x] `atelier respond` validates immediately before writing: the finding exists and is open on the target item or mission, any `--fixed` commit resolves uniquely on the branch (and strictly follows the committed conditional verdict commit when answering a conditional approval), and `--rebutted`/`--not-built`/`--declined` text is non-empty and single-line.
- [x] Plan answers are stored under a dedicated top-level `## Plan responses` section in `mission.md` (outside `## Result` and outside the frozen plan sections), and malformed lines there preserve partial readability in `status`/`show` while failing validation; a proposed mission with `## Plan responses` does not count as having `## Result` written on older 0.8.0/0.9.0 readers.
- [x] CLI guidance and `status` output recommend `atelier respond` with single-quoted text examples; deterministic unit and CLI integration tests cover item responses, conditional-verdict commit checks, plan responses, idempotence, replacement beside malformed lines, and older-reader `## Result` safety.

## Scope

Core response parsing/validation in `crates/atelier-core/` and the new `respond` command and guidance text in `crates/atelier-cli/`, plus their tests.

## Report

`atelier respond <finding>` now writes and checks the one line that answers a review finding, so an implementer or planner no longer formats it by hand. The command is in `crates/atelier-cli/src/respond.rs`; the line parsing and writing is in `crates/atelier-core/src/records/body.rs`.

What it does:

- On an item's branch it answers a finding of that item with `--fixed [<commit>]`, `--rebutted '<fact>'` or `--not-built '<reason>'`, under `### Responses` in the Report. It refuses `--declined` and `--mission` there.
- On a mission's branch or a backlog branch it answers a plan review's finding with `--fixed [<commit>]` or `--declined '<reason>'`, under a new top-level `## Plan responses` in `mission.md`. It refuses `--rebutted` and `--not-built` there. The mission is the one `--mission <id>` names, else the branch's own when it has a review of the finding's name, else the one mission in the checkout that has such a review file. It refuses when none or several do. In the base's checkout and on a detached HEAD it is refused by the same rules as any record change, which `ATELIER_SKIP` passes.
- It commits nothing. On an item that is building or has changes requested it points at `atelier submit`; otherwise it prints the `git commit` for the one file.

Decisions I made that a reviewer should weigh:

- `--fixed` writes the full 40-character hash, whether HEAD was taken or an abbreviation was given. A full hash cannot become ambiguous later.
- A commit that is not a single commit of this clone, is not in the branch's history, or is not after the conditional verdict is a hard refusal that `ATELIER_SKIP` does not pass. `merge` refuses the same line later, so writing it would only move the failure.
- For an item, "open" is `ItemDir::open_findings()`, the same set `status` lists. For a plan, it is the new `MissionDir::answerable()`: every fix-now finding except one whose own lines say `Now: fixed` or `Now: withdrawn` or carry a decision. A round-1 finding stays answerable after a round-2 reviewer marks it fixed or withdrawn, as the lead's round-3 note asks. A round-2 finding that is `Now: kept` is answerable under both its names; `atelier-wurt` decides which name merge enforcement asks for.
- `## Plan responses` is inserted before `## Result`, so Result stays the last section, where its author writes it. A mission with no `## Result` heading gets the section at its end. It is not in `PLAN_SECTIONS`, so an answer is no plan change.
- `respond` writes through `Store::write_item` and `write_mission` rather than the planner's `save`, because `save` refuses a record that already holds a malformed line for another finding, and the point is to repair one line beside such lines. It names the malformed lines it left.
- `atelier respond --fixed 1-ab12.1`, where clap reads the finding as the commit, is taken as `respond 1-ab12.1 --fixed`. A finding's name is never a hash.
- When `--fixed` takes HEAD while tracked files outside `.atelier/` are uncommitted, it adds one line naming them, since the fix may not be in the commit it named.
- Validation: a malformed line under `## Plan responses`, and a valid line that names no finding of the mission's plan reviews, are each a `check` problem. Loading, `status` and `show` still read the mission.

Guidance changed: `status`, and the refusals of `submit` and `merge`, now name the exact `atelier respond` command for each answer with its text in single quotes, in `crates/atelier-core/src/say.rs` and one line of `crates/atelier-cli/src/output.rs`. Three existing tests pinned the old hand-written-line wording and were updated (`scenarios.rs`, `disputes.rs`).

Left to the mission's other items, as its plan splits the work:

- `atelier-wurt`: `merge` enforcing that each round-1 plan finding is answered, `status` listing unanswered plan findings, and `show` printing a mission's plan answers. Today `show` does not print `## Plan responses`.
- `atelier-l95v`: `docs/product.md` (line 348 still quotes the old "one line under `### Responses`" sentence) and `skills/agent-factory/roles/implementer.md`.
- `atelier-0c7j`: the Desk.

Verified:

- `cargo fmt -- --check` and `cargo clippy --all-targets --locked -- -D warnings` pass.
- `cargo nextest run --locked -p atelier-core -p atelier-cli`: 464 passed, 1 skipped. `cargo nextest run --locked -p atelier-desk`: 73 passed.
- `target/debug/atelier check` passes on this tree.
- New tests: 5 unit tests in `body.rs` (placement, replacement beside malformed lines, duplicate removal, an unclosed fence, and `written(body, "Result")` staying false in both layouts), 1 core test in `crates/atelier-core/tests/records.rs` (plan answers through the store and `validate`), and 11 CLI tests in `crates/atelier-cli/tests/respond.rs`.
- By hand, in a scratch repository: the installed 0.8.0 binary ran `check` and `show` on a proposed mission that the new `respond` had written `## Plan responses` into. Both succeeded, `show` printed no Result, and the mission stayed proposed.
