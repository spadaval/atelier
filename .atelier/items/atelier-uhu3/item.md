---
schema: atelier.item
schema_version: 3
id: atelier-uhu3
title: "Rename atelier-desk to atelier-server: executable, unit, configuration and data directories, build, install and release"
status: building
mission: atelier-5t88
labels: []
priority: high
blocked_by:
- atelier-926l
- atelier-7am6
implementers:
- thread:delegated-task:command%3Amcp%3A6f990792-cfa9-4e5e-a611-c7c7e916397d%3Adelegate-task%3Ac5bce048-3575-4180-9b4b-f1494a9c3ec1
ready: null
trivial: null
caused_by: null
created_at: 2026-12-26T07:07:28.084Z
---

## Goal

Give the server the name of what it now is. The web app is being retired
and the server stays as the T3 frontend's backend, so `atelier-desk` becomes
`atelier-server` everywhere a user meets it: the executable, the unit, the
configuration and installed directories, the build and install scripts, and
the release archive. The port, the configuration keys and every route stay
as they are, and a host can return to `atelier-desk.service`.

## Ready for review

- [ ] `bun run build` writes `ts/dist/atelier` and `ts/dist/atelier-server`.
  `atelier-server --version` prints `atelier-server <version>`, and its
  start line begins `atelier-server: built from`. `bun scripts/install.ts
  --prefix <dir>` installs both names, and its test passes.
- [ ] `.github/workflows/v-release.yml` builds, runs and packs
  `atelier-server`, and its pull-request run passes for the four targets.
- [ ] `ts/service/atelier-server.service` runs
  `~/.local/share/atelier-server/atelier-server --config
  ~/.config/atelier-server/config.toml`, declares
  `Conflicts=atelier-desk.service` and sets `UMask=0077`.
- [ ] The installer installs into the new directories, never removes or
  edits the old unit, directories or configuration, disables the old unit
  if it is enabled, and prints the rollback commands.
- [ ] A new configuration listens on `127.0.0.1:3780` only, `--listen` adds
  addresses, and the installer no longer calls `tailscale`. An existing
  configuration is never edited.
- [ ] `--no-build` installs what `dist/` already holds and skips the
  clean-checkout check.
- [ ] The installer runs under Bash 3.2, the stock shell on macOS: an empty
  `--repo` or `--root` list is expanded in a way that `set -u` accepts
  there (deferred finding atelier-7am6/1-4paf.1). The existing installer
  test, `ts/packages/cli/test/service-install.test.ts`, is the one this
  item completes; it stubs `bun` and `pnpm` today and uses `--no-build`
  once that exists.
- [ ] The installer's test, run by CI's `ts` job, follows "Rules for tests
  and checks": a temporary `HOME`, `--no-build`, and stubs for `systemctl`
  and `curl`. It opens no connection and needs no `tailscale`, `pnpm` or
  build. It covers a fresh `HOME`, a `HOME` that already holds an
  `atelier-desk` installation with its unit enabled, a run where the web
  app's built files are absent (server only) and one where they are present
  (the app is installed too), and each line above.
- [ ] `state` defaults to `~/.cache/atelier-server`. No configuration key is
  added, removed or renamed, and a configuration file written for
  `atelier-desk` loads unchanged. A test holds it.
- [ ] The server package's contract tests pass with their assertions about
  routes, statuses and bodies unchanged.
- [ ] The two scripts that run the built server by name do so under its new
  name: `ts/scripts/rehearse.ts`, which CI's `ts` job runs, passes, and
  `desk/live/action-is-a-record.ts`, which CI does not run, defaults to
  `ts/dist/atelier-server`. The web app's own suites (`pnpm test`, and
  `pnpm e2e`, which answers every API call from fixtures and starts no
  server) pass in CI's `desk` job; they show the app still builds, not that
  the executable runs.
- [ ] `docs/architecture/server.md` exists and says what the server is, its
  configuration keys, how to run it as a service, how a host moves from
  `atelier-desk` (which keys of a copied configuration to change), and the
  swap and rollback commands. `docs/upgrade.md`, `README.md`, `AGENTS.md`,
  `ts/README.md` and `docs/architecture/desk.md` agree with it.
- [ ] `CHANGELOG.md`'s `0.13.0 - Unreleased` entry says the server and its
  directories were renamed and how to move a host.
- [ ] The Report lists every mention of `atelier-desk` left in a tracked
  file outside `.atelier/`, each with why it stays.
- [ ] `bun run typecheck` and the changed tests pass locally; CI passes on
  the pull request.

## Scope

The names in `.atelier/missions/atelier-5t88/architecture.md`, "Names after the rename", and "Swapping the
service and going back". No route, response or configuration key changes.
Nothing is deleted from `desk/`. Do not install on a host, run the installer
against the real home directory, or start, stop or restart a service: the
lead does that after the merge.
