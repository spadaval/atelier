---
schema: atelier.review
schema_version: 3
round: 1
commit: 859e84313413d967548160673ca28c2e59ee8cd3
reviewers:
- thread:delegated-task:command%3Amcp%3Af620b437-f7b4-419c-8e9b-561cf4a3068e%3Adelegate-task%3A6a75de81-5239-41d0-bfc1-e55d10ee3221
model: gpt-6.1-sol
verdict: changes
created_at: 2026-12-04T01:57:37.976751216Z
---

## Summary

- Complexity: low. The change updates version metadata and documents changes already on the base, with no new runtime behavior.
- Value: high. The release needs a reader-first upgrade order because an old reader rejects a conditional review.
- Risk of merging: low. The patch changes documentation and metadata and performs no installation or record migration.

The version bump and reader-first order are correct. One part of the second Done when line remains incomplete: the skill notes omit several new operational rules.

I reviewed `master...859e84313413d967548160673ca28c2e59ee8cd3`, inventoried the first-parent merges in `cc97add1f..origin/master`, and compared the changelog with the merged item records and source changes. I checked the conditional verdict anchor and fix-commit checks, requirements guard, post-approval comparison, summary flags, Desk fields, and role-skill changes. I checked compatibility against the old and current `Verdict` enums and the unchanged record and hook formats. I checked the reader revisions against the Desk installer, extension install guidance and release tags, and the eval and CI-pin follow-up records. `Cargo.toml` and `Cargo.lock` give the CLI and core version 0.9.0 and retain the Desk's 0.0.0 convention.

`git diff --check`, `atelier check`, and `cargo metadata --locked --format-version 1 > /dev/null` pass. `atelier check` prints the existing three empty mission Why notices and identifies this review file as uncommitted. I did not rebuild the old CLI, repeat the Report's installed-host audit, install binaries, push release tags, or run the paid live eval. Those actions are outside this item's scope. The full runtime suite was not rerun for this metadata and documentation change.

## Finding 1: Critical: Include the omitted operational skill changes since 0.8.0
Recommendation: fix now

The second Done when line requires the 0.9.0 entry to describe all agent- and skill-visible changes since `cc97add1f`, including the skill and lead improvements. `CHANGELOG.md:130` through its skill section omits these new rules, visible in `git diff cc97add1f..origin/master -- skills/agent-factory/roles/implementer.md skills/agent-factory/roles/lead.md`:

- Implementers split non-trivial infrastructure blockers into separate enabler items, and on round 2 or later fix the underlying invariant and check sibling paths (`roles/implementer.md:11` and `:22`).
- Leads verify base CI and the core suite before Item 1, merge blocking enablers first, and replace reviewers immediately on quota or provider failures (`roles/lead.md:66`, `:70`, and `:82`).
- Once the core Outcome is delivered, leads move remaining human- or externally blocked work out of the mission and close it (`roles/lead.md:120`).

These change how agents execute and finish missions; the current notes about parallelism, loop breaking, checkpoints and close-out validation do not describe them. Add concise release notes for these rules in the existing implementer and lead bullets. Keep the version bump and rollout guidance as they are.
