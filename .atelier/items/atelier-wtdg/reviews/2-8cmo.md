---
schema: atelier.review
schema_version: 3
round: 2
commit: 8cb2eeee47334ca076ed49f3e00c973f71994ab3
reviewers:
- thread:delegated-task:command%3Amcp%3A17da1d07-a39c-440b-bcd7-b9fbcb1e8bc9%3Adelegate-task%3Aa5ac6f56-dfde-40a9-be6f-c0fd97917792
model: gpt-6.1-sol
verdict: changes
created_at: 2026-12-09T00:05:27.732728953Z
---

## Summary

Changes are required. The original submodule, contained-identity and setup-identity reproductions are fixed. Successful scoped root checks can still disappear from stdout, and two new naming counterexamples expose concrete defects in the ruled contract: a partial overlap waives a second failure, and an accepted legacy catalog makes one check impossible to name.

I reviewed `8cb2eeee47334ca076ed49f3e00c973f71994ab3`, concentrating on the commits since round 1's `433502fa642758f6e29dffba0bdcb419f949e42a`, its four findings, the four further directions and architecture section 4. I did not edit implementation code or merge the item. I did not reopen the six accepted readings, the moved/deleted-descriptor exception, the declined non-UTF-8 matching point, or the later review-brief item.

The eight requested checks:

1. **Submodule diffs hold.** `diff_paths`, `changed` and `changed_from_base` explicitly pass `--ignore-submodules=none`. The new CLI regressions prove `.gitmodules` and local-config concealment cannot omit `vendor` from status/merge or turn a gitlink edit into a records-only merge. An additional fake-forge probe proved a successful ancestor CI run does not count after a hidden gitlink edit: merge exits 3 and requests CI on the new head.
2. **The original contained-name cases are fixed, but naming is still unsafe.** All effective root, component and actual setup identities, selected or not, enter one canonical set; matching is resolved once before checks run. The root/component and component/component suffix regressions and canonical-whitespace validation pass. Findings 5 and 6 below are new, concrete failures of the ruled algorithm itself, rather than objections to its wording in the abstract.
3. **Setup identity validation holds.** Setup participates in cross-catalog collisions; unnamed component `setup` checks are refused; root/component collisions use canonical identities. The CLI collision regression refuses before any check logs a run, and setup failures still stop that component's checks.
4. **Passed-check reporting is only partly fixed.** The mixed component regression passes, and unchanged legacy merge tests pass. Finding 4 remains open for a repository with scoped root checks and components disabled when all configured root checks are selected.
5. **One outcomes list and separate setup-blocked reporting hold.** `checked_merge` returns `CheckOutcome` values consumed by stdout and commit rendering. The mixed-outcome regression verifies passed, unaffected, waived-failure and setup-blocked identities separately; a setup-blocked check is neither counted as run nor listed as failed in the commit.
6. **Descriptors under `.atelier/` are refused.** The new unit and CLI regressions cover checkout and merged-tree validation. I also staged a nested descriptor under `.atelier/items/`, removed its worktree copy, and verified `check --hook pre-commit` still rejects the index's descriptor.
7. **Directory confinement holds.** The new test proves an external component-cwd symlink fails by name and an internal symlink runs from its target. Additional probes verified root cwd confinement and a component setup directory redirected outside the checkout by an earlier root check; setup fails as `web:setup` without executing outside the checkout.
8. **Glob validation holds.** The new unit regression and 18 additional CLI cases reject leading `./`, leading `/`, trailing `/` and their exclusions in root paths, component paths and component watch, with a suggested correction.

Independent validation used this checkout's own `target/`, at most one cargo command at a time with `-j 4`, and `TMPDIR=/home/supadava/.local/state/atelier-tmp`:

- `cargo test -j 4 -p atelier-cli --test scoped_checks --test merge --test skip`: 97 passed.
- `cargo test -j 4 -p atelier-core --lib --test library --test selection --test components`: 92 passed.
- `cargo fmt -- --check` and `cargo clippy -j 4 --all-targets -- -D warnings`: passed.
- `target/debug/atelier check`: passed, with the expected draft-review notice and existing empty-Why notices for three unrelated missions.
- `./evals/agent-factory/test.sh target/debug/atelier`: passed; all eval fixtures and harness tests pass.
- PR #344 had no failed or pending checks at the reviewed head. I did not independently repeat the full workspace nextest suite.

The focused suite also reran the existing proofs for deletions/renames, moved/deleted components, base-tip authority, merged-tree catalog validation, zero-selected-checkout avoidance, diverged-branch status parity and unchanged records-only/legacy merges. I found no new defect in those paths.

Full binary-driven scratch lifecycles and captured results are under `/home/supadava/.local/state/atelier-tmp/wtdg-round2-sx1v6plw`; `reproduce.py` there reproduces all three remaining problems in fresh scratch repositories using this checkout's binary. Twenty emitted hints were executed through a shell for root and component commands containing spaces, single/double quotes, backticks, substitutions, colons, Unicode and newlines; each passed its sole failed check. Deliberately naming two quoted command identities also passed both. The exceptional accepted catalogs below remain broken. The scratch evidence is outside the checkout and is not part of the change.

