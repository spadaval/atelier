---
schema: atelier.item
schema_version: 3
id: atelier-w9aa
title: Set the version to 0.11.0 and document the components rollout in CHANGELOG.md
status: approved
mission: atelier-8sic
labels: []
priority: medium
blocked_by:
- atelier-8zsg
implementers:
- thread:delegated-task:command%3Amcp%3Ad62e278a-9288-45f4-8b8e-89783765365f%3Adelegate-task%3A56e0fabc-0ee2-43f0-b293-67b24759f23e
ready: null
trivial: null
caused_by: null
created_at: 2026-12-09T00:50:45.186282901Z
---

## Goal

Close out mission `atelier-8sic` as a release: bump Atelier's workspace version from `0.10.0` to `0.11.0` (leaving `atelier-desk` at `0.0.0`) and add the `0.11.0` section to `CHANGELOG.md`. The section says what the mission shipped, what changes for a repository that does not opt in, and the binary-first order in which hosts, the Desk and pinned CI must be upgraded before any repository sets `components = true` or gives a root `[[merge_check]]` a `name`, `cwd` or `paths`. Do not push a release tag or install host binaries, the Desk, or the extension.

## Done when

- [x] `Cargo.toml` sets `[workspace.package].version = "0.11.0"` and `Cargo.lock` updates `atelier-core` and `atelier-cli` to `0.11.0` while `atelier-desk` stays `0.0.0`; `cargo build --locked -p atelier-cli` produces `target/debug/atelier --version` reporting `0.11.0`.
- [x] `CHANGELOG.md` has a `[0.11.0]` section that leads with what a reader gains, in the voice of the `0.10.0` entry, and covers: in-tree `atelier-component.toml` descriptors behind `components = true`; root `[[merge_check]]` `name`, `cwd` and `paths`; diff-scoped merge checks with component `setup`, the four reported outcomes and no merged checkout when nothing is selected; component standards in the `atelier review` brief and the non-blocking post-approval notice; `atelier affected`, the `Components:` line in `atelier show` and `atelier log --component`; and descriptor validation in `atelier check`, the pre-commit hook and `atelier merge`.
- [x] The section states every change that reaches a repository which has not opted in, each checked against the merged code and the items' Reports rather than copied from this list: `ATELIER_SKIP` names a check only when the check's colon is followed by a space or the end, and a reason is read left to right taking the longest identity at each boundary; `atelier check`, the pre-commit hook and `atelier merge` validate every `atelier-component.toml` present even with `components` unset, and refuse one at the repository root or under `.atelier/`; root merge checks are validated when the config is read (non-empty `run`, unique identities except byte-identical unnamed ones); merge diffs count submodule changes whatever Git's ignore settings say.
- [x] The section has an "Updating a host" list in the `0.10.0` entry's form giving the binary-first order: no record-schema change, so records and hooks stay; `components = true` and root `name`/`cwd`/`paths` make a 0.10.0 or older reader refuse the config outright, so every reader of a repository (each host's CLI, the Desk server, and pinned CI such as astromech's `ATELIER_REV`, tracked in `atelier-pv58`) is upgraded before that repository opts in; the symlinked `skills/agent-factory/` on this host goes live with `master`, so the CLI is installed in the same step; and `atelier` itself opts in through `atelier-oz72`, after the rollout.
- [x] `cargo fmt -- --check`, `cargo clippy --all-targets --locked -- -D warnings`, `cargo metadata --locked --format-version 1 > /dev/null`, and `target/debug/atelier check` pass; no release tag is pushed and no host binary, Desk, or extension is installed.

## Scope

In: `Cargo.toml`, `Cargo.lock`, and `CHANGELOG.md`.
Out: setting `components = true` in `.atelier/config.toml` (`atelier-oz72`), `.github/workflows/ci.yml`, release tags, installing anything, and other repositories.

## Report

### Questions for the lead

None blocks the merge. Each is a choice I made where the item left room.

