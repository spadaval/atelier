---
schema: atelier.review
schema_version: 3
round: 1
commit: ea4ef84726b7aee440f6ac46efc1847e02930489
reviewers:
- thread:delegated-task:command%3Amcp%3A4707f334-b805-4d16-bfec-5d44f6b08b97%3Adelegate-task%3A7c3a0117-1852-4b29-aeee-8c30c25ab0ad
model: gpt-6.1-sol
verdict: conditional
created_at: 2026-12-12T10:01:58.226407615Z
---

## Summary

Reviewed master...ea4ef84726b7aee440f6ac46efc1847e02930489 against both Done when lines, including the root configuration, CI workflow and routing, the new component descriptor, the dogfood expectations, and the new merge-check tests. The split of component-check delivery into atelier-wee0 is recorded and fits this item's Scope.

Both Cargo merge commands still pass. The configured Bun checks pass on the tests' detached trees without node_modules and refuse the mismatched manifest, absent lockfile and type errors as reported. I ran the six repository-check tests, bun run typecheck, the full Bun suite (299 pass, 1 skip, 0 fail), all 48 shell routing cases, cargo fmt -- --check, cargo metadata --locked --format-version 1, atelier check, and git diff --check. These passed. The skipped test needs ATELIER_BASELINE.

The workflow exports and consumes the new ts output, and the skill, Desk API, Pi and Rust parity dependencies have routes and matching watch entries. However, the new Rust skip also suppresses a job that actually reads the new ts descriptor, as Finding 1 explains.

I did not compile or run dogfood_components.rs locally because Rust builds belong off this host. The PR tools could not resolve this thread's repository, and the public checks page exposed the test and ts jobs but not their final results or logs, so I cannot attest to their result. I did not repeat the disposable installed-merge sequence or all 23 mutation controls in the Report.

## Finding 1: Keep Rust CI for component descriptors its dogfood tests read
Recommendation: fix now

scripts/ci-jobs.sh:83 now returns false for every ts/ path, including the newly added ts/atelier-component.toml. That file is an input to active Rust tests: dogfood_components.rs:177 loads every descriptor, lines 196-201 copy them, and every_ci_jobs_case_touches_and_runs_what_its_components_say checks their watch entries against its table. crates/atelier-cli/atelier-component.toml already declares this dependency with **/atelier-component.toml.

I reproduced the gap in a scratch repository by changing only ts/atelier-component.toml, removing its Cargo.lock watch entry. The routing script printed rust=false and ts=true. That valid descriptor edit would make the dogfood lockfile case fail because its expected touched components include atelier-ts, while the actual catalog would no longer touch it. Neither Bun typechecking nor the new Bun tests checks that component catalog. Before this change, the non-Markdown ts descriptor would run Rust CI. The new skip therefore bypasses an existing relevant check and contradicts the Report's claim that no Rust reads ts/.

The acceptable outcome is that component descriptor paths, including ts/atelier-component.toml, select Rust CI before the broad directory skips. Add a ts-descriptor routing case expecting rust=true and ts=true, with its corresponding dogfood case showing atelier-cli and atelier-ts touched. Preserve the existing Rust skips for ordinary ts source and pi-extension changes, and correct the blanket no-Rust-reads-ts claim in the script and Report. This is a mechanical condition whose completion I can accept from that diff without another review.
