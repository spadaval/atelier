---
schema: atelier.item
schema_version: 3
id: atelier-femt
title: 'Desk stop reaches the forge: push the drop and close the pull request'
status: approved
mission: atelier-lbf7
labels: []
priority: medium
blocked_by:
- atelier-c63p
- atelier-00p7
implementers:
- thread:delegated-task:command%3Amcp%3Afd209648-f0eb-4e82-bb45-9c6039ffed64%3Adelegate-task%3Aa3fac6a2-eb41-4f55-ab45-8382251388eb
ready: null
trivial: null
caused_by: null
created_at: 2026-12-12T08:48:18.662886486Z
---

## Goal

Carry the Desk's stop to the forge: push the drop and close the plan's pull request, through the forge adapter delivery provides (atelier-00p7), so a stop reaches both the record and the forge state.

## Done when

- [x] The `Forge` interface from atelier-c63p is implemented on the delivery forge adapter. A stop pushes the drop without force and closes the branch's pull request with a comment naming the caller and the reason.
- [x] Tests against a controlled transport cover a push the remote refuses, a branch with no pull request, a `gh` failure that the response names with the command that finishes the stop, and a plan that merged in the meantime.
- [x] The page shows a stop as pending until a pull-request list read with the drop fetched confirms it, as the Rust service does (`docs/architecture/desk.md`, The stop). `desk/live/action-is-a-record.ts` passes against this service.

## Scope

Blocked by atelier-2463 in place of atelier-00p7, which is still proposed on atelier-2463's branch. Point the blocker at atelier-00p7 once it is on the base.

## Report

A stop from the TypeScript Desk now reaches the forge. The drop is pushed under a lease and the plan's pull request is closed with who stopped it and why. If the close fails part way, sending the stop again finishes it by reading Git and the forge, with nothing kept of what the first attempt meant to do. The installed `atelier-desk-next` now has forge writes, so `can_stop` and `can_authorize` turn on where a forge remote exists, and the go-ahead's push uses the same lease.

### What changed

- `ts/packages/delivery/src/writes.ts` (new) is `forgeWrites(forge)`, which implements the Desk's `ForgeWrites` on delivery's forge adapter.
  - `push` first checks that the commit descends from the tip the clone read. It then runs `git push --force-with-lease=refs/heads/<branch>:<tip>`, or an empty lease for a branch that must not exist yet. The push never forces. A branch that moved in either direction on the forge, or appeared there, refuses with `PushRefused` and changes nothing.
  - `closePullRequest` names the repository with `forgeOf` from the configured remote URL. It finds the open pull request with `openPullRequest` and closes it with core's `closePullRequest`. It returns the number, or null when the branch has none. Any failure is `CloseFailed`.
- `ts/packages/desk/src/forge.ts` now re-exports `ForgeWrites` from delivery, and `@atelier/desk` depends on `@atelier/delivery`. `main.ts` wires `forgeWrites(gh)` with the configured `gh`.
- `ts/packages/desk/src/act.ts`:
  - The clone now takes the remote URL as configured (`git config remote.<r>.url`) rather than `remote get-url`, which applies `insteadOf`. It also copies the served repository's local `url.*.insteadOf`/`pushInsteadOf`. So the forge is named by the URL the served repository names, and is reached the same way.
  - `publish` pushes leased on `Done.written.before`. When there is no open pull request, or the push loses its lease, it checks whether the plan's tip is now on the forge's base. A plan that merged meanwhile is answered 500, naming where its drop is.
  - A `gh` failure answers `done`, with the error and `gh pr close <branch> --comment "<comment>"`.
  - New `finish`: a stop of a plan that the served repository reads as dropped on its own branch reads the forge again. It closes the open pull request when the forge's branch holds the drop and the plan is not on the base. It refuses as stopped already when there is no open pull request, and refuses when the forge no longer holds the drop.
