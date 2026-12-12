---
schema: atelier.item
schema_version: 3
id: atelier-43ls
title: Ship the Bun build as atelier and atelier-desk, with its install and release paths
status: approved
mission: atelier-lbf7
labels: []
priority: high
blocked_by: []
implementers:
- thread:delegated-task:command%3Amcp%3A33f611fb-c6c4-400e-afb7-4cd69884814a%3Adelegate-task%3A00a12b4e-8db4-462c-9304-d1c8cacf5c6b
ready: null
trivial: null
caused_by: null
created_at: 2026-12-12T14:34:36.611481550Z
---

## Goal

A person who builds, tests or installs Atelier from this repository gets the Bun executables under the names the hooks, Desk service and clients already call: `atelier` and `atelier-desk`. First slice of atelier-k2if; the Rust workspace still builds beside it and stays installed on hosts.

## Done when

- [x] `bun run build` in `ts/` writes `ts/dist/atelier` and `ts/dist/atelier-desk`, and every script, test and CI step that named `atelier-next` or `atelier-desk-next` uses the new names. `atelier --version` prints a version read from one place in `ts/`.
- [x] One documented install command builds both executables from a checkout and copies them to a prefix the caller names, with no change to any global installation. A test installs into a temporary prefix outside the source tree and runs `status`, `check` and `setup` from there against a disposable repository.
- [x] The Rust command forms that the installed skill, `AGENTS.md` and the session hooks name either work (`start --mission`, `start --backlog`, `-V`) or are refused with the replacement command, so an agent following the current skill with the Bun tool is not stuck. Each form is listed in `ts/README.md` as kept, mapped or refused.
- [x] `.github/workflows/v-release.yml` builds and attaches the Bun executables for Linux and macOS instead of cargo-dist's, without tagging or publishing anything in this item. A dry run of its build steps passes in CI on the pull request.
- [x] `desk/service/` installs and runs the Bun `atelier-desk`. `README.md`, `CONTRIBUTING.md` and `AGENTS.md` give the Bun commands for building, testing and installing. Their workflow sections keep the commands the installed 0.10.0 tool accepts, since this repository is still worked with it until hosts adopt (atelier-en75).

## Scope

`ts/`, `.github/workflows/`, `desk/service/`, `scripts/ci-jobs.sh` and the top-level docs. Not the Agent Factory skill (atelier-zmho), the clients' fallbacks (atelier-dmqp) or the Rust workspace (atelier-zsqd). No release tag, package publication or host installation.

## Report

The Bun build is now `atelier` and `atelier-desk`, installable into a directory the caller names, and released by `v*` tags for Linux and macOS. Nothing global changed: the hosts' Rust 0.10.0 `atelier` is untouched, and no tag, release or package was made.

### Evidence by checklist line

