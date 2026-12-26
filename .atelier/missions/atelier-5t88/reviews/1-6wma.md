---
schema: atelier.review
schema_version: 3
round: 1
commit: e8b632dc12a10bf5c617598cbd4f3d84e7b14725
reviewers:
- thread:delegated-task:command%3Amcp%3A6f990792-cfa9-4e5e-a611-c7c7e916397d%3Adelegate-task%3Ac5b25183-989e-4741-8f56-057ff5312dd8
model: gemini-4-neon
verdict: changes
created_at: 2026-12-26T07:13:13.641Z
---

## Summary

I reviewed `mission.md`, `decisions.md`, `architecture.md`, the seven mission items (`atelier-926l`, `atelier-7am6`, `atelier-uhu3`, `atelier-t3ky`, `atelier-tho0`, `atelier-ue0o`, `atelier-hrym`), the ten dropped Desk items, and `atelier-n36c` at `e8b632dc12a10bf5c617598cbd4f3d84e7b14725`, and checked the plan's claims against the code in `ts/`, `desk/`, `scripts/ci-jobs.sh`, and `.github/workflows/`. I did not read any other round-1 reviewer's file before recording this verdict (no other review file was on the branch).

The mission's decomposition, sequencing (move, scrub, rename and prove live, then store, HTTP API, CLI, export/import), and decision record are strong, and all ten Desk drops are sound. Seven contract and testability gaps need fixing in the plan before implementation starts: the `POST /api/v1/cards` wire schema and size limits are unspecified even though the T3 frontend is not tested in this mission; `atelier card`'s thread rules contradict `--no-thread` and `identity(env)`'s `"human"` fallback; `atelier-t3ky` asks for a server `SIGKILL` test after a reply write while forbidding HTTP routes; sharing `~/.local/share/atelier-server/` with `install.sh` leaves SQLite WAL files world-readable; `install.sh`'s live dependencies (`tailscale`, `curl` to port `3780`, `pnpm`, clean-tree check, and empty `repos`) clash with the planned tests and `loadConfig`; card `reply` state edges and `reply_id` UUID validation are ambiguous; and `atelier-uhu3` credits `desk`'s fixture-only Playwright suite with running the renamed binary.

- **Complexity:** high. Introduces a durable SQLite subsystem, a new authenticated HTTP API that another repository's frontend depends on, a CLI client, and a service rename with live host swap and rollback.
- **Value:** high. Unblocks retiring `desk/` without breaking T3 Code's backend, removes host details from a public repository, and moves follow-up cards onto `atelier-server` so step 2 can drop the second backend.
- **Risk of merging it:** high. Silent wire-format drift from the T3 frontend (untested until step 2), world-readable WAL files holding user replies, or a broken service swap or installer test can lose data or stall the mission.

No `Shrink:` or `Reject:` finding: every item maps directly to the stated Outcome, and the staged order reduces migration risk.

## Finding 1: Important: `POST /api/v1/cards` request shape, `t3_environment_id` mapping, `413 too-large` limits, and export `Content-Type` are unspecified in `architecture.md`

Recommendation: fix now

`mission.md` and `decisions.md` require `atelier-server` to match the follow-up cards API the T3 frontend already speaks so step 2 changes only the port and token file, and `mission.md` notes the T3 frontend is not run against this server during this mission. Because implementers work solely from `architecture.md`, three gaps in "The cards API" force them to guess at the wire contract:

1. The route table describes `POST /api/v1/cards`'s request body only as `"a new card"`. It does not give the exact JSON keys, nesting (`project` and `thread` objects versus flat column names), which fields are required, optional, or nullable, what `source` and `created_by` accept or default to, or how `project.t3_environment_id` and `thread.t3_environment_id` map into the single `t3_environment_id` table column (and back into both nested objects on read when only one was supplied).
2. The error table includes `413` `too-large`, and `mission.md` (`cards-api`) and `atelier-tho0` require testing every refusal with its status and code, but `architecture.md` states no byte limit for either single-card JSON routes or `POST /api/v1/cards/import`. A limit sized for one card would break `POST /api/v1/cards/import` on a full export unless `import` has its own limit.
3. `architecture.md` states "Every success is 200 with a JSON body and a `Content-Length` header", which contradicts `GET /api/v1/cards/export` returning JSON Lines (empty string for zero rows, newline-delimited objects for multiple rows). Neither `export` nor `import` specifies a `Content-Type`, and the card POST routes do not say whether a non-JSON `Content-Type` returns `400` or `415`.

Write the exact `POST /api/v1/cards` request schema (required/optional fields, defaults, and `t3_environment_id` mapping), explicit body size limits for card JSON routes and for `import`, and the `Content-Type` and `Content-Length` contract for `export` and `import` in `architecture.md`.

## Finding 2: Important: `atelier card`'s `--no-thread` flag, missing-thread refusal, and `identity(env)` fallback contradict each other

