---
schema: atelier.review
schema_version: 3
round: 1
commit: 2fd34b790f08bcd34c4f99a61acf7a805b249569
reviewers:
- thread:delegated-task:command%3Amcp%3Afb20622c-d08c-450f-a960-48fd4f43a95d%3Adelegate-task%3Af76a53dc-35cb-4913-ba56-2b322e194aaf
model: gpt-6.1-sol
verdict: conditional
created_at: 2026-12-13T21:50:27.309068211Z
---

## Summary

Complexity: medium. The change adds one typed workflow-extension helper and changes the authoring paths across five domain examples.

Value: high. Making team policy readable and editable is part of the mission's public workflow outcome and the requested architecture checkpoint.

Risk of merging: low. These are isolated in-memory trials with no production integration, persistence changes or external writes, and the change is easy to revert.

Reviewed the complete diff at `2fd34b790f08bcd34c4f99a61acf7a805b249569`, including the constructor, extension helper, five entry points, domain definitions, runner, tests and walkthrough. The domain and authoring changes meet the substantive acceptance criteria: Construction builds directly from its roster and required disciplines; Journal has one parameterized report rule; Film and Localization reuse ordinary workflows; Kiln preserves the engineering checks while adding its delivery policy. The runtime and earlier trials are untouched. The value warrants the size; no smaller alternative is needed for this trial.

Verified the frozen-lockfile installation, seven-scenario runner, root and example typechecks, and all trial tests: 32 pass, zero failures, 465 assertions. Reproduced all three walkthrough edits in temporary copies without editing the reviewed checkout; each typechecks and produces its documented policy change. Additional compiler probes reject invalid added statuses, changed update input schemas and wrong input rules on chained updates. Reproduced the README verification-block failure described below. PR #437 had eight passed checks, three pending and no failed checks when read; I did not wait for CI or run heavy builds.

Conditional approval requires only Finding 1's explicit documentation fix. Findings 2 and 3 record limitations that do not break the shipped examples and do not block this change. The Journal limitation is confirmed against `master`.

## Finding 1: Important: Keep the verification block runnable from the repository root
Recommendation: fix now

`ts/trials/ewfq/README.md:18` adds three commands in one Bash block, each beginning with `cd ts &&`. The first command leaves the shell in `ts/`, so pasting the block makes both remaining lines fail with `cd: ts: No such file or directory`; the example typecheck and trial tests never run. I reproduced this exact block from the repository root and got exit status 1 after only the root typecheck ran.

Wrap each of the three existing lines in parentheses, so each is `(cd ts && <existing command>)`. This preserves the advertised commands and lets the entire block run from the stated starting directory. That exact diff is sufficient to satisfy this condition without another review.

## Finding 2: Useful: Journal's two-report walkthrough still labels an r1 acceptance as r2
Recommendation: defer
Dropped by mcp:launch:074ab8f919541de3f29861f33c9afdde9e740ba2c7fd6e3defdd9ea7a74fff25: Already fixed in 27292562a and independently verified on 89e97bd81. With two reports required, a refused revision stops the trial at r1.

With the documented `atLeastReports(2)` edit in `ts/trials/ewfq/README.md:41`, `runJournalCase` in `ts/trials/ewfq/run.ts:575` continues after the one-report revision request is refused. Returning r2 then fails because the manuscript is still in review on r1, but `accept` is valid from review after a report, so the runner accepts r1. Both highlights at `run.ts:596` and `run.ts:648` nevertheless say the acceptance was on r2, and Path B's supposed consultation on r2 also never happens. Reproduction yields `status=accepted, reports=1, responseLetters=0, decisions=accept` under the r2 labels.

The same behavior exists on `master` with the former two-report rule, so it is deferred rather than treated as a regression here. A follow-up should stop or explicitly branch the scenario after refusal, or supply the additional report before continuing, and derive revision claims from the actual item. Cover the edited policy's output so the walkthrough cannot claim revision evidence that was never recorded.


## Finding 3: Useful: Check input compatibility for added transitions as well as updates
Recommendation: defer
Dropped by mcp:launch:074ab8f919541de3f29861f33c9afdde9e740ba2c7fd6e3defdd9ea7a74fff25: Already fixed in 27292562a and independently verified on 89e97bd81. Type checks now reject mismatched callbacks on added transitions.

The `Added` constraint in `ts/trials/ewfq/compose.ts:80` uses `Transition<..., any>`, so it does not connect an added transition's input schema to its `validate` or `apply` callbacks. For example, importing `shot`, `SelectTakeInput` and `addTake` from the Film helper and calling this compiles under strict TypeScript without casts:

```ts
extendWorkflow(shot, {
  add: {
    bad: { from: ["review"], input: SelectTakeInput, apply: addTake },
  },
})
```

`addTake` requires the submission fields, but `SelectTakeInput` decodes only `takeNumber` and `rationale`. Running this transition with valid selection input fails at the output schema with `Expected string at ["takes"][0]["mediaUri"]`. I reproduced both the successful typecheck and the runtime refusal. The existing `Workflow` interface also permits this combination, and the delivered examples use correctly paired functions, so this is a deferred authoring-type improvement. The Report's claim about rejecting mismatched rule/input types currently holds for updates rather than all additions. A follow-up should tie each added callback's input type to its declared schema and include this negative typecheck case.
