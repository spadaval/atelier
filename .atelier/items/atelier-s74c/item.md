---
schema: atelier.item
schema_version: 3
id: atelier-s74c
title: Inject diff-derived component review standards and lifecycle guidance into atelier review and post-approval output
status: changes_requested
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

- [x] When `components = true` at `base_tip`, `atelier review <id>` resolves touched components from `git diff --no-renames --name-only <merge-base> <commit>` (reading descriptors from `base_tip` plus newly added descriptors at `commit`) so unrelated base commits never pollute the brief.
- [x] When one or more components are touched, the review brief prints a concise **Component standards** section naming each touched component (sorted by name), its directory, `lifecycle` (calling out `experimental` or `deprecated` clearly), inline `review.guidance` (if set), and repo-relative paths to `review.docs` along with which revision holds the authoritative copy (`base_tip`—naming `git show <base_tip>:<path>` when the checkout may lag an advanced base—or branch `HEAD` for newly added components), directing the reviewer to apply them alongside risk sizing.
- [x] If the reviewed branch modifies an existing `atelier-component.toml`, `.atelier/config.toml`, or any referenced `review.docs` file, the review brief includes a clear notice calling out those policy or rubric edits for the reviewer.
- [x] No mechanical per-component gates are added: item reviewer count, `merge --trivial`, and `verdict conditional` remain uniform across all components.
- [x] When `components = true` and `post_approval` detects post-approval branch changes entering a component not touched at `review.commit`, `atelier merge` and `atelier show` display a clear non-blocking notice naming the newly entered component(s) and their review docs.
- [x] Deterministic integration tests cover touched-component brief rendering (including overlapping nested components, clean base merges, `experimental`/`deprecated` lifecycle wording, rubric modified on branch vs. advanced base, policy-change notices, and post-approval new-component notices); `cargo fmt -- --check`, `cargo clippy --all-targets -- -D warnings`, `cargo nextest run --workspace`, `target/debug/atelier check`, and `./evals/agent-factory/test.sh target/debug/atelier` pass.

## Scope

In: `crates/atelier-core/` (diff-to-component brief & post-approval boundary helper), `crates/atelier-cli/src/review.rs`, `crates/atelier-cli/src/output.rs`, `crates/atelier-cli/src/view_output.rs`, and integration tests.
Out: Mechanical per-component gates (no-go), merge-check execution (`atelier-wtdg`), `atelier affected`/`log` (`atelier-nxxq`), and Desk UI changes.

## Report

### Questions for the lead

- **Out-of-scope one-line edit in `crates/atelier-desk/src/read.rs`.** Section 5 has `PostApproval::Compared { changed, .. }` carry what the notice needs, so I added an `entered` field to `Compared`. The Desk's pattern match on it needed `..` to compile. Nothing the Desk shows changed. If you would rather keep the Desk untouched, the alternative is a separate `entered` call in `show` and `merge`, which duplicates the base/head recovery `post_approval` already does.
- **A component with no `lifecycle`** prints no lifecycle word (`- api, in desk/api/.`). Architecture lists the three values without saying what an unset one means, so I did not call it `production`.

### What changed

- **Core, `crates/atelier-core/src/components/touch.rs` (new).** This is the one place that answers "which components does this diff touch, with the revision holding each one's standards":
  - `Touch::read(root, base, head) -> Result<Option<Touch>>` returns `None` unless the base commit's `config.toml` sets `components = true`. It reads the base's catalog and the head's catalog with `at_commit` (cached). A head component counts as added when its descriptor is missing at the base. Catalogs that fail validation are left out and listed in `Touch::unreadable` with their problems; only Git failing is an error.
  - `Touch::touched(changed) -> Vec<Touched>` returns the base's components that `Catalog::touched` finds, plus the components the head adds. Each `Touched` carries `component`, `added` and `revision` (the commit holding its standards). The list is sorted by name, then directory. It has no brief wording; **`atelier-nxxq` should call `Touch::read` + `touched` for `show` and `log`.**
  - `Touch::edited(changed)` lists, among the changed paths, `.atelier/config.toml`, any descriptor the base holds, and any review document a base component names. A descriptor the head adds is new, so it is not listed.
  - `standards(root, base, head)` is what the brief calls. It judges the change by `git::changed_from_base` (`git diff --no-renames <base>...<head>`, which is the fork-point diff).
  - `entered(root, base, reviewed, head, changed)` is what the post-approval notice calls. It returns the components the post-approval `changed` touches minus those touched by the reviewed commit's fork-point diff, compared by name. For the reviewed commit it reads base descriptors plus those added at `review.commit`.
- **`post_approval.rs`.** `PostApproval::Compared` gains `entered: Result<Vec<Touched>, String>`. It is empty when components are off or nothing changed, and an `Err` with a message when descriptors cannot be read. `merge` and `show` already print `Compared` through `view_output::post_approval`, so **`merge.rs` is not edited at all**.
- **Brief (`review.rs`, `output.rs`).** `Brief.components` holds the standards. The section prints before the diff command. A Git failure prints one line saying the standards could not be read and that the review can go on.
- **Notice (`view_output.rs`).** `entered_components` prints after "Branch changes since approval".
- No action, reviewer count, `merge --trivial`, `verdict conditional` or skip rule changed. The diff does not touch `actions`, `skip.rs` or `merge.rs`.

