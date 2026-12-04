---
schema: atelier.review
schema_version: 3
round: 1
commit: 3ed5b8f4a8e9f7a958a8e8e0061562b38eca4fe7
reviewers:
- thread:delegated-task:command%3Amcp%3A9a6456e8-461a-4abb-aa49-748efb12d111%3Adelegate-task%3A71069d1f-9990-4687-b729-652850ce8d38
model: gpt-6.1-sol
verdict: approve
created_at: 2026-12-04T01:36:46.593720796Z
---

## Summary

Complexity: medium. The change adds a typed aggregation module and CLI rendering across history, current records, and four procedure/product documents.
Value: high. Garden runs and mission checkpoints need these metrics, and this removes the brittle listing parsers that motivated the item.
Risk of merging: medium. Incorrect aggregates could mislead process decisions, but the feature is read-only, its inputs remain inspectable, and reverting it is straightforward.

The value warrants the implementation; I found no smaller change that supplies the requested metrics and branch-aware counts.

I reviewed the complete code and documentation diff against master at 3ed5b8f4a8e9f7a958a8e8e0061562b38eca4fe7, checked the aggregation against history ordering and status transitions, and compared open/blocked/deferred/dispute handling with the existing typed listing code. The tests cover pre-window lifecycle starts, rounding, tie-breaking, thread priorities, disputes, skips, proposed branches, mission scope, empty windows, inclusive bounds, and inverted-window refusal. I also ran repository-, mission-, and item-scoped summaries against this repository and reproduced the shared-boundary case below.

Independent validation passed: `cargo fmt -- --check`, `cargo clippy --all-targets --locked -- -D warnings`, `cargo nextest run -p atelier-core -p atelier-cli` (436 passed, 1 skipped), `atelier check`, and `git diff --check`. The check command reported its existing empty-Why advisories and the pending review record. I did not inspect hosted CI or run the intentionally skipped test. Every Done when line is supported; there are no fix-now findings.

## Finding 1: Useful: Keep consecutive garden windows from counting their shared second twice
Recommendation: defer

`skills/agent-factory/procedures/garden.md:60` tells the next run to reuse the previous run's end as its start, and line 64 passes that start directly to the new inclusive `--since`. The previous procedure explicitly used `$1 > s`; the replacement now includes a merge at the shared timestamp in both runs. This affects counts, medians, totals, and thread selection when a concurrent item merges during the second the gardener records its end.

I reproduced it with the real `atelier-ds10` merge at `2026-12-03T23:44:32Z`: `./target/debug/atelier log atelier-ds10 --summary --since 2026-12-03T23:00:00Z --until 2026-12-03T23:44:32Z` and `./target/debug/atelier log atelier-ds10 --summary --since 2026-12-03T23:44:32Z --until 2026-12-04T00:00:00Z` each report that same item merged. Keep the CLI's specified inclusive contract, and document advancing the next garden query's lower bound by one second, or otherwise make the procedure's adjacent windows disjoint. This narrow boundary case does not block the feature.
