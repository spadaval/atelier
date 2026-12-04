---
schema: atelier.review
schema_version: 3
round: 2
commit: 427a72117de597f5f18d57d5e0f31405665fd9ca
reviewers:
- thread:delegated-task:command%3Amcp%3A5d096ad4-7f38-4d7e-ab43-e35a8e69fffc%3Adelegate-task%3A12fe0f17-88fa-412c-8a6d-9dcf74249a81
model: claude-fable-5-2
verdict: approve
created_at: 2026-12-04T04:56:47.561489250Z
---

## Summary

I read `mission.md`, `architecture.md`, `decisions.md` and the seven items at 427a721, and the diff from c80a9fd. I judged each carried finding against the changed plan. The planner answered by editing the plan, so there was no rebuttal to judge. All seven are fixed, and I found nothing new that should hold the mission.

What I checked, and how:

- **Plan answers and older readers (finding 1).** `body::written` (`body.rs:395`) reads only the level-2 `Result` section, and mission validation asks only for `## Outcome` (`validate.rs:16`). I appended a `## Plan responses` section with a `fixed in` line and a `declined:` line to this mission in a scratch clone and ran the installed `atelier 0.8.0`: `check` passed on all 304 items and 20 missions.
- **The YAML format is gone (finding 2).** `atelier-isfl` is deleted, and no item or criterion names front matter, the flag or `facts.py` dual-read. `atelier-s3s8` is blocked only by `atelier-7xbs`, and `atelier-wurt` only by `atelier-s3s8`.
- **The prune count (finding 3).** I classified this clone's worktrees with `git status --porcelain` and `git merge-base --is-ancestor` against `origin/master` at 45774b3a2. Outside `~/.t3/worktrees/` and `~/.cache/`, 18 are clean, detached and merged, and 6 are clean and on a merged `atelier-*` or `backlog/*` branch. That is the 24 that `decisions.md` says `prune --apply` clears. The four `/tmp` checkouts are dirty and the three `spike/*` checkouts are unmerged, so both are kept, as the plan says.
- **Non-forced removal.** In a scratch repository on Git 2.53.0, `git worktree remove` without `--force` removed a worktree holding only ignored files, and refused one with an untracked file. That is the behaviour Category 2 relies on. It is also the source of finding 8.
- **Merge cleanup (finding 6).** `merge.rs:1275-1295` runs `git worktree prune` in both `MergedCheckout::sweep` and its `Drop`, the two exits the plan now names.
- **Code names in frozen lines (finding 4).** A search of `mission.md` and the seven items for `::` paths and `.rs` files finds none.
- **Record-only merges.** `docs/product.md:95` and `:131` already say a record-only change merges on `atelier check` alone, which is what `atelier-s2ho` makes the tool do.

What I could not check: whether `decisions.md` records Sumeet's rulings on Decisions 3 and 4 as he gave them, which only he can confirm; the 820-title and 657-file audits; and other repositories' CI pins. I ran no tests, since the plan changes only records.

## Finding 1: Important: the contract for where plan answers are stored with the flag off is unresolved draft text, and the flag is off everywhere at mission close
Recommendation: fix now
Was: 1-87lm.1
Now: fixed
The draft text is gone. `architecture.md` section 3 and Decision 2 now give one location, a top-level `## Plan responses` section in `mission.md`, with two line forms (`fixed in <commit>` and `declined: <reason>`), and say an older reader ignores it. That claim holds: the installed 0.8.0 `check` accepts a mission that carries the section, and `body::written` looks only inside `## Result`. `atelier-s3s8`'s fourth Done when line and fixture 2 in `architecture.md` require a test of the older-reader case.

## Finding 2: Shrink: `atelier respond` over today's Markdown gets the stated relief; the YAML format adds a second parser that no repository uses at close and that never retires the first
Recommendation: fix now
Was: 1-87lm.2
Now: fixed
The plan took the smaller change. `atelier-isfl` is deleted, Decision 3 drops the YAML fields and the `structured_front_matter` flag, and `mission.md` lists both as out of scope and as a human-only limit. `atelier-wurt` now waits only on `atelier-s3s8`, which waits only on `atelier-7xbs`. `decisions.md` records this as Sumeet's ruling.

## Finding 3: Shrink: `atelier prune` as specified removes none of this clone's 47 detached worktrees, and `Piled up` would then go quiet while the pile stays
Recommendation: fix now
Was: 1-87lm.3
Now: fixed
The plan took the second option: it widened eligibility to what piles up. Category 2 admits a clean detached worktree whose HEAD is in the base's history, and no longer refuses one for holding ignored files. Decision 4 states the expected count on this clone, 24 of 24 stale local worktrees, and my own count agrees (18 detached and 6 on merged branches). The `publish-and-prune` criterion and fixture 5 now require a clone-shaped fixture to lose both kinds and `status`'s count to clear.

