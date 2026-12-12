---
schema: atelier.review
schema_version: 3
round: 1
commit: ac52b6f00cda85bef62994396df591b61ba9e2c7
reviewers:
- thread:delegated-task:command%3Amcp%3Af55279b5-e273-42b5-aeac-0fb1bdd6a5e4%3Adelegate-task%3A125f660f-d0f8-4ec4-ba3b-96ca7d7fa33f
model: gpt-6.3-astra
verdict: changes
created_at: 2026-12-12T05:48:34.008626987Z
---

## Summary

Changes requested. Validation can pass with a stale or unreadable policy, a malformed extension, or the wrong review. The delivery item would inherit those results.

- **Complexity is high.** The new package defines the extension contract and ties Git policy, review selection and CLI output together.
- **Value is high.** The mission needs shared guidance and project checks that work in the installed executable.
- **Risk of merging is high.** A false pass can silently count as evidence that a project requirement was met.

I read the diff from the merge base with master to ac52b6f00, the mission decisions, and the core code that selects records and approvals. All three Done when lines serve the Outcome. The split into guidance content and gardening follow-ups is reasonable.

In `ts/`, `bun run typecheck` and all 97 tests passed with Bun 1.4.5 and the Rust 0.11.0 baseline. A clean archive passed the frozen install, build and compiled `check --at HEAD` against this repository. I checked the eight default guide addresses, latest item and plan briefs and `validate atelier-8ich`. The compiled extension test passed. All 33 workflow tests passed unchanged in the archive. I changed one guard at a time there and saw a targeted test fail for each of the 14 negative controls in the Report, including the base and JSON fixes.

I used disposable Git repositories for the cases below. I did not run the Rust suite or test automated delivery, which belongs to atelier-2463. T3 could not read PR #370's CI from this scratch project. It reported no recognised remote and rejected the suggested host and URL arguments.

## Finding 1: Critical: Validation can accept the stale local policy after the forge base advances
Recommendation: fix now

Done when 1 and 2 require a fail-closed entry point and a policy independent of the branch under review. `ts/packages/workflow/src/policy.ts:120-129,138-147` relies on the checkout's choice of forge remote and accepts either tip. Core selects one effective tip at `ts/packages/core/src/repository.ts:224-232,270-274`.

I read a policy with no extension, then fetched a newer origin/master that required a transcript. A fresh session chose origin/master and its policy rejected the approval. Passing the earlier policy to `validate` with that same session's config and task returned `passed: true` and `ran: []`.

I also reproduced this through the CLI. The clone had recorded `atelier.base=master` before adopting a forge. The local master now named the forge and the fetched master added the rule. From master, validation rejected the missing transcript. Checking out the same item's older branch, whose config still lacked the forge, made validation pass with no checks. Both the local and remote-tracking master stayed at the same commits between commands.

Resolve one effective base from information independent of the item checkout, and require the policy to match that commit. Test both a retained policy after fetch and different checkouts of the same clone. Both must enforce the current rule or refuse.

## Finding 2: Critical: An unreadable policy counts as an absent policy
Recommendation: fix now

Done when 1 requires validation to fail closed. `ts/packages/workflow/src/policy.ts:69-71` selects the defaults whenever `Git.show` returns undefined. `ts/packages/core/src/git.ts:113-116` returns that for every nonzero Git exit.

In a fixture, `git ls-tree master -- .atelier/workflow.toml` still listed the policy while its blob was temporarily unavailable. `git show` exited 128 with `fatal: bad object`. The same approval that failed the transcript rule before and after this read error passed during it with exit 0 and `ran: []`. Only a successful lookup establishing absence should select the defaults. Test both absence and a listed file that cannot be read.

## Finding 3: Critical: Invalid extension objects and validator results can count as success
Recommendation: fix now

Done when 1 requires a fail-closed validator. `ts/packages/workflow/src/engine.ts:83-90,100-111,175-189` checks enumerable keys on almost any object. A default export of `Promise.resolve({ validate: () => ({ problems: ["missing"] }) })` had no enumerable handlers. A validator returning `new Error("validation failed")` had no enumerable result fields. Each produced exit 0, `passed: true` and the extension in `ran`.

