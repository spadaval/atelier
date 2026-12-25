---
schema: atelier.review
schema_version: 3
round: 1
commit: 8d75f3ee2bbdb6a2f0382293647f538d6c483bd2
reviewers:
- thread:delegated-task:command%3Amcp%3A3bbaad6b-c529-4a9b-8b74-3c94ab7c5351%3Adelegate-task%3A6690b434-4bab-4bcc-9104-a0e19c892cd6
model: null
verdict: approve
created_at: 2026-12-25T00:24:39.371Z
---

## Summary

Size:

- **Complexity:** medium. 134 files, but about 6,700 of the 7,559 deleted lines are the ygil trial, and the rest removes one moving part (the go-ahead) from core, delivery, the CLI and the Desk. The one new contract is who may pass a rule.
- **Value:** high. The human asked for exactly this on 2026-12-24, and the plan go-ahead already came back once because policy and code changed apart.
- **Risk of merging it:** low to medium. A plan that merges without review shows in the commit's `Atelier-Skip` trailers and is reverted with one commit. Nothing here touches data, money or anything sent outside.

The value is worth the cost, and I found no smaller change that gets it: the policy, guidance and code have to move together.

What I checked:

- Read the diffs of `override.ts`, `merge.ts` (`gate`), `lifecycle.ts`, `standing.ts`, `amendment.ts`, `planning.ts`, `orientation.ts`, `rulings.ts`, the CLI's `main.ts` and `render.ts`, the Desk service's `act.ts`, `read.ts` and `server.ts`, and their tests.
- Ran `bun run typecheck` (clean) and the nine test files that cover the change: override, lifecycle, amendment, planning, answer, merge, moments, the Desk's act and contract. 140 pass, 0 fail.
- CI on the pull request passes: `ts`, `controls`, `desk`, `evals` and the four builds. That run covers the compiled-CLI end-to-end test and the guard controls, which I did not run locally.
- Checklist line 1: `merge.test.ts` merges a proposed plan on two verdicts with no human step, `lifecycle.test.ts` covers core, and `e2e.test.ts` does it through the compiled CLI.
- Checklist line 2: `atelier authorize` is refused with the replacement named (`main.ts:292`), the Desk's `authorize` action is a 422, and a plan with an old `## Authorization` section reads as prose in the core and Desk tests.
- Checklist line 3: a lead is refused on another mission's work (`refused:not lead` in `merge.test.ts`), the Desk's stop is unchanged, and item review and merge checks are untouched. I probed the override with two scratch tests, since removed; see Finding 1.
- Checklist line 4: read principle 2 in `docs/product.md`, `AGENTS.md`, the design record's decision row, and the planner guidance. The new test in `moments.test.ts` scans every served document of both workflows. A grep of `ts/`, `desk/`, `skills/`, `docs/`, `evals/` and `scripts/` for go-ahead and authorization wording found only history and unrelated uses.
- Checklist lines 5 and 6: read the garden procedure's change and each `needs-human` item's record. The three that keep the label each say which of the three reasons applies.

Not checked: the Desk app's browser tests beyond CI's run, and the T3 Code fork, which is out of scope.

## Finding 1: Useful: any thread, not only a planner, can merge another thread's unreviewed plan with ATELIER_SKIP

Recommendation: defer
Dropped by mcp:launch:5ce14e978491c7cc7aec2cc05310c22d51f4cfa11a16cadb591705ce9f302384: Fixed in 1cf2951be before the merge: only a proposed plan's own planners may pass its rules.

`gate` in `ts/packages/delivery/src/merge.ts` sets `holder` to the caller for every mission branch, with the comment "Nobody holds a backlog or a mission's branch". A proposed mission has planners, and the rule three lines below says one of them merges it. With no lead, `mayRule` then accepts any caller, so the override passes both "one of its planners or the human merges it" and "too few plan reviews".

I reproduced it with two scratch tests on `merge.test.ts`'s fixture. After `plan(s, "Ship X")` by `planner`, `merge` by `other-thread` with `skip: "why not"` landed the plan with no review, and so did a thread that had only opened a plan review. Both commits record the caller and both rules in their trailers.

The Report says "the thread merging it may pass its review rules", which is accurate but reads as the planner. This does not block the merge: the override is recorded, a revert undoes it, and a backlog branch already works this way. The narrower rule is that a planner answers for a proposed plan: set `holder` to the caller only when it is one of the mission's planners. The same question applies to `close` of an agreed mission nobody leads (`lifecycle.ts`, `holder: s.caller`).