1. **The section states more non-opted changes than the item listed.** Checking the list against the binary found three more, and one consequence the list understated:
   - An empty or whitespace-only root `run`, or two unnamed root `run`s that differ only in whitespace, do not just fail `check`: `parse_config` refuses them, so every 0.11.0 command (and the Desk, which reads records through the same `Repo`) exits 2 on that repository. 0.10.0 accepted both. I made this a step 1 in "Updating a host": check configs before installing. No repository under `~/projects` holds such a config (0.11.0 `check` run in each).
   - The submodule rule reaches records-only classification and ancestor-CI reuse, not only check selection (`git::changed` and `git::changed_from_base` gained `--ignore-submodules=none`; in 0.10.0 they lacked it).
   - Two wording fixes in otherwise unchanged legacy output: "past failed merge checks" (was "past a failed merge checks"), and no empty "The end of its output:" line for a check that printed nothing.
   - `atelier affected` exists and works without opting in.
2. **The Desk.** Nothing a user sees changed under `crates/atelier-desk/`, `desk/` or `t3-extension/` since `f57ccfaa0` (the 0.10.0 merge): three new `atelier-component.toml` files and a `..` in a match in `crates/atelier-desk/src/read.rs`. So the extension needs no reinstall. The Desk server must still be rebuilt before a repository it serves opts in, because it parses `config.toml` through `atelier-core` (`records/load.rs` calls `parse_config`; the Desk opens repositories with `Repo::open_committed`). I inferred the Desk's refusal from that code and did not run an old Desk.
3. **Date.** `2026-12-09`, the UTC date the records carry (local time was still 2026-12-08).

### What changed

- `Cargo.toml`: `[workspace.package].version = "0.11.0"`.
- `Cargo.lock`: `cargo update -p atelier-core -p atelier-cli --offline` changed exactly the two version lines; `atelier-desk` stays `0.0.0`.
- `CHANGELOG.md`: the `[0.11.0]` section, with a lead paragraph, a compatibility paragraph, "What changes in a repository that has not opted in", "Updating a host" (five numbered steps, binary first), "For agents using `atelier`", "Known limits", "The skill" and "Changed".

### How each statement was confirmed

Scratch repositories under `TMPDIR=/home/supadava/.local/state/atelier-tmp`, driven through start, submit, review, verdict and a local merge (no forge), with the installed 0.10.0 `atelier` and `target/debug/atelier` 0.11.0 side by side.

- **0.10.0 refuses the new keys** (installed binary): `components = true` gives "line 4: unknown field \`components\`, expected one of \`schema_version\`, \`slug\`, \`base_branch\`, \`branch_prefix\`, \`merge_check\`, \`forge\`", and `status` and `list` exit 2, while `check` reports it as a problem. A root `name`, `cwd` or `paths` gives "unknown field \`name\`, expected \`run\`" (likewise `cwd` and `paths`).
- **`ATELIER_SKIP`**: root checks `true` and `false`. 0.10.0 merged with `ATELIER_SKIP='false:flaky'`. 0.11.0 refused it ("its reason does not name this check") and merged with `false: flaky`. For the left-to-right rule I read `named` in `crates/atelier-core/src/skip.rs` against 0.10.0's `names`, and the unit tests the lead's cases pin.
- **Config refusals**: with 0.11.0, `run = ""` and `run = "   "` give "merge_check 1: `run` is empty", and `cargo test` with `cargo  test` gives "merge_check 2: `cargo test` names another check too, so ATELIER_SKIP could not tell them apart; give each a distinct `name`". `status` and `list` exit 2 for both. 0.10.0 `check` passed both. Byte-identical `run`s pass.
- **Descriptor validation with `components` unset**: `check` refused a root-level descriptor, one under `.atelier/x/`, and one with an unknown key. With a valid one it printed "The 1 component descriptor is valid." After `atelier setup` (hook: `exec atelier check --hook pre-commit`), the pre-commit hook refused a staged descriptor with `watch = ["./ui/"]`. `merge` refused a branch adding a second descriptor named `ui` ("the branch leaves component descriptors or merge checks that are not valid") and merged once it was removed.
- **Submodules**: the code (`git.rs` `changed`, `changed_from_base`, `diff_paths`; their callers in `merge.rs` lines 795, 864 and 1252 and `post_approval.rs`), the old code at `f57ccfaa0`, and `atelier-wtdg`'s tests for `.gitmodules` `ignore = all` and local `diff.ignoreSubmodules=all`. I did not build a scratch submodule.
- **Legacy wording**: the same flows on both binaries. `status`'s list, the refusal, the merge commit and "Ran 2 merge checks from main's config.toml on the merged tree; each passed." match, apart from the two fixes above.
- **Root `name`/`paths` without opting in**, with a dormant descriptor whose check is `false`: `status`, `affected` ("Components: not enabled, since main's .atelier/config.toml does not set components = true"; `Runs: src`, `Skips: docs`), `merge` and the merge commit ran `src`, skipped `docs`, and never ran the dormant check. `show` printed no `Components:` line.
- **Opted in**: a branch deleting component `api` after approval. `status` said "It does not run component `api`'s 1 merge check: the merged tree no longer holds component `api` at api/atelier-component.toml". `merge` printed the post-approval notice and went ahead, and the commit listed `api` under "These components left the merged tree". `log --component api` was refused, since the name is no longer in the base tip's catalog.
- **The three descriptor cases, setup, the four outcomes, no checkout when nothing is selected, the review brief, `show` and `log --component`**: `docs/product.md` "Components", "Which checks a merge runs" and "Seeing what a change touches", which four review rounds checked against the binary, and the Reports of `atelier-wtdg`, `atelier-s74c`, `atelier-nxxq` and `atelier-8zsg` (whose tests pin the lines). I wrote no rule that is not in `docs/product.md`.
- **What needs `components = true`**: `atelier-8zsg`'s round-3 list, and my scratch runs above.

