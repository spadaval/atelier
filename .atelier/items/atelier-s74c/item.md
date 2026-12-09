---
schema: atelier.item
schema_version: 3
id: atelier-s74c
title: Inject diff-derived component review standards and lifecycle guidance into atelier review and post-approval output
status: in_review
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

None are open. The lead accepted the round-1 questions (the `..` in `crates/atelier-desk/src/read.rs`, and no lifecycle word when unset) and the round-2 reading that only files that existed at the fork count as policy edits.

### Contract (lead's Rulings A, B and C)

These rules are also the doc comment at the top of `crates/atelier-core/src/components/touch.rs`.

- **A. Whose standards: a component is its name.** If the base tip has a component with that name, the base's copy holds, read at the base tip in the base's directory. That applies wherever the branch keeps its copy: unchanged, edited, moved on the branch, or left at an old path because the base moved it. Only a name the base tip lacks is added by the branch, and its standards are read at the commit under review.
  - **Touched** is the union, by name, of the base's components and the head's components that the fork-point diff touches. Each name appears once. A rename in place shows the old name with the base's standards and the new name as added.
  - **Policy edits** are the fork-point diff's paths that existed at the fork and are `.atelier/config.toml`, a descriptor, or a document named by a descriptor at the base tip or at the head.
- **B. What an approval covered: a component is its name and its directory.** A change since approval enters a component unless a component with the same name in the same directory was covered. A move, a rename, or a reused name in a new directory after approval counts as entered.
- **C. Coverage is what the reviewed commit could have been reviewed against.** That means the base's descriptors at the reviewed commit's fork point from the base tip, plus the reviewed commit's own descriptors, over its diff since that fork point.
  - Nothing the base gained after that fork point adds coverage.
  - If `components` was not `true` at the fork point, the approval covered nothing.
  - This errs toward extra notices: if the base tip at review time was already past the fork point, the real brief may have shown a component this rule does not count. The notice never stops a merge.
  - "Touched now", and whose standards are shown, still follow A against the current base tip.

### What changed

- **Core, `crates/atelier-core/src/components/touch.rs` (new).** This module is the one computation behind the brief and the notice.
  - `Touch::read(root, base, head) -> Result<Option<Touch>>` returns `None` unless the base commit's `config.toml` sets `components = true`. It reads both catalogs with `at_commit`, which is cached. A catalog that fails validation is named in `Touch::unreadable`; only a Git failure is an error. If the base's catalog is unreadable, no component is listed, because whose standards hold cannot be told.
  - `Touch::touched(changed) -> Vec<Touched>` applies the name rule above. Each `Touched` holds:
    - `component`: the authoritative copy.
    - `added`.
    - `revision`: the commit its documents are read at.
    - `moved`: the head's directory, when it differs from the authoritative copy's.

    The list is sorted by name and has no brief wording. **`atelier-nxxq` should call `Touch::read` + `touched` for `show` and `log`.**
  - `Touch::edited(changed, created)` lists the policy edits.
  - `standards(root, base, head)` is what the brief calls. Its diff is `git::changed_from_base`, the fork-point diff (`--no-renames`).
  - `entered(root, base, reviewed, head, changed)` is what the post-approval notice calls. It applies Rulings B and C: coverage is read at `merge-base(<base>, <reviewed>)` and at `<reviewed>`.
- **`post_approval.rs`.** `PostApproval::Compared` gains `entered: Result<Vec<Touched>, String>`. `merge` and `show` already print `Compared` through `view_output::post_approval`, so **`merge.rs` is not edited**.
- **Brief (`review.rs`, `output.rs`).** The new section prints before the diff command. **Notice (`view_output.rs`).** It prints after "Branch changes since approval".
- Nothing refuses or gates. No action, reviewer count, `merge --trivial`, `verdict conditional` or skip rule changed. `actions`, `skip.rs` and `merge.rs` are untouched.

### Sample brief section (first test; OIDs from that run)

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

### Sample brief for a moved component (Finding 1's reproduction: the base moved `svc` to `backend/`, the branch weakened `svc/`)

```
- svc, in backend/: production.
  The base holds it in backend/ and this branch in svc/; the base's copy and its standards hold.
  Guidance: Check every query.
  Read its documents as the base holds them, since a branch cannot change its own standards and this checkout may hold the branch's copy or lag the base:
    git show <base tip>:backend/REVIEW.md

This branch edits review policy: svc/REVIEW.md, svc/atelier-component.toml. The standards shown above for components the base already has are the base's, and these edits do not change them. Review the edits as part of the change, since they change how later work is reviewed and checked.
```

