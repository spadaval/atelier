---
schema: atelier.review
schema_version: 3
round: 2
commit: 5adde8c52857b54bc44e769a985940cc633c2d01
reviewers:
- thread:delegated-task:command%3Amcp%3A17dba808-0d96-49c1-a573-e0e9ab691316%3Adelegate-task%3A1edd5e47-7f6c-4fa5-87af-6c1eba4aa9ab
model: gpt-6.1-sol
verdict: conditional
created_at: 2026-12-12T10:29:52.320233993Z
---

## Summary

Checked the changes from `86ea3b50d0c7136aa0952f8a50269858273bbd8d` to
`5adde8c52857b54bc44e769a985940cc633c2d01`, the two carried findings, and
the touched Report and architecture claims. Read both fixes and their
tests, and checked the shared-type addition to the merge-check fixture
against its master version. Left the earlier review's other judgments
in place.

Both earlier findings are fixed. `pnpm typecheck` and all 78 app unit
tests passed in `desk/`. `bun run typecheck` passed in `ts/`, as did all
35 tests in `packages/desk/test/act.test.ts` and
`packages/delivery/test/repository-checks.test.ts`. These include the new
forge-only caller-review regression, core's refusal conditions, real
fixture pushes, unchanged served checkouts, and the detached merge-check
tree. `git diff --check` passed.

A temporary headless Chromium probe imported the actual `GoAheadControl`
and updated its props without remounting. It confirmed that a changed
plan closes an unsubmitted form without sending, that submission uses
the commit the replacement form opened for, and that an old success
disappears while a later stale plan offers the action again. Holding an
action response open reproduced Finding 3.

Did not rerun the full TypeScript suite, the 44 source-mutation controls,
the original Playwright suite, the extension suite or Rust jobs locally.
The T3 PR reader returned "This thread's project has no recognised
remote. Pass host or url.", so CI was read through `gh pr view --repo
spadaval/atelier`. On the reviewed head, Desk CI passed, TypeScript and
extension CI were running, and the Rust job was skipped. No live forge
writes were tested.

## Finding 1: Keep the go-ahead form and its result tied to the plan revision
Recommendation: fix now
Was: 1-bdex.1
Response: fixed in 9d55bdb716e19baf652ba08c70342f25f5163220
Now: fixed

The form now stores its opening commit and passes `form.for` to the
request. `goAheadView` hides a confirmation for another revision, and
ties a result to its original or resulting commit. The unit tests and
actual-control Chromium probe confirmed both updates from this finding:
no retargeted submission, and a fresh offer after a successful go-ahead
becomes stale.

## Finding 2: Check the configured caller against the freshly fetched plan
Recommendation: fix now
Was: 1-bdex.2
Response: fixed in 0b66a646ce39e52b65402247452fec4bbc560a0e
Now: fixed

`authorize` now applies `reviewedBy(at.caller, id, there)` after opening
the freshly fetched clone's session and before `recordGoAhead`. The new
integration regression requests the forge's current commit while the
served clone lacks the caller's review. It refuses with the caller-review
message and leaves the forge and served checkout unchanged. The existing
core-refusal conditions test also passed.

## Finding 3: Keep a submitted go-ahead pending when the page updates
Recommendation: fix now

`desk/src/lib/goAhead.ts:69-76` treats `sending` like an unsubmitted
confirmation when its commit differs from the page's. Consequently
`desk/src/components/Actions.tsx:259-267` tells the human "nothing was
sent" and offers another confirmation although the first request is
already in flight. Its response then unconditionally replaces form state
at lines 239-240, closing the newer confirmation the human has opened.
A successful action can also encounter this state during its own
`reloadAll`, since the authorization commit changes the page's revision
before `send` records the result.

The actual-control probe submitted for D and held its response open,
then rendered E. There was an outstanding D request, but the control
showed the no-send message and offered another go-ahead. After opening
E's form and entering direction, resolving D's refusal removed E's form.
The server's commit guard still protects which plan is authorized; the
new problem is the control losing track of a submitted human decision.

The condition for approval is specific: only an unsubmitted confirmation
may become `moved`. Keep `sending` pending and its form disabled across
page revision changes, with no no-send message or replacement offer,
until that request settles. The existing result logic can then offer the
current revision. In `goAheadView`, a sending form for A with a page at B
must return `{ offer: false, open: true, moved: false, result: false }`;
add that regression while keeping the changed-confirmation and
stale-after-success cases. Restricting `moved` to `confirming`, together
with that expectation, is an outcome the diff alone demonstrates and
needs no further review.