### Sample brief section (from the first test; OIDs from that run)

```
Component standards: this change touches 4 components, and each sets how a change to it is reviewed. Weigh each one's lifecycle and guidance, and read its documents, as you size the change's risk: they may ask for more scrutiny, such as a threat model, or for less. They add no rule your verdict must pass.
- api, in desk/api/.
  Guidance: Public API: every input is hostile. Apply the threat model.
  Read its documents as the base holds them, since a branch cannot change its own standards and this checkout may hold the branch's copy or lag the base:
    git show b1d6bb106761ddabbdc5815b0de9dbfcf97d44d2:desk/api/THREAT_MODEL.md
- desk, in desk/: production.
  Guidance: Internal tool UI; prioritize broken flows over hardening.
  Read its documents as the base holds them, since a branch cannot change its own standards and this checkout may hold the branch's copy or lag the base:
    git show b1d6bb106761ddabbdc5815b0de9dbfcf97d44d2:desk/REVIEW.md
- lab, in lab/: experimental. Judge whether it works; leave findings on hardening, polish or scale out unless its guidance asks for them or the work would come out wrong without them.
  Guidance: A prototype: skip hardening findings.
- old, in old/: deprecated. It is being retired: a change should keep what still depends on it working, and one that extends it should say why.
```

A component the branch adds instead reads `This branch adds it, so its documents are the branch's, at the commit under review:` followed by `git show <commit>:<path>`. Policy edits add this line: `This branch edits review policy: .atelier/config.toml, desk/REVIEW.md, desk/atelier-component.toml. The standards above are the base's, not these edits. Review the edits as part of the change, since they change how later work is reviewed and checked.` Descriptors that fail validation add `The component descriptors at commit <short> do not validate, so the components this branch adds and their standards are left out here:`, then each problem, then `The review can go on without them; `atelier check` names the same problems, and `atelier merge` refuses them.`

### Sample post-approval notice (`show` and `merge`)

```
Branch changes since approval:
  desk/api/handler.rs
  desk/app.js
  lab/try.py
The changes since approval enter components the approved change did not touch, so no reviewer read them against these components' standards. This does not stop the merge; read the changes against them, or ask for another review:
  api, in desk/api/
    git show <base>:desk/api/THREAT_MODEL.md
  lab, in lab/
```

### The merge guard

`unrunnable_policy` is untouched. The `merge` test runs `atelier merge` with `ATELIER_SKIP="component checks run from atelier-wtdg"`. With the guard in place, the skip passes it. Once `atelier-wtdg` deletes the guard, the skip passes nothing and the merge runs the same way, because the fixture's components have no merge checks. So the test holds in both worlds without change. The test asserts the notice in `merge`'s stdout, exit 0, and the same notice from `show` after landing. After `atelier-wtdg` merges, the `ATELIER_SKIP` env line in `changes_after_approval_entering_a_new_component_are_named_and_do_not_stop_the_merge` can be dropped. That is a tidy-up, not a fix.

### Evidence

All commands ran in this worktree with `TMPDIR=/home/supadava/.local/state/atelier-tmp`, at commit 1f143fd2a.

- `cargo fmt -- --check`: clean.
- `cargo clippy --all-targets -- -D warnings` (`-j 4`): exit 0.
- `cargo nextest run --workspace -j 4`: 605 passed, 1 skipped. No existing test was edited.
- New tests in `crates/atelier-cli/tests/components.rs` (7):
  - The exact brief section: nested `desk` and `desk/api`, the `experimental` and `deprecated` wording, and no `other` component, from a base commit the branch merged in or from one it did not.
  - Rubric, descriptor and `config.toml` edits on the branch are listed, the base's guidance still shows, and a component the branch adds reads at the commit under review.
  - Standards the base changed after the fork show the new guidance and `git show <new base tip>:…`, while the checkout still holds the old file.
  - An invalid descriptor on the branch is named, the base's components are still listed, and `review` exits 0.
  - With `components` off, the brief says nothing of components, even with descriptors present and `config.toml` edited.
  - Changes after approval that enter `api` and `lab`: `show` before merge, `merge` (exit 0) and `show` after landing all print the notice.
  - Changes after approval only inside reviewed components print no notice.
- `target/debug/atelier check`: "Every record is valid: 314 items, 21 missions and config.toml." (exit 0).
- `./evals/agent-factory/test.sh target/debug/atelier`: "All eval fixtures and harness tests pass."

### Left out

- The Desk does not show `entered`. Desk UI is out of Scope.
- Docs (`docs/design.md`, `docs/product.md`) and the reviewer skill do not describe the section yet. Architecture puts them in `atelier-8zsg`.
- The post-approval comparison matches components by name. A component that is moved and keeps its name counts as the same one.
