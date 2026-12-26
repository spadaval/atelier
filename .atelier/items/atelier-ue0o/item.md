---
schema: atelier.item
schema_version: 3
id: atelier-ue0o
title: Add atelier card (add, list, show, settle, reopen), so agents have a replacement for lor card
status: building
mission: atelier-5t88
labels: []
priority: high
blocked_by:
- atelier-tho0
implementers:
- thread:delegated-task:command%3Amcp%3A238dd762-d18a-41b4-b67e-8966fcdd6a32%3Adelegate-task%3A451c84ed-9c54-4f42-a2dc-b872bb3db4d0
ready: null
trivial: null
caused_by: null
created_at: 2026-12-26T07:07:32.780Z
---

## Goal

Give agents a way to leave and read follow-up cards that does not go
through LoR. Today they run `lor card`; `atelier card` takes the same flags
and makes the same cards against `atelier-server`, so the skills that tell
agents what to run change one word when the programme switches over.

## Ready for review

- [ ] `atelier card add`, `list`, `show`, `settle` and `reopen` work as
  `.atelier/missions/atelier-5t88/architecture.md`, "The CLI" says, with the flags and defaults given there.
  Tests run the built CLI against a server the test starts.
- [ ] The commands work from a directory that is not an Atelier repository
  and from one that is not a Git checkout (where `add` asks for
  `--project`).
- [ ] The same `add` run twice makes one card, and `--key` sets the origin
  key.
- [ ] `add` takes its writer from `--thread` or `T3CODE_THREAD_ID` and from
  nothing else. With neither, it is refused before any request is sent,
  also with `--no-thread` and also when another harness's session variable
  is set. `--no-thread` leaves only the card's `thread` out. Tests cover
  each case and show the `created_by`, origin key and `thread` sent.
- [ ] `list`, `show`, `settle` and `reopen` work with no thread set.
- [ ] A URL whose host is not loopback is refused before the token file is
  read.
- [ ] A missing token file, a refused token, a server that does not answer
  and a refusal from the server each print one plain line saying which, and
  exit non-zero. No output holds the token. Tests cover each.
- [ ] `--json` prints the API's JSON.
- [ ] `atelier --help` lists `card`, and `atelier card --help` gives each
  subcommand with its flags.
- [ ] `ts/README.md` and `docs/architecture/server.md` describe the command.
  `CHANGELOG.md` notes it. The skills and documents that tell agents to use
  `lor card` are not changed.
- [ ] `bun run typecheck` and the changed tests pass locally; CI passes on
  the pull request.

## Scope

`ts/packages/cli/`. A client of the routes `atelier-tho0` serves: no
database code in the CLI. `export` and `import` are `atelier-hrym`'s. No
manual check against port `3780`: the live card table stays empty.
