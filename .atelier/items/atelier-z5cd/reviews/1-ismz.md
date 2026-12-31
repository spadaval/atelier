---
schema: atelier.review
schema_version: 3
round: 1
commit: fb6182fd649b6b24893068495b03bf60818249fb
reviewers:
- thread:delegated-task:command%3Amcp%3A0c9a69eb-b9f3-4e00-bede-fbc231132f15%3Adelegate-task%3A7449518f-d2f6-42ab-854d-38675be764d4
model: null
verdict: approve
created_at: 2026-12-31T00:59:17.770Z
---

## Summary

- **Complexity:** medium. Combines four deletion items across `desk/`, `ts/packages/server`, `@atelier/core`, `@atelier/delivery`, CI, the installer, examples and docs, with small, localized new logic (`REMOVED` keys and the loopback check in `config.ts`, `kept()` in `news.ts`, and `markdownCitations` moved into `ts/examples/decision-notes/notes.ts`).
- **Value:** high. Retires the web app, removes every write, T3 launch and outside-record file reader from `atelier-server`, and locks the unauthenticated read API to loopback.
- **Risk of merging it:** medium. Hosts with any of the seven removed configuration keys or a non-loopback `listen` address will refuse to start until edited, and custom `[notify] command` scripts lose their third argument; every failure is explicit and cheap to revert.

I read `git diff origin/master...fb6182fd649b -- . ':!desk'`, the four item records (`atelier-z5cd`, `atelier-ey7h`, `atelier-zhj8`, `atelier-wyy7`), the mission's `architecture.md` and `decisions.md`, and the full current `ts/packages/server/src/config.ts`, `ts/packages/server/src/news.ts`, `ts/packages/server/src/server.ts`, `ts/service/install.sh`, `ts/packages/server/test/config.test.ts`, `ts/packages/server/test/controls.ts` and `ts/atelier-component.toml`.

What I verified:

- **`atelier-z5cd`:** `git ls-files desk` and `git ls-files ts/packages/server/test/no-desk-dependency.test.ts` are empty. `.github/workflows/ci.yml`, `scripts/ci-jobs.sh`, `scripts/ci-jobs.test.sh`, `ts/packages/cli/test/dogfood.test.ts` and `.atelier/config.toml` drop `desk` and agree. Paths outside `/api/` and `GET /api/embed` answer 404 with `{"error":"No such route."}` after the Host check; `appFile` and `EmbedResponse` are gone. `app` and `embed_origins` are refused by name before the unknown-key check. `ts/service/install.sh` builds and installs only `atelier-server`, `t3` and `notify-mail`, uses no `pnpm`, and writes neither key. Every tracked mention of `desk/` outside `.atelier/` (excluding `atelier-desk/`) matches the Report's list, and the five named documents have no `desk/` links or commands. `CHANGELOG.md` covers the removal.
- **`atelier-ey7h`:** `act.ts`, `sessions.ts`, `act.test.ts`, `stop-forge.test.ts`, the action/session API types and their 48 guard controls are deleted. `POST /api/action` and `POST /api/sessions` answer 404 with and without `x-atelier-desk: 1`. `ts/packages/delivery/src/writes.ts` and its export are gone, `@atelier/delivery` is out of `ts/packages/server/package.json` and `ts/bun.lock`, and `ts/packages/delivery/src/forge.ts` is unchanged. Grepping `ts/packages/server/src/` confirms no write, push, commit, PR close, `orchestration:operate` scope, or `t3_thread_launch` remains (only `orchestration:read`, `t3_thread_list`, `t3_thread_read`, and card `t3_thread_id`). `can_stop`, `can_answer` and news `link` are removed from API types, `read.ts`, `server.ts`, `news.ts`, and only the four marked lines are deleted in `ts/packages/server/test/frontend-requests.test.ts`. `News` loads an older `news.json` with `link`, notifies nothing twice, strips `link` on save, and invokes `[notify] command` with two arguments; `ts/service/notify-mail` and its test match. `url` and `[t3] session_message` are refused by name, and stopping still revokes the T3 read token.
- **`atelier-zhj8`:** `POST /api/private-notes` and `POST /api/library` answer 404 after the Host check on loopback. Their server files, tests and API types, core's `library.ts`, `private-notes.ts`, `private-notes-fs.ts` and tests, `ts/examples/library/`, `ts/examples/private-notes/` and `docs/architecture/private-notes.md` are deleted. `markdownCitations` moved into `ts/examples/decision-notes/notes.ts`, allowing `mdast-util-from-markdown` to leave `@atelier/core`, while `project-links.ts` and `atelier open` stay intact. `private_notes_file`, `library_sources` and `library_origins` are refused by name, and a config naming no repo, root or program source is still refused. `docs/design.md` ("Tried and removed") records the removal and reason, and `CHANGELOG.md` names the keys to delete.
- **`atelier-wyy7`:** `config.ts` accepts only `127.0.0.1:<port>` and `[::1]:<port>` in `listen` (default `127.0.0.1:3780`) and refuses wildcards, other `127.` addresses, IPv4-mapped IPv6 and routable addresses by name. `ts/service/install.sh` rejects `--listen` as unknown and writes `listen = ["127.0.0.1:3780"]`. `ts/service/atelier-server.service` drops the network-address wording and keeps `Conflicts=atelier-desk.service` and `UMask=0077`. The loopback checks in `Desk.handle` for `/api/programs` and cards paths are untouched, and `ts/packages/server/src/{programs,cards,cards-api,cards-file,cards-token,store,database,backup}.ts` have zero diff. `docs/architecture/server.md`, `docs/upgrade.md` and `CHANGELOG.md` document removing network addresses and reaching the server over T3 Code's tunnel.
- **Checks run directly:**
  - `bun install --frozen-lockfile` and `bun run typecheck` in `ts/`: pass.
  - `bash scripts/ci-jobs.test.sh`, `bash ts/service/notify-mail.test.sh`, and `atelier check`: pass.
  - All 13 test files in `ts/packages/server/test/` (including `frontend-requests.test.ts` 20/20, `config.test.ts`, `desk.test.ts`, `news.test.ts`, `t3.test.ts`, `programs.test.ts`, `contract.test.ts`, `cards-api.test.ts`, `cards.test.ts`, `cards-file.test.ts`, `store.test.ts`, `restore.test.ts`, `failures.test.ts`), run sequentially: all pass.
  - CLI, core and examples tests (`service-install`, `dogfood`, `public-files`, `open`, `feed`, `project-links`, `decision-notes/notes`, `examples/examples`) and `bun examples/run.ts` (9/9 sections): all pass.
  - `bun scripts/rehearse.ts` in `ts/` (without `--rust`): exit 0, server step reads only.
  - Running `bun packages/server/src/main.ts --config <tmp>` on temporary configs with the six top-level removed keys, `[t3] session_message`, and a non-loopback `listen` address: exit 1 with the expected messages.
  - Verified all 80 remaining guard patterns in `ts/packages/server/test/controls.ts` match their source file uniquely, and verified in a throwaway clone that removing the guard for `"card routes on a loopback listener alone"` fails `test/cards-api.test.ts` on the loopback assertion.
  - Checked all relative Markdown file links and `#heading` anchors outside `.atelier/`: zero broken links introduced (only the three pre-existing template links under `ts/examples/decision-notes/`).

What I could not check: the full `ts/` test suite, all 80 guard controls end-to-end, delivery/CLI guard controls, evals, and CI runs (left to CI). No live host or real home directory was touched.

No findings. Ready to merge.
