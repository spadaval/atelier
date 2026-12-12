---
schema: atelier.review
schema_version: 3
round: 1
commit: ce64fa7a601caabe8322e64c1c02f5b9f580a0c2
reviewers:
- thread:delegated-task:command%3Amcp%3Af6945d57-f1d9-475c-a8b5-f78bb5edda76%3Adelegate-task%3A34a7b69c-b48d-4e21-82f3-c566f0ebf89b
model: gpt-6.1-sol
verdict: conditional
created_at: 2026-12-12T07:09:05.047161803Z
---

## Summary

The methodology and product decisions are present, and the existing Rust skill is unchanged. The command handoffs need three fixes before agents can reliably follow the guidance they select.

- Complexity: medium. Bundled content, CLI handoffs and the workflow task contract change together.
- Value: high. Delivering the methodology when it is useful is part of the mission's Outcome.
- Risk of merging it: low. These failures are visible and the change is easy to revert.

I read `git diff master...ce64fa7a601caabe8322e64c1c02f5b9f580a0c2`, all the new guidance, the discovery skill, the product changes, the mission's durable decisions and the surrounding CLI, lifecycle and workflow code. The content covers planning alternatives and spikes, item and plan review, checkpoints, continuing stewardship, backlog work and gardening without another lifecycle state. Both workflows account for the other round-1 plan review. `git diff --exit-code master...ce64fa7a601caabe8322e64c1c02f5b9f580a0c2 -- skills/agent-factory` is empty.

In `ts/`, `bun run typecheck` passed and `bun test` passed with 184 pass, 1 skip and 0 fail. With `ATELIER_BASELINE` set to the installed atelier 0.10.0, `bun test packages/workflow/test/moments.test.ts` passed all 8 tests. I independently drove disposable repositories through `run` to execute the printed guide command, compare selected and unselected follow-ups, and inspect the branch before and after an invalid workflow argument. Those experiments reproduced the findings below. `git diff --check` passed. The [hosted ts check](https://github.com/spadaval/atelier/actions/runs/48945366786/job/150539875604?pr=379) succeeded on ce64fa7; I did not inspect the other hosted jobs.

I could not compare the product text with the human's private drafts, which the brief says the lead holds. It agrees with the recorded mission decisions. These checks establish delivery of text and command behavior, not improved agent judgment. I did not change implementation files.

## Finding 1: Important: print guide commands the CLI can execute
Recommendation: fix now

`ts/packages/cli/src/workflow.ts:182` joins every address into one apparent command, such as `atelier-next guide role/planner, role/product-manager, role/gardener`. `guide` accepts zero or one address (`workflow.ts:109`), and a comma is not part of a valid address. In a disposable repository, executing the command printed by `status --workflow latest` returned usage with code 2. The same construction affects latest planners and reviewers, leads in both workflows, and idle threads. The moments tests assert these strings but never execute them.

Acceptance: print a separate complete `atelier-next guide <address>` command for each address, with no comma operands. Add coverage that executes the commands emitted for the existing multi-address seats and confirms that each succeeds and serves the named document. This is a specific formatting change I would accept from its diff and the existing CI ts job's `bun test` result.

## Finding 2: Important: retain the explicit workflow in guidance follow-ups
Recommendation: fix now

`ts/packages/cli/src/workflow.ts:180-182` selects the requested workflow but emits bare `brief` and `guide` commands. In a repository using default policy, `status --workflow latest` says its guidance comes from latest and names `role/product-manager`; following that address without the flag fails because default has no such role. Following `role/planner` instead silently loads the old skill. I also ran `review t-a1 --workflow latest`: its initial brief withheld the Report, but its printed `atelier-next brief t-a1` immediately selected default and printed that Report. The handoff loses the workflow that the caller just chose.

Acceptance: when `pointerLines` receives an explicit valid workflow flag, include that same `--workflow <name>` in each generated `guide` and reviewer `brief` command. Keep the no-flag behavior governed by project policy. Test the printed commands in a default-policy fixture with `--workflow latest`, including the latest-only product-manager role and the review brief's withheld Report. I would accept that propagation from its diff and the existing CI ts job's `bun test` result.

## Finding 3: Important: reject an invalid workflow before committing the review
Recommendation: fix now

`ts/packages/cli/src/main.ts:307` validates the workflow through `runWorkflow` only after `op` has succeeded at line 302. With an in-review item and no existing review, `review t-a1 --workflow latset` returned `--workflow is default or latest` with code 2, but the item branch advanced and gained `.atelier/items/t-a1/reviews/1-<suffix>.md` claiming the review for the caller. No successful operation result or review path was returned. This introduces a write on an invocation rejected for an invalid argument.

Acceptance: validate an explicit workflow name before invoking the review operation, so an unsupported name fails without changing the branch, review files or checkout. Add a disposable-repository regression that compares the branch tip and review paths before and after the rejected invocation, for text and JSON output. I would accept the pre-operation validation from its diff and the existing CI ts job's `bun test` result.
