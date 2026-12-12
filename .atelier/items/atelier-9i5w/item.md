---
schema: atelier.item
schema_version: 3
id: atelier-9i5w
title: Read real Atelier work and orient a thread from one typed TypeScript model
status: changes_requested
mission: atelier-lbf7
labels: []
priority: medium
blocked_by: []
implementers:
- thread:delegated-task:command%3Amcp%3A966b00be-31b9-48a4-a051-2265a912e027%3Adelegate-task%3A38cecab5-3178-486f-8355-d594a23c3e33
ready: null
trivial: null
caused_by: null
created_at: 2026-12-12T03:52:37.717298080Z
---

## Goal

Give agents and human clients one reliable account of work in a Git repository.

## Done when

- [x] An executable TypeScript and Effect CLI reads v3 item, mission and review records at committed revisions, including legacy checklists and merged states. It orients a thread on its own work and across a mission, with a structured interface for other clients.
- [x] Compare against the current tool on real project history and include reproducible fixtures for branch precedence, proposals, blockers, inactive missions, roles and invalid data. Distinguish unresolved decisions from readiness.
- [x] A locked Bun install, type check, tests and executable build run from a fresh checkout. Record the shared API and give downstream items a usable entry point.
- [x] Use the baseline in decisions.md and record binary versions and branch fixtures.

## Scope

Land beside the current CLI until cutover. Keep repository-specific interpretation out of client renderers.

## Report

The TypeScript and Effect reader is in `ts/`, beside the Rust CLI. On six real repositories it agrees with the Rust CLI at the mission's baseline (0.12.0, built from 1870d1114's crates) on every item's status, proposal, start readiness and holder, and on what each holding or leading thread is told it holds and leads. It reads every v3 revision of their history without a problem. Its executable is `atelier-next`, and its JSON is the contract later items build on.

### What landed

- `ts/packages/core` (`@atelier/core`) reads items, missions and reviews from commits only. It parses front matter as strictly as the Rust reader: unknown fields and duplicate keys are refused (the `yaml` package parses it, as YAML 1.2, like serde_yaml), and an omitted optional field such as `mission` reads as null. It and reads findings, responses, plan responses and legacy Decisions. It reads both `Ready for review` and legacy `Done when` checklists, and `draft`/`ready` statuses. A started record on the base reads as done. It picks each record's copy across the base, its own branch (local or remote-tracking, including divergence and a published mission stop) and other unmerged branches, by the rule in `docs/design.md`. A record that does not read becomes a `Problem` and every other record still reads.
- `actions.ts` ports `next` and `unmet` for start, take over, submit, review, the verdicts and merge. Each `Condition` says who resolves it and whether it is a decision. `orientation.ts` builds the `Orientation` (`schema: atelier.orientation`, `version: 1`): what the caller holds, reviews and leads, and the startable, blocked, waiting-on-human, other threads' and proposed work. It also builds mission views with disputes.
- Readiness and decisions are separate. `readiness` says whether an open item can start. `decisions` lists what a human, the lead or a reviewer must decide: a `needs-human` label, a finding answered `not built`, a rebutted condition or rebuttal, or round 3 asking for changes. A conditional approval's unfixed condition is work for the implementer, not a decision.
- `ts/packages/cli` is `atelier-next status | show <id> | list [--done] | check`, each with `--json`, `--repo`, `--at REV` and `--thread`. It only words what the core decided.
- CI's new `ts` job runs a frozen `bun install`, the type check, the tests, the build and `atelier-next check --at HEAD` on this repository. Its tests use the Rust `atelier` built from the same commit as the baseline.

Package paths, commands and the API contract are in `ts/README.md`.

### Evidence for Ready for review

