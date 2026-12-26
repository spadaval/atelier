---
schema: atelier.review
schema_version: 3
round: 1
commit: 13dd2d550f72023ecd120147b0c5585f99f3bcf8
reviewers:
- thread:delegated-task:command%3Amcp%3Aa4c04079-6d1f-4a04-ae8b-6f3b2454963b%3Adelegate-task%3A0a3af0f2-845e-4867-b88c-d0678708d4c2
model: gpt-6.1-sol
verdict: changes
created_at: 2026-12-26T14:29:11.404Z
---

## Summary

The deletions have a clear boundary, but the plan can currently retire live
routes before its gate opens and can delete unpublished work on the first
host. Fix those paths and the two gaps in the preservation contract before
implementing it.

- **Complexity: high.** The work crosses the server, core, CI, installation,
  another repository's client contract and a host migration.
- **Value: high.** Removing the unused app and its privileges is the
  requested outcome, and loopback closes the unnecessary network exposure.
- **Risk of merging it: high.** This plan authorizes removal of host
  directories that can contain commits held nowhere else.

The outcome is worth the work. Keeping the card store and programs code
unchanged, deleting the app before its types, and landing a separate
request baseline first are appropriate limits.

I read the plan and its filed items at the review's recorded commit, checked
the deletion boundaries against the server, installer, CI and current Desk
callers, and checked the request list against the T3 frontend source at
`271f7b58cd`. `atelier check` passed. This is a plan review, so I ran no
typecheck, application test or build and inspected no live configuration,
database or service. I did not read the other review before my verdict.

## Finding 1: Important: Hold the five-route deletion until its current client is retired

Recommendation: fix now

The new `atelier-l358` has `blocked_by: []` and no `needs-human` label. Its
second Ready for review line authorizes deleting whichever of the five
routes the T3 frontend does not need. It is therefore startable as soon as
this plan lands, even while atelier-v01w still blocks the mission's work.

These routes have callers today: `desk/src/lib/api.ts:113` defines the
threads, proposed, motion and disputed requests, the corresponding pages
call them, and `desk/src/pages/MissionControl.tsx:47` calls the checks request. The
item's assertion that no client calls them becomes true only after the web
app is retired. An implementer can meet this item's checklist now and break
the still-live app before the gate opens.

Block the deletion follow-up on completion of the retirement, for example
atelier-lb8m, or make this a decision-only item and file any deletion behind
that dependency. It should not offer a second path around the prerequisite
that protects this mission's deletions.

## Finding 2: Important: Preserve unique commits before deleting the old action clones

Recommendation: fix now

`atelier-lb8m` checks for commits on no remote branch at lines 63 to 64, then
unconditionally removes the old state directory at lines 65 to 70. The
evidence directory contains configurations, grants, the unit and a checksum
manifest, but no recoverable copy of those commits.

This is a supported failure path, not hypothetical unrelated work:
`ts/packages/server/src/act.ts`, in `publish`, commits an answer or stop
before pushing it and explicitly reports that it remains in the clone
when the push fails. Removing the clone can delete the only copy of that
answer. Recording the commit hash or a file checksum does not retain its
contents.

Correct the inventory too: `cloneDir` in `act.ts:77` uses
`<state>/work-next/<repo>`, and `docs/upgrade.md` also identifies the older
Rust clones under `<state>/work/`. The architecture currently directs its
reader to `<state>/clones`, which is not the current code's path.

Make removal conditional on finding no unique work, or preserve any unique
work in a recoverable archive and verify its recovery in a scratch copy
before deleting the source. Name the actual clone locations and include
any local refs or reflog-only commits in that check. The host can still
finish without leaving the old service installed.

## Finding 3: Important: Require a successful T3 thread read in the preservation baseline

Recommendation: fix now

`atelier-kt87` requires missions, an item review, news and a program source
in its fixture, but no configured T3 client or thread. It holds whatever
status and body each request returns, without requiring the seventeen
listed reads to succeed. A fixture satisfying every stated requirement can
therefore freeze a 404 for `GET /api/thread?id=<identity>&full=1`, and empty
thread joins on the other pages.

`Threads.readThread` returns null without a client, and the server's
`thread` handler turns that into a missing-thread response. That baseline
would pass while the full thread response was broken by the removal of
operating-token and session code, even though this response is part of the
kept frontend contract.

Require the existing controlled T3 stand-in, a full readable thread whose
identity appears in the fixture's records, and a 200 response holding its
nonempty full body and joins. Keep failure cases separately. This uses the
existing `test/t3-stand-in.ts` helper and needs no live T3 access.

## Finding 4: Important: Reconcile message renames with the three-field-only contract

Recommendation: fix now

The Outcome and `frontend-requests` success criterion allow changes to
kept answers only by removing `can_stop`, `can_answer` and the news `link`.
The same rule appears in decisions.md and in the baseline item's
checklist. But `atelier-kvsh:49` requires changing server error text and
explicitly allows changes to baseline assertions for those messages.

This reaches kept answers. For example, `threads.ts:20` supplies
`T3 Code is not configured: the Desk's configuration has no [t3] table.`
as `t3.error` in normal 200 responses when T3 is unconfigured. Renaming it
changes the JSON beyond the three fields, and the first host comparison
also permits no such difference. Both instructions cannot hold together.

Choose one consistent contract before the baseline lands. If message
renames stay, enumerate the permitted text substitutions and the affected
fields in the Outcome, decisions, baseline and host-comparison rules,
while keeping all other response assertions fixed. If the three-field-only
contract stays, leave those response strings unchanged. Do not let a later
item silently broaden what the preservation check may ignore.
