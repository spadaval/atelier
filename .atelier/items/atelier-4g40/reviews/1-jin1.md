---
schema: atelier.review
schema_version: 3
round: 1
commit: 15dbd4aeff0ebba2c7213ee03e29b7dc97328029
reviewers:
- 7165f3a4-8e46-43ed-86cf-82ff587314d7/01a284b1-e85b-7e71-97fe-0e4e56f836b6
model: null
verdict: conditional
created_at: 2026-12-17T15:49:49.267Z
---

## Summary

I reviewed the pinned source patches, provider and shared pages, Desk grant
and action paths, installer, CI and docs against the four acceptance checks.
I verified the cached archive SHA-256, staged the existing 285 MB build in
a temporary directory and compared index.html and upstream.json. All 32
Desk handler/config tests, 10 web unit tests and 6 Chromium tests passed.
I also tried a served checkout with a space in its name and a stale T3 poll.
I did not rebuild production or exercise a live desktop, account or Desk.

- **Complexity: high.** The new frontend joins an upstream patch series,
  local state and shared React pages to a new Desk browser contract.
- **Value: high.** The supported frontend slot and typed reads enable the
  requested workflow without the standalone injector.
- **Risk of merging it: medium.** The new path is opt-in and reversible,
  but failures in navigation and waiting counts can mislead users.

The integration is worth keeping. The following fixes are narrow enough
to verify with focused regressions.

## Finding 1: Important: A failed T3 poll can show a current zero waiting count

Recommendation: fix now

In `t3-frontend/src/catalog.ts:35-44`, a successful inbox HTTP response
counts every thread as current even when Desk explicitly says the poll
failed. Desk retains the previous list on failure, or an empty list before
the first successful poll (`ts/packages/desk/src/threads.ts:90-133`).
I called the staged readDesk with a successful inbox response carrying
`t3: {reachable: false, age_seconds: 400, error: "poll failed: connection refused"}`
and empty work lists. It returned `waiting: 0`, an empty error and the
current time. The overview then shows "0 waiting" without qualification.

Expose the thread failure and age in the summary while retaining known
item and plan counts. Test an unreachable poll with cached threads and
one with no prior result, then a successful refresh that clears the warning.

## Finding 2: Important: An unresolved In motion link silently closes its menu

Recommendation: fix now

`t3-frontend/src/chat/DraftSuggestions.tsx:103-107` closes the menu and
calls openThread if the holder is live on Desk. That environment may be
disconnected in this T3 window or the ID may be ambiguous. In
`t3-frontend/integration/AtelierProvider.tsx:233-241` the lookup and
navigation failure paths only set error. Its only renderer is in the
sheet at lines 280-328, which is closed when using the draft composer.
Opening Atelier subsequently clears the error at line 210.

Report the thread ID and failure to the draft user, for example with
the host toast when the sheet is closed. Exercise an unresolved holder
from In motion with the sheet closed and assert a visible reason and
an unchanged draft.

## Finding 3: Important: A listed project with a space in its name cannot open

Recommendation: fix now

I served a real Git fixture as `Example Project` with an explicit
`t3code://app` grant. GET /api/repos included it and the grant. Its
`/api/repos/Example%20Project/missions`, launch, roadmap and seven-day
history requests all returned HTTP 200 with data but no grant. The browser
therefore blocks every project read despite correct Desk settings.

`ts/packages/desk/src/server.ts:83-100` rejects all percent encoding in a
path segment and restricts decoded repo query values to ASCII identifiers.
Desk itself takes the checkout basename. Validate one decoded repository
name consistently in both forms and retain the existing restrictions on
path traversal, encoded separators, routes and extra parameters. Cover
the valid spaced name alongside the existing encoded-slash denial.
