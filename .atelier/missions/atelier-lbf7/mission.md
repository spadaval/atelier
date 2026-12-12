---
schema: atelier.mission
schema_version: 3
id: atelier-lbf7
title: Rewrite Atelier in TypeScript and Effect with bundled, extensible workflows
status: done
labels: []
lead: thread:delegated-task:command%3Amcp%3Ad287ca6e-aac7-47e2-9a22-170662f725ce%3Adelegate-task%3Af33da437-46c3-4975-9036-2af0cddbfd6f
planners:
- f8cbc84e-4376-4c18-ad6e-b4a7fe1b9116
created_at: 2026-12-12T03:52:09.295140940Z
---

## Why

The human asked on 2026-12-11 for the TypeScript and Effect rewrite after trying the architecture on real work. Atelier should let one person and agents discover what to build, deliver it independently, and keep improving the project. Too much attention goes to navigating the tracker and reconciling advice scattered across commands, skills and repositories. The same information should orient the agent doing the work and the human supervising it.

## Outcome

Atelier is a Bun application with a shared TypeScript and Effect model. A new project gets an opinionated engineering workflow with minimal setup. Existing projects keep their Git records. An agent can find its responsibilities, plan competing solutions, deliver reviewed work and follow up across missions. A human can see what needs a decision in Desk. A project can change guidance and add validation without forking Atelier. The current Rust tracker can be replaced without requiring a second runtime stack.

## Success criteria

- Compare item identities and states, blockers, human decisions and next actions on real v3 histories and on synthetic live branches. Explain differences. Read historical records without rewriting them.
- In a disposable repository, start from setup and a proposed mission. Demonstrate independent plan review, assignment, implementation, request for changes, a second verdict, integration, verification and a mission result. Exercise a standalone item too. Demonstrate recovery from interruption, contention and a stale head. Verify that plan authorization, changes requested, unresolved objections and human questions reach their decision makers and that the Desk stop action works.
- Exercise the same tasks with no customization, the bundled latest workflow and a trusted project extension in the distributed build. Show where each instruction comes from. Confirm self-review, missing proof, unresolved objections and failed checks cannot silently pass. Confirm a proposed policy edit cannot relax its own review.
- Demonstrate a design-first review, a planning fork with a spike, a mid-mission checkpoint and a gardening investigation that leads back from an observation to real work. The agent can choose procedures without a mandatory new tracker stage.
- Verify the Desk and T3 client against the replacement backend and existing contracts. Run CI for the replacement, including the CLI, cross-repository history fixtures and a clean install outside the source tree. Rehearse a cutover and rollback on copies. Document intentional differences and untested paths.
- Test the final assembled result independently. Mechanical tests demonstrate behavior. No claim about better model judgment follows from replaying historical verdicts.

## Scope

Land an executable slice in atelier-9i5w. Develop live lifecycle operations in atelier-8ich and the methodology in atelier-svrd in that order. Integrate Git and forge delivery in atelier-2463, then use those operations in the replacement Desk service in atelier-9gat. Complete the switch and remove the old implementation in atelier-k2if. Adapt these assignments as evidence arrives. Keep existing tools usable while the replacement develops.

## Authority

The lead can simplify or remove tracker mechanics, reorganize packages and revise assignments. Keep independent review, shared memory, Git-backed ownership, continuity of intent, explicit limits on human delegation and safe delivery. Handle reversible engineering decisions independently. Surface consequential tradeoffs while they can still change. New commitments, credential changes, external spend and irreversible data loss require human direction.

No autonomous agent launcher, generic workflow language or new item taxonomy is required. Do not deploy, tag a release, replace installed host tools, migrate other repositories or publish private conversations. Ordinary reviewed Atelier branches and pull requests in this project are in scope.

## Plan responses

- 1-ir6t.1: fixed in b015c6221f715d86aac32596bde7906302ce67c7
- 1-ir6t.2: fixed in b015c6221f715d86aac32596bde7906302ce67c7

## Result

Atelier's command line and Desk service are now a TypeScript and Effect implementation under `ts/`, built with Bun as `atelier` and `atelier-desk` (version 0.13.0, untagged). The Rust workspace is removed from the base; its last commit is 694df136d. Nothing was tagged, released, deployed or installed on a host, and no other repository was changed. Hosts still run the Rust 0.10.0 tool until a human installs the new one.

The mission grew from 6 planned items to 36, each split asked for by an implementer with a reason and recorded in `notes.md`. Every item merged through `atelier merge` with CI passing on its head and the base's merge checks passing on the merged tree.

### Evidence, by success criterion

An independent verifier (GPT-6.1 Sol, which wrote none of the code) tested the base at e64b548a3 in temporary copies. Its verdicts, with what was added afterwards:

- **Parity with real histories: met for this repository, partly for others.** Against Rust 0.10.0 on this repository at 5f7826294: 371 items, 4 thread statuses, 19 blockers, 62 items waiting on a human and 372 next actions, 0 differences (`ts/parity/real-repositories.json`). `ts/scripts/history.ts` read 504 revisions and 111,247 records with no problem and no ref, file or HEAD changed. A fixture recorded from Rust 0.12.0 replays in CI with one intended difference. Five other repositories were compared live during the mission with 0 differences across 1,035 items; those are saved summaries, not rerun. `ts/scripts/replay.ts` accepted all 335 recorded verdicts and refused every mutated one.
- **The workflow in a disposable repository: met.** `ts/scripts/rehearse.ts` runs in CI from a clean install outside the source tree with no Rust or Bun on PATH: setup, a proposed mission, two plan reviews, the human's go-ahead, lead, an item sent back and approved in round 2, merge, Result and close, a standalone item. `ts/packages/cli/test/e2e.test.ts` covers concurrent claims, a stale head, stale CI and a publish killed after the forge merged. The verifier drove the compiled Desk's answer and stop itself.
- **Workflows and guards: met mechanically.** No customisation, the bundled `latest` workflow and a trusted project extension all run in the built binaries, and `guide` and `brief` name each instruction's source. The verifier tried by hand to pass a missing Report, a self-review, a rebutted condition and a failed merge check, and to relax the policy on the branch under review; each was refused and left the base unchanged. These checks show required records and validators run, not that written evidence is true.
- **Design-first review, planning fork with a spike, checkpoint, gardening: partly.** `ts/packages/workflow/test/moments.test.ts` and `ts/packages/core/test/patterns.test.ts` show each is available with no new tracker stage. The spike is a comment-only file and the checkpoint only says "on track", so they show the procedures exist, not a substantive use. The mission itself ran one real checkpoint (against Kiln, in `notes.md` and `architecture.md`).
- **Desk, T3 client, CI and install: partly.** CI builds, type-checks and tests the CLI, the Desk service, the Desk app and the T3 extension against the Bun backend (637 tests at e64b548a3), runs 199 guard-removal controls, the 48 eval fixtures and the rehearsal. The T3 client was tested against a stand-in, not live T3 Code. Other repositories' histories are not fixtures in CI.
- **Cutover and rollback: met on copies.** The lead ran the rehearsal against the Rust 0.12.0 binary CI built from 694df136d: `check` passes on everything the Bun tool wrote and the mission and items read as done. Rust 0.10.0 refuses records the Bun tool creates, because it does not read the `## Ready for review` heading, so the way back is 0.12.0. `docs/upgrade.md` has the steps and `docs/rust-differences.md` every intended difference.
- **No Rust runtime or build dependency: met.** No Cargo file or Rust source is tracked; both binaries build and run without Rust.

No claim is made that the new tool improves model judgment. No live model evaluation was run.

### Decisions the human should know about

- A new plan needs the human's go-ahead, recorded with `atelier authorize` under `## Authorization`, separate from the agents' reviews. Plans merged earlier count as authorized under the earlier rule.
- A project extension runs only in a clone that has opted to trust it; validation fails closed.
- Who may set or drop work, and who may review an amendment, is stricter than in the Rust tool. `merge --trivial` is gone; the lead or the human passes a rule with `ATELIER_SKIP` and a reason, which is recorded.
- Any local process can act as the human, through the Desk's loopback port or the CLI. atelier-kmb9 asks whether that needs a confirmation an agent cannot produce.
- Commands that change records now commit their own change.

### Not done, and why

- The Agent Factory skill and the workflow parts of `AGENTS.md` still describe the Rust 0.10.0 commands (atelier-zmho), and `docs/product.md` and `docs/design.md` still describe 0.10.0 with pointers to the differences (atelier-si4v). The skill is linked into every project on a host, so both wait on the host install (atelier-en75).
- Other repositories' histories are not CI fixtures: that would copy their records here, and CI has no Rust to compare with.
- Not tested: macOS beyond version checks of the release builds; the release's publish job; `desk/service/install.sh` and the service on a real host; a real forge in the rehearsal; live T3 Code; Pi itself (its library ran on Node); a host adopting with the cutover kit; the pinned source install of atelier-pv58.
- Rollback is not rehearsed in CI. The 0.12.0 artifact used expires on 2026-12-19; after that a Rust build from 694df136d is needed.
- The parity comparison does not cover done blockers, decisions, deferred findings, review rounds or a plan's standing, which the Rust tool's listed output does not carry (`ts/parity/README.md`).
- Merge runs on Linux and macOS only. Bun's `merge` does not say a mission is now agreed after its plan lands. One publish guard has no removal control. The controls runner counts an asynchronous failure attributed to a named test. One intermittent delivery test failure and one `extension` job timeout were each seen once and never explained.

### Review

`atelier status` reports 84 rounds for 36 items, 2.3 each, with 14 merged on a conditional approval and no further round; a reviewer took 4 minutes a round at the median and 9 at most; later rounds found 29 new findings, 24 to fix now. Implementers were Claude Opus 5.5 and reviewers GPT-6.1 Sol throughout. The lead ruled at the round cap on atelier-svrd, atelier-lg09, atelier-2463 (twice), atelier-65c9, atelier-r56m and atelier-b5ms, and merged atelier-b5ms past one checklist line that became atelier-gfm4. atelier-8ich ran five rounds without a ruling. The lead resolved two one-line merge conflicts (atelier-kw1a, atelier-femt) without a new review. The withdrawn finding atelier-2k5x/1-9rjb.1 stands as rebutted: Git resolves a relative `GIT_INDEX_FILE` from the checkout root, and a test pins it.
