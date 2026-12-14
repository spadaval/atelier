---
schema: atelier.review
schema_version: 3
round: 1
commit: 3fcc70d57870e5f8ec5d6dd824b7a02206716eb9
reviewers:
- thread:delegated-task:command%3Amcp%3A222cf6ed-7674-4b08-8a83-61e5451c47f4%3Adelegate-task%3A9553ce75-39d9-40ac-a992-452dd0ca4200
model: gpt-6.1-sol
verdict: changes
created_at: 2026-12-14T21:53:49.434890032Z
---

## Summary

Complexity: medium. Six domain models, reusable engineering and construction
helpers, and a substantial CLI fixture runner have to agree.
Value: high. Runnable author examples are needed to judge and use the delivered
workflow API and eval command.
Risk of merging: medium. The change leaves the production lifecycle alone, but
project authors will copy the example policies and follow the edit instructions.
The outcome is worth this scope; no shrink or rejection is warranted.

Reviewed 3fcc70d57870e5f8ec5d6dd824b7a02206716eb9 against the item, mission,
architecture contract and recorded decision. Read all six projects, shared
engineering, the batch script, runner, tests and documentation changes. The
workflows use the public API and ordinary functions, without a trial engine or
operations registry. They are readable by domain, and reuse is visible in the
source rather than hidden behind an execution layer.

Verification from ts/:

- bun run typecheck passed.
- bun examples/run.ts --keep --json passed all nine sections and 59 recorded
  CLI checks in disposable repositories.
- bun test examples/examples.test.ts packages/workflows/test/
  packages/cli/test/eval.test.ts packages/cli/test/dogfood.test.ts passed:
  58 tests, 927 expectations.
- Reproduced the documented Journal and Atelier rule edits in a disposable
  copy, and added direct real-CLI probes for ship helper authority and film
  record mutation. These exposed the findings below.

The successful runner exercises engineering claim/review and partial script
persistence, Kiln linked decisions and delivery, both Journal acceptance paths,
RFI reopen, translation freshness, and exact earlier take selection. Its changed
Journal rule genuinely produces inspect evidence and JSON/text refusals before
recovery. Git recovery reads the earlier committed judgment with git show in a
fresh clone, rather than replaying a cached value. Removed-state inspection,
write refusal and manual YAML repair also execute successfully. Existing CLI
and workflow tests additionally verify module side-effect isolation and that v3
records stay unchanged; the new runner checks ordinary unconverted v3 status,
list, show, check and start.

Heavy builds were left to CI. At review time PR #449 still had five pending
checks, five passed and none failed, so this review does not certify completed
CI or a fresh standalone-binary run of the examples. The lead is checking the
mission design-link merge policy separately.

## Finding 1: Important: Keep shipwright authority after the first ship acceptance
Recommendation: fix now

In ts/examples/kiln/ship.ts:75, acceptShipRevision enforces the shipwright role
only while it takes draft -> accepted. Its accepted-state branch at line 84
calls store.update without an actor check. editMakerKit at line 87 also performs
its update without checking that role. This contradicts the declared role at
line 58 and makes the same exported helper silently change its authority once
the ship has been accepted. Other examples correctly put checks in plain
in-state helpers where the core has no update authority table.

Using the real eval CLI in the retained Kiln fixture, agent:review was refused
when accepting a draft ship (exit 1, authority: role=shipwright), but successfully
called acceptShipRevision on accepted ship-lance to change its blueprint
(exit 0). The same actor successfully called
editMakerKit(store, itemId, { makerKitDigest: "mk-agent", tracksMakerKit: true,
recordedMakerKitDigest: "mk-agent" }) on ship-lance (exit 0,
updatedBy: "agent:review"). The suite passes because it uses shipwright actors
for every one of these updates and never checks the contrary case.

Add the shipwright actor check to both exported helpers, covering both branches
of acceptShipRevision, and exercise non-shipwright calls before and after
acceptance with unchanged records on refusal. Keep the documented raw
store.update API and the decision to omit a generic mutation policy table.
This finding concerns the policy of the named helpers, not a new core ACL.

## Finding 2: Important: Make the direct rule-edit walkthrough reach the changed action
Recommendation: fix now

The instructions in ts/examples/README.md:75 recommend editing project rules
and rerunning the corresponding section, but the runner first asserts the old
constants. I made exactly the recommended edits in a disposable copy:

- Changing only review -> revision to atLeastReports(2) and running
  bun examples/run.ts --project journal stops at its first zero-report probe
  with ASSERTION FAILED: expected atLeastReports(1) refusal with boundArgs
  (ts/examples/run.ts:901). It never reaches the documented Path A. The CLI
  refusal itself is valid; the runner rejects its new argument.
- Changing requireCheck("ts") to requireCheck("ci") and running
  bun examples/run.ts --project atelier stops during read-only inspect with
  ASSERTION FAILED: expected requireCheck('ts') with boundArgs on approved->done
  (ts/examples/run.ts:331). The real CLI exited 0, and no completion attempt
  against the changed check runs.

The separate automated rule-change section works. That does not make these
advertised author-edit paths work: an author following them reaches test
harness assertions instead of the scenario they were told to inspect.

Provide an author-edit path that accepts the modified rule and invokes the real
action, showing its refusal/evidence and the data edit that recovers. This can
be direct CLI instructions in retained disposable repositories or a dedicated
demo path; the regression suite may keep its fixed baseline expectations.
Correct the README's Path A claim and verify the exact documented commands.

## Finding 3: Important: Describe film take history as a helper convention, not enforced immutability
Recommendation: fix now

ts/examples/film/atelier.ts:1, :33 and :66, the Film row of
ts/examples/README.md:57, and the Report describe immutable takes/history.
uniqueTakeNumbers at line 46 only checks uniqueness in the current snapshot;
it cannot establish that existing takes have stayed unchanged. The duplicate
submission check in ts/examples/run.ts:1248 therefore does not demonstrate
immutability.

After the suite selected take 3, the real CLI successfully ran store.update
as artist:review with a replacement takes array that changed take 1's mediaUri
and mediaDigest. It exited 0, retained status selected and persisted the changed
pointer. All snapshot invariants still held. The selected pointer and its
matching take can likewise be supplied together in an update; complete: true
does not freeze a record.

The architecture deliberately omits history-sensitive mutation policies, so do
not restore that system to fix the wording. State precisely that submitTake
appends by convention, duplicate take numbers are refused, selection must match
a recorded pointer, and direct updates can rewrite take history. Reconcile the
schema/workflow descriptions, README and Report, and name this limitation among
the differences from the historical append-checking trial. The current general
note about missing field ACLs does not make an immutable-history claim true.
