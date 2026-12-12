---
schema: atelier.item
schema_version: 3
id: atelier-r56m
title: Answer a needs-human question from the Desk through a core answer operation
status: approved
mission: atelier-lbf7
labels: []
priority: medium
blocked_by:
- atelier-c63p
implementers:
- thread:delegated-task:command%3Amcp%3Ad2dbbbfe-41c7-4096-ba46-67aaade81e9b%3Adelegate-task%3A648e30b7-769b-4d32-87e7-71ced95a2a36
ready: null
trivial: null
caused_by: null
created_at: 2026-12-12T09:43:09.565094966Z
---

## Goal

Let the human answer an item labelled `needs-human` from the Desk, so their answer is a record and the item no longer waits on them. No operation writes an answer today: core and Rust read a `## Decisions` entry with `Answer by <thread>: <answer>`, and nothing writes one (docs/design.md, What `escalate` and `decide` wrote). Split from atelier-c63p, which built the Desk's stop and go-ahead.

## Done when

- [x] A core `answer(session, id, words)` operation writes the human's answer to a needs-human item as a Decisions entry that both the TypeScript and the Rust readers accept, and removes the `needs-human` label in the same commit, on a branch that will merge. It is refused for an item that is not labelled `needs-human` or is finished, for empty or multi-line words, and for a caller other than the human.
- [x] `POST /api/action` with `action: answer` calls it in the Desk's own clone under the configured caller, as atelier-c63p's go-ahead does, and the Desk's item page offers the control when the service can act.
- [x] The same authority tests as the go-ahead, each with a control that fails when its guard is removed: a missing app header, a foreign `Origin`, the wrong method, an unknown repository or record, an item in the wrong state, a moved branch, and core's `Refused` passed through with its conditions.
- [x] `docs/architecture/desk.md` and `ts/README.md` describe the action and the record it writes.

## Scope

The TypeScript service, `@atelier/core` and the Desk app. The Rust service stays as it is until atelier-k2if.

## Report

The human can now answer an item labelled `needs-human` from its page in the TypeScript Desk. Core's new `answerQuestion` writes the answer as a `## Decisions` entry and removes the label in the same commit. The Desk runs it in its own clone and pushes `backlog/answer-<id>`. It publishes through delivery's forge writes (atelier-femt, merged into this branch), with a push leased on the tip the clone read.

### What changed

