---
schema: atelier.review
schema_version: 3
round: 1
commit: a2396808eaa721ce2abf76deff0a91a36b5a9b4d
reviewers:
- thread:delegated-task:command%3Amcp%3Aa4c04079-6d1f-4a04-ae8b-6f3b2454963b%3Adelegate-task%3A1061804a-53d6-4a59-aed8-dbf5772fa508
model: gemini-4-neon
verdict: changes
created_at: 2026-12-26T14:28:50.685Z
---

## Summary

I reviewed the mission packet for `atelier-w6hj` at `a2396808eaa721ce2abf76deff0a91a36b5a9b4d`: `mission.md`, `architecture.md`, `decisions.md`, all eight mission items (`atelier-v01w`, `atelier-kt87`, `atelier-z5cd`, `atelier-ey7h`, `atelier-zhj8`, `atelier-wyy7`, `atelier-kvsh`, `atelier-lb8m`), and the standalone follow-up `atelier-l358`. I checked each contract, assumption, file path, test, guard control, CI rule, and open item against the codebase at that commit. I could not check the live host or the `spadaval/t3code` fork at `271f7b58cd`, both of which are outside this repository. I did not read the other round-1 reviewer's file before forming this assessment and giving my verdict.

- **Complexity:** medium, because the plan removes a web app, four HTTP routes, core readers, and non-loopback binding across the server, core, installer, CI, and docs, sequenced behind one gate and one regression test.
- **Value:** high, because it delivers Sumeet's 26 December 2026 direction to retire `desk/`, drop unauthenticated network exposure, and remove the server's repository-write and private-file-read attack surface.
- **Risk of merging it:** medium, because it changes public HTTP routes, configuration parsing, systemd installation, and an irreversible host cleanup (`atelier-lb8m`), though it is gated behind `atelier-v01w`, guarded by a pre-deletion contract test, and backed up before deletion.

The value justifies the plan and its item breakdown, so I have no `Shrink:` or `Reject:` finding. Five `fix now` findings need changes before the plan merges: one impossible requirement in `atelier-wyy7` and `mission.md` (`untouched`) that breaks `programs.test.ts`, `cards-api.test.ts`, and `controls.ts`; a contradiction between `mission.md` (`frontend-requests`) and `atelier-kvsh` combined with a missing T3 stand-in in `atelier-kt87`; dead, unguarded push code left in `ts/packages/delivery/src/writes.ts` by `atelier-ey7h`; a missing `public-files.test.ts` update in `atelier-kvsh`; and a wrong clone-directory name (`<state>/clones` instead of `<state>/work-next`) in `architecture.md`.

## Finding 1: Critical: atelier-wyy7's loopback-only config breaks programs.test.ts, cards-api.test.ts, and controls.ts, contradicting untouched

Recommendation: fix now

`atelier-wyy7` requires `loadConfig` to refuse every non-loopback `listen` address (including `0.0.0.0` and `192.0.2.1`), while also requiring that the loopback checks for `/api/programs` and the cards paths have "their tests pass unchanged." `mission.md` (`untouched`) likewise requires that no item change what those tests assert. Both cannot hold on the current tree:

- `ts/packages/server/test/programs.test.ts:23` passes `listen: ["127.0.0.1:3780", "192.0.2.1:3780"]` to `parseConfig` inside its shared `desk()` helper, so every test in `programs.test.ts` will fail as soon as non-loopback `listen` addresses are refused.
- `ts/packages/server/test/cards-api.test.ts:571-573` ("on a listener that is not loopback a card path is an unknown route, even with the right token") starts a real `atelier-server` subprocess via `serve()` with `listen: ["127.0.0.1:0", "0.0.0.0:0"]`. Once `loadConfig` refuses `0.0.0.0:0`, that subprocess exits 1 and the test cannot run as written.
- `ts/packages/server/test/controls.ts:154` ("card routes on a loopback listener alone") relies solely on that test in `cards-api.test.ts` to catch removal of the `boundHost` guard in `server.ts`.

Update `atelier-wyy7` (Checklist and Scope) and `mission.md` (`untouched`) to allow updating those two test harnesses without weakening what they assert: drop `"192.0.2.1:3780"` from `programs.test.ts:23` (its tests already pass `boundHost` directly to `Desk.handle`), and change `cards-api.test.ts:571` to exercise the `boundHost` guard in-process (through `Desk.handle` or `serveDesk` bypassing `loadConfig`) so the defense-in-depth check in `server.ts` and `controls.ts:154` stay covered.

## Finding 2: Important: atelier-kvsh's message rewording contradicts mission.md's frontend-requests lock, and atelier-kt87 omits a T3 stand-in

Recommendation: fix now

Two parts of the plan conflict on what `atelier-kt87`'s test holds across the mission:

- `mission.md` (`frontend-requests`) states that "Across the mission its assertions change only to drop the three fields," and `Outcome` and `Out of scope` state that no kept route changes beyond the three fields. Yet `atelier-kvsh` instructs the implementer to replace "the Desk" in every user-facing server message (including error bodies) and states that "`atelier-kt87`'s test changes only where an error body's wording does."
- The wording `"the Desk"` does not appear only in non-200 error bodies. `ts/packages/server/src/threads.ts:20` sets `UNCONFIGURED = "T3 Code is not configured: the Desk's configuration has no [t3] table."` (and `ts/packages/server/src/t3.ts:156,299,340` have similar strings), which appears inside `t3.error` on 200 JSON responses for `GET /api/inbox`, `GET /api/repos/<repo>/missions/<id>`, and `GET /api/repos/<repo>/items/<id>` when `[t3]` is unconfigured or fails.
- `atelier-kt87`'s Ready for review checklist omits a T3 stand-in (`StandIn` in `ts/packages/server/test/t3-stand-in.ts`) from its fixture list ("at least one mission with items, one item with a review, one piece of news and one program source"). Without a T3 stand-in, request 14 (`GET /api/thread?id=<identity>&full=1`) returns 404 instead of 200 `ThreadInfo`, and requests 2, 9, and 12 return `UNCONFIGURED` in `t3.error`.

