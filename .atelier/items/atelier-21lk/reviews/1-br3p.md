---
schema: atelier.review
schema_version: 3
round: 1
commit: 290f6724adc73e5a181d1806e5317e115a5ba5fb
reviewers:
- thread:delegated-task:command%3Amcp%3Acc3e9c72-8ee4-48fe-9551-6a249e25d4af%3Adelegate-task%3A2c83a01a-bc62-4fc9-843b-c04ae602fb29
model: null
verdict: approve
created_at: 2026-12-31T22:15:47.789Z
---

## Summary

- **Complexity:** medium. Adds a nested `atelier-server` component and a 112-line threat model, updates `reviewStandards` in `ts/packages/cli/src/components.ts` to list kinded `docs` documents, and corrects six declared documents and tests.
- **Value:** high. Satisfies mission `atelier-a7yt`'s **adopted** criterion for this repository and closes the gap where a `threatModel(...)` declared in `docs` was never shown in the review brief.
- **Risk of merging it:** low. The code change is confined to review-brief formatting (`reviewDocuments` and `standardLines`), `atelier.ts` uses no field the installed 0.13.0 binary refuses, and a revert cleanly undoes the change.

The value is worth the complexity and risk. No unnecessary complexity, speculative scaffolding, or private repository details appear in the diff.

### What was checked and how

Read the full diff `master...290f6724adc7`, `.atelier/items/atelier-21lk/item.md`, and `.atelier/missions/atelier-a7yt/{mission,decisions,architecture,notes}.md`.

- **Threat model (`docs/architecture/server-threat-model.md`) against code and Git records:**
  - Every claim under `What stands in the way` checked out against `ts/packages/server/src/` (`config.ts`, `server.ts`, `cards-token.ts`, `cards-api.ts`, `cards.ts`, `cards-file.ts`, `store.ts`, `backup.ts`, `database.ts`, `read.ts`, `programs.ts`, `fetch.ts`, `forge.ts`, `senders.ts`, `t3.ts`, `threads.ts`, `news.ts`, `history.ts`, `main.ts`, `entry.ts`), `ts/service/` (`atelier-server.service`, `install.sh`, `t3`, `notify-mail`), `ts/packages/core/src/` (`trust.ts`, `base.ts`, `project.ts`, `repository.ts`, `lifecycle.ts`, `git.ts`, `forge.ts`), `ts/scripts/build.ts`, and `ts/packages/cli/src/send.ts`:
    - Loopback-only `listen` (`socket` in `config.ts:91-97`, `main.ts:39-47`).
    - `Host` check returning 403 before path inspection (`server.ts:323-328`).
    - `read_origins` defaulting to empty, rejecting `*` and `null`, and limiting cross-origin reads to `integrationRead` (`config.ts:154-162, 232`; `server.ts:69-98, 338-344`), excluding document, program, and card routes.
    - Non-card routes answering only `GET` and `HEAD`, and fetching only on the timer (`server.ts:346-349, 403, 735-747`; `main.ts:75`).
    - Card bearer token read only from `Authorization`, compared by SHA-256 digest with `crypto.timingSafeEqual` before route lookup or body read, created randomly at mode `0600`, refusing `mode & 0o066`, with no CORS or preflight headers (`cards-token.ts:19, 29, 38-40`; `cards-api.ts:110-116`; `server.ts:337`).
    - Card database and backups directories set to `0700` and database, `-wal`, `-shm`, and backup files set to `0600` on every start (`store.ts:27-35`; `backup.ts:46`).
    - Request values validated and never turned into shell commands or disk paths: repo lookup among served repos (`config.ts:294-303`), ID and 40-hex commit patterns (`server.ts:36-41, 471`), integer PR number (`server.ts:649`), normalized `.md` path read from commit blob (`server.ts:43-53`; `read.ts:684-691`; `git.ts:169-177`), and argument-list process spawning throughout (`git.ts`, `forge.ts`, `t3.ts`, `news.ts`, `senders.ts`, `project.ts`).
    - Repository code (`atelier.ts`) running only with `atelier trust` or `ATELIER_TRUST_EXTENSIONS=1`, always at base tip via `openRepository` and `projectAtBase`, never a branch, in a child killed after `LOAD_SECONDS = 10`, invalidated on `atelier.*` config changes via `Desk.commits()`, compiled with `--no-compile-autoload-dotenv` and `--no-compile-autoload-bunfig`, and skipped by `/api/programs` (`trust.ts`, `base.ts`, `project.ts`, `repository.ts`, `server.ts:166-199`, `ts/scripts/build.ts:43-44`, `programs.ts`).
    - Neither token logged or returned; T3 token issued with scope `orchestration:read` and TTL `1h`, stored in `#secret` in memory, and revoked in `Desk.close()`; snapshot receiver credential read only by `ts/packages/cli/src/send.ts:32` (`t3.ts`, `threads.ts`, `main.ts:83`, `senders.ts`).
  - Every claim under `Not defended` checked out: loopback accessible to any local user except cards, owner processes able to read token/database and edit config commands, remote base tip preferred unless local base is strictly ahead (`base.ts:81-84`) with unconfined child execution, `read_origins` trust, arbitrary full commit IDs readable on `/api/repos/<repo>/doc`, uncleaned errors outside `/api/programs` and `/api/v1/cards`, unbounded `Desk.cache` with no rate limit and unit caps (`MemoryMax=1G`, `CPUQuota=100%`, `Restart=on-failure`, `StartLimitIntervalSec=0`), and unencrypted SQLite database with backups on the same disk.
  - All five cited decisions (`atelier-wyy7` 2026-12-30, `atelier-tho0` 2026-12-26, `atelier-ey7h` 2026-12-30, `atelier-tho0` 2026-12-26, `atelier-u50w` 2026-12-31) exist in `.atelier/items/`, `docs/design.md`, and Git history with matching dates and reasons.
  - Could not verify from this repository: T3 Code's tunnel sign-in and loopback arrival (lives in `spadaval/t3code`), and live exploit attempts against a running server.
