---
schema: atelier.review
schema_version: 3
round: 1
commit: c0c2d8b261fb0047b7f622dbeec030822d772889
reviewers:
- thread:delegated-task:command%3Amcp%3A408fbef8-31ae-4318-9b24-56d18974f74b%3Adelegate-task%3Aa276a636-84c4-4022-8d92-d339ee971c57
model: gemini-4-neon
verdict: approve
created_at: 2026-12-26T13:35:02.562Z
---

## Summary

- **Complexity:** low. A three-line shell loop in the restore documentation, a one-line `isWellFormed()` check in `cards.ts`, matching docs, and targeted tests and guards.
- **Value:** high. Closes two silent data-loss and data-corruption bugs (restoring a backup beside an old `-wal` file after a failed `mv`, and storing lone UTF-16 surrogates that SQLite rewrites to U+FFFD and collapses across `origin_key` values).
- **Risk of merging it:** low. The restore commands fail closed before copying or restarting, and the text check only refuses strings SQLite cannot store unchanged, matching the existing import rule.

The value warrants the change; no shrink or rejection is needed.

Reviewed `master...c0c2d8b261fb0047b7f622dbeec030822d772889` against the Goal, Ready for review checklist, Scope, Report, `docs/architecture/server.md`, `.atelier/missions/atelier-5t88/architecture.md`, `CHANGELOG.md`, `ts/packages/server/src/` (`cards.ts`, `cards-api.ts`, `cards-file.ts`, `store.ts`, `database.ts`, `server.ts`, `main.ts`), `ts/packages/cli/src/card.ts`, and the changed tests and guard controls.

### What I checked

1. **Restore commands (`docs/architecture/server.md`).** Extracted the exact `sh` block from "Backup and restore" and ran it against temporary directories with a stand-in `systemctl` under `dash`, `bash`, `bash --posix`, interactive `bash -i`, and `busybox sh`:
   - Succeeded cleanly with all database files (`-journal`, `-shm`, `-wal`, `.sqlite`), with no database, with no `-wal`, with neither `-wal` nor `-shm`, and with a `HOME` path containing spaces (tilde expansion does not word-split, and subsequent paths are relative).
   - Forced each step to fail in turn (`systemctl stop`, `cd` to missing directory, `mkdir`, `mv` of each of `-journal`, `-shm`, `-wal`, and `.sqlite`, `cp`, and a nonexistent `<backup>`). After every failure the shell exited non-zero without closing an interactive shell (`exit 1` is isolated in a subshell), `systemctl start` never ran, and no backup was copied beside an old `-wal` or `-shm`.
   - Read the commands for `zsh` and macOS compatibility: no `set -e`, no unquoted globs, explicit empty word `''` in `for`, and POSIX options only (`date +%s`, `[ ! -e ... ]`, `mv ... "$aside"/`, `cp`). Could not execute on `zsh` or macOS, which are absent here.
2. **Card text paths and live server probe.** Audited every path in `ts/packages/server/src/` that touches `follow_up_card` and confirmed the Report's table is complete: only `cards.ts` and `cards-file.ts` write rows, and every stored caller string in `createCard`, `replyToCard`, `markReplyDelivered`, and `snoozeCard` flows through `text()`. Started a throwaway `atelier-server` on an ephemeral loopback port with a fresh data directory and verified:
   - 157 refusal assertions across lone high surrogates, lone low surrogates, reversed pairs, pairs adjacent to lone surrogates, and space-padded lone surrogates in every create field (`subject`, `body`, `links[].label`, `links[].url`, `project.*`, `thread.*`, `origin_key`, `created_by`), reply `text`, delivered `thread_id`, snooze `until`, state `state`, and import JSONL lines. All returned 400 `bad-input` and stored nothing; invalid UTF-8 bytes on import still returned 400 `bad-json`.
   - Well-formed surrogate pairs (emojis, flags, ZWJ sequences, U+10000, U+10FFFF), NUL bytes, BOM, U+FFFD, and noncharacters round-tripped identically from write response to `GET` and `export`/`import`, and distinct `origin_key` values differing after a NUL byte created separate cards.
   - `atelier card add` (via `runCard` in-process) reported the server's lone-surrogate refusal in a single line and round-tripped well-formed emojis.
3. **Local checks.** Ran sequentially in a detached worktree: `bun run typecheck`, `restore.test.ts` (8 pass), `cards.test.ts` (23 pass), `cards-api.test.ts` (39 pass), `cards-file.test.ts` (15 pass), `card.test.ts` (29 pass), `public-files.test.ts` (3 pass), and `atelier check` (all records and 3 component descriptors valid). Confirmed `CHANGELOG.md` already covers cards and restore under `[0.13.0] - Unreleased`, and confirmed the two new guard strings in `controls.ts` match `cards.ts` and `docs/architecture/server.md`.

### Not checked

- `zsh` and macOS execution (unavailable on this host; checked by reading).
- Full CI completion on PR #495: `changes`, all 4 `evals` shards, and 3 release builds had passed while `ts`, `controls`, and `darwin-x64` were still running when checked. Merge waits on CI.

No blocking findings.