Other cases print these lines:

- **Added component:** "This branch adds it, so its documents are the branch's, at the commit under review:" then `git show <commit>:<path>`.
- **Unreadable descriptors at the head:** "The component descriptors at commit <short>, under review, do not validate, so only the base's components that this change's paths touch are listed here:" then each problem, then "The review can go on without them; `atelier check` names the same problems, and `atelier merge` refuses them."

### Sample post-approval notice (`show` and `merge`; Finding 2's reproduction)

```
The changes since approval enter components the approved change did not touch, so no reviewer read them against these components' standards. This does not stop the merge; read the changes against them, or ask for another review:
  svc, in newsvc/, which the base holds in svc/
    git show <base tip>:svc/REVIEW.md
  svc-v2, in svc/
    git show <branch tip>:svc/REVIEW.md
```

### The merge guard

`unrunnable_policy` is untouched. The merge tests run `atelier merge` with `ATELIER_SKIP="component checks run from atelier-wtdg"`. Today the skip passes the guard. Once `atelier-wtdg` deletes the guard, the skip passes nothing, and the fixtures' components have no checks. So the tests hold in both worlds; the round-1 reviewer confirmed this. After `atelier-wtdg` merges, the `ATELIER_SKIP` line in `show_and_merge_say` and in `changes_after_approval_entering_a_new_component_are_named_and_do_not_stop_the_merge` can be dropped as a tidy-up.

### Evidence

All commands ran in this worktree with `TMPDIR=/home/supadava/.local/state/atelier-tmp`, at commit 48ebdddcf.

- `cargo fmt -- --check`: clean.
- `cargo clippy --all-targets -- -D warnings` (`-j 4`): exit 0.
- `cargo nextest run --workspace -j 4`: 613 passed, 1 skipped. No pre-existing test was edited.
- `crates/atelier-cli/tests/components.rs` has 15 tests. In every brief and notice test, each printed `git show <rev>:<path>` is checked with `git cat-file -e`.
  - Round 1:
    - The exact section: nested `desk`/`desk/api`, `experimental` and `deprecated` wording, and nothing from base commits, merged in or not.
    - Branch edits to a rubric, a descriptor and `config.toml` are called out, and an added component reads at the commit under review.
    - The base's standards changed after the fork are read at the base tip.
    - Invalid descriptors are named and `review` exits 0.
    - With components off, the brief says nothing of them.
    - A post-approval entry into a new component prints in `show` before and after merge, and in `merge` (exit 0).
    - Post-approval changes inside reviewed components print no notice.
  - Round 2:
    - Finding 1's reproduction: the base moves `svc`, the branch weakens it, and the virtual merge is clean. The brief shows one entry with the base's standards from `backend/`, the both-directories line, and the policy-edit notice.
    - A branch-side move: one entry with the base's standards and the both-directories line.
    - A rename in place: two entries and the notice.
    - Finding 2's reproduction, in `show` and `merge`.
    - A move after approval, in `show` and `merge`.
  - Round 3, each in `show` and `merge`, and each first checking that the base sync alone prints nothing:
    - The base adds a component around a directory the approved change touched.
    - The base adds a `watch` rule that matches an approved path.
    - The repository opts in after the fork, so the approval covered no component.

    With coverage read against the current base tip instead, which was the round-2 behaviour, all three fail and the other 12 pass.
  - The rename-in-place test pins the policy-edit notice's new sentence in full.
- `target/debug/atelier check`: "Every record is valid: 314 items, 21 missions and config.toml." (exit 0).
- `./evals/agent-factory/test.sh target/debug/atelier`: "All eval fixtures and harness tests pass."

### Left out

- The Desk does not show `entered`; Desk UI is out of Scope.
- Docs and the reviewer skill do not describe the section yet. Architecture gives that to `atelier-8zsg`.

### Responses

- 1-tx2h.1: fixed in f191035447b64072c784620cb30e1aa83ec212a6
- 1-tx2h.2: fixed in f191035447b64072c784620cb30e1aa83ec212a6
- 2-2jsl.3: fixed in 48ebdddcf7ebd5e2cfc0f4cfde7bda5d69e7d4ed