- **Other document corrections and `server.md`'s `Decisions` section:**
  - Verified all edits in `docs/architecture/server-api.md` (cache key includes `atelier.*`), `docs/architecture/server.md` (`/api/programs` trust exception and threat model link), `docs/design.md` (2026-12-24 first-host date in `atelier-en75`, `server/src/history.ts` commit-subject parsing, `x-atelier-desk` removal in `atelier-ey7h`, new `atelier-21lk` decision row), `docs/product/agent-factory.md` (`latest` reviewer seat in `ts/packages/workflow/src/bundled.ts:116`), `evals/agent-factory/README.md` (four numbered questions already present; six `conditional-*` scenarios and `run.py conditional-logic` verified in `evals/agent-factory/`), `ts/README.md`, `docs/product.md`, and `AGENTS.md`.
  - The new `Decisions` section in `docs/architecture/server.md` is worth keeping rather than replacing with custom headings. It is 17 lines long, true, and collects the server's five non-security invariants where a reviewer of `atelier-server` reads them without hunting through the 2,400-line `docs/design.md`.
- **Nested `atelier-server` component:**
  - Valid under `docs/product.md`, "Components" ("Components may nest and overlap"). A change under `ts/packages/server/` or `ts/service/` selects `agent-factory-evals`, `atelier-server`, and `atelier-ts`; a change to `docs/architecture/server.md` selects `atelier-server` and `atelier-ts`. `scripts/ci-jobs.sh` runs `ts=true` for all of these, and `dogfood.test.ts` checks the invariant (`touched.includes(SERVER) && !c.jobs.has("ts")`). Leaving core's trust and build files out of `watch` is noted as a deferred finding below.
- **Review brief (`ts/packages/cli/src/components.ts`):**
  - `reviewDocuments` deduplicates paths across `review.docs` and `docs` and preserves declared kinds (`design`, `threat model`, or joined with `and`). `dogfood.test.ts` and `components.test.ts` confirm that a server change names `threat model: git show <base>:docs/architecture/server-threat-model.md`, a CLI-only change does not, a path in both lists appears once with its kind, and a missing `docs` file is reported as missing. Running `bun packages/cli/src/main.ts brief atelier-21lk` from the branch printed both kinded documents for the added `atelier-server` component.
  - Including `docs`-only documents in the `This branch edits review policy` line is right: `server-threat-model.md` is declared only in `docs` and directly governs how server reviews weigh findings, so edits to it must be flagged to reviewers; treating `design` documents the same way matches `review.docs` (such as `ts/README.md`) without a special case.
- **Report evidence (`atelier check` and `atelier docs` from branch source):**
  - `bun packages/cli/src/main.ts check` matched the Report verbatim: `Every record reads.`, `The atelier.ts of the checkout is valid (3 components).`, `The 6 documents it declares hold: headings and links.`
  - `bun packages/cli/src/main.ts docs` showed `Nothing in ... has changed since.` for all 6 declared documents (with 1 watched-only change on `agent-factory-evals` from commit `04bed51db` on this branch, which collapses into the single merge commit on `master`). None of the six documents was touched merely to reset its count; each had real corrections or new content.
- **Checks run (one process at a time in `ts/` after `free -m`):**
  - `bun install --frozen-lockfile`, `bun run typecheck` (pass)
  - `bun packages/cli/src/main.ts check`, `docs`, `brief atelier-21lk`
  - `bun test packages/cli/test/dogfood.test.ts` (7 pass)
  - `bun test packages/cli/test/public-files.test.ts` (3 pass)
  - `bun test packages/cli/test/components.test.ts` (43 pass)
  - `bun test packages/cli/test/docs.test.ts` (40 pass)
  - `bun test packages/server/test/restore.test.ts` (8 pass)

### What was not checked

- The application repository's pull request and commit `5cc4643` (private repository outside this review's access).
- Full `bun test` suite, `guide.test.ts`, `bun run build`, `controls.ts`, live server execution, and active attack probes against the threat model.

## Finding 1: Useful: `atelier-server` does not watch core's trust, base-resolution, or build files that its threat model relies on
Recommendation: defer
Dropped by thread:delegated-task:command%3Amcp%3A9013d065-197d-477a-ac48-6905721a0c73%3Adelegate-task%3Aaae31e2f-f83d-4972-bff2-6d7bd55248a2: Fixed on the item's branch in 1c6670442 before it merged; respond could not record that for a deferred finding (atelier-1xsq)

`atelier.ts:52-54` leaves every imported package out of `atelier-server`'s `watch`, and `docs/design.md:2397` justifies this by saying watching files such as clone trust "would name it on much of the command's work". Watching all of `ts/packages/core/` or `project.ts` (which also holds the `atelier.ts` schema) would indeed fire on unrelated CLI work, but three narrow files directly enforce stated defences in `docs/architecture/server-threat-model.md` (lines 49-56 and 95-99) and rarely change: `ts/packages/core/src/trust.ts`, `ts/packages/core/src/base.ts`, and `ts/scripts/build.ts` (`build.ts` has four commits in its entire history, three of them server/build work and the fourth adding `--no-compile-autoload-dotenv` and `--no-compile-autoload-bunfig`). Today, a change that drops those build flags or weakens `trusted()` or `baseNamed()` does not show `server-threat-model.md` to its reviewer. Adding those three paths to `atelier-server`'s `watch` (and updating `dogfood.test.ts` for `ts-build`) would close that blind spot without firing on ordinary command changes.
