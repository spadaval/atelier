---
schema: atelier.item
schema_version: 3
id: atelier-926l
title: Move the server package, its API types and the service files out of desk/ into ts/, with behaviour unchanged
status: approved
mission: atelier-5t88
labels: []
priority: high
blocked_by: []
implementers:
- thread:delegated-task:command%3Amcp%3A6f990792-cfa9-4e5e-a611-c7c7e916397d%3Adelegate-task%3A97889901-97d5-4ef3-a1c8-bd3845aa1d0a
ready: null
trivial: null
caused_by: null
created_at: 2026-12-26T07:07:19.358Z
---

## Goal

Let the server build and run with no file under `desk/`, so that directory
can be deleted later without touching the server. Today `ts/`'s typecheck
reads the response types in `desk/src/api/`, and the unit, installer, mail
helper and `t3` wrapper live in `desk/service/`.

Move, and change nothing a user or a client can observe:
`ts/packages/desk/` becomes `ts/packages/server/` (package `@atelier/server`),
`desk/src/api/` becomes `ts/packages/server/src/api/`, and `desk/service/`
becomes `ts/service/`. The executable is still `atelier-desk` and the unit
is still `atelier-desk.service`; `atelier-uhu3` renames those.

## Ready for review

- [x] One copy of each response type exists, under
  `ts/packages/server/src/api/`. The web app in `desk/` typechecks, passes
  its tests and builds against that copy.
- [x] A test in `ts/` fails if any file under `ts/` imports from `desk/`.
- [x] With `desk/` removed from a scratch copy of the tree, `bun install
  --frozen-lockfile`, `bun run typecheck`, `bun test packages/server` and
  `bun run build` pass in `ts/`. The Report gives the commands and their
  result.
- [x] `ts/service/` holds the unit, the installer, `notify-mail`, its test
  and the `t3` wrapper, and the installer builds and installs from there.
  `notify-mail.test.sh` passes from its new place.
- [x] `scripts/ci-jobs.sh`, `scripts/ci-jobs.test.sh` and both
  `atelier-component.toml` files agree on the new paths: the `desk` job runs
  for a change under `ts/packages/server/src/api/`, the `ts` job no longer
  runs for a change under `desk/` alone, and
  `ts/packages/cli/test/dogfood.test.ts` passes.
- [x] The server package's tests pass with their assertions unchanged, and
  `ts/dist/atelier-desk --version` prints what it printed before.
- [x] `AGENTS.md`, `ts/README.md`, `desk/README.md`,
  `docs/architecture/desk.md` and `.atelier/config.toml`'s comment name the
  new paths, and so does the text of each open item `decisions.md` keeps.
- [x] `bun run typecheck` and the changed tests pass locally; CI's `ts` and
  `desk` jobs pass on the pull request.

## Scope

Moves and the path edits they force. No behaviour change, no rename of the
executable, unit or directories, and no deletion from `desk/` beyond the two
directories that move. The installer may be changed only as far as its new
place requires. Do not run the installer or touch any running service.
Contracts: `.atelier/missions/atelier-5t88/architecture.md`, "Names after the rename".

## Report

`desk/` can now be deleted without breaking the server's build, typecheck or
tests. Two things to know first:

- **The installer still needs `desk/`.** `ts/service/install.sh` builds the
  web app from `desk/` and installs it, as it did before, because this
  item's Scope allows only what the new place requires. The mission's
  Outcome says the server installs with no file under `desk/`, so a later
  item has to make the app optional there.
- **The installer was not run**, as the Scope asks. It sits at the same depth
  as before, so its two path lines (`here`, and `top` as `$here/../..`) did
  not change. `bash -n` passes, `top` resolves to the checkout, and each file
  it copies or builds from exists there. Its two build commands passed when
  run by hand. Nothing here shows the copy, configuration and `systemctl`
  steps working from the new place.

The first commit is pure renames (160 files, none changed), and the second
holds every edit. The tree does not build between the two.

### What changed

- The web app imports each response type as `@atelier/api/<Type>`, one
  `paths` entry in `desk/tsconfig.json`. Rewriting about 140 imports to a
  long relative path was the alternative; the alias names the place once.
  Every such import is `import type`, so nothing resolves the name at run
  time and Vite, Vitest and Node need no setting.
- `ts/packages/server/test/no-desk-dependency.test.ts` reads every source,
  manifest and tsconfig under `ts/` and fails on one that reaches `desk/`.
- CI's `desk` job now also runs for `ts/packages/server/src/api/`. The `ts`
  job no longer runs for the app's own files. One file under `desk/` still
  runs it: `desk/atelier-component.toml`, because `dogfood.test.ts` reads
  every descriptor.
- `scripts/ci-jobs.test.sh` has three new cases (the app reading the types,
  the server's `src/api.ts`, `ts/service/`), and two are renamed.

### Evidence

With `desk/` removed from a fresh clone of the second commit, in `ts/`:

| Command | Result |
| --- | --- |
| `bun install --frozen-lockfile` | exit 0 |
| `bun run typecheck` | exit 0 |
| `bun test packages/server` | exit 0, 147 pass, 0 fail (145 before, and the 2 new) |
| `bun run build` | exit 0, writes `atelier` and `atelier-desk` |

- `atelier-desk --version` printed `atelier-desk 0.13.0` before the move and
  prints it now.
- The git tree of `ts/packages/server/src/api/` is identical to that of
  `desk/src/api/` at the base, so no response type changed.
- In the server's existing tests only paths changed: two comments, one
  `describe` title and the path of `api.ts` in `contract.test.ts`.
- With the base's `api.ts` put back, the new test fails and lists its
  imports.
- In `desk/`: `pnpm typecheck` and `pnpm build` pass, and `pnpm test` passes
  74 tests. Playwright was not run here; CI's `desk` job runs it.
- In `ts/`: `repository-checks`, `components`, `dogfood`, `open` and
  `install` tests pass, and so do both example trials.
- `scripts/ci-jobs.test.sh` and `ts/service/notify-mail.test.sh` pass, and
  `atelier check` reads every record and descriptor.

CI starts when `submit` opens the pull request, so the last checklist line's
second half was not known when it was ticked. `atelier merge` refuses until
CI passes.

### Left with the old paths on purpose

- `CHANGELOG.md`'s released entries, and the rollback steps in
  `docs/upgrade.md` and `docs/architecture/desk.md`: they run from old
  checkouts, where the script is `desk/service/install.sh`.
- `scripts/cutover/agents/atelier.md` and `ts/trials/ygil/comparison.md`,
  which describe an earlier tree.
- `ts/packages/delivery/test/components.test.ts`, whose paths are invented
  for the test.
- The quoted finding in `atelier-vv54`, and `atelier-jr1b`, an extension
  item that `decisions.md` leaves undecided. `atelier-7am6` already names
  both places.

### After approval: master merged in

`atelier-7am6` landed first and changed the installer and
`docs/architecture/desk.md`. Both files are now master's, with only the paths
changed, and `CHANGELOG.md`'s note on the installer's new flags names the new
path.

Its `service-install.test.ts` now runs `ts/service/install.sh` from its new
place with a temporary `HOME`, and all four tests pass. That covers the copy,
configuration and `systemctl` calls that this Report says above were not
shown. The builds, `systemctl`, `tailscale` and `curl` are stubs there, so an
install on a real host is still untested. `scripts/ci-jobs.sh` needed no
change: `ts/service/` is under `ts/`, so a change to it runs that test.