Reject these malformed exports and results as broken. An extension with only a brief handler is valid. In that control case the current code also lists a validator in `ran` even though line 102 called none. Record only handlers that ran.

## Finding 4: Critical: Validation can check a different approval from the one that permits merge
Recommendation: fix now

Done when 1 promises a fail-closed entry point for atelier-2463. `ts/packages/workflow/src/tasks.ts:22,68-79` takes the last file after sorting by round. Within a round, the reader orders files by random suffix at `ts/packages/core/src/repository.ts:68`. The merge gate uses `ItemFacts.approval()` at `ts/packages/core/src/lifecycle.ts:223-224`.

I committed two round-1 approvals of the same change to `src/cli.ts`. The earlier `1-zzzz` had a transcript and the later `1-aaaa` did not. `mergeGate` returned `ok: true` with approval `1-aaaa`. `validateTask` supplied the reviewer and body of `1-zzzz`, so validation passed. Select the gate's actual approval for an approved item and use the held review for a pending verdict, refusing ambiguity. Test with sibling reviews whose evidence differs.

The same helper also gives a resubmitted item's brief the previous round at `tasks.ts:38`. After round 1 requested changes and the item returned to review, core's `round` reported 2 but `brief --json` still reported 1. Use the shared round decision for an item awaiting review.

## Finding 5: Important: A proposed verdict replaces an already recorded verdict
Recommendation: fix now

`ts/packages/workflow/src/tasks.ts:60-71` describes a fallback for a pending verdict, but gives the argument priority over a committed one. With a recorded approval lacking the required transcript, `validate t-a1` failed. `validate t-a1 --verdict changes --json` passed the same review and printed no indication that it had checked a different verdict. Refuse a conflicting override on a completed review. Keep testing proposed verdicts on pending reviews.

## Finding 6: Important: Revocation can report success while the clone still trusts the extension
Recommendation: fix now

`ts/packages/workflow/src/policy.ts:158-160` discards the exit code from `git config --local --unset-all`. With the clone's config locked by another writer, `trust --revoke --json` returned exit 0 and `trusted: false`. The local setting still held the slug and the next `guide --json` reported the extension trusted by config. Surface write failures, preserve idempotent revocation when the key is absent, and test the resulting state.

## Finding 7: Important: Removing a merged branch changes a failed path check into a pass
Recommendation: fix now

`ts/packages/workflow/src/tasks.ts:13-18,65-80` accepts a review from the base and supplies an empty path list if the item branch is gone. I validated an approval without a transcript for a change to `src/cli.ts`. It failed. After merging the fixture and deleting its item branch, the identical review and rule passed. The Report also uses a landed item as a validation example. Recover the reviewed paths from history or explicitly refuse when they are unavailable. An unknown diff must not be presented to validators as an empty change.

## Finding 8: Important: Bare validate cannot find an item on a prefixed branch
Recommendation: fix now

With `branch_prefix = "x/"` and `x/t-a1` checked out, `validate` said there was no item `x/t-a1`. `validate t-a1` ran the correct rule. `ts/packages/cli/src/workflow.ts:122` uses the full branch name as an ID. Share the prefix-aware lookup used by submit at `ts/packages/core/src/lifecycle.ts:789-794` and check that both invocations agree.

## Finding 9: Useful: The review command shows the report before pointing to the latest brief
Recommendation: defer

With `latest` selected on the base, `review t-a1` printed the checklist and report before the new brief command at `ts/packages/cli/src/main.ts:237`. Core still includes both at `ts/packages/core/src/lifecycle.ts:914-917`. The standalone brief correctly held them back in text and JSON. Cover the actual first command when atelier-7wah wires in design-first review.

## Finding 10: Useful: CI can skip changes to the Markdown embedded in the executable
Recommendation: defer

I confirmed the Report's CI limitation. `ts/packages/workflow/src/bundled.ts:6-14` imports Markdown at build time. `.github/workflows/ci.yml:77-79` uses the Rust job's filter, which excludes these paths in `scripts/ci-jobs.sh:56-64`. Include both guidance directories and a rename or deletion case when atelier-2463 or atelier-k2if changes that route.