Add a T3 stand-in to `atelier-kt87`'s fixture requirement so request 14 holds a real 200 `ThreadInfo` and requests 2, 9, and 12 hold live T3 state. Reconcile `mission.md` (`frontend-requests`, `Outcome`, `Out of scope`) with `atelier-kvsh`: either explicitly permit the "Desk" to "server" wording changes in response error strings (and note `ts/service/notify-mail`'s `--subject "Desk: $title"` if user-facing mail subjects are included), or confine `atelier-kvsh`'s wording changes to log lines, loader refusals, and documents so no HTTP response body changes beyond the three fields.

## Finding 3: Important: atelier-ey7h leaves ts/packages/delivery/src/writes.ts dead and unguarded and leaves @atelier/server depending on @atelier/delivery

Recommendation: fix now

`atelier-ey7h` deletes `ts/packages/server/src/act.ts`, `act.test.ts`, `stop-forge.test.ts`, and the guard controls that test them, while putting `@atelier/delivery` out of scope ("Not in: `@atelier/delivery`'s forge adapter, which `atelier` itself uses"). That confuses `ts/packages/delivery/src/forge.ts` (which `atelier` uses) with `ts/packages/delivery/src/writes.ts` (`forgeWrites`, `ForgeWrites`, `PushRefused`, `CloseFailed`, `unattended`), which exists solely for the server's `act.ts`.

Across the workspace, nothing in `@atelier/delivery`, `@atelier/cli`, `@atelier/core`, or `@atelier/workflows` imports `writes.ts` or tests it. Its only callers are `ts/packages/server/src/{forge.ts,main.ts,act.ts}`, its only tests are `stop-forge.test.ts`, `act.test.ts`, and `contract.test.ts`, and its only guard controls are `ts/packages/server/test/controls.ts:65,66,75`. Likewise, `ts/packages/server/package.json` depends on `"@atelier/delivery": "workspace:*"` only for `writes.ts`. Leaving `writes.ts` behind after deleting its only callers, tests, and controls leaves unguarded push and PR-closing code in `@atelier/delivery` and an unused write-capable dependency on `@atelier/server`.

Include removing `ts/packages/delivery/src/writes.ts`, its re-export in `ts/packages/delivery/src/index.ts`, and the `@atelier/delivery` dependency in `ts/packages/server/package.json` in `atelier-ey7h` (keeping `ts/packages/delivery/src/forge.ts` untouched).

## Finding 4: Important: atelier-kvsh deletes docs/architecture/desk.md without updating ts/packages/cli/test/public-files.test.ts

Recommendation: fix now

`ts/packages/cli/test/public-files.test.ts:62` asserts that `docs/architecture/desk.md` is present among tracked files:

```ts
expect(files.map((f) => f.path)).toEqual(expect.arrayContaining(["docs/architecture/desk.md", "ts/packages/cli/test/public-files.test.ts"]))
```

`atelier-kvsh` deletes `docs/architecture/desk.md` and requires `ts/packages/cli/test/public-files.test.ts` to pass (CI's `changes` job also runs it on every pull request), but `atelier-kvsh`'s Scope omits `ts/packages/cli/test/public-files.test.ts`. Add `ts/packages/cli/test/public-files.test.ts` to `atelier-kvsh`'s Scope and checklist so it updates the assertion to `docs/architecture/server.md`.

## Finding 5: Important: architecture.md misnames the action clone directory as <state>/clones instead of <state>/work-next

Recommendation: fix now

`architecture.md` ("Today" and "Assumptions") states that `act.ts` commits in `<state>/clones` and asks `atelier-ey7h` to check that nothing else uses `<state>/clones`. In the tree at `a2396808eaa7`, `ts/packages/server/src/act.ts:77` defines `cloneDir = (state, name) => join(state, "work-next", name)`, and `docs/architecture/server.md:77`, `docs/upgrade.md:65,191`, and `docs/rust-differences.md:175` document `<state>/work-next/` (with the retired Rust service using `<state>/work/`).

Searching only for `clones` in `atelier-ey7h` misses `work-next/` references in the server and upgrade docs. More importantly, `atelier-lb8m` deletes `~/.cache/atelier-desk/` irreversibly after checking clones in the old state directory for unpushed commits; naming the wrong subdirectory risks checking only `clones/` and missing unpushed commits in `work-next/` or `work/`. Correct `architecture.md` to `<state>/work-next/` and have `atelier-lb8m` inspect every Git clone under the old state directory (`work-next/`, `work/`, and `clones/` if present).

## Finding 6: Useful: host-reads does not note that the final build's throwaway configuration must omit removed keys and non-loopback listeners

Recommendation: defer

`mission.md` (`host-reads`) and `atelier-lb8m` describe running the pre-mission build and the final build side by side "each with a throwaway copy of the host's configuration that names scratch `state`, `data` and token paths, fetching off." Because the host's pre-mission configuration contains removed keys (`app`, `embed_origins`, `url`, `private_notes_file`, `library_sources`) and a tailnet `listen` address (`architecture.md`, "The first host"), the final build will refuse that copy unchanged (`retired-keys`, `loopback-only`). State explicitly that the final build's throwaway copy omits the removed keys and that both copies replace `listen` with their spare loopback port.
