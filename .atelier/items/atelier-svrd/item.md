---
schema: atelier.item
schema_version: 3
id: atelier-svrd
title: Deliver planning, review and stewardship through bundled workflows and project extensions
status: changes_requested
mission: atelier-lbf7
labels: []
priority: medium
blocked_by:
- atelier-8ich
implementers:
- thread:delegated-task:command%3Amcp%3Add30f13f-a8af-4a7f-b464-e4deb81d1afc%3Adelegate-task%3Af914e4f4-fa67-49eb-b336-66828e45ee93
ready: null
trivial: null
caused_by: null
created_at: 2026-12-12T03:52:37.994245086Z
---

## Goal

Make engineering guidance and project validation part of Atelier, so project agents receive instructions from one source and a project can specialize them without forking Atelier. This item builds the mechanism. atelier-7wah supplies the methodology content and the discovery skill. atelier-kw1a supplies history and change analysis for gardening.

## Done when

- [x] Bundle a useful default workflow (today's Agent Factory roles and procedures, from their one source) and an opt-in latest workflow. Expose roles, procedures and standards by address with `atelier-next guide`, and briefs with `brief`, which `review` points at. Show the source of every part. Support project Markdown guidance and one trusted TypeScript extension in the distributed build, and give atelier-2463 a fail-closed, typed entry point for validators.
- [x] Test real extension loading in the compiled executable, validation errors, precedence and policy changes. A branch that edits the policy or the extension cannot change its own validation. A clone that has not trusted the extension runs none of its code on any command, and its validation is refused, never passed.
- [x] Each of those guards has a negative control: removing the guard makes a test fail.

## Scope

The mechanism only. Port no guidance content beyond serving the existing skill's files and one `latest` procedure to exercise it. Coordinate command registration and `ts/README.md` with atelier-gz5j; merge and check execution belong to atelier-2463.

## Report

Agents and projects now get guidance from `atelier-next` itself. `guide` lists the roles, procedures and standards and prints any one with the source of each part. `brief <id>` gives the selected workflow's review or plan brief, plus the project extension's lines when this clone trusts it. `validate <id>` runs the base's validators on an item's latest review. A project chooses `default` or `latest` and names an extension in `.atelier/workflow.toml`, and adds Markdown under `.atelier/guidance/`. Everything is read from the base tip. A clone runs an extension only after `atelier-next trust` (or `ATELIER_TRUST_EXTENSIONS=1` in CI). The lead ruled on the trust design on 2026-12-12. `ts/README.md` ("Guidance and extensions") documents it.

### What landed

- `ts/packages/workflow` (`@atelier/workflow`): `api.ts` (the types an extension imports with `import type`), `bundled.ts` (the two workflows: `default` embeds `skills/agent-factory/{roles,procedures}/*.md` as text, `latest` adds `procedure/design-first-review` and holds the author's checklist and report back as details), `policy.ts` (the strict policy file, project documents, trust in local Git config), `engine.ts` (extension import from the base commit through a private temporary file, shape checks, briefs, fail-closed `validate`), `guide.ts` (addresses and precedence) and `tasks.ts` (review, plan and validate tasks from a session).
- `ts/packages/cli/src/workflow.ts`: `guide`, `brief`, `validate`, `trust`. `main.ts` gains only their registration, their options, and the `Brief:` line after `review`.
- New items atelier-7wah (content, wiring into status/submit/lead, product docs, discovery skill) and atelier-kw1a (gardening history analysis), each blocked by this one.

### Evidence for Done when

Run in `ts/`: `bun run typecheck` passes. `ATELIER_BASELINE=<Rust 0.11.0 debug build> bun test` gives 177 pass, 0 fail, at round 4 after merging master. 54 of them are in `packages/workflow/test/workflow.test.ts`; the round-by-round sections below give the counts at each round.

1. Bundled workflows, addresses, provenance and the distribution. Tests: "--workflow wins over the policy, the policy over the default", "latest holds back the author's evidence until --details", and "a project document adds to the bundled one after it, and can stand alone". The last checks each part's `source` and `file`, a standalone `standard/errors`, an ignored non-document file, and an unknown address (exit 2). "the compiled executable carries the bundled guidance and loads a trusted extension from outside the source tree" builds with `bun build --compile` into a temporary directory and runs it there with `HOME` and the working directory outside the source tree. `guide role/lead` prints the embedded skill file. An untrusted `validate` is refused without importing, and after `trust` the extension's validator runs. On this repository, `atelier-next guide`, `brief atelier-8ich --workflow latest` and `validate atelier-8ich` print as described. The typed entry point for atelier-2463 is `validate(git, config, policy, env, task)` with `readPolicy(git, baseTip)` and `validateTask(session, id)`. It returns `{ passed, refused, problems, ran }`.
2. Loading, errors, precedence and policy changes. Tests:
   - "no command imports the extension, guide says so, and validation is refused rather than passed": status, show, list, check, guide and brief leave the marker file absent.
   - "trusting the clone makes brief and validate run the extension", the environment opt-in (only `1`), and another slug in the clone's config.
   - "a branch that drops the validator and rewrites the extension cannot relax its own validation": the checkout has that branch out, with an uncommitted edit as well.
   - "an extension that exists only on an unmerged branch is never imported", and "once the policy merges it applies".
   - Eight broken extensions: a syntax error, a relative import, a function export, an unknown handler, a throw, a promise, non-string problems, and a validator that also advises. Each gives `refused: "broken"`. A brief that returns problems is refused too.
   - Six broken policies: an unknown key, an unknown workflow, a path outside `.atelier/`, `..`, a missing file, and bad TOML. Each refuses guide, brief and validate, imports nothing, and leaves `status` working.
   - "the Rust tracker reads a repository with a policy, guidance and an extension": the Rust 0.11.0 `atelier check` accepts it.
3. Negative controls. Each guard was removed in turn and the workflow tests run:
   - policy read from the checkout's HEAD instead of the base tip: 2 fail;
   - trust always on: 5 fail;
   - any value of the environment variable trusts: 1 fails;
   - any slug in local config trusts: 1 fails;
   - extension read from the checkout's file instead of the base commit: 1 fails;
   - a broken extension passes: 8 fail;
   - an untrusted extension passes: 3 fail.

### Fixed before a verdict

The first reviewer's run stopped before it recorded a verdict. Before it stopped, it reported two defects, both now fixed with tests:

- A branch could rewrite `.atelier/config.toml` to name itself as the base and delete the policy. Its own `validate` then passed without running the base's validator. Now the base is named from outside the branches: by the forge's default branch, or by `atelier.base` in the clone's local config, which `trust` records. `validate` refuses (`refused: "base"`) a policy that was not read at that branch's tip. It also refuses when nothing names the base. `guide` and `brief` refuse a checkout whose config names another base, and no extension loads without an anchor. Tests: "a branch that names itself the base cannot drop its validation", with both a clone anchor and a forge anchor; "the library's validate refuses a policy that was not read at the anchored base's tip"; "... read at a branch's commit instead of the base's"; "with nothing naming the base, validate is refused and no extension loads; trust records the base"; and "the forge's default branch anchors a fresh clone".
- `brief --json` printed the checklist, report and details that the text holds back until `--details`. It now omits them and gives `held`, the count of withheld lines.

Negative controls for these guards, each removed in turn: validate skips the base check (1 fails), the CLI skips the misnamed-base check (2), the anchor accepts a mismatch (2), any commit is accepted as the base's tip (1), no anchor is accepted (1), an extension loads without an anchor (1), and JSON shows details (1). `bun test` now gives 97 pass, 0 fail.

### Round 1

Each of the eight fix-now findings has a regression test, in the `round 1 review of atelier-svrd` block of `workflow.test.ts` (finding 3's two cases are in the broken-extension table). Run against the code before the fix, the 12 new tests fail and the other 32 pass. With the fix, `bun test` gives 108 pass, 0 fail, and the type check passes.

1. The base is resolved from the clone, by `effectiveBase`, not from the checkout's config. `atelier.base` names it first, then the default branch the remotes agree on. Its tip follows the forge remote named in the base's own config. `validate` refuses a policy that is not that tip. A stale policy is refused by the library, and an old checkout without the forge gets the fetched rule.
2. `readFile` separates a missing file from an unreadable one. A policy blob deleted from the object store refuses `validate` and `guide`.
3. The default export and every handler result must be plain objects: a Promise export and an Error result are refused. `ran` lists the extension only when its validate handler ran.
4. An approved item is validated by `ItemFacts.approval()`, the review `mergeGate` names. An item in review is validated by the round's pending review: the caller's if it holds one, the only one if there is one, and refused otherwise. A brief's round comes from core's `round`.
5. A recorded verdict stands: a different `--verdict` is refused.
6. `trust --revoke` fails on a failed write (exit 5, an absent key, is still fine). `trust` reports what the config holds afterwards.
7. An item with no unmerged branch is refused, as is any status other than in review or approved.
8. Bare `validate` strips the branch prefix.

Further controls on the new guards: accepting any commit as the base's tip fails 2 tests, ignoring the forge's tip 1, and skipping the CLI's base-mismatch check 2. Findings 9 and 10 are deferred, as recommended: 9 to atelier-7wah's wiring of `review`, 10 to the owner of the `ts` CI route.

### Round 2

Round 2 found that the fix for 1-1hnl.1 still trusted the local base's configuration to say whether there is a forge, and that validation used the checkout's choice of item copy with the base's diff. The cause was the same in each case: two readers of "the base". The session read the base through the checkout's configuration, and the policy read it through its own. The fix makes the base one resolved thing and refuses a session that disagrees with it.

- 2-s788.1 and 2-s788.9: `effectiveBase` reads every copy of the base branch, local and on each remote. A remote whose copy names that remote as its forge is the forge. A local base from before forge adoption therefore cannot hide the fetched rule. A configuration Git cannot read, or copies that name different forges, return a problem. Validation is refused then.
- 2-s788.10: `validateTask(session, base, id, verdict?)` refuses a session whose configuration differs from the base's own (base branch, branch prefix, forge), or that reads the base at another tip. Only then do the session's item copy, review, tip and merge state match what the policy governs. An item checkout from before forge adoption is refused, whether its item merged on the forge or its forge copy moved ahead. The round-1 test of an old checkout now expects this refusal instead of the rule.
- 2-s788.11: `effectiveBase` returns a base, `none` or a problem. `trust` records `atelier.base` only on `none`. On a problem it writes nothing at all, including trust, and reports the problem.
- 2-s788.12 (deferred, fixed anyway): the prefixed-branch test's marker now lives inside the fixture's `.git`.

Against the round-2 code the four new tests fail. With the fix, `bun test` gives 112 pass, 0 fail. Controls: taking the forge from the local copy only fails 1 test, and skipping the session check fails 2. Two controls survive because a later guard is equivalent. Reading an unreadable local config as "no forge" is still caught when the tip's configuration is read. A write of `atelier.base` on a problem is unreachable after the refusal before it.

### Round 3

Round 3 found four more ways that the session and the policy could disagree about the base: a base fetched without a saved remote (3-wh06.1), an item branch that changes the slug (3-wh06.3), a fetched tip whose commit cannot be read (3-wh06.5), and guidance that falls back to the item's own policy when the base cannot be resolved (3-wh06.6). Each patch had made `effectiveBase` and `sessionProblem` agree with core in one more case, and core read the base differently again. The lead ruled to fix the cause: atelier-lg09 moved base resolution into `@atelier/core` as `resolveBase`, and this branch now takes the base from it.

- `effectiveBase` and `sessionProblem` are deleted. The session's `view.base` is the policy's base, so the base, its slug, its forge and the item copies all come from one resolution. `validateTask(session, id, verdict?)` no longer takes a separate base.
- 3-wh06.1 and 3-wh06.5: core reads every tracking ref directly, a direct fetch included, and refuses a ref whose commit it cannot read.
- 3-wh06.3: the item's branches are chosen by the base's configuration, so a branch that changes the slug no longer changes which copy is validated. `changedPaths` reuses core's `Git.changedSince`, and bare `validate` names the item with core's `named`.
- 3-wh06.6: `guide` and `brief` refuse when the base cannot be resolved, as `validate` and `trust` do. When only the checkout names the base, they still print the guidance but say that it is not trusted policy and give the trust command.
- 3-wh06.7 (deferred): first-time `trust` now records only a base that core resolved, so a base whose own configuration does not parse is refused before anything is written. Test: "7: first-time trust refuses a base whose own configuration does not parse, and writes nothing".

Tests: the six tests in the `round 3 review of atelier-svrd` block all fail at the round-3 commit (60d4f5ade). With the fix, and merged with master after atelier-lg09 landed, `bun test` gives 177 pass, 0 fail, and the type check passes. Controls: accepting a policy at any commit fails 3 tests, trusting an unanchored base fails 2, and letting `trust` replace an anchored base fails 1. Two controls do not trip because an earlier guard already refuses. The CLI's own refusal of an unanchored `validate` is behind `validate()`'s refusal. `changedPaths` for a merged branch is behind `validateTask`'s status check.

### Limitations and departures

- CI gap, not fixed here: `scripts/ci-jobs.sh` skips the `ts` job for a change that touches only Markdown outside `crates/`. That includes `skills/agent-factory/*.md`, which the build now embeds, and `ts/packages/workflow/guidance/`. Renaming or deleting one of those files alone would break `bun run build` without CI noticing. Content edits are harmless. Fixing it means a new `ci-jobs.test.sh` case plus the matching row in the Rust dogfood test. The `ts` route is atelier-2463's or atelier-k2if's to settle, so it is left to them.
- An extension is one module. Relative and package imports fail, by design: only the base's named file is copied out. It runs in-process with full privileges. The loader checks its answers' shape and isolates nothing.
- `validate` reads the latest review as committed on the item's branch. A reviewer's uncommitted draft is not read. Nothing calls `validate` automatically: atelier-2463 wires it into the merge, and `verdict` does not call it yet.
- `status` does not yet point at a role's guidance. Wiring the commands that know the task to their guidance is atelier-7wah's. Only `review` prints `Brief: atelier-next brief <id>`.
- Trust is per clone and keyed by the repository's slug, as the lead ruled. A worktree shares its clone's config. The base anchor relies on the forge remote's default branch or the clone's `atelier.base`. The base, its configuration and its item copies come from core's `resolveBase`, whatever the checkout has out.

### Responses

- 1-1hnl.1: fixed in 116d18b9edfa27fb93a0d0f8900da8d074aa19f3
- 1-1hnl.2: fixed in 116d18b9edfa27fb93a0d0f8900da8d074aa19f3
- 1-1hnl.3: fixed in 116d18b9edfa27fb93a0d0f8900da8d074aa19f3
- 1-1hnl.4: fixed in 116d18b9edfa27fb93a0d0f8900da8d074aa19f3
- 1-1hnl.5: fixed in 116d18b9edfa27fb93a0d0f8900da8d074aa19f3
- 1-1hnl.6: fixed in 116d18b9edfa27fb93a0d0f8900da8d074aa19f3
- 1-1hnl.7: fixed in 116d18b9edfa27fb93a0d0f8900da8d074aa19f3
- 1-1hnl.8: fixed in 116d18b9edfa27fb93a0d0f8900da8d074aa19f3
- 2-s788.1: fixed in e2ea9a19600db3b83e6725421463ec397aeb1255
- 2-s788.9: fixed in e2ea9a19600db3b83e6725421463ec397aeb1255
- 2-s788.10: fixed in e2ea9a19600db3b83e6725421463ec397aeb1255
- 2-s788.11: fixed in e2ea9a19600db3b83e6725421463ec397aeb1255
- 3-wh06.1: fixed in 8ac3e2af4e0b3ea0ea863a9e43f3f42fe4837065
- 3-wh06.3: fixed in 8ac3e2af4e0b3ea0ea863a9e43f3f42fe4837065
- 3-wh06.5: fixed in 8ac3e2af4e0b3ea0ea863a9e43f3f42fe4837065
- 3-wh06.6: fixed in 8ac3e2af4e0b3ea0ea863a9e43f3f42fe4837065
