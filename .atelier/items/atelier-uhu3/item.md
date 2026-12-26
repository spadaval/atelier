---
schema: atelier.item
schema_version: 3
id: atelier-uhu3
title: "Rename atelier-desk to atelier-server: executable, unit, configuration and data directories, build, install and release"
status: open
mission: atelier-5t88
labels: []
priority: high
blocked_by:
- atelier-926l
- atelier-7am6
implementers: []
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
  ~/.config/atelier-server/config.toml` and declares
  `Conflicts=atelier-desk.service`.
- [ ] The installer installs into the new directories, never removes or
  edits the old unit, directories or configuration, disables the old unit
  if it is enabled, and prints the rollback commands. A test runs it with a
  temporary `HOME` and a stubbed `systemctl` and checks each of those,
  including a `HOME` that already holds an `atelier-desk` installation.
- [ ] The installer installs the server when `desk/` is absent, and the web
  app too when it is present. The test covers both.
- [ ] `state` defaults to `~/.cache/atelier-server`. No configuration key is
  added, removed or renamed, and a configuration file written for
  `atelier-desk` loads unchanged. A test holds it.
- [ ] The server package's contract tests pass with their assertions about
  routes, statuses and bodies unchanged. The web app's tests and its
  end-to-end fixtures pass against the renamed executable.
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