## Finding 4: Important: Done when lines and success criteria name functions and types, so a different seam fails the line or forces a requirements edit and a new review
Recommendation: fix now
Was: 1-87lm.4
Now: fixed
`atelier-7xbs` and `atelier-s2ho`, the two items that start first, and every success criterion in `mission.md` now state behaviour a test can see. The function names are in `architecture.md` alone. One later line still fixes a mechanism: `atelier-gwq5`'s first Done when line requires "a private temp worktree under `.git/` with durable ownership metadata and a per-operation lock". Round 1 asked only for the starting items and the criteria, and `mission.md` lets the lead refine later items, so that line is the lead's to loosen when `atelier-gwq5` comes up.

## Finding 5: Critical: A sibling directory name qualifies a user's checkout for deletion
Recommendation: fix now
Was: 1-j9ew.1
Now: fixed
The defect was a promise the rule did not keep: the mission said only Atelier-owned worktrees are removed, and a directory name stood in for ownership. Both sides changed. The name rule is gone from `architecture.md` and `atelier-gwq5`. Automatic cleanup now removes a worktree only under `.git/atelier-publish-*` with ownership metadata, a released lock and confirmed landing. Explicit `atelier prune` no longer claims ownership: the Outcome and Decision 4 say it removes any clean detached merged worktree outside the T3 and cache directories, lists them first, and removes them only with `--apply`. That is the opposite of the remedy this finding proposed, and `decisions.md` records it as Sumeet's ruling after round 1, made to resolve this finding against 1-87lm.3. With that rule a removal loses no commit and no tracked or untracked file. What it can still lose is in finding 8. `atelier-gwq5`'s title still says "ownership-based cleanup", which Category 2 is not.

## Finding 6: Critical: Ordinary merge cleanup still prunes registrations across the clone
Recommendation: fix now
Was: 1-j9ew.2
Now: fixed
`atelier-gwq5`'s fourth Done when line now covers both exits, the stale-checkout sweep and the normal exit after a successful merge, and its test line and the `publish-and-prune` criterion require that an unrelated unavailable worktree stays registered after an ordinary merge with a merge check. `architecture.md` names both call sites, which match `merge.rs:1275-1295`.

## Finding 7: Important: One-shot filing publishes a follow-up before its acceptance criteria are written
Recommendation: fix now
Was: 1-j9ew.3
Now: fixed
`new --from` is no longer a one-shot command. One-shot `publish` takes only `lead`, `set`, `drop` and `close <item>`. `new`, `new --from` and `close <mission>` stay on a backlog branch, where the author writes `Done when` and `Scope` (or the Result) before bare `atelier publish` lands it. `mission.md` lists the one-shot forms of those three as out of scope.

## Finding 8: Useful: `prune --apply` deletes ignored files that are not build output, such as `.env`, without naming them
Recommendation: defer

This concerns `atelier-gwq5`. Its sixth Done when line uses non-forced `git worktree remove` so that `target/` and `node_modules/` do not block removal. Git makes no such distinction: in a scratch repository it removed a worktree holding an ignored `.env` beside `target/`, with exit status 0 and no message. This repository's `.gitignore` ignores `.env`, `.atelier/agent.json` and `.atelier/hook-config.local.json`, so a checkout that `prune` calls clean can hold a secret or a local setting that exists nowhere else. On this clone today the 14 eligible worktrees with ignored files hold only `target/`, `desk/node_modules/`, `desk/dist/`, `desk/test-results/` and `t3-extension/artifacts/`, so nothing is at stake now. The dry run is where to show it: list each candidate's ignored top-level paths, so a `.env` is seen before `--apply`. The item's implementer and reviewer can settle the form.

## Finding 9: Useful: the rollout criterion does not cover the skill going live on this host before the binary it describes
Recommendation: defer

This concerns `atelier-l95v` and the closing version-bump item. `~/.claude/skills/agent-factory` and `~/.agents/skills/agent-factory` link to `skills/agent-factory` in the main checkout, so the skill every agent on this host reads changes when `atelier-l95v` merges and `master` moves. The installed `atelier` is 0.8.0, and `mission.md` forbids installing during the mission. From that merge until the install, the skill tells a planner to answer findings with `atelier respond` and merge after round 1, and tells a lead to run `atelier publish`, while the installed binary has neither command and still asks for two approvals of one round. `atelier-m17y`'s Result records the same state for 0.9.0 ("observed out-of-order state"). The `rollout-plan` criterion asks the Result only for the version, the changelog and record compatibility. It should also ask for the order in which the skill and the binary go live on a host, and the closing item is the place to write it.

## Finding 10: Useful: `atelier-gwq5` holds two deliverables that share almost no code, and the one that deletes things is reviewed inside the larger one
Recommendation: defer

This concerns `atelier-gwq5`. Round 1 (1-87lm.3) called `publish` alone a large item: a new command with a private worktree, ownership metadata, a lock and a resume path. This round kept it and widened `prune` in the same item, which now has seven Done when lines across `publish`, the merge-checkout fix, automatic cleanup, `prune` and the pile-up count. The two halves meet only at deleting a landed branch after a merge. Splitting the item, with `prune`, the pile-up count and the merge-checkout fix in one and `publish` with its own cleanup in the other, would give the deletion rules a review of their own and let either half land without the other. Both would block `atelier-l95v`. The plan reaches its Outcome either way, so this is for the lead to decide when the item comes up.
