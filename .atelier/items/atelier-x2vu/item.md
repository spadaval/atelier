---
schema: atelier.item
schema_version: 3
id: atelier-x2vu
title: Let a thread that takes a mission's lead on a backlog branch close it on that same branch
status: open
mission: null
labels: []
priority: medium
blocked_by: []
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2027-01-01T00:20:21.580Z
---

## Goal

A thread that is handed a finished mission to close cannot close it in one
branch. On 1 January 2027 the closing lead of atelier-a7yt and of
atelier-94jg was not the lead each record named. It committed the Result on
a backlog branch and ran `atelier lead <mission> --branch` there, which
committed the change. `atelier close <mission> --branch` on that same branch
was still refused: "only <mission>'s lead, <the earlier thread>, a planner
or the human closes it". `close` reads the lead from the base and not from
the branch it is told to write on.

`ATELIER_SKIP="<reason>"` in front of `close` was refused the same way,
although the lead's procedure says a reason in front of `start`, `close` or
`merge` departs from a rule.

So each mission took two merges: one for the lead change and the Result,
and a second branch for the close. The fix is for `close --branch` to read
the mission's lead from that branch, where the thread has just taken it, or
for the reason to pass the rule and be recorded, as the procedure says.
Decide which, and make the procedure and the refusal say the same thing.

## Ready for review

- [ ] A test takes a mission's lead on a backlog branch as a thread that is not its lead on the base, commits a Result there, and closes the mission on that branch, and one merge lands all three.
- [ ] A thread that has not taken the lead on the branch is still refused, and the refusal prints the command that takes the lead.
- [ ] `atelier guide procedure/lead`, "Closing the Mission", says what a lead who did not lead the mission runs, and what `ATELIER_SKIP` does and does not pass in front of `close`.

## Scope

In: who `close` takes for a mission's lead when it is given a branch, the
refusal's text, and the lead's procedure. Out: who may take a mission's
lead, and closing an item.
