---
schema: atelier.review
schema_version: 3
round: 1
commit: ff03085ee480a3145a5c6b7850bf70d436a80134
reviewers:
- thread:delegated-task:command%3Amcp%3A8393240b-a679-4347-b5f8-f9a7f7936768%3Adelegate-task%3A1af1d6d2-f0ef-4b26-a6ee-46da7e49e317
model: null
verdict: approve
created_at: 2026-12-31T13:25:17.533Z
---

## Summary

- **Complexity:** medium. Adds two focused modules (`ts/packages/cli/src/send.ts` and `ts/packages/server/src/senders.ts`) and wires them into the CLI, server configuration, fetch loop, and docs, while sharing `commandTable()` between `[notify]` and `[snapshots]`.
- **Value:** high. Delivers `atelier snapshot --send` and `atelier-server`'s on-change trigger required by mission `atelier-94jg` (**careful-send** and **on-change**).
- **Risk of merging it:** low. Inert until a host configures `[snapshots]` and creates `snapshot-receiver.toml`; `fetchAll` does nothing new when `[snapshots]` is absent, failures do not affect other routes or repositories, and a revert cleanly removes it.

The value is worth the complexity and risk. No unnecessary complexity, transition scaffolding, compatibility shims, or speculative guards were found.

### What was checked and how

Read the full diff against `master` (`ff03085ee480`) alongside `.atelier/items/atelier-u50w/item.md`, `.atelier/missions/atelier-94jg/mission.md`, and `.atelier/missions/atelier-94jg/decisions.md` (sections 1 and 2).

- **The sender (`ts/packages/cli/src/send.ts`, `ts/packages/cli/src/main.ts`, `ts/README.md`, `docs/product.md`, `CHANGELOG.md`):** verified CLI flag handling (`--send` only on `snapshot`, refuses `--at` and positional arguments with exit 2), exit codes (0 on acknowledged send, 1 on delivery/file/repository failure, 2 on usage error), text and `--json` output, file permission (`0o066`) and Git working-tree checks, URL plainness and loopback-only plain `http` rules, framing-header blocks, 64 KiB request/response bounds, 30 s whole-exchange timeout, and that every clause of **careful-send** is directly proven by `ts/packages/cli/test/send.test.ts` (301/302/303/307/308 redirects sending 0 bytes to the second listener, HTML sign-in page and wrong slug/revision rejected, non-loopback plain `http` refused, environment proxy variables unused).
- **The server's trigger (`ts/packages/server/src/senders.ts`, `ts/packages/server/src/server.ts`, `ts/packages/server/src/config.ts`, `ts/packages/server/src/main.ts`, `docs/architecture/server.md`):** verified every **on-change** case against code and `ts/packages/server/test/senders.test.ts` (initial send on start, single send on moved base or branch ref, retry after failure with no repository change, held-open request with a branch move and unchanged base revision sending the updated branch content on the next fetch with at most one sender at a time). Checked edge cases beyond the tests:
  - *Interleavings / lost updates:* `refs` is captured before starting the sender and recorded in `sent` only on exit 0; while a repository's sender runs, `look()` ignores it so no duplicate send queues and the next fetch detects changes made mid-send. For a repository queued behind another repository's sender, `refs` is captured when queued rather than immediately before its own process starts; a normal change while queued causes at most one extra idempotent send, and only an exact revert back to the pre-queue refs straddling the sender's read would lose an update (acceptable trade-off vs. coupling `Senders` to Git).
  - *Hanging sender:* killed as a process group (`-child.pid`, `SIGKILL`) at the 2-minute limit, counted as failed, and does not block other repositories permanently.
  - *Dynamic repositories:* repositories added to `roots` are discovered on the next `repositories()` call and sent; removed repositories stop being queried and leave the server healthy.
  - *Server stop:* `Desk.close()` calls `senders.stop()`, which sets `stopped = true`, clears `waiting`, and sends `SIGKILL` to `-child.pid` synchronously. Verified with a live `packages/server/src/main.ts` process against a hanging sender spawning a background `sleep 300`: on `SIGTERM`, the server exited 0 and the grandchild terminated.
  - *Unconfigured `[snapshots]`:* `fetchAll()` guards both `commits(dir)` and `senders.look()` behind `if (this.config.snapshots)`, doing nothing new when omitted.
  - *Test timing / CI race resistance:* all assertions in `senders.test.ts` and `send.test.ts` wait on events (`arrived`, `idle`, process exit, or marker file) rather than fixed sleeps; timeout tests use a never-answering listener or a 20 s drip against a 200 ms timeout and reset `s.limit = 60_000` for subsequent senders.
  - *Documentation:* `docs/architecture/server.md` clearly states what the server starts, when, and that the server makes no request and holds no credential itself.
- **Checks run (one process at a time, in `ts/`):**
  - `atelier check` (clean: every record reads, 2 components validate)
  - `bun run typecheck` (clean)
  - `packages/cli/test/send.test.ts` (10 pass), `snapshot.test.ts` (10 pass), `guidance.test.ts` (6 pass), `service-install.test.ts` (9 pass), `public-files.test.ts` (3 pass), `dogfood.test.ts` (7 pass), `cli.test.ts` (11 pass), `forms.test.ts` (13 pass)
  - `packages/server/test/senders.test.ts` (10 pass), `config.test.ts` (13 pass), `news.test.ts` (6 pass), `desk.test.ts` (31 pass), `restore.test.ts` (8 pass), `t3.test.ts` (9 pass), `contract.test.ts` (3 pass)
  - One-off loopback probes for `atelier snapshot --send --json` (exit 0), missing receiver file (exit 1), `--send --at HEAD` (exit 2), and `atelier-server` `SIGTERM` cleanup of a sender's grandchild (exit 0, grandchild gone).
  - Visually verified all 20 new guard strings in `ts/packages/cli/test/controls.ts` and `ts/packages/server/test/controls.ts` appear once in their target files.

### What was not checked

- Full `bun test`, `bun run build` (compiled binaries), and the negative-control runners (`controls.ts` in `packages/cli` and `packages/server`), per host memory and no-source-edit constraints.
- Sending to a real receiver, non-loopback HTTPS endpoints, systemd unit execution under `MemoryMax=1G`, and macOS behavior.
