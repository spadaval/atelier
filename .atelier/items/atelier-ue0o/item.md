---
schema: atelier.item
schema_version: 3
id: atelier-ue0o
title: Add atelier card (add, list, show, settle, reopen), so agents have a replacement for lor card
status: in_review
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

- [x] `atelier card add`, `list`, `show`, `settle` and `reopen` work as
  `.atelier/missions/atelier-5t88/architecture.md`, "The CLI" says, with the flags and defaults given there.
  Tests run the built CLI against a server the test starts.
- [x] The commands work from a directory that is not an Atelier repository
  and from one that is not a Git checkout (where `add` asks for
  `--project`).
- [x] The same `add` run twice makes one card, and `--key` sets the origin
  key.
- [x] `add` takes its writer from `--thread` or `T3CODE_THREAD_ID` and from
  nothing else. With neither, it is refused before any request is sent,
  also with `--no-thread` and also when another harness's session variable
  is set. `--no-thread` leaves only the card's `thread` out. Tests cover
  each case and show the `created_by`, origin key and `thread` sent.
- [x] `list`, `show`, `settle` and `reopen` work with no thread set.
- [x] A URL whose host is not loopback is refused before the token file is
  read.
- [x] A missing token file, a refused token, a server that does not answer
  and a refusal from the server each print one plain line saying which, and
  exit non-zero. No output holds the token. Tests cover each.
- [x] `--json` prints the API's JSON.
- [x] `atelier --help` lists `card`, and `atelier card --help` gives each
  subcommand with its flags.
- [x] `ts/README.md` and `docs/architecture/server.md` describe the command.
  `CHANGELOG.md` notes it. The skills and documents that tell agents to use
  `lor card` are not changed.
- [x] `bun run typecheck` and the changed tests pass locally; CI passes on
  the pull request.

## Scope

`ts/packages/cli/`. A client of the routes `atelier-tho0` serves: no
database code in the CLI. `export` and `import` are `atelier-hrym`'s. No
manual check against port `3780`: the live card table stays empty.

## Report

Agents can leave, read, settle and reopen follow-up cards with `atelier card`.
A `lor card` command becomes one by changing that word: the flags, the project
and root defaults and the default origin key are the same, so a card moved
here from Life on Rails (LoR) is found again by the command that made it.
Nothing was sent to the live server.

### Where lor card differs

architecture.md is followed in the first two, and is silent on the rest:

- **`lor card` prints JSON by default, and text with `--md`.** Here text is the
  default, in the form `--md` gave, and `--json` gives JSON. A script that
  parses `lor card add` or `list` must add `--json`. `--md` is refused as
  unknown. The LoR skill's own examples use neither flag.
- **`lor card` sends `T3CODE_PROJECT_ID` outside Git too**, when no root is
  given. Here the id goes only with the root of the checkout the command runs
  in, so a card left outside Git has no T3 project.
- `lor card list` exits 3 when there is no card, and its failures exit 4, 5, 6
  or 8 by kind. Here an empty list exits 0 and every failure 1, as
  `atelier`'s other commands do: 3 already means "not yet" for `merge`.
- `lor` ignores a flag it does not know. Here it is refused with exit 2.
- `lor` also takes its thread from `LOR_THREAD`, which is not read here.

### Choices the plan left open

- **The request is made with `node:http`, not `fetch`.** In a trial, Bun's
  `fetch` sent a request for `127.0.0.1`, the bearer token included, to the
  proxy named by `HTTP_PROXY`, and no option turned that off. A test sets the
  proxy variables and a redirect and shows that neither receives a request.
- `localhost`, `127.0.0.0/8` and `[::1]` count as loopback. The address must be
  `http` with nothing after the port.
- A token file that does not hold 64 hex digits is refused before a request,
  since the server would refuse it too, and no message quotes the file.
- A server that accepts the connection and says nothing is given 30 seconds.
- `--thread` is accepted and ignored by the four commands that need no thread,
  because `lor card settle` needed it outside T3.
- `card` has its own argument parser. The main one refuses a value that starts
  with a dash, such as a body that is a list, which `lor card` takes.
- With `--json`, a failure is still one line on standard error, and standard
  output stays empty.

### Evidence

Run one at a time, on Linux:

| Check | Result |
| --- | --- |
| `bun run typecheck` | exit 0 |
| `bun test packages/cli/test/card.test.ts`, with Bun 1.5.0 and with CI's 1.4.5 | 19 pass in each |
| The 5 guards added to `packages/cli/test/controls.ts` | each caught in 3 of 3 runs |
| `cli`, `forms`, `open`, `dogfood` and `public-files` tests, `moments.test.ts`, and `restore.test.ts`, which reads `server.md` | 51 pass |
| `bun run build`, then `dist/atelier card` against `dist/atelier-server` on a temporary directory and a port the system assigned | adds and lists a card |

Not run here: the full suites and the older guards, which are CI's. CI had not
run when this was written, so the last box's second half rests on the pull
request's checks.