### Other places that state the version

`grep -rn '0\.10\.0'` outside `.atelier/`, `CHANGELOG.md` and `target/`: `Cargo.toml` (changed), `Cargo.lock` (changed), `docs/product.md` lines 862, 870, 928 and 955, and `docs/design.md` lines 439 to 440, 2325 and 2331. Each of those docs lines names 0.10.0 as the older reader, so each stays true. No test pins the version. `t3-extension/package.json` and `desk/package.json` have no `version`. `crates/atelier-desk/src/t3.rs:275` sends `CARGO_PKG_VERSION`, which is `atelier-desk`'s own `0.0.0`.

### A document that says less than the binary

`docs/product.md` does not say that an empty root `run`, or two unnamed root `run`s differing only in whitespace, now make every command refuse the config. Line 936 says identities that read the same "are refused before any check runs", which is true but understated. It also does not say that diffs count hidden submodule pointers (`docs/design.md` line 1523 does). Both are outside this item's Scope; the changelog states both.

### Evidence

All in this worktree with `TMPDIR=/home/supadava/.local/state/atelier-tmp`, at `113d519d1`.

- `cargo build --locked -p atelier-cli -j 4`, then `target/debug/atelier --version`: `atelier 0.11.0`.
- `cargo fmt -- --check`: clean.
- `cargo clippy --all-targets --locked -j 4 -- -D warnings`: clean.
- `cargo metadata --locked --format-version 1 > /dev/null`: exit 0.
- `cargo nextest run --workspace -j 4`: 666 tests run, 666 passed, 1 skipped.
- `target/debug/atelier check`: "Every record is valid: 317 items, 21 missions and config.toml." and "The 6 component descriptors are valid." It also prints the "Why is empty" lines for old missions that `master` prints.
- `git diff --check`: clean.
- `./evals/agent-factory/test.sh target/debug/atelier`: "All eval fixtures and harness tests pass."
- No tag: `git tag -l 'v0.11*'` and `git ls-remote --tags origin 'v0.11*'` print nothing. I installed nothing; `atelier --version` on PATH still says 0.10.0.

### Left out

- `atelier-cpfn` (a merge stops on a non-UTF-8 file name), the lossy `?` glob limit and `log --component`'s 1.7 s cost: they are in `docs/product.md`'s Limits and no upgrader needs them. The changelog's Known limits keeps the two a reader would otherwise trip on.
- The per-field descriptor validation list: the changelog names the format, and `docs/product.md` "Validation and the cache" lists the rules.

### Responses

- 1-9qot.1: fixed in d9aa0c42206ca74044947128687a07310e06037a
- 1-9qot.2: fixed in d9aa0c42206ca74044947128687a07310e06037a
- 1-9qot.3: fixed in d9aa0c42206ca74044947128687a07310e06037a