1. Executable CLI and orientation. `bun run build` produces `ts/dist/atelier-next` (0.3 s). `atelier-next status` on this repository takes 0.8 s, the same as Rust `atelier list`. `ts/packages/core/test/reader.test.ts` covers these cases at committed revisions: legacy checklists and statuses, merged states, roles (implementer, reviewer, former implementer, lead), a thread's held work and next action, and a lead's mission view. `ts/packages/cli/test/cli.test.ts` checks the `--json` orientation and its exit codes.
2. Comparison and fixtures. `ts/scripts/compare.ts` mirrors each repository read-only into a temporary directory. It compares with the 0.12.0 baseline that CI built and uploaded, with installed `atelier 0.10.0` and with the local debug `atelier 0.11.0`: 0 differences with each. The repositories are atelier at 50689de0d (334 items, 428 refs, 1 proposed, 4 thread statuses), astromech at 0a5afbeed (286), buildbook at 1883ca7dd (158), cosplay-studio at e92456daf (38), demiurge at d2543f8da (90) and life-on-rails at cd6606260 (129). That is 1,035 items and 14 thread statuses in all. The fixtures build disposable Git repositories for each case: branch precedence (own branch, final base copy, merged branch, remote ahead, diverged with a remote drop, forge base ahead), proposals (keeping their blockers), blockers (including a missing one), inactive missions (dropped, draft, missing, a stop published on the forge, a plan dropped on its branch), roles (including two reviewers of one round), invalid data (including duplicate keys), and decisions apart from readiness. `baseline.test.ts` puts every case Rust can read into one repository (17 items) and compares it with the binary in `ATELIER_BASELINE`: 0 differences with 0.10.0, 0.11.0 and 0.12.0. A control test shows that a disagreeing baseline is reported. A regression case for atelier-cpfn reads a branch that holds a non-UTF-8 file name.
3. Fresh checkout. A clean clone of this branch runs `bun install --frozen-lockfile`, `bun run typecheck`, the tests (with `ATELIER_BASELINE=atelier`; 41 after round 1), `bun run build` and `atelier-next check --at HEAD` with no failures. CI's `ts` job repeats this.
4. Baseline and versions. The Rust crates have not changed between 1870d1114 and this branch's base 50689de0d (`git log 1870d1114..origin/master -- crates Cargo.lock` is empty). CI's `ts` job builds that tree's `atelier` (0.12.0), runs the fixture comparison against it, and uploads it as the `atelier-baseline` artifact. The real-history comparison in item 2 was run with that artifact, from run 48929868251 of this pull request, and again with installed 0.10.0 and local debug 0.11.0, which predate it. Item 2 lists the revisions. `ts/scripts/history.ts` read every first-parent revision of each base that touches `.atelier` with schema v3: 1,070 revisions and about 160,000 record reads, with no problem. That includes 86,187 legacy checklists and 10,744 started records read as done in this repository's history alone.

### Proposed text for architecture.md

> The shared model is `ts/packages/core` (`@atelier/core`, entry `src/index.ts`). Clients read `openRepository(dir)`, `new Work(view)` and `work.orient(caller)`, `work.entry(id, caller)` and `work.missionView(id, caller)`, or `atelier-next <command> --json`, which prints the same values. They never interpret records themselves. `Orientation` is versioned (`atelier.orientation`, version 1). Git is read through the `Git` class (asynchronous child processes, commits only). Each `Condition` names who resolves it and whether it is a decision. The CLI is `ts/packages/cli`, and the executable it builds is `ts/dist/atelier-next` until cutover. Run `bun install --frozen-lockfile`, `bun run typecheck`, `bun test` and `bun run build` from `ts/`. CI's `ts` job runs them with the Rust `atelier` built from the same commit as `ATELIER_BASELINE`. Bun 1.4.5, Effect 4.2.1 and TypeScript 7.0.2 are pinned. Coordinate changes to `ts/package.json`, `bun.lock`, the exported types and the `ts` CI job.

### Limitations and departures

- Effect 4.2.1, the current stable major, replaces the spike's 3.21.4. TypeScript is 7.0.2.
- `next` reads the record alone. It does not check that the approved Goal, checklist and Scope still match the branch head, or that a conditional fix's commit follows the verdict. Rust `status` checks both on the item's checkout. A verdict's own review-file validation is not ported either. All three belong with the lifecycle commands in atelier-8ich.
- The comparison checks status, proposal, readiness and holder for each item, and held and led work for each thread. It does not compare the wording of next actions or the per-condition lists. Records Rust refuses (duplicate keys, bad findings) are tested against the TypeScript reader alone, since Rust's `list` fails on the whole repository.
- Stopgap: the `ts` CI job rides the `rust` route of `scripts/ci-jobs.sh`, so a change under `ts/` also runs the Rust job. `ts/` has no `atelier-component.toml`. Adding one would mean changing the components dogfood test, which pins six subsystems and four jobs. That belongs with the CI and packaging switch in atelier-2463 or atelier-k2if.
- The spike's replay of 374 historical verdicts tests transitions, so it belongs with atelier-8ich. Its blocker loss on proposed items is fixed here: a proposed `Entry` keeps its blockers, and a test shows it.
- The regression cases for atelier-jk0s (allocation) and atelier-hlvq (CI head) concern writes and merges, so they belong to atelier-8ich and atelier-2463.

### Responses

- 1-pw2x.1: fixed in 4b76005b26561758070a6e787a573e8cdfe89732
- 1-pw2x.2: fixed in 4b76005b26561758070a6e787a573e8cdfe89732
- 1-pw2x.3: fixed in 4b76005b26561758070a6e787a573e8cdfe89732
- 1-pw2x.4: fixed in 4b76005b26561758070a6e787a573e8cdfe89732
- 1-pw2x.5: fixed in 4b76005b26561758070a6e787a573e8cdfe89732
- 1-pw2x.6: fixed in 4b76005b26561758070a6e787a573e8cdfe89732
