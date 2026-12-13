---
schema: atelier.review
schema_version: 3
round: 1
commit: 9d62a93d6a503e46bae34222ebddc798d80b1f5e
reviewers:
- thread:delegated-task:command%3Amcp%3Ad998a2b0-4d04-49ca-9c29-6dc72cd69537%3Adelegate-task%3Ae4468685-89ac-4506-a462-06d0884be13a
model: gpt-6.1-sol
verdict: approve
created_at: 2026-12-13T20:13:55.906716869Z
---

## Summary

The four Done when lines hold at 9d62a93d6a503e46bae34222ebddc798d80b1f5e. No findings.

- Complexity: low. The three examples use ordinary functions and existing transition composition, with no new runtime mechanism.
- Value: medium. These are reproduced failures in the current API trial's revision and specialist checks.
- Risk of merging it: low. Changes stay in trial examples and focused tests, with no production code or stored-record migration.

Read the complete diff, the affected domain helpers and project composition, the new domain tests, and the relevant runner and delivery-test callers. The Goal, Done when text and Scope are unchanged. The patch leaves workflow.ts, engineering.ts, run.ts and README.md untouched. The change is proportionate to the mission's outcome; no checklist line needs shrinking.

Kiln records the tool digest and compares the judgment's structured inputs. Its transition test accepts the two delimiter-shifted tuples, preserves the original decision, and reports stale. Both missing maker-kit evidence cases remain unknown. Localization uses a lossless pair identity and compares the saved texts directly; the embedded-null transition reports both changed fields. Neither freshness query relies on its display identity. Both custom hash loops are removed.

Construction checks the project's actor mapping both when accepting a reply and when looking for the required structural reply. Tests cover the mislabeled MEP actor, an unmapped actor, an already-recorded mislabeled reply, the actual structural specialist, and the ordinary base RFI without the prerequisite. The mapping remains an unauthenticated fixture, as scoped. The delivery regression now runs recordProgress on the unlinked item while approved, checks the exact missing-link reason, and then verifies independent completion and its outcome.

Reproduced verification from ts/:

- `bun test trials/ewfq/`: 22 pass, 0 fail, 252 assertions.
- `bun run typecheck`: passes.
- `bun trials/ewfq/run.ts --json`: all six cases pass, including all five examples and their separate TypeScript check.
- `bun test packages/cli/test/dogfood.test.ts`: 6 pass, 0 fail.

`git diff --check master...9d62a93d6a503e46bae34222ebddc798d80b1f5e` also passes. Full repository suites and release builds were not run locally; they belong to CI. PR #435 had no failing checks when inspected, with ts, controls and evals still pending. No claim is made about live integrations, identity authentication or production behavior outside this in-memory trial.
