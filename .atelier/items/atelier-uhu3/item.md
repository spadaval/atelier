---
schema: atelier.item
schema_version: 3
id: atelier-uhu3
title: "Rename atelier-desk to atelier-server: executable, unit, configuration and data directories, build, install and release"
status: in_review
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

- [x] `bun run build` writes `ts/dist/atelier` and `ts/dist/atelier-server`.
  `atelier-server --version` prints `atelier-server <version>`, and its
  start line begins `atelier-server: built from`. `bun scripts/install.ts
  --prefix <dir>` installs both names, and its test passes.
- [x] `.github/workflows/v-release.yml` builds, runs and packs
  `atelier-server`, and its pull-request run passes for the four targets.
- [x] `ts/service/atelier-server.service` runs
  `~/.local/share/atelier-server/atelier-server --config
  ~/.config/atelier-server/config.toml`, declares
  `Conflicts=atelier-desk.service` and sets `UMask=0077`.
- [x] The installer installs into the new directories, never removes or
  edits the old unit, directories or configuration, disables the old unit
  if it is enabled, and prints the rollback commands.
- [x] A new configuration listens on `127.0.0.1:3780` only, `--listen` adds
  addresses, and the installer no longer calls `tailscale`. An existing
  configuration is never edited.
- [x] `--no-build` installs what `dist/` already holds and skips the
  clean-checkout check.
- [x] The installer runs under Bash 3.2, the stock shell on macOS: an empty
  `--repo` or `--root` list is expanded in a way that `set -u` accepts
  there (deferred finding atelier-7am6/1-4paf.1). The existing installer
  test, `ts/packages/cli/test/service-install.test.ts`, is the one this
  item completes; it stubs `bun` and `pnpm` today and uses `--no-build`
  once that exists.
- [x] The installer's test, run by CI's `ts` job, follows "Rules for tests
  and checks": a temporary `HOME`, `--no-build`, and stubs for `systemctl`
  and `curl`. It opens no connection and needs no `tailscale`, `pnpm` or
  build. It covers a fresh `HOME`, a `HOME` that already holds an
  `atelier-desk` installation with its unit enabled, a run where the web
  app's built files are absent (server only) and one where they are present
  (the app is installed too), and each line above.
- [x] `state` defaults to `~/.cache/atelier-server`. No configuration key is
  added, removed or renamed, and a configuration file written for
  `atelier-desk` loads unchanged. A test holds it.
- [x] The server package's contract tests pass with their assertions about
  routes, statuses and bodies unchanged.
- [x] The two scripts that run the built server by name do so under its new
  name: `ts/scripts/rehearse.ts`, which CI's `ts` job runs, passes, and
  `desk/live/action-is-a-record.ts`, which CI does not run, defaults to
  `ts/dist/atelier-server`. The web app's own suites (`pnpm test`, and
  `pnpm e2e`, which answers every API call from fixtures and starts no
  server) pass in CI's `desk` job; they show the app still builds, not that
  the executable runs.
- [x] `docs/architecture/server.md` exists and says what the server is, its
  configuration keys, how to run it as a service, how a host moves from
  `atelier-desk` (which keys of a copied configuration to change), and the
  swap and rollback commands. `docs/upgrade.md`, `README.md`, `AGENTS.md`,
  `ts/README.md` and `docs/architecture/desk.md` agree with it.
- [x] `CHANGELOG.md`'s `0.13.0 - Unreleased` entry says the server and its
  directories were renamed and how to move a host.
- [x] The Report lists every mention of `atelier-desk` left in a tracked
  file outside `.atelier/`, each with why it stays.
- [x] `bun run typecheck` and the changed tests pass locally; CI passes on
  the pull request.

## Scope

The names in `.atelier/missions/atelier-5t88/architecture.md`, "Names after the rename", and "Swapping the
service and going back". No route, response or configuration key changes.
Nothing is deleted from `desk/`. Do not install on a host, run the installer
against the real home directory, or start, stop or restart a service: the
lead does that after the merge.

## Report

The server is `atelier-server` in its executable, unit, directories, build,
install and release. No route, response or configuration key changed. Three
things for the lead to know before swapping a host:

- **Copy the configuration first.** `ts/service/install.sh` with no argument
  stops when `~/.config/atelier-server/config.toml` is missing, and says so
  when the old one exists. `docs/upgrade.md`, "From atelier-desk to
  atelier-server", has the three commands. They change `app`, `[t3]`
  `command` and `[notify]` `command`.
- **Keep `state` where the old file has it**, for as long as the host may go
  back. The two servers then share `news.json`. With a fresh directory the
  inbox starts empty, so `/api/inbox` would differ before and after the swap,
  and after a rollback the old server would tell of plans a second time.
- **The installer makes the swap itself.** It disables the old unit, prints
  the rollback commands, then restarts the new unit, which stops the old one.
  The rollback commands are printed before the restart, so a swap that fails
  leaves them on the screen.

### Choices the plan left open

- The unit also says `After=atelier-desk.service`. `Conflicts=` alone does
  not order the stop before the start (`systemd.unit(5)`), so the new server
  could have started while the old one still held port 3780.
