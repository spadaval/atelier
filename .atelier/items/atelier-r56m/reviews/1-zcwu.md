---
schema: atelier.review
schema_version: 3
round: 1
commit: b822c5676c69a7d7eab1893c9d535ab5bab01b1f
reviewers:
- thread:delegated-task:command%3Amcp%3A51322a8f-1048-4919-8261-0f6a51cfd012%3Adelegate-task%3A32ab4a6d-0117-4919-bd6b-9f987858adcf
model: gpt-6.1-sol
verdict: changes
created_at: 2026-12-12T11:43:40.114798718Z
---

## Summary

Reviewed the diff from master to b822c5676c69a7d7eab1893c9d535ab5bab01b1f, including core's answer operation and branch helpers, both Decisions readers, the Desk's action and authority checks, the app's form, the tests and negative-control definitions, and the documentation. The answer format, atomic label removal, configured caller, isolated clone and refusal propagation work in the covered cases.

Ran `ATELIER_BASELINE=/home/supadava/projects/atelier/target/debug/atelier bun test packages/core/test/answer.test.ts packages/desk/test/act.test.ts` from `ts/`: 48 pass, including the Rust 0.11.0 record checks. Both TypeScript typechecks pass. The app's `pnpm test` passes all 89 tests. Also ran a disposable-repository reproduction through `Desk.handle` for a question raised on a started item's branch; it exposes Finding 1.

Did not run the full TypeScript suite, mutation-control runner, app build, browser end-to-end tests, extension tests or Rust suite. The T3 PR reader could not resolve this thread's project remote. GitHub's public checks page showed the Desk job passing, but did not expose a conclusive result for the TypeScript and extension jobs, so I could not verify all CI results. The documented lack of production forge writes is accurately reported and belongs to atelier-femt.

## Finding 1: Answer the question on the branch that actually raised it
Recommendation: fix now

`ts/packages/desk/src/act.ts:279` always targets `backlog/answer-<id>`, which starts from the base. However, the page and the first action guard read the started item's effective branch record. When an implementer adds `needs-human` on that branch, the base still has an unlabelled copy. Core's `copyAt` then reads that base copy and `ts/packages/core/src/planning.ts:454` refuses the answer as already answered. This prevents the human from answering a question raised during implementation, despite the page offering the control.

Reproduced using the existing `Fixture`, `claim` and `set`: file unlabelled `t-q` on master; claim it as `worker`; check out `t-q`; run `set(session, "t-q", { labels: ["needs-human"] })`; push that branch; return the served checkout to master. With a real bare forge and working `ForgeWrites`, `GET /api/repos/<repo>/items/t-q` returns `status: building`, `labels: ["needs-human"]` and `can_answer: true`. Posting `{ action: "answer", repo, id: "t-q", words: "Use Loom." }` then returns `result: refused` with `t-q is not labelled needs-human on backlog/answer-t-q: its question is answered there already`. No answer has been recorded anywhere. The same failure occurs when core is called from the base without an explicit destination.

Choose a destination and record copy that can answer the effective waiting question and will merge, including when its label exists only on the active item branch. Keep the isolated clone, fresh forge-state checks, atomic answer and label removal, and refusal of a genuine second answer. Add an HTTP regression that raises the question after claiming the item and proves the pushed answer reads through both readers and clears the effective wait. The current started-item test labels the item on the base before claiming it, which misses this case.