- `desk/live/action-is-a-record.ts` gained `--next`. It runs `ts/dist/atelier-desk-next` with the served remote named `https://github.com/scratch/<slug>.git` and sent to the bare copy by the clone's own `insteadOf`. Every other GitHub URL is sent nowhere. The `gh` stand-in also answers the REST lookup and `pr close 1 --repo ...`.
- Docs: `docs/architecture/desk.md` (On the TypeScript service) and `ts/README.md` (The human's actions, differences from Rust, Not yet here).

### Evidence for each line

1. Forge interface on the delivery adapter: `forgeWrites` in `writes.ts`. `ts/packages/desk/test/stop-forge.test.ts` checks it through `POST /api/action` against `FakeGitHub` (a `gh` transport over a local bare repository).
   - "from the request to the remote branch and the closed pull request" checks that the drop is one commit on the plan's tip on the bare remote. It checks that #1 is `CLOSED` with the comment `Stopped from the Desk by ada: Not now.` and that the call was `gh pr close 1 --repo github.com/t/t --comment ...`.
   - The existing `act.test.ts` now runs on these real writes rather than a stand-in. That covers the agreed mission's backlog branch, the go-ahead's push, and the push refused for a branch that moved forward.
   - Lease cases: a plan branch rewound on the forge, and a backlog branch that appeared, are each refused (500) although a plain push would have been a fast-forward. A push of a non-descendant is refused before Git is asked.
2. Controlled-transport cases, all in `stop-forge.test.ts`:
   - The remote refuses the push (a `pre-receive` hook): 500 naming the refusal, with the forge, its pull requests and the served repository unchanged.
   - A branch with no pull request: "stopped once pushed", with no close call.
   - A `gh` failure: `done`, whose text names `gh pr close t-p9 --comment "..."`. The stop sent again closes #1. A third send is refused with nothing changed. While the failure lasts, sending it again is refused with the command in `next`. Once the forge no longer holds the drop, sending it again is refused.
   - A plan that merged meanwhile: before the clone read it (existing `act.test.ts` case, refused). After it read it, with the branch deleted (lease lost) or kept (no open pull request): 500 "merged on origin", and nothing closed.
3. The page: in the first test, the page is `stopped` only after the action's own fetch read a list with the drop fetched. In the `gh` failure test it is `stop_pending` after the push. After the pull request is closed by hand it is still `stop_pending`, because no list has been read since. It turns `stopped` once the finishing stop's fetch reads the list. `node desk/live/action-is-a-record.ts <this checkout> --next --atelier <installed atelier>` passed: one commit each, same message, paths and record as `atelier drop`, `pr close 1 --repo github.com/scratch/atelier --comment ...`, the page reads "Stopped" with no Stop button, and there are no page errors. With `--differ` it failed on the record line, as it should.

Commands run here: `bun run typecheck` and `bun test` in `ts/` gave 449 pass, 3 skip, 0 fail. `pnpm typecheck` and `pnpm test` in `desk/` gave 88 pass. For negative controls, I added 10 guards to `ts/packages/desk/test/controls.ts` and ran each one alone: all 10 were caught. The full controls script is left to CI's `ts` job.

### Limits

- The page offers no button to send a stop again while it is `stop_pending`. The answer and the pending note name the `gh pr close` command, and resending through the route finishes the stop. A retry button is an app change I left out.
- The finishing stop's comment names the caller and reason of the request that finishes it, not the reason recorded by an earlier drop.
- A plan that merges on the forge after the push and before the close, with its branch kept, leaves the drop on that branch. It then reads as an agreed mission's pending stop, and the answer is 500 saying so.
- Before this change the Desk's clone took `remote get-url`, which had already applied `insteadOf`. It now takes the configured URL plus the served repository's local rewrites. Global rewrites apply as before, since the service runs as the same user.

### Round 1

Both findings held.

- 1-7avh.1: the command that finishes a stop now quotes the branch and comment each as one single-quoted POSIX word (`ghCloseCommand` in `act.ts`). In "the command that finishes a stop" (`stop-forge.test.ts`), the reason has `$HOME`, `$(...)`, double and single quotes, a backslash and a tab. The test runs the printed command through `sh -c` with a stand-in `gh` and checks that the exact comment arrives as one argument.
- 1-7avh.2: the push now runs with `unattended()` (`GIT_TERMINAL_PROMPT=0`, and `GIT_SSH_COMMAND` set to `ssh -o BatchMode=yes` unless the environment names its own). "the push runs unattended" pushes to an `ext::` remote whose helper records its environment, with and without a `GIT_SSH_COMMAND` given.
- Both are new guards in `controls.ts`, and removing either one fails a test.
- CI's `ts` job then hit its 20-minute limit in `bun test/controls.ts`, with every guard caught up to that point. Each of the 71 guards reran the whole Desk suite (about 19s), which came to about 23 minutes. The script now runs `bun test --bail`, since one failing test catches a guard. All 71 are still caught, and a full local run takes 11m41s.

### Responses

- 1-7avh.1: fixed in 4005d915f06c6054aa107478b50de50a2f30f0dc
- 1-7avh.2: fixed in 4005d915f06c6054aa107478b50de50a2f30f0dc
