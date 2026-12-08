---
schema: atelier.review
schema_version: 3
round: 1
commit: 433502fa642758f6e29dffba0bdcb419f949e42a
reviewers:
- thread:delegated-task:command%3Amcp%3A3fee921e-b104-4de9-b505-22f67c8d6bb9%3Adelegate-task%3A4cc496c2-62f9-4ca8-bdff-127d48843079
model: gpt-6.1-sol
verdict: changes
created_at: 2026-12-08T23:34:55.201184530Z
---

## Summary

Changes are required. A branch can hide a changed submodule from selection, and two independent identity bugs let one `ATELIER_SKIP` reason excuse two failures.

- Complexity: high. This adds a shared selection API, combines two revisions' component policy, and changes execution and reporting across every merge.
- Value: high. Diff-scoped checks are necessary for the mission's outcome and remove the temporary opt-in guard.
- Risk of merging: high. A missed path or ambiguous skip can silently remove a merge gate in every repository using this binary.

The value warrants the implementation. I found no smaller change that meets the agreed outcome; the findings concern correctness rather than added process or scope.

I reviewed commit `433502fa642758f6e29dffba0bdcb419f949e42a` against every Done when line, architecture sections 1-4, the settled decisions and the six lead rulings. I read the complete production change and its integration tests. I did not edit implementation code or merge the item.

Independent validation, using this checkout's own `target/` and `TMPDIR=/home/supadava/.local/state/atelier-tmp`:

- `cargo test -j 4 -p atelier-cli --test scoped_checks --test merge --test skip`: 89 passed.
- `cargo test -j 4 -p atelier-core --test selection --test components`: 18 passed.
- `cargo test -j 4 -p atelier-core --lib --test library`: 71 passed, including glob/path selection and the existing supported skip forms.
- `cargo fmt -- --check` and `cargo clippy -j 4 --all-targets -- -D warnings`: passed.
- `target/debug/atelier check`: passed, with the existing empty-Why notices for three unrelated missions and the expected notice about this draft review.
- `./evals/agent-factory/test.sh target/debug/atelier`: passed, including all harness tests and all 47 scenario fixtures.
- The PR's reviewed head had no failed or pending checks. I did not independently repeat the full workspace nextest suite; the focused tests above include all new selection/scoped-check integration tests and the unchanged legacy merge tests.

I also drove `target/debug/atelier` through full start/submit/review/approve/merge lifecycles in scratch repositories outside the checkout. Reproductions and captured stdout, status and commit messages are under `/home/supadava/.local/state/atelier-tmp/wtdg-review-u3f12ryf`; `probe.py` supplies the fixture. These covered command identities containing spaces, colons and quotes, copying the emitted shell-quoted skip hint, whitespace variants of unnamed commands, mixed pass/failure output, submodule changes, nested components, deletion, positive watches and exclusions, check-path narrowing, records-only merging, and base-tip policy changes.

Selection, execution and base-tip authority otherwise match the plan. The tests prove root config order, component name order, setup once and only for selected components, root/component cwd, missing cwd failure, renamed files selecting old and new components, policy-file triggers, duplicate-name refusal even with zero selected checks or components disabled, no checkout when zero apply, and refusal on a diff error. The diverged-branch status test proves virtual-merge parity and the conflict fallback. A scratch records-only merge still ran no configured checks.

For an existing descriptor that remains at its path, a branch cannot replace or remove its checks, weaken its watch/paths, change its setup/cwd, or disable components for its own merge: base-tip policy wins. Enabling components on a previously disabled base takes effect on later merges. Deleting only the descriptor skips its checks even if source files remain; moving it reads the new descriptor, so the same branch can weaken the moved component. Those last two consequences are explicitly allowed by architecture section 4, and `Catalog::merging` applies that exception only when the descriptor's old path is absent. I found no wider descriptor exception and do not reopen the ruling. The submodule defect below bypasses selection through a different tracked file.

`select`/`forecast` are a suitable common source for check selection after the selection/identity findings are fixed. `Selection.components` contains only components with selected checks, so `atelier-nxxq` must not use it as the complete list of touched components: components with no checks, or only narrowed-out checks, are absent. Component footprints need the catalog's `touched` result as well. This is a handoff note for the next item, not a request to implement its command here.

## Finding 1: Critical: Include changed submodule pointers regardless of Git ignore settings
Recommendation: fix now

`crates/atelier-core/src/git.rs:463` lets `git diff` inherit submodule ignore settings. With `diff.ignoreSubmodules=all`, a changed tracked gitlink is absent from `diff_paths` even though the two trees differ. More seriously, a branch can add `.gitmodules` with `ignore = all` for that path and hide its own submodule update without changing Atelier's config or descriptors. This violates the Goal's diff-scoped merge gates: a check that should run is silently skipped.

