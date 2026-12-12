---
schema: atelier.item
schema_version: 3
id: atelier-c63p
title: 'Desk human actions on the TypeScript service: stop and plan go-ahead, record half'
status: in_review
mission: atelier-lbf7
labels: []
priority: medium
blocked_by:
- atelier-9gat
implementers:
- thread:delegated-task:command%3Amcp%3Ad19d7450-0ff9-4fb4-9851-f9d60f8195f3%3Adelegate-task%3A489ac0b4-1f97-450e-b170-3b5e04dad8f4
ready: null
trivial: null
caused_by: null
created_at: 2026-12-12T08:48:18.546790326Z
---

## Goal

Let the human act from the Desk on the TypeScript service through `@atelier/core`'s operations, with the authority and failure cases tested. The Rust Desk can only stop a proposed plan. The mission asks that plan authorization, human questions and the stop reach their decision makers (atelier-lbf7, success criteria).

## Done when

- [x] `POST /api/action` stops a proposed plan on its own branch, and an agreed mission on a backlog branch, with core's `drop`. The drop is written in the Desk's own clone and never in a served checkout. Landing an agreed mission's backlog branch is delivery's job and is out of scope. The forge side, pushing and closing the pull request, goes through a typed `Forge` interface that this item defines and tests with a stand-in. The stop is tested through to the committed record, including a mission that merged since the last fetch and a branch that moved.
- [x] The human records a plan's go-ahead from the Desk with core's `recordGoAhead`, under the configured caller, for the plan commit they read. The Desk shows what is still owed from `authorizePlan`'s standing.
- [x] Each refusal has a test that fails when its guard is removed: a missing app header or a foreign `Origin`, an unknown repository or record, an empty or multi-line reason, a caller who may not act, a stale branch, and core's `Refused` passed through with its conditions.
- [x] `docs/architecture/desk.md` describes each action, its request and response shapes, and what each writes.

## Scope

The record half only: pushing and closing pull requests waits on atelier-femt. Answering a needs-human question was split to atelier-r56m (lead, 2026-12-12), since no core operation writes an answer yet. The Desk app's controls for the new actions are in scope. Keep the Rust service working until atelier-k2if.

## Report

The human can now stop a mission and give a plan's go-ahead from the TypeScript Desk. Both actions run core's own operation in the Desk's own clone and are published through a typed `ForgeWrites`. The installed `GitHubForge` has no writes until atelier-femt, so on a real host both actions are still refused, changing nothing, and the page offers neither.

### What changed

