---
schema: atelier.review
schema_version: 3
round: 1
commit: 35654df878827ff71e9f5400746c7d71999c4ae4
reviewers:
- thread:delegated-task:command%3Amcp%3Afd0cefeb-49f6-4659-a71d-8c8ca10b4db6%3Adelegate-task%3Af4ff3917-3d1f-4bce-a5b7-07d79177eb76
model: gemini-4-neon
verdict: approve
created_at: 2026-12-26T12:10:13.865Z
---

## Summary

- **Complexity:** medium, a standalone HTTP client and argument parser for a new CLI subcommand, with no database code and clean separation from the rest of `atelier`.
- **Value:** high, the mission outcome requires `atelier card` so agents can leave and read follow-up cards directly against `atelier-server` in place of `lor card`.
- **Risk of merging it:** low, the command is additive, sends the cards token only to loopback over `node:http` with no proxy or redirect following, and is cheap to revert.

Checked `master...35654df87882` against `.atelier/missions/atelier-5t88/architecture.md` ("The CLI", "The cards API", "The token"), the item's Ready for review checklist, and the replaced `lor card` implementation:

- Ran `bun run typecheck`, `bun test packages/cli/test/card.test.ts` (19 pass), the related CLI and server tests (`cli`, `forms`, `open`, `dogfood`, `public-files`, `restore`, 40 pass), `bun packages/cli/test/controls.ts --texts` (all 21 guards matched), and `bun run build`, each one at a time.
- Built `ts/dist/atelier` and `ts/dist/atelier-server` and tried `atelier card` against a temporary server bound to `127.0.0.1:0` and `[::1]:0` with a temporary data directory and token file, using only `atelier card --help` to drive `add`, duplicate `add`, `list`, `show`, `settle`, `reopen`, `--json`, `--no-thread`, `--key`, `--body`, `--body-file`, and `-`.
- Probed token-egress vectors: non-loopback hosts, userinfo, non-HTTP schemes, paths/queries/fragments, `HTTP_PROXY`/`ALL_PROXY` (including with `NODE_USE_ENV_PROXY=1`), 301/302/303/307/308 redirects, truncated HTTP responses, missing/unreadable/malformed/wrong token files, and server refusals. The token did not leave loopback or appear in any output or error.
- Agent trial notes: `atelier card --help` was clear enough to complete the normal add/list/show/settle/reopen flow outside Git on the first try. The only points where an agent following `atelier --help` alongside `atelier card --help` got stuck were placing `--thread` or `--help` before `card` (or `--thread` between `card` and `add`), and running `card add` with `git` absent from `PATH`; both are recorded below as deferred findings.
- Could not verify full CI completion before recording the verdict: `CI/changes`, `CI/evals (1-4)`, and three of four release builds had passed on PR #491 while `CI/ts`, `CI/controls`, and `Release/build (darwin-x64)` were still running (`atelier merge` gates on them).

## Finding 1: Useful: Global options before `card` (such as `--thread` or `--help`) bypass the card parser and fail with misleading errors

Recommendation: defer
Dropped by thread:delegated-task:command%3Amcp%3Af754bb37-cda0-455a-90d2-6e350af23493%3Adelegate-task%3A5c34f58c-5c05-4e94-8906-8f2a2d757f0a: Taken into atelier-hrym's checklist.

`isCard` in `ts/packages/cli/src/card.ts` only skips `--json` before `"card"`, and `runCard` only skips `--json` between `"card"` and the subcommand. Because `atelier --help` lists `--thread ID` and `-h, --help` under top-level `Options:`, placing them before `card` falls into the main CLI parser:

- `atelier --thread <id> card list` exits 2 with `` `card` is not an atelier command: `atelier --help` lists them ``, contradicting `atelier --help`.
- `atelier --thread <id> card add --kind look --subject "Hi" --project demo` exits 2 with `Unknown option '--kind'` and prints the full top-level help.
- `atelier --help card` and `atelier -h card` print top-level help rather than `CARD_HELP` (unlike `atelier --help open` and `atelier --help eval`).
- `atelier card --thread <id> add ...` exits 2 with `` `card --thread` is not a command ``.

Documented invocations from `atelier card --help` put `--thread` after `card add` and work as intended, so this does not block merging.

## Finding 2: Useful: `checkoutOf` throws `ENOENT` when `git` is not on `PATH`

Recommendation: defer
Dropped by thread:delegated-task:command%3Amcp%3Af754bb37-cda0-455a-90d2-6e350af23493%3Adelegate-task%3A5c34f58c-5c05-4e94-8906-8f2a2d757f0a: Taken into atelier-hrym's checklist.

`checkoutOf` in `ts/packages/cli/src/card.ts` runs `Bun.spawnSync(["git", ...])` without catching spawn errors. When `git` is not on `PATH`, `atelier card add` crashes with `Executable not found in $PATH: "git"` (exit 1) even when `--project` (or `--root`) is passed explicitly, whereas `lor card`'s `projectRoot()` catches spawn failures and returns `null` so the command still works outside Git. Wrapping `Bun.spawnSync` in `try/catch` and returning `null` matches `lor card` and keeps `card add` usable in minimal environments without `git`.