- `ts/packages/core/src/planning.ts`: `answerQuestion(session, id, words, { from?, onto? })`, next to `set`, whose branch choice it shares. It is called `answerQuestion` and not `answer`, because `@atelier/core` already exports `answer` (a finding's answer, `findings.ts`). The entry is `### <date>: <item title>` then `Answer by <whom>: <words>`, which is the shape `parseDecisions` (TS) and `records::body::decisions` (Rust) read. The entry is read back before the commit.
- `ts/packages/desk/src/act.ts`: the `answer` action (`{action, repo, id, words}`). It runs under core's `human`, with the configured caller as `from`. A started item with an unmerged branch is answered on that branch; any other item on `backlog/answer-<id>`. Either branch is used as the forge has it.
- `ts/packages/desk/src/server.ts`: routes the action, and the item page sets `can_answer` for an item that waits on the human where the service can publish.
- `desk/src/served.ts` (`AnswerAction`, `ItemPageServed`), `desk/src/lib/actions.ts` (`answerRequest`), `desk/src/components/Actions.tsx` (`AnswerControl`) and `desk/src/pages/Item.tsx`: an answer form under the item's title. A page from the Rust service has no `can_answer` and shows nothing.
- Docs: `docs/architecture/desk.md` (On the TypeScript service: the request, what `answer` writes, `can_answer`, a row in the table), `ts/README.md` (The answer record, The human's actions) and `docs/design.md`, whose "No command writes an entry" was no longer true.

### Evidence for each line

1. Core, `ts/packages/core/test/answer.test.ts`, with every branch checked by the Rust `atelier check` after each test (`checkAndDispose`):
   - The human's answer is one commit on the base's tip, changing only `item.md`. The label is gone and other labels are kept. `parseDecisions` reads the entry back. The base still waits until the branch lands, and once it is merged the item does not.
   - With no name the entry says `human`, and an earlier Decisions entry is kept.
   - A thread with no name, or naming itself, is refused. A thread naming the human is recorded with `Relayed by <thread>`.
   - Refused, changing no ref: empty or two-line words, a name with `: ` or two lines, an unknown item, an item not labelled (its message), a finished item (its message), and the base as the branch.
   - A second answer on a branch where the label is already gone is refused.
   - A started item's base copy is answered on a backlog branch, and the message says so.
2. The Desk, `ts/packages/desk/test/act.test.ts`, describe "the answer":
   - The action writes `Answer by ada: …` with no relay under `caller = "ada"`, pushes `backlog/answer-t-h1` on the forge's base and leaves the base alone. The commit is in `<state>/work-next/<repo>`, and the served checkout's HEAD, branches and status are unchanged.
   - The pushed branch passes the Rust `atelier check` (`rustCheck` on `origin/backlog/answer-t-h1`).
   - The page offers `can_answer` for a waiting item, and not for an item that is not labelled, a done item, a Desk with no forge writes, or a repository with no forge remote.
3. Authority tests, each refusal checked to change neither the forge, the served refs nor the checkout:
   - A missing header and a foreign `Origin` are 403. GET and PUT are 405.
   - A `from` or `caller` field, or a missing `words`, is 422. A bad ID is 400. An unknown repository is 404.
   - An unknown item, a mission ID, an item not labelled and a finished item are refused.
   - Empty or two-line words, no forge writes and no forge remote are refused.
   - A moved branch: a commit pushed to `backlog/answer-t-h1` between the fetch and the push makes the push fail (500), and the forge keeps the other commit.
   - Core's `Refused` is passed through: a second answer is refused with core's `wrong status` condition whole, and `rules` holds its message.
   - Negative controls: 8 new guards in `test/controls.ts`. Each was removed in turn against `act.test.ts` and caught. Core's 10 guards were checked the same way, ad hoc, against `answer.test.ts`, and all were caught.
4. Docs: as listed above.

Commands run here:

- `bun run typecheck` and `bun test` from `ts/` with `ATELIER_BASELINE` set to a Rust 0.11.0 build: 427 pass, 0 fail.
- `pnpm typecheck`, `pnpm test` (89 pass) and `pnpm build` in `desk/`.
- Left to CI: the full `bun test/controls.ts` run (about 45 minutes here), `pnpm e2e`, the extension's Chrome run and the Rust jobs.

### Choices and limits

- Relay: the checklist says core refuses "a caller other than the human". The lead's brief also asks that an agent relaying the human's words be recorded as a relay, as the go-ahead is. Core does both. A thread that names no one, or names itself, is refused. A thread that names the human is recorded on a `Relayed by <thread>` line, which both readers pass over. The Desk never relays. No CLI command exposes `answerQuestion`, since none was asked for.
- The question in the entry's heading is the item's title, because a needs-human item records no separate question. The date is the session's.
- Until the backlog branch merges, the base still labels the item, so the page still offers the form. A second answer is then refused by core, on the branch as the forge has it.
- Landing `backlog/answer-<id>` is delivery's, as with an agreed mission's stop. No pull request is opened for it.
- On a single-user host, any local process that can reach the Desk can answer as the human, as with the go-ahead and the stop (atelier-kmb9).

### Round 2

- 1-zcwu.1 (a question raised on a started item's branch could not be answered): fixed at the cause. A started item's branch copy is the one that lands when it merges. Answering the base copy on a backlog branch was refused when only the branch asked. When both asked, it would have left the label on the copy that lands. Core's `answerQuestion` now answers a started item whose branch has not merged on that branch (`onOwn` in `planning.ts`). The Desk uses the same rule (`answerBranch` in `act.ts`). The Desk refuses the answer, and its page does not offer it, while the forge lacks that branch as last fetched. An explicit `onto` backlog branch where only the item's branch asks is refused with a message that names that branch.
- Regressions: core's "a question raised on a started item's branch, not on the base, is answered there and stops waiting" (claim, then `set` the label on the branch). The Desk's HTTP test of the same case checks that the answer is pushed to `origin/t-w1` on the implementer's commit. That record reads in TS `parseDecisions` and in the Rust `atelier check`, and after the fetch the page shows `needs_human: false` and `can_answer: false`. Another Desk test refuses a branch the forge lacks.
- Controls: 3 new Desk guards in `test/controls.ts` and 2 core guards were removed one at a time. All 23 answer guards, core's and the Desk's, are caught.

### Responses

- 1-zcwu.1: fixed in b15193ca3e36e38dad42d30617a07fb0c9dd046d
- 2-w54o.2: fixed in 176c7ce6bec791ec115bf133246118721802c3d3

### After the conditional approval (round 2)

- 2-w54o.2: the Desk chose the answer's branch from the served repository's last fetch. An item claimed on the forge since then got its answer on `backlog/answer-<id>`, and its active branch still waited. Now, after opening the freshly fetched clone and before `answerQuestion`, the Desk works out the branch again with `answerBranch` from that clone's item. When the branch differs, the answer is refused, changing nothing, with "Read the page again and repeat it." Core's explicit `onto` behavior is unchanged.
- Regression in `act.test.ts`: "an item claimed on the forge since the Desk last fetched is refused, changing nothing, and answered on its branch once fetched". It uses HTTP, with the served copy open and the forge's copy building. The first answer is refused and the forge's refs and the served refs and checkout are unchanged. After a fetch, the answer is pushed on `t-h1`, no backlog branch exists, the page reads `needs_human: false`, and the Rust check passes on `origin/t-h1`.
- Negative control: "an answer's branch as the forge has the item now" in `test/controls.ts` is caught. Round 2 had also made one guard's text stale ("an answer on its backlog branch as the forge has it"), which CI's controls run would have reported. It is updated, and every one of the 71 guard texts now matches exactly once.

### CI time of the negative controls (lead's ruling)

- CI's `ts` job ran out its 20 minutes in `bun test/controls.ts` on 852fd4bfb (20m16s; master's whole job took about 12 minutes). Cause: each guard ran the whole Desk suite, so the cost was guards × suite, and this item added both guards and slow tests. The lead ruled to fix the cause here, with no timeout change.
- `ts/packages/desk/test/controls.ts`: each guard now names the test files that cover it, and the run uses only those, with `--bail`. The file each guard names was chosen by removing the guard and running each file on its own, fastest first. All 71 have one: 35 `act`, 16 `desk`, 11 `t3`, 7 `news`, 2 `config`.
- It cannot pass falsely. A guard naming the wrong file is MISSED, since no test fails without it. Before any guard is removed, every named file must exist and pass, or the run stops. Both were checked: a guard pointed at `config.test.ts` was reported MISSED, and one naming `test/nope.test.ts` stopped the run. The rule that each guard's text matches its source exactly once is kept. Guards stay serial, since each edits the shared source tree.
- Here, the whole run took 336s, all 71 caught. Before the change, the full run here was on course for about 45 minutes (I stopped it after 6 guards).
- The controls change got its own review (GPT-6.1 Sol). It found that any non-zero exit counted as a catch, including a runner error (a helper file named as a test: "filters did not match any test files") and a signal (`exitCode` null). The fix has three parts. A named file must be an existing `*.test.ts`. Each distinct set of files a guard names is first run exactly as the guard runs it, and must exit 0 with no failed test. A guard counts as caught only when its run exits 1 and Bun reports at least one failed test: `(fail)` lines, or `N fail`, or `Bailed out after N failure`. Checked here: a guard naming `test/t3-stand-in.ts` stops the run, a guard naming the wrong file is MISSED, and a real catch still counts. The whole run here: 318s, all 71 caught.
- A re-review of that fix found that Bun's `N fail` and `Bailed out after N failure` also count an error outside any test, such as a module that does not load. A guard whose removal broke a module's syntax therefore counted as caught. Now only Bun's `(fail) <test>` entries count, so a guard is caught only when a named test fails. Checked here: such a syntax-breaking guard is reported not covered, while a real guard is still caught. The whole run here: all 71 caught.

### Merging master after atelier-femt

- atelier-femt landed the Desk's forge writes (a leased push in `packages/delivery/src/writes.ts`), 12 negative controls and `--bail` on the whole-suite controls run. In `controls.ts` this branch's per-file runner is kept, femt's 12 guards are added, and each names the file that fails without it. All 12 are `test/stop-forge.test.ts`, found the same way (removed one at a time, fastest file first). Its `--bail` on the whole suite is replaced by the per-file run. The two doc conflicts keep femt's text, with the answer added to the table (leased push) and to the no-writes sentence.
- The answer test for a Desk without forge writes now expects femt's wording, "has no forge writes".
- The next re-review found that Bun reports a throwing `beforeAll` or `afterAll` as `(fail) (unnamed)`, which still counted. So a guard read only by teardown counted as caught. Those entries are now excluded, so only a named test failing counts. The reviewer's reproducer (a passing test plus a guard read only in `afterAll`) was reported caught before the fix and not covered after it. The whole run here: all 83 caught.
- The next re-review found that a hook inside a `describe` is reported as `(fail) outer > (unnamed)`, which the pattern still matched. Reading what failed now lives in `test/failures.ts` (`failedTests`), which drops any entry whose last segment is `(unnamed)`. `test/failures.test.ts` runs Bun on fixtures (`test/fixtures/hooks/*.fixture.ts`, which the suite does not pick up): a throwing `beforeAll` and `afterAll`, each at the top level and inside suites, fail the run and name no test, and named tests failing at the top level and inside suites are both counted. A guard on that filter makes the controls catch its removal. The reviewer's nested-`afterAll` case run through the runner was reported caught before the fix and not covered after it. The whole run here: all 84 caught.
- The next re-review found that console text can mimic a failed test: an exception message containing a line `(fail) fixture preparation` counted as a named test failing. The cause is reading the console at all. Each run now writes Bun's JUnit report (`--reporter=junit`), and `failedTests` reads its `<testcase>` elements that hold a `<failure>` or `<error>`, except a hook's `(unnamed)`. In the report, a message is escaped inside an attribute or text, so it cannot make a test case. A module that does not load writes no report, which counts as no failure. `test/failures.test.ts` adds a fixture whose `beforeAll` throws such a message: the console shows `(fail) fixture preparation` and the report names no test. It also checks escaped names. Two guards on `failures.ts` (the `(unnamed)` filter and the failure check) are caught by it. The reviewer's case run through a copy of the runner is reported not covered. The whole run here: all 85 caught.
- Disputed, for the lead: the sixth review of the controls found that an uncaught error from a timer a `beforeAll` sets, thrown while a test runs, is attributed by Bun to that test and so counts as a catch. I have not built a check for it. Removing the guard does make a named test fail, so the suite does notice the guard is gone, and the whole-suite run this replaced counted that failure the same way. What was wrong was the header's claim that every error outside a test is excluded, and the header and `failures.ts` now say exactly what counts. Telling such an error apart from a test's own failure would need instrumentation inside the tests, which the lead's ruling did not ask for.

