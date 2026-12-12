---
schema: atelier.item
schema_version: 3
id: atelier-43ls
title: Ship the Bun build as atelier and atelier-desk, with its install and release paths
status: building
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

- [ ] `bun run build` in `ts/` writes `ts/dist/atelier` and `ts/dist/atelier-desk`, and every script, test and CI step that named `atelier-next` or `atelier-desk-next` uses the new names. `atelier --version` prints a version read from one place in `ts/`.
- [ ] One documented install command builds both executables from a checkout and copies them to a prefix the caller names, with no change to any global installation. A test installs into a temporary prefix outside the source tree and runs `status`, `check` and `setup` from there against a disposable repository.
- [ ] The Rust command forms that the installed skill, `AGENTS.md` and the session hooks name either work (`start --mission`, `start --backlog`, `-V`) or are refused with the replacement command, so an agent following the current skill with the Bun tool is not stuck. Each form is listed in `ts/README.md` as kept, mapped or refused.
- [ ] `.github/workflows/v-release.yml` builds and attaches the Bun executables for Linux and macOS instead of cargo-dist's, without tagging or publishing anything in this item. A dry run of its build steps passes in CI on the pull request.
- [ ] `desk/service/` installs and runs the Bun `atelier-desk`. `README.md`, `CONTRIBUTING.md` and `AGENTS.md` give the Bun commands for building, testing and installing. Their workflow sections keep the commands the installed 0.10.0 tool accepts, since this repository is still worked with it until hosts adopt (atelier-en75).

## Scope

`ts/`, `.github/workflows/`, `desk/service/`, `scripts/ci-jobs.sh` and the top-level docs. Not the Agent Factory skill (atelier-zmho), the clients' fallbacks (atelier-dmqp) or the Rust workspace (atelier-zsqd). No release tag, package publication or host installation.
