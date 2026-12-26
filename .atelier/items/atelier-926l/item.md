---
schema: atelier.item
schema_version: 3
id: atelier-926l
title: Move the server package, its API types and the service files out of desk/ into ts/, with behaviour unchanged
status: building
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

- [ ] One copy of each response type exists, under
  `ts/packages/server/src/api/`. The web app in `desk/` typechecks, passes
  its tests and builds against that copy.
- [ ] A test in `ts/` fails if any file under `ts/` imports from `desk/`.
- [ ] With `desk/` removed from a scratch copy of the tree, `bun install
  --frozen-lockfile`, `bun run typecheck`, `bun test packages/server` and
  `bun run build` pass in `ts/`. The Report gives the commands and their
  result.
- [ ] `ts/service/` holds the unit, the installer, `notify-mail`, its test
  and the `t3` wrapper, and the installer builds and installs from there.
  `notify-mail.test.sh` passes from its new place.
- [ ] `scripts/ci-jobs.sh`, `scripts/ci-jobs.test.sh` and both
  `atelier-component.toml` files agree on the new paths: the `desk` job runs
  for a change under `ts/packages/server/src/api/`, the `ts` job no longer
  runs for a change under `desk/` alone, and
  `ts/packages/cli/test/dogfood.test.ts` passes.
- [ ] The server package's tests pass with their assertions unchanged, and
  `ts/dist/atelier-desk --version` prints what it printed before.
- [ ] `AGENTS.md`, `ts/README.md`, `desk/README.md`,
  `docs/architecture/desk.md` and `.atelier/config.toml`'s comment name the
  new paths, and so does the text of each open item `decisions.md` keeps.
- [ ] `bun run typecheck` and the changed tests pass locally; CI's `ts` and
  `desk` jobs pass on the pull request.

## Scope

Moves and the path edits they force. No behaviour change, no rename of the
executable, unit or directories, and no deletion from `desk/` beyond the two
directories that move. The installer may be changed only as far as its new
place requires. Do not run the installer or touch any running service.
Contracts: `.atelier/missions/atelier-5t88/architecture.md`, "Names after the rename".
