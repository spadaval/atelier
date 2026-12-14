---
schema: atelier.review
schema_version: 3
round: 2
commit: d3581ed7eebf7c9a113f3bba080be542454ef7a8
reviewers:
- thread:delegated-task:command%3Amcp%3A376fa125-4c3a-4c84-a3a9-abaf4b81e81e%3Adelegate-task%3A48c7e767-cef2-4af8-8785-554dcf8a2a21
model: gpt-6.1-sol
verdict: approve
created_at: 2026-12-14T22:08:04.221247957Z
---

## Summary

Approve d3581ed7eebf7c9a113f3bba080be542454ef7a8. All three carried
findings are fixed, with no new findings. Compared the commits since
3fcc70d57870e5f8ec5d6dd824b7a02206716eb9 against review 1-ss9i and the item;
the Goal, Done when and Scope are unchanged. Left the earlier round's
assessment of the unchanged implementation in place.

Verification from ts/:

- bun run typecheck passed.
- bun test examples/examples.test.ts packages/workflows/test/
  packages/cli/test/eval.test.ts packages/cli/test/dogfood.test.ts
  packages/delivery/test/repository-checks.test.ts passed: 64 tests,
  952 expectations. The example regression test runs all nine sections and
  63 real CLI checks, including all four new shipwright refusal probes.
- Repeated the Kiln and Film sections with --keep --json, then used the
  actual eval CLI for additional Film mutation probes.
- Made the four documented rule edits in separate disposable source copies:
  Journal atLeastReports(2), Atelier requireCheck("ci") in both places,
  Construction requiredReplies: [], and a rostered electrical specialist
  with requiredReplies: ["structural", "electrical"]. Ran each documented
  --keep command and extracted and executed its exact README recovery
  command against the retained repository. Every recovery exited 0.
- atelier check and git diff --check passed. The existing empty mission-Why
  notices are unrelated to this change.

The item branch has no diff under .atelier/missions/ against origin/master.
Confirmed that separately approved PR #450 at
c02fe4dd073f290f145abb255c5ab3252cd09823 carries the mission walkthrough
link and a formal independent approval. Its linked README and Journal
workflow exist at this item's head. That companion PR must land after #449
as recorded; this review does not merge either branch.

Tests used the real source CLI through Bun, not a fresh standalone binary.
No heavy build, host upgrade, live migration or live project change was run.
At review time #449 still had ts, controls, evals and the two macOS builds
pending, with no failed checks. Linux x64 and arm64 builds had passed.
Completed CI remains a merge prerequisite.

## Finding 1: Important: Keep shipwright authority after the first ship acceptance
Recommendation: fix now
Was: 1-ss9i.1
Response: fixed in a2301e19092caa5925e83fbeec6999fb02d90c99
Now: fixed

acceptShipRevision retains transition authority for draft acceptance and now
checks the same shipwright actor spelling before its accepted-state update.
editMakerKit checks shipwright authority before either its state check or a
write. The real CLI probes exercise both helpers before and after acceptance;
all four non-shipwright calls exit 1, report zero completed writes and preserve
the exact YAML bytes. Authorized shipwright actions still pass the Kiln
scenario. No generic mutation ACL was added.

## Finding 2: Important: Make the direct rule-edit walkthrough reach the changed action
Recommendation: fix now
Was: 1-ss9i.2
Response: fixed in a2301e19092caa5925e83fbeec6999fb02d90c99
Now: fixed

The runner derives edited bound arguments instead of asserting the baseline
constants before the changed action. Journal reaches Path A with one report
and refuses on minReports: 2; Atelier reaches completion with lint and ts
and refuses on checkName: ci. Both print live item-field evidence. Construction
with no required discipline actually closes rev-B and reports the changed
status; the electrical variant reaches closeRfi and refuses with electrical
boundArgs and the two existing replies. The README's exact recovery commands
produce revision, both engineering items done, both recorded drawing answers,
and a closed electrical RFI, respectively. Fixed baseline rule checks remain
in examples.test.ts.

## Finding 3: Important: Describe film take history as a helper convention, not enforced immutability
Recommendation: fix now
Was: 1-ss9i.3
Response: fixed in a2301e19092caa5925e83fbeec6999fb02d90c99
Now: fixed

The Film source, schema descriptions, README and Report now consistently
separate snapshot constraints from helper conventions. The trial comparison
explicitly names the removed appendsEntry before/after check. Using the real
CLI after selecting take 3, an artist can rewrite take 1, and can rewrite the
selected take and matching pointer together, with status still selected.
A mismatched pointer and duplicate number each refuse without changing YAML;
submitTake itself refuses a selected shot. These observations match the new
wording, including the limit that complete: true does not freeze records.
