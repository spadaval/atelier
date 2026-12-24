---
schema: atelier.review
schema_version: 3
round: 1
commit: db335423b530cf74e50125970f3f0646c8eaa66f
reviewers:
- thread:delegated-task:command%3Amcp%3A5517a06a-dc09-423e-a056-d19eb5ef86c7%3Adelegate-task%3A3a031c16-f3b0-41d7-a4ff-387a61cddcc5
model: grok-4.6
verdict: approve
created_at: 2026-12-24T06:27:16.161Z
---

## Summary

Complexity: medium. One new test (`mayRule` / `itemScope` / `ofMission`) fans out through start, `rule`, the merge gate, failed checks, and CI, with a second owner in the delivery gate so a no-mission branch cannot pass a mission's rules.
Value: high. The motivating case is live: an agent the human has just told to merge work in no mission was refused unless it impersonated `--thread human`.
Risk of merging it: medium. A holder can now merge its own unreviewed no-mission item by giving a reason. That is recorded (`Atelier-Skip-By`) and cheap to undo; it is the accepted extra power, and the implementer role tells the holder to do it only on a ruling.

The Goal holds. `mayRule` is the one who-may-pass test: mission lead, holder of work in none, or the human. `itemScope` keeps an item that its branch takes out of a mission answering to that mission. Start of a blocked no-mission item treats the starter as holder. A backlog branch treats the merging thread as holder unless `ofMission` records or an amendment with requirements put a mission's rule in the way, in which case only the human passes it. Round cap on no-mission work is a lead decision the holder may pass, matching `not built`. Human-marked decisions stay the human's.

Checked `git diff master...db335423b530cf74e50125970f3f0646c8eaa66f` against each Ready for review line: `override.ts`, `lifecycle.ts` (`itemScope`, start, `mergeGate`, mission close), `rulings.ts`, `actions.ts` (round cap), `changes.ts` (`ofMission`), `merge.ts` `gate`, `forge.ts` `ciStops`/`waitForCi`, CLI help, both implementer copies, README, `ts/README.md`, `docs/product.md`, `docs/design.md`, `docs/rust-differences.md`, and the eval notes that previously stated the old rule. Reproduced the claims that could fail by running, from `ts/` on Bun 1.5.0:

`bun test packages/core/test/override.test.ts packages/core/test/reader.test.ts packages/delivery/test/merge.test.ts packages/delivery/test/forge.test.ts`

128 pass, 0 fail. That includes the holder start, empty reason, human-decision guard, detach-from-mission guard, no-mission `rule` and merge-past-cap, holder merge past `not built` plus a named failed check, backlog ofMission vs no-mission item, and holder-named failed CI.

Help, product, design, rust-differences, and both implementer roles that stated the old rule state the new one. The e2e hang under Bun 1.5 is a separate commit (`6c1909a5a`) and is out of the Goal; the timer fix matches the Report.

Did not rerun typecheck, desk, the rest of core, or `evals/agent-factory/test.sh`. Did not re-run the copy-and-delete control experiments; the new tests fail for the reason they name if those guards are absent. Residual: `ciStops` still says "the lead's ATELIER_SKIP reason" on a failed workflow, and `evals/agent-factory/scenarios/loop-changes/test_grade.py` still comments that only the human merges past review on no-mission work. Neither states a refusal the new code still applies; the holder path is tested and the implementer role forbids `--thread human`. The skill-before-binary lag is already in Limits.