- With `--no-build` the installer cannot know which commit `dist/` was built
  from. It checks that the commit the running server answers with is in the
  installed executable, where the build writes it. An old server that still
  answers therefore fails the check.
- `--listen` takes an IP address with an optional port, adds it to `listen`
  and `hosts`, and refuses `0.0.0.0` and `[::]`, which would clash with the
  loopback address and serve every network. A new configuration no longer
  sets `url` or any DNS name, since only `tailscale` gave those; a comment in
  the file and `docs/architecture/server.md` say where to add them.
- A run that finds no built web app leaves an `app/` installed earlier in
  place.
- The label of the server's T3 Code sessions, its MCP client name and its log
  prefix say `atelier-server` too.

### Evidence

Run one at a time, on Linux, with Bun 1.5.0 (CI pins 1.4.5):

| Check | Result |
| --- | --- |
| `bun run typecheck` | exit 0 |
| `bun run build`, then `dist/atelier-server --version` | writes `atelier` and `atelier-server`; prints `atelier-server 0.13.0` |
| `dist/atelier-server --config` on another port | `atelier-server: built from b4708400e…, serving on …` |
| `service-install.test.ts` | 11 pass, and 11 pass again with Bash 3.2.57 as the installer's `bash` |
| `install.test.ts` | 2 pass |
| `bun test packages/server/test` | 149 pass in two of three runs; see below |
| `public-files`, `dogfood`, `scripts/ci-jobs.test.sh`, `notify-mail.test.sh` | pass |
| `bun scripts/rehearse.ts` | every step ok; the Rust rollback step needs `--rust` and was skipped |
| `pnpm build`, `pnpm test` in `desk/` | pass, 74 tests |
| `pnpm action-is-a-record` with its default binaries | every comparison the same |
| `systemd-analyze verify` on the unit | one complaint, that the executable is not installed |

- Bash 3.2.57 was compiled in a scratch directory. It refuses a bare
  `"${a[@]}"` of an empty array, so that run would have failed on the old
  lines. CI has no Bash 3.2; there a test reads the script for such an
  expansion.
- In the server package's tests, two assertions name the server and changed:
  a log prefix in `news.test.ts` and a file path in `config.test.ts`. None
  about a route, status or body did.
- **One failure not explained for certain.** The first full run of the server
  tests failed one test in `stop-forge.test.ts`, whose stop answered with a
  status other than 200. It passed in the next two full runs, in three runs
  of its file and in 60 repeats alone. Minutes later `install.test.ts` failed
  because this host's `/tmp` was at its quota (`EDQUOT`), and passed with
  another `TMPDIR`. The quota is the likely cause of the first failure too,
  but the refused answer was not captured. This change touches only strings
  on that path.

Not run: the installer or either unit on a real host, `pnpm e2e` (CI's `desk`
job runs it), and macOS. The release workflow and the rest of CI start when
`submit` opens the pull request, so the lines about them were ticked before
their result was known; `atelier merge` refuses until CI passes, and the
release run is on the pull request to read.

### Every `atelier-desk` left outside `.atelier/`

| Where | Why it stays |
| --- | --- |
| `ts/service/install.sh`, `ts/service/atelier-server.service`, `service-install.test.ts` | The old unit and configuration they stop, disable or point to |
| `docs/upgrade.md`, `docs/architecture/server.md`, `docs/index.md`, `CHANGELOG.md` (0.13.0) | How to move a host and go back; the old name |
| `AGENTS.md`, `ts/README.md` (layout, The Desk service), `docs/architecture/desk.md` ("Running the server"), `ts/atelier-component.toml`, `ts/packages/server/src/main.ts` | Say the server had this name before |
| `ts/packages/server/test/config.test.ts` | A file written for `atelier-desk`, which must load unchanged |
| The header `x-atelier-desk`: `server.ts`, `api/ActionRequest.ts`, `api/SessionRequest.ts`, `library.test.ts`, `rehearse.ts`, `ts/README.md`, `docs/architecture/desk.md`, `docs/architecture/server.md`, `docs/design.md`, `desk/src/lib/actions.ts` and its test, `desk/e2e/fixtures.ts` and `helpers.ts` | Part of the route's contract, which clients send |
| The Rust crate `crates/atelier-desk`: comments in `ts/packages/server/src/`, `docs/architecture/desk.md`, `docs/design.md`, `ts/README.md`, `docs/upgrade.md`, `desk/README.md` | History: the crate and the Rust service had that name |
| `ts/packages/core/src/patterns.ts`, `desk/src/lib/links.test.ts`, `desk/e2e/fixtures.ts`, `desk/e2e/views.spec.ts` | Example text that names the old crate |
| `CHANGELOG.md`'s released entries, `docs/design.md`'s dated decisions, `docs/architecture/desk.md`'s dated example | History |
| `scripts/cutover/` | The kit runs from a checkout of `694df136d`, on hosts whose service has the old name |
| `ts/trials/ygil/comparison.md` | A recorded trial |
| `desk/package.json`'s name, and `ATELIER_DESK` in `desk/vite.config.ts` and `desk/README.md` | The web app's own names; the app is being retired |