- `ts/packages/desk/src/act.ts` (new) implements both actions. `stop` drops a proposed plan on its branch, or an agreed mission on `backlog/drop-<id>`, with core's `drop`. `authorize` records the go-ahead with `recordGoAhead` for the commit the page showed.
- The Desk's clone is `<state>/work-next/<repo>`, apart from the Rust service's `work/`. Before each action it is fetched with `--prune`, its local branches are deleted and its HEAD is detached at the forge's base, so leftovers from an earlier attempt never count.
- Sessions run as core's `human`. A go-ahead names the configured `caller`, with no relay. The request never carries an identity; a `caller` or `from` field is 422 (lead, 2026-12-12).
- `src/forge.ts` adds `ForgeWrites` (`push` without force, `closePullRequest`) as the optional `Forge.writes`.
- `src/server.ts` routes `POST /api/action` to the actions, one at a time. It answers 415, 400 and 422 for bodies that are not actions, 400 for a bad ID and 404 for an unknown repository. The mission page sets `can_stop` from whether the service can publish, and `can_authorize` on a proposed plan's page. Where the go-ahead stands comes from the plan change's served standing (atelier-uzmq), to which this adds `head`, the commit a go-ahead now is for. A refusal by core also carries its `conditions`.
- The app (`desk/src/components/Actions.tsx`, `desk/src/lib/goAhead.ts`) adds a go-ahead control that shows what is owed, the human's own decision first. An agreed mission gets a stop form when `can_stop` is true. Pages from the Rust service are unchanged, since they carry neither field.
- Docs: `docs/architecture/desk.md` (On the TypeScript service), `ts/README.md` (The human's actions), `docs/product/desk.md` and `desk/README.md`.
- Filed on this branch at the lead's direction: atelier-r56m, answering a needs-human question (no core operation writes an answer yet), and atelier-kmb9, labelled `needs-human`, on whether the go-ahead and stop need a confirmation a local agent cannot produce.

### Evidence for each line

1. The stop, in `ts/packages/desk/test/act.test.ts`, describe "the stop":
   - A proposed plan's drop is on the bare forge's branch. Its record equals the one core's `drop` writes in another clone. The pull request is closed with the caller and reason. The served checkout's HEAD, local branches and status are unchanged, and the commit is in `<state>/work-next/<repo>`.
   - An agreed mission is dropped on `backlog/drop-t-m1`, pushed, with the forge's base unchanged; the page then reads `stop_pending` with `stop_on`.
   - "merged since the Desk last fetched" is refused, and nothing changes.
   - "a branch that moved on the forge after the Desk's clone read it" is a push refused without force, so the forge keeps the other commit.
2. The go-ahead, in describe "the go-ahead":
   - The line reads `Go-ahead from ada for the plan at <commit>, <time>: <words>` with no relay. Before it, the plan's served standing says `missing` and lists a human decision as owed. After it, `covered`, with only others' requirements owed.
   - Stale commit, and a move between the fetch and the push, are both refused.
3. Refusals:
   - Each case in "refusals change nothing" and "only the app acts" checks that the forge's refs, the served repository's refs and its checkout are unchanged.
   - Cases: a missing or wrong header, a foreign or `null` Origin, GET and PUT, 415, 400 and 422 bodies, a bad ID, an unknown or `../` repository, an unknown mission or plan, an item ID, an empty or two-line reason or direction, a short commit, a mission stopped or done, a go-ahead for an agreed mission, no forge remote, a plan the forge lacks, no forge writes, and a caller who reviewed the plan.
   - Core's `Refused` passes through as a `self review` condition with `resolver: human, decision: true`.
   - `bun test/controls.ts` removes each of 44 guards in turn (23 of them new) and reports every one caught.
4. `docs/architecture/desk.md`, "On the TypeScript service", gives both requests, the response with `conditions`, `can_authorize` and the standing's `head`, the status codes, and a table of what each action writes and where.

Commands run here:

- `bun run typecheck`, and `bun test` from `ts/`: 358 pass, 1 skip.
- `bun test/controls.ts`: all 59 guards caught.
- `pnpm typecheck` and `pnpm test` in `desk/`: 88 pass.

Left to CI: `pnpm e2e`, the extension's Chrome run and the Rust jobs.

### Round 2

- 1-bdex.1: the go-ahead form now remembers the plan commit it was opened for and sends that one. When the page reads a newer plan while the form is open, the form closes, nothing is sent, and the go-ahead is offered again. A result is shown only while the page reads the plan it concerns, so a later stale go-ahead offers the button again. The rule is `goAheadView` in `desk/src/lib/goAhead.ts`, which the control renders from, tested in Vitest across both updates. There is no Playwright spec for it, because e2e does not run on this host.
- 1-bdex.2: the configured caller's review is now checked on the plan as the Desk's clone fetched it from the forge, not on the served repository's read. The served-side copy of the check was redundant, so it is removed. The new regression has a review that exists only on the forge and refuses, changing nothing. The negative control is now for the fresh check.
- 1-bdex.3 (defer) is atelier-fgsm, which the reviewer filed.
- Merging master brought in `repository-checks.test.ts`, which copies what `ts/` reads from outside it. It listed `desk/src/lib/goAhead.ts` then; the next merge removed that dependency.

### Merging master after atelier-78a5 and atelier-uzmq

- `POST /api/action` is now tracked from arrival with `POST /api/sessions`, in one set. Stopping the service refuses new requests of both kinds with 503 and waits for every accepted one, so a stop cannot cut off an action between its commit and its push. Tested in act.test.ts ("stopping the Desk waits for an action it accepted"), with a control that stops tracking actions.
- This branch's `authorization` field is gone. It duplicated atelier-uzmq's served plan standing, so the app now reads `go_ahead` and `requirements` from the standing of the plan's own plan change, which gains `head`, and the page keeps only `can_authorize`. `AuthorizeAction`, `MissionPageServed.can_authorize` and `head` are in `desk/src/served.ts`. A Rust page carries none of them and offers no go-ahead, as before.
- `ts/` no longer imports `desk/src/lib/goAhead.ts`, so `repository-checks.test.ts` needs no entry for it.

### Limits

- On a single-user host, any local process that can reach the Desk on loopback, or run the CLI with `--thread human`, can record the human's go-ahead or a stop. The header and Origin checks keep out browsers and other sites, not local agents. This is stated in `ts/README.md` and `docs/architecture/desk.md`, and the decision is atelier-kmb9.
- "A caller who may not act" is tested as a configured caller who reviewed the plan, refused by the Desk, and as the human who reviewed it, refused by core. Core's own actor checks never refuse the Desk, because it acts as `human`.
- An agreed plan's amendment gets no go-ahead from the Desk; that is refused with the command to run in a checkout.
- The agreed mission's backlog branch gets no pull request. Landing it is delivery's.
- `ForgeWrites.push` maps directly onto delivery's `pushBranch` (`ts/packages/delivery/src/push.ts`), for atelier-femt.

### Responses

- 1-bdex.1: fixed in 9d55bdb716e19baf652ba08c70342f25f5163220
- 1-bdex.2: fixed in 0b66a646ce39e52b65402247452fec4bbc560a0e
- 2-kzj3.3: fixed in 6aa96847d173b66f7d033bbfad81d8748858ff9e