## Finding 1: Critical: Include changed submodule pointers regardless of Git ignore settings
Recommendation: fix now
Was: 1-u5vq.1
Response: fixed in 9d60b181cd96ed54abc84530668c7cb8ce253086
Now: fixed

All three authoritative diff helpers override submodule ignore settings. The CLI submodule regressions and the independent hidden-gitlink CI-reuse probe confirm the selection and both classifiers see the changed gitlink.

## Finding 2: Critical: A command-shaped identity still names another check inside itself
Recommendation: fix now
Was: 1-u5vq.2
Response: fixed in 9d60b181cd96ed54abc84530668c7cb8ce253086
Now: fixed

The original fully contained root/component and component/component identities are no longer cross-matched, and canonical whitespace collisions are refused. Passing and unselected identities are included in the naming set. The ruled contract is implemented for these cases; new Findings 5 and 6 show its remaining concrete defects.

## Finding 3: Critical: Reserve setup identities when checking for identity clashes
Recommendation: fix now
Was: 1-u5vq.3
Response: fixed in 9d60b181cd96ed54abc84530668c7cb8ce253086
Now: fixed

Setup identities participate in the effective catalog, and the unnamed reserved command is refused during descriptor validation. The new collision tests refuse before execution, while the setup-failure and mixed-outcome regressions preserve stopping and truthful reporting.

## Finding 4: Important: Report successful scoped checks alongside a skipped failure
Recommendation: fix now
Was: 1-u5vq.4
Response: fixed in 9d60b181cd96ed54abc84530668c7cb8ce253086
Now: kept

The component case is fixed, but `crates/atelier-cli/src/output.rs:2383` still chooses the legacy renderer whenever components are disabled and this particular selection skips nothing. That is not equivalent to a legacy policy: scoped root checks can all be selected. The next line returns an empty summary after any waived failure, discarding the passed outcomes again.

In `root-scoped-mixed`, components are unset and root checks `passed` (`true`) and `failed` (`false`) both have `paths = ["desk/**"]`. The branch changes `desk/file`. With `ATELIER_SKIP='failed: expected flaky'`, merge succeeds, but stdout names only the failed check; it contains neither the passed count nor `passed`. The commit correctly lists `passed`, so the result is available but still hidden from stdout. Evidence: `root-scoped-mixed.json`.

This remains the original Important reporting finding. Choose legacy output from the policy's lack of scoped/component extensions, rather than from the number skipped on this merge. Add a regression for mixed outcomes with scoped roots all selected, and retain the unchanged tests for old unscoped root policies.

## Finding 5: Critical: Partially overlapping identities still waive two failures from one check's reason
Recommendation: fix now

`crates/atelier-core/src/skip.rs:259` scans every candidate independently, while the containment test at line 270 suppresses only a span wholly inside a longer identity. Two identities can overlap without containment: the second starts inside the first and extends into its free-text explanation. Both are then accepted. This violates the Done when guarantee that naming one check can never pass another.

In `partial-overlap`, the two unnamed root commands are `false tail` (exit 1) and `tail: flaky` (exit 127). The one reason `ATELIER_SKIP='false tail: flaky: expected'` names the first command with explanation `flaky: expected`, but merge also waives `tail: flaky` and exits 0. The stdout and merge commit record both failures as skipped. Neither identity span contains the other, so the new guard excludes neither. Evidence: `partial-overlap.json`.

This follows the settled matching rules; the reason for raising the contract here is this demonstrated second gate bypass. Prevent an identity starting inside an already named identity from independently consuming its explanation, or refuse the ambiguous reason. Add a full-merge regression proving the second failure still blocks until separately named, while preserving deliberate separate naming of two checks.

## Finding 6: Critical: An accepted legacy catalog can make a check impossible to name
Recommendation: fix now

`crates/atelier-core/src/skip.rs:265` lets any textual occurrence of a longer identity suppress a shorter one, even if the longer occurrence has no naming delimiter. If the catalog holds `id` and `id:`, every possible spelling that names `id` necessarily contains `id:` and is suppressed. Validation accepts the distinct identities, so the shorter check has no usable skip reason. This breaks the Done when requirement to preserve existing unscoped root `<run>: <reason>` skips.

In `unusable-legacy-hint`, components and root extensions are absent, and two valid unnamed shell commands are `false # gate` and `false # gate:`. Both return 1. The first refusal prints `ATELIER_SKIP='false # gate: <why it may fail>'`; executing that exact hint through a shell still refuses the first check and says its reason does not name it. Deliberately writing both identities separately also fails. Every occurrence capable of naming `false # gate` is shadowed by `false # gate:`. Evidence: `unusable-legacy-hint.json`; the simpler `false`/`false:` catalog has the same failure in `unusable-hint.json`.

This is a concrete loss caused by the accepted choice to suppress on longer text without requiring that longer identity to be named. Ensure every accepted catalog has an unambiguous usable naming form and print that form, or reject an unsatisfiable catalog before running checks with an actionable identity error. Add an end-to-end regression that executes the emitted hint and one that deliberately names both checks.
