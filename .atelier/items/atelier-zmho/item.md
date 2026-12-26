---
schema: atelier.item
schema_version: 3
id: atelier-zmho
title: Match the linked skill and checklist to the installed Bun commands in one pass
status: in_review
mission: atelier-crnm
labels: []
priority: medium
blocked_by: []
implementers:
- thread:delegated-task:command%3Amcp%3Aa30f5e34-8089-4fbc-866f-3b46e89e6557%3Adelegate-task%3Aa01ccb83-5a97-4cdf-8c18-e83af322ff5e
ready: null
trivial: null
caused_by: null
created_at: 2026-12-12T14:34:37.130200414Z
---

## Goal

Give existing users of the linked skill a working route to the installed
Bun CLI while the portable guides are built. Keep the transition reversible.

## Ready for review

- [x] Before touching linked files, check the installed binary and pin the shared home link to a matching copy outside the checkout. Save the previous link and a restorable binary and skill pair. Verify both clients still see the original text across a disposable source edit.
- [x] Use `Ready for review` for new records across the four roles, garden and backlog. Preserve legacy `Done when` reads. Check the compiled defaults and both record formats. Run `evals/agent-factory/test.sh` with the Bun binary and `atelier check`. Keep historical fixtures and review advice intact.
- [x] Existing invocations find the selected workflow and project guidance through the installed tool. Tracking instructions are confined to configured repositories. Until the installed CLI can read guides elsewhere, a scratch task still proceeds without tracker steps.
- [x] Check the actual commands in the entry point, default guidance and this repository's AGENTS.md against the supported Bun tool. Cover planning, item submission, review and disagreement. A regression case catches a refused form such as submitting a mission as an item.
- [x] Remove the obsolete `skills/atelier/SKILL.md` entry for `atelier-next` after checking callers. Keep fresh-thread launch advice and the reviewer's scales reachable. Preserve the files the build imports until their consumers move.

## Scope

This is the small discovery bridge from the original item. Keep it usable
on the current home installation, including the default workflow baked into
that binary. Test the bridge in isolation, then point the shared link
at a verified snapshot of the bridge. Preserve the prior pair for rollback.
Keep the live target independent of the checkout.
The last item retires discovery by skill. The older work installation
remains on its own version.

## Report

Two gaps remain after this merges.

- **An agent without the skill still reads the old text.** The installed 0.13.0 binary has the old default guides compiled in, so `atelier guide role/planner` run on its own, or followed from `status`, still says to `submit` a mission. An agent that loads the skill gets the corrected text now. The rest need a new binary installed.
- **A merge no longer changes the live skill.** The shared link reads a fixed snapshot. Text a review changes here goes live only with a new snapshot or a new binary.

### What changed

- The skill, the default guides and `AGENTS.md` name the Bun tool's commands. The refused forms they taught were `submit` for a mission, `merge --trivial`, `log --summary` and `new --in <mission>` without a title. They also told readers to commit records that each command now commits itself.
- The garden procedure's numbers came from `log --summary`, which is gone. It now says which command holds each number and how to count it.
- `ts/packages/cli/test/guidance.test.ts` is new. It takes each command those texts name and runs it in a scratch repository, on the kind of branch its reader would be on. `AGENTS.md` is now an input of the `ts` tests, so `scripts/ci-jobs.sh`, its test, the component descriptor and `dogfood.test.ts` name it.
- `README.md`, `CONTRIBUTING.md`, `docs/upgrade.md`, `docs/product/agent-factory.md`, `ts/README.md` and the evals README had the same stale wording or described the old route, and are corrected.

### Evidence per line

1. **Pin.** `atelier --version` said 0.13.0, and the eight guides it prints matched master's sources, so the binary and skill are a pair. Both are in a snapshot directory outside the checkout, with checksums, the previous link target and a restore note. With a disposable line added to the branch's `SKILL.md`, both clients' links still read master's text byte for byte, and neither resolves into a checkout.
2. **Checklist wording.** New items use `Ready for review` in the four roles, garden and backlog. `Done when` appears only as an older item's heading, which a test holds. The compiled binary, copied away from the tree, prints all eight guides as their sources read. It lists the unticked line of an item in each format. `atelier check` passes. `evals/agent-factory/test.sh` passes with the Bun binary, all four parts. That run used the build of eb8c5a011; later commits changed only guidance text, the evals README and `guidance.test.ts`. No fixture changed. In the reviewer's role only the checklist's name changed.
3. **Routing.** With the installed 0.13.0 and a disposable home whose two client links read the bridge, a project on `latest` with its own addition to `role/lead` got the `latest` guides and the addition. `SKILL.md` stands aside for the three answers `status` gives in an untracked directory, and a test checks that a broken configuration gives none of them. In live runs of `non-atelier-repo`, one each on Claude Opus 5.6 and GPT-6.1 Sol, the task was done with one `atelier status` call and no tracker write. One Sol run of `loop` took a tracked item from open to merged with a separate reviewer.
4. **Commands.** The new test passes on all texts. Run on master's versions it reports six refused or malformed commands, and its first case keeps the old forms, a mission's `submit` among them. I also ran the plan steps by hand with the installed binary: `plan`, two reviews in detached checkouts, `verdict changes`, `respond --declined`, `gate`, `merge`.
5. **Old entry.** `skills/atelier/SKILL.md` is gone. Its one caller was a paragraph in `docs/product/agent-factory.md`, now rewritten. No client link, sibling project instruction or global instruction on this host named it. Launch advice stays in `SKILL.md`, and the reviewer's scales are in `atelier guide role/reviewer`. Every file `bundled.ts` imports is where it was.

### Rollback

The link was moved to the bridge snapshot, back to the first snapshot, and forward again, checking both clients each time. On the way back the text matched master, the checksums held, and the saved binary matched the installed one and ran `status`. The binary was not reinstalled, since it never changed. The link now points at the bridge snapshot.

### Not tested, and left over

- The live runs are one each, so they show the route works and not how often. They used a build of this branch, not the installed binary. Planning, garden and backlog had no live run.
- The older work installation and the Windows machine were not touched or tested.
- `bundled.ts` still has a comment saying the skill names the Rust tool's commands until this item. atelier-cdgo edits those lines, so it is left to whichever merges second. At its commit 15319751a that branch merged with this one without conflict, and `guidance.test.ts` and the workflow tests pass on the merged tree.
- README's sample console output is still the Rust tool's.
- Each quarter of the eval tests needs about 2.6 GB, because a replay fixture such as `project-slug` uses 2.5 GB by itself. Two quarters at once ran this session out of its 4 GB.
