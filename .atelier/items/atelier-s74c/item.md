---
schema: atelier.item
schema_version: 3
id: atelier-s74c
title: Inject diff-derived component review standards and lifecycle guidance into atelier review and post-approval output
status: building
mission: atelier-8sic
labels: []
priority: high
blocked_by:
- atelier-g0o7
implementers:
- thread:delegated-task:command%3Amcp%3Acd8001c6-b152-4627-b4b9-2b0887d0990d%3Adelegate-task%3A4907d78f-63b9-45bd-a5b3-8a1b7a8a6fa2
ready: null
trivial: null
caused_by: null
created_at: 2026-12-08T22:11:25.527353715Z
---

## Goal

Inject diff-derived component review standards, lifecycle calibration, and threat-model/doc pointers into `atelier review`, and highlight non-blocking post-approval entries into newly touched components in `atelier merge` and `atelier show`—without introducing mechanical per-component review gates.

## Done when

- [ ] When `components = true` at `base_tip`, `atelier review <id>` resolves touched components from `git diff --no-renames --name-only <merge-base> <commit>` (reading descriptors from `base_tip` plus newly added descriptors at `commit`) so unrelated base commits never pollute the brief.
- [ ] When one or more components are touched, the review brief prints a concise **Component standards** section naming each touched component (sorted by name), its directory, `lifecycle` (calling out `experimental` or `deprecated` clearly), inline `review.guidance` (if set), and repo-relative paths to `review.docs` along with which revision holds the authoritative copy (`base_tip`—naming `git show <base_tip>:<path>` when the checkout may lag an advanced base—or branch `HEAD` for newly added components), directing the reviewer to apply them alongside risk sizing.
- [ ] If the reviewed branch modifies an existing `atelier-component.toml`, `.atelier/config.toml`, or any referenced `review.docs` file, the review brief includes a clear notice calling out those policy or rubric edits for the reviewer.
- [ ] No mechanical per-component gates are added: item reviewer count, `merge --trivial`, and `verdict conditional` remain uniform across all components.
- [ ] When `components = true` and `post_approval` detects post-approval branch changes entering a component not touched at `review.commit`, `atelier merge` and `atelier show` display a clear non-blocking notice naming the newly entered component(s) and their review docs.
- [ ] Deterministic integration tests cover touched-component brief rendering (including overlapping nested components, clean base merges, `experimental`/`deprecated` lifecycle wording, rubric modified on branch vs. advanced base, policy-change notices, and post-approval new-component notices); `cargo fmt -- --check`, `cargo clippy --all-targets -- -D warnings`, `cargo nextest run --workspace`, `target/debug/atelier check`, and `./evals/agent-factory/test.sh target/debug/atelier` pass.

## Scope

In: `crates/atelier-core/` (diff-to-component brief & post-approval boundary helper), `crates/atelier-cli/src/review.rs`, `crates/atelier-cli/src/output.rs`, `crates/atelier-cli/src/view_output.rs`, and integration tests.
Out: Mechanical per-component gates (no-go), merge-check execution (`atelier-wtdg`), `atelier affected`/`log` (`atelier-nxxq`), and Desk UI changes.