Recommendation: fix now

`architecture.md` ("The CLI") defines `add ... [--no-thread]` and then states: "The writer's thread is `atelier`'s usual `--thread` (from `T3CODE_THREAD_ID` and the harness variables), and a write without one is refused." `atelier-ue0o` similarly requires: "A write without a thread is refused before any request is sent." Three things break under that wording:

1. `identity(env)` in `ts/packages/core/src/identity.ts` never returns empty; when none of `IDENTITY_VARIABLES` is set it falls back to `"human"`. Calling `values.thread ?? identity(env)` as `ts/packages/cli/src/main.ts` does will silently pass `"human"` instead of refusing.
2. `--no-thread` and "a write without one is refused" conflict unless their roles are separated: does `--no-thread` omit the card's attached `thread` (`t3_thread_id = null`) while still requiring a writer thread for `created_by` and the default `origin_key`, or does it allow `add` without any thread? Relatedly, if a non-T3 harness variable (`CLAUDE_CODE_SESSION_ID`, `CODEX_SESSION_ID`, `GROK_SESSION_ID`) is set without `T3CODE_THREAD_ID`, putting that session ID into `t3_thread_id` would give T3 a thread ID it cannot deliver replies to.
3. "A write" is ambiguous across subcommands. Neither `POST /api/v1/cards/<id>/state` (`settle`, `reopen`) nor `POST /api/v1/cards/import` takes a thread ID, and refusing `settle`, `reopen`, or `import` from a shell without `T3CODE_THREAD_ID` would break manual use and the step-2 live import.

Clarify in `architecture.md` and `atelier-ue0o` which subcommands require a thread (only `add`, unless another does), that the `"human"` fallback does not satisfy it, what `--no-thread` controls, and how `T3CODE_THREAD_ID` differs from other harness variables when setting `thread` versus `created_by` and `origin_key`.

## Finding 3: Important: `atelier-t3ky` requires a `SIGKILL` test on a running server after a reply write while forbidding HTTP card routes

Recommendation: fix now

`atelier-t3ky`'s Ready for review includes: "A test kills a running server with `SIGKILL` after a reply write has returned, restarts it on the same data directory, and reads the reply." `mission.md` (`restore`) similarly requires killing the server with `SIGKILL` "after a reply is acknowledged to the client". Yet `atelier-t3ky`'s Scope explicitly forbids HTTP card routes ("No HTTP route and no CLI command for cards: `atelier-tho0` and `atelier-ue0o` add them").

Without HTTP routes for cards, a running `atelier-server` process cannot accept or acknowledge a reply write from a client. An implementer of `atelier-t3ky` must either violate Scope or replace the server with a direct-store script that does not prove the `restore` criterion.

Move the HTTP-acknowledged server `SIGKILL` test to `atelier-tho0` (where the reply endpoint exists). If `atelier-t3ky` should also test SQLite WAL durability across `SIGKILL`, describe it accurately as a child process writing through the store module rather than a running server.

## Finding 4: Important: Sharing `~/.local/share/atelier-server/` between `install.sh` and the SQLite store breaks the `0700`/`0600` protection on WAL files

Recommendation: fix now

`architecture.md` places installed executables, wrapper scripts, and `app/` in `~/.local/share/atelier-server/` and also sets the store's default `data` directory to `~/.local/share/atelier-server` with "The directory is created with mode `0700` and the files with `0600`."

In the existing tree, `desk/service/install.sh` creates `$share` with `mkdir -p` (mode `0755` under a standard `0022` umask), and `desk/service/atelier-desk.service` sets no `UMask=0077`. When `atelier-server` later starts on a host installed by `install.sh`, `~/.local/share/atelier-server` already exists as `0755`, so `mkdir(data, 0o700)` leaves the directory `0755`. SQLite then creates `atelier-server.sqlite-wal`, `atelier-server.sqlite-shm`, and `VACUUM INTO` temporary files using the process umask (`0644`), leaving uncheckpointed card bodies and replies readable by other local users inside a `0755` directory even if the main `.sqlite` file is `chmod 0600`.

Update `architecture.md`, `atelier-uhu3`, and `atelier-t3ky` so that either the SQLite database and backups live in a dedicated `0700` subdirectory or both `install.sh` and the store enforce `chmod 0700` on the data and backups directories, `ts/service/atelier-server.service` sets `UMask=0077`, and the backup path `chmod 0600`s the `VACUUM INTO` temporary file before renaming it.

## Finding 5: Important: `install.sh`'s live dependencies and zero-repo config clash with `atelier-7am6`, `atelier-uhu3`, CI's `ts` job, and `loadConfig`

Recommendation: fix now

`atelier-uhu3` and `architecture.md` ("Rules for tests and checks") specify testing `install.sh` by setting `HOME` to a temporary directory and replacing `systemctl` with a stub. Checking `desk/service/install.sh` and `.github/workflows/ci.yml` shows four blockers with that plan:

1. When `$config` does not exist, `install.sh` runs `tailscale status --json`, which fails in CI and on any machine without Tailscale.
2. At the end of a run, `install.sh` polls `curl http://127.0.0.1:3780/api/repos` for 30 seconds. With `systemctl` stubbed, this hits a running host service on port `3780` (violating `architecture.md`'s rule "No test or manual check uses port `3780`") and fails on a `built_from` mismatch, or hangs 30 seconds and fails in CI.
3. `atelier-uhu3` requires the test to cover `install.sh` both with `desk/` absent and with `desk/` present, where `install.sh` runs `pnpm install --frozen-lockfile && pnpm build`. CI's `ts` job (`.github/workflows/ci.yml`) does not install `pnpm`, and `install.sh` also aborts if the checkout has uncommitted edits.
4. `atelier-7am6` requires `install.sh` to write no repository into a new configuration unless the caller names it, while `ts/packages/desk/src/config.ts` (`parseConfig`) refuses a configuration with `repos = []` and no `roots`, `program_repos`, `library_sources`, or `private_notes_file`. If `install.sh` allows creating a new config with no repository argument, it writes a config that the server refuses to load.

Specify in `architecture.md`, `atelier-7am6`, and `atelier-uhu3` that creating a new configuration requires at least one repository (or root) argument alongside `--caller`, and specify how the installer tests isolate `tailscale`, `curl`, `pnpm`, and the clean-checkout check (for example, running against a scratch checkout with stubbed `systemctl`, `tailscale`, `curl`, and `pnpm` on `PATH`, or documented test flags).

## Finding 6: Important: Card `reply` state transitions and `reply_id` UUID validation have ambiguous edge cases

Recommendation: fix now

Three normal-use cases in `architecture.md` ("Operations -> Reply") are underspecified and can diverge from LoR's behaviour or break export/import round-tripping:

1. **Retried reply after delivery:** `architecture.md` states both "The same `reply_id` again changes nothing" and "Refused when the card is settled and its reply was delivered (`already-replied`)." It does not say which rule wins when a settled card with delivered `reply_id = R` receives a retry of `POST /reply` with the same `R` (idempotent `200` versus `409 already-replied`).
2. **Replying to a manually settled card:** The refusal only names a card that is settled *and* whose reply was delivered. It does not state what `POST /reply` does on a card settled without a reply (`state = "settled"`, `reply_id = null`): refused with `card-settled`, accepted while leaving the card settled, or accepted and reopening it.
3. **`reply_id` format validation:** "The export and import file" requires `id` and `reply_id` to be UUIDs (and `atelier-hrym` rejects invalid rows on import), but "Operations -> Reply" does not validate `reply_id` as a lower-case UUID. Accepting a non-UUID `reply_id` over HTTP lets the server store rows that fail its own `import`.

State the precedence between same-`reply_id` idempotency and `already-replied`, the rule for `POST /reply` on a manually settled card, and lower-case UUID validation for `reply_id` on `POST /reply` (and `POST /delivered`) in `architecture.md`.

## Finding 7: Important: `atelier-uhu3` claims `desk`'s end-to-end fixtures test the renamed executable, which they never run

Recommendation: fix now

`atelier-uhu3`'s Ready for review states: "The web app's tests and its end-to-end fixtures pass against the renamed executable." In fact, `desk/playwright.config.ts` and `desk/e2e/helpers.ts` intercept every `/api/**` request in the browser and answer from `desk/e2e/fixtures.ts`; `pnpm e2e` never starts or invokes the server executable.

The scripts in this repository that actually invoke the built server binary by name are `ts/scripts/rehearse.ts` (run in CI's `ts` job) and `desk/live/action-is-a-record.ts` (which defaults to `ts/dist/atelier-desk` and is not run by CI).

Replace that Ready for review line in `atelier-uhu3` so it checks `ts/scripts/rehearse.ts` and `desk/live/action-is-a-record.ts` against `atelier-server`, separately from `desk`'s unit tests and fixture-backed Playwright suite (`pnpm test` and `pnpm e2e`).

## Finding 8: Useful: Clarify `atelier-server backup --config <file>` behavior on a missing or unmigrated database

Recommendation: defer

`architecture.md` ("Backup and restore") specifies `atelier-server backup --config <file>` as safe beside a running server, but does not say whether it must skip schema migrations, refuse a missing database file rather than creating an empty one, or prune backups past 14. Running a newer binary's `backup` subcommand that auto-migrates while an older `atelier-server` is still running would alter the live schema underneath it.

Note in `architecture.md` and `atelier-t3ky` that `atelier-server backup` opens an existing database without migrating or creating tables, exits non-zero if the database does not exist, and states whether it applies the 14-backup retention limit.
