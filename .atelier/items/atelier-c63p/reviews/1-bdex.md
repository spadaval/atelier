---
schema: atelier.review
schema_version: 3
round: 1
commit: 86ea3b50d0c7136aa0952f8a50269858273bbd8d
reviewers:
- thread:delegated-task:command%3Amcp%3Ad77c985b-2569-46da-b0c2-745d6b39e5ee%3Adelegate-task%3Ac1c0905f-a6ad-4cc6-9166-e4640493dc4d
model: gpt-6.1-sol
verdict: changes
created_at: 2026-12-12T10:07:51.804897338Z
---

## Summary

Reviewed `master...86ea3b50d0c7136aa0952f8a50269858273bbd8d` against all
four Done when lines and the Report. Read the action implementation,
request guards, clone preparation, typed forge writes, app controls and
docs, and traced the actions through core's `drop`, `recordGoAhead`,
`authorizePlan` and branch writes. The record-half boundary is consistent:
the installed forge has no writes, so it refuses both actions and offers
neither control until atelier-femt.

Ran `bun run typecheck` and `bun test` in `ts/`: 321 passed, one baseline
comparison skipped. Ran `pnpm typecheck` and `pnpm test` in `desk/`: 75
passed. `git diff --check` passed. The existing integration tests exercise
real pushes to disposable bare repositories, committed records, unchanged
served checkouts, moved branches, merged plans and refusal conditions.

Added no implementation or test files to this checkout. Separate temporary
probes imported the submitted code: headless Chromium exercised the
actual `GoAheadControl` across prop updates, and a disposable Git fixture
exercised a newly reviewed forge plan with a stale served clone. Those
probes reproduced findings 1 and 2 despite the passing suites.

Inspected the negative-control runner but did not rerun its 44 source
mutations. Did not run the original Playwright suite, extension Chrome
suite or Rust jobs locally. GitHub CI for the reviewed head had passed the
Desk job while the TypeScript, extension and Rust test jobs were still
running when checked. The T3 PR reader could not resolve this scratch
project's remote, so I read CI through `gh pr view --repo spadaval/atelier`.
No live forge writes were tested; those remain outside this item's scope.

## Finding 1: Keep the go-ahead form and its result tied to the plan revision
Recommendation: fix now

In `desk/src/components/Actions.tsx:225`, confirmation and success are
stored without identifying the plan revision they concern. At line 236,
submission takes `a.commit` from the latest props. The page polls its API,
so a plan update while the human is entering their direction silently
retargets the open confirmation to the new commit. The server's stale
commit guard then accepts that new commit, although the human opened the
form for the earlier plan. This defeats the Done when requirement that
the go-ahead cover the plan commit they read.

The Chromium probe opened the form for a 40-character `a` commit, entered
direction, rendered the same component with a 40-character `b` commit,
and submitted. The request contained the `b` commit. Keep the confirmation
bound to the revision for which it opened, or invalidate it when that
revision changes and require the human to read and confirm again.

The same missing revision association also breaks the next authorization:
after success, `given` remains true at line 232, and line 256 keeps the
button hidden even when a later response says the go-ahead is stale. The
probe rendered covered and then stale states after a successful action;
the page displayed the stale message with zero go-ahead buttons. Expire
the previous form/result state when it no longer describes the plan, and
add UI regression coverage for both updates without a page reload.

## Finding 2: Check the configured caller against the freshly fetched plan
Recommendation: fix now

`ts/packages/desk/src/act.ts:223` checks whether the configured caller
reviewed the plan using `at.session`, which was opened in the served
repository before the Desk's clone fetches the forge. After that fetch,
lines 243-246 obtain the current mission but never repeat this caller
check against it. Core cannot fill the gap: `recordGoAhead` runs as
`HUMAN` and checks whether `human` reviewed the plan, not whether
`at.caller` did.

The disposable fixture left the served clone at a plan without reviews,
pushed a review by configured caller `ada` from another clone, and sent
an authorize request for that current forge commit. The endpoint returned
200 with `result: done`, pushed the authorization commit, and the forge's
record contained a go-ahead from `ada` beside their review. The commit
check therefore does not protect this authority rule.

Apply the configured-caller rule to the mission read from the freshly
prepared clone before recording anything. Add a regression where the
review exists only on the forge and the request names its current commit;
it must refuse and leave the forge and served checkout unchanged. Keep
the existing core-Refused conditions test as well.

## Finding 3: Track the shared action types in the TypeScript CI route
Recommendation: defer

The Report's CI limitation is accurate. The new import at
`ts/packages/desk/src/api.ts:110` reads `desk/src/lib/goAhead.ts`, but
`scripts/ci-jobs.sh` excludes that path from `rust`, and
`.github/workflows/ci.yml:79` uses that flag for the TypeScript job. A later
change confined to the shared types can therefore break the service's
contract without running its typecheck. This PR itself does select that
job through its TypeScript source changes.

Filed `atelier-fgsm` with the required routing test and dependency metadata
updates. T3 could not link the item because this scratch project has no
issue tracker; the item is committed on this branch for the implementer
to carry with the review.