1. Names and version. `ts/scripts/build.ts` builds both executables; `bun run build` (and each package's `build`) runs it and writes `ts/dist/atelier` and `ts/dist/atelier-desk`. Every script, test and CI step under `ts/`, `.github/workflows/ci.yml`, `desk/live/action-is-a-record.ts` and `pi-extension/test.mjs` uses the new names; `git grep atelier-next` outside `.atelier/` now finds only `skills/atelier/SKILL.md` (kept on purpose, below), one historical eval result, one decision row in `docs/design.md`, the merge's private-checkout prefix `atelier-next-merge-` (a directory name, kept so earlier leftovers are still found, and its tests) and `ts/README.md`'s sentence on when `next`'s command name changed. The workspace packages lost their `bin` entries, so `bun run` never puts a Bun `atelier` on PATH. The version is `ts/package.json`'s `version` (0.13.0), read by `packages/core/src/version.ts`; `atelier --version` and `-V` print `atelier 0.13.0`, `atelier-desk --version` prints `atelier-desk 0.13.0`.
2. Install. `bun scripts/install.ts --prefix <dir>` from `ts/` installs the locked dependencies, builds, and renames each executable into `<dir>/bin`; with no `--prefix` it exits 2 and installs nothing. `packages/cli/test/install.test.ts` installs into a `mkdtemp` prefix checked to be outside the source tree, then with `PATH` holding only that prefix, Git's directory and `/usr/bin:/bin` runs the installed `atelier`'s `--version`, `setup`, `setup claude`, `status` and `check` in a disposable repository with a forge remote, and Git through the hooks `setup` wrote: a commit passes, a commit adding a broken descriptor and a commit refused by a kept `pre-commit.local` both fail, a branch push passes, and a push of the base is refused. Documented in `ts/README.md` (Build, install and release), `README.md` (Install), `CONTRIBUTING.md` and `AGENTS.md`.
3. Old forms. `packages/cli/test/forms.test.ts` runs each; `ts/README.md` (The Rust tool's command forms) lists them. See the table below.
4. Release. `.github/workflows/v-release.yml` builds both executables with `ts/scripts/build.ts` for linux-x64, linux-arm64 and darwin-arm64 on native runners, where it runs both `--version`s, and darwin-x64 cross-compiled on the arm64 Mac, checked as a Mach-O x86_64 executable; it packs `atelier-<version>-<os>-<arch>.tar.gz` with a SHA-256 checksum and uploads them as artifacts. Its `publish` job runs only on a pushed `v*` tag, after checking the tag is `v` + `ts/package.json`'s version. On this pull request it builds and publishes nothing. `dist-workspace.toml` (cargo-dist) is deleted. CI's run of it on this pull request is the dry run.
5. Desk service and docs. `desk/service/install.sh` builds `atelier-desk` with `bun scripts/build.ts atelier-desk` and installs `ts/dist/atelier-desk` where the unit's `ExecStart` already points; `docs/architecture/desk.md` says so and how to go back. `README.md`, `CONTRIBUTING.md` and `AGENTS.md` give the Bun build, test and install commands; their workflow sections still use the 0.10.0 commands.

### The Rust tool's command forms

| Form | What the Bun tool does |
| --- | --- |
| `-V`, `--version`, `help` | Kept |
| `status`, `show`, `check`, `setup [claude\|codex]`, `start <id>`, `start --new`, `submit` of an item, `publish …`, `prune [--apply]`, `merge` | Kept |
| `submit` on a mission's branch, or `submit <mission>` | Refused, naming the replacement: push the branch, then two threads that did not plan it each run `atelier review <mission>` |
| `submit` on a backlog branch | Refused, naming `atelier publish` |
| `start --mission "<title>"` | Mapped to `plan "<title>"` |
| `start --backlog <slug>` | Kept: makes `backlog/<slug>` at the base's tip, refuses a taken slug; pushes nothing, where Rust pushed it as a claim |
| `new`, `set`, `drop`, `close`, `lead`, `review`, `verdict`, `respond` | Kept, but each commits its change itself and prints the commit, where Rust left the commit to the caller; a following `git commit` finds nothing to commit |
| `new --mission` | Refused (as in Rust), naming `plan "<title>"` |
| `respond … --mission M` | Mapped to `--on M` |
| `list --startable`, `--blocked`, `--needs-human`, `--mine`, `--proposed`, `--mission`, `--label`, `--done`, `--deferred`, `--disputed` | Kept |
| `log --all` | Mapped: every change is always printed; `--all` prints oldest first |
| `log --summary`, `--since`, `--until` | Refused, naming `log [<id>]`, `list --done` and `patterns` |
| `merge --trivial` | Refused, naming `submit` or `ATELIER_SKIP="<why>" atelier merge` |
| `check --hook <name>` (run by the Git hooks) | Kept, with part of the Rust rules (below) |

### Limitations and untested paths

- `check --hook` is a partial port, in `packages/cli/src/hooks.ts`: pre-commit checks the index's component descriptors but not the staged records or their status changes; pre-push refuses every push that moves the base, stricter than Rust for a base with no forge; post-checkout prints nothing. Each runs the clone's `<name>.local`. atelier-b5ms ports or drops the rest.
- `desk/service/install.sh` was not run: it restarts the host's service, which this item may not touch. The Bun Desk it builds is the one CI's `extension` job tests.
- The release's publish job has never run; only its build half runs on pull requests. The darwin-x64 executable is checked by format, not run.
- The version 0.13.0 is my choice, next after the workspace's 0.12.0; the lead may change it before a tag.
- `skills/atelier/SKILL.md` still names `atelier-next`. Renaming it to `atelier` would send agents on 0.10.0 hosts to commands that tool lacks (`guide`); atelier-zmho owns it.

### Outside the listed scope

Changed because the rename or CI routing required it: `docs/` (the executable's name in `product.md`, `product/agent-factory.md` and `architecture/desk.md`, and one decision row in `design.md`), `desk/live/action-is-a-record.ts`, `desk/src/served.ts` and `pi-extension/test.mjs` (names only, no fallback logic), `t3-extension/atelier-component.toml` and `crates/atelier-cli/tests/dogfood_components.rs` (the extension job now also runs for `ts/scripts/build.ts`, which builds the Desk it tests, and the dogfood test lists the two new `ci-jobs.test.sh` cases).

### Responses

- 1-s6ib.1: fixed in 54727e70be2f62d2e45e46d1fcaa602063fc5ee9
- 1-s6ib.2: fixed in 54727e70be2f62d2e45e46d1fcaa602063fc5ee9