I reproduced both forms. In `branch-hides-submodule`, base config has a named root check `vendor`, `run = "exit 12"`, `paths = ["vendor/**"]`. The branch changes the commit at `vendor/lib` and adds `.gitmodules` with submodule path `vendor/lib` and `ignore = all`. Normal `git diff --no-renames --name-only main HEAD` lists only the records and `.gitmodules`; adding `--ignore-submodules=none` also lists `vendor/lib`. `target/debug/atelier merge` exits 0, prints ``0 merge checks ran (1 skipped: no matching files changed): `vendor`.``, and moves main to the updated submodule. Captured evidence is `submodule-probe.json`; `ignored-submodule-update` demonstrates the local-config form and the same incorrect `status` forecast.

Make the authoritative tree diff include changed gitlinks independently of local configuration and `.gitmodules`, for example with `--ignore-submodules=none`, and add deterministic selector/CLI coverage for both forms. Verify that status forecasts `vendor` and merge runs/refuses its failure. Do not solve this by requiring every component to watch `.gitmodules`: the changed dependency path itself must be present, and local Git config has no tracked trigger.

## Finding 2: Critical: A command-shaped identity still names another check inside itself
Recommendation: fix now

`crates/atelier-core/src/skip.rs:231` and `:236` normalize and scan arbitrary substrings of the reason. Requiring whitespace after the delimiter fixes `desk` versus `desk:tests`, but a space or quote inside a check's command is still accepted as the start of another identity. This violates the Done when guarantee that a reason naming one root/component check can never pass another.

In scratch repository `suffix-collision`, a root check named `false` runs `exit 3`, and component `desk` has an unnamed check running `printf x; false`. The sole reason `ATELIER_SKIP='desk:printf x; false: expected flaky'` names the component check but also matches the trailing `false:` as the root identity. Merge exits 0 and records both failures as skipped. `component-suffix-collision` proves this also crosses components: checks `desk:echo tail:nope; false` and `tail:nope; false` both fail and both pass the single reason `desk:echo tail:nope; false: flaky`.

There is another ambiguity in the same matching contract: `one_line` collapses whitespace while identity validation compares raw strings. In `spaces-collision`, component commands `printf x; false` and `printf  x; false` are accepted as distinct checks, but one `desk:printf x; false: expected flaky` reason passes both failures. Their one-line output even renders them with the same identity.

Make the identity/matching contract account for full command identities and its whitespace normalization, rather than accepting a check name embedded inside another check's command. Add merge-level regressions for the root/component and component/component cases and canonical whitespace collisions, while preserving supported emitted hints and the explicitly allowed legacy duplicate unnamed root checks.

## Finding 3: Critical: Reserve setup identities when checking for identity clashes
Recommendation: fix now

`crates/atelier-core/src/components/select.rs:247` checks root identities only against component merge checks, omitting `<component>:setup`. An unnamed root check with `run = "desk:setup"` therefore shares its identity with component desk's setup. In scratch repository `setup-collision`, the root command fails with exit 127 and desk's setup `exit 4` also fails; the one reason `ATELIER_SKIP='desk:setup: expected registry outage'` passes both and merge exits 0. It also prevents `desk:tests` from running. `status` accepts this catalog and lists the ambiguous root ID normally.

This is the setup form of the identity collision already refused by lead ruling 6, and violates the Done when line explicitly covering reserved setup identities. Validate setup IDs in the same effective catalog as root and component check IDs, and refuse this merge before running checks. Also cover an unnamed component command `run = "setup"`: `check_problems` reserves the word only in `name`, so an unnamed check can still take its own component's setup identity (`unnamed-setup-reserved` reproduces that accepted identity). Add selector and full-merge tests; do not weaken setup-failure stopping behavior to work around the clash.

## Finding 4: Important: Report successful scoped checks alongside a skipped failure
Recommendation: fix now

`crates/atelier-cli/src/output.rs:2353` suppresses the entire passed-check summary whenever any selected check failed, because `checks_ran` receives only a boolean. In the newly added component/scoped reporting path, this means stdout does not report which remaining checks actually ran and passed, despite the required separate reporting of passed, unaffected and failed-but-skipped checks.

Scratch repository `mixed-report` enables components and selects root checks `passed` (`true`) and `failed` (`false`), followed by `desk:tests` (`true`). With only `ATELIER_SKIP='failed: expected flaky'`, merge succeeds; its stdout mentions only `failed`, with no passed count or either successful identity. The merge commit correctly lists `passed` and `desk:tests` under passed checks, proving the information is available but lost from stdout. Pass the actual outcomes into the scoped summary, exclude failures and setup-blocked checks, and list the checks that passed. Add a mixed-outcome stdout assertion and retain the legacy output for repositories that have not enabled scoped/component behavior.
