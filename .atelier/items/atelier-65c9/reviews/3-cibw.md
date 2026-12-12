---
schema: atelier.review
schema_version: 3
round: 3
commit: 60b811af0e90b685509cbec3c6916fd1e69d28b4
reviewers:
- thread:delegated-task:command%3Amcp%3A23711b77-9834-43d4-af80-e6ce16cad04c%3Adelegate-task%3Ae9eb6727-fe7e-4718-b4a2-588565eb574b
model: gpt-6.1-sol
verdict: changes
created_at: 2026-12-12T11:01:11.285275628Z
---

## Summary

Checked the carried round-2 finding and the source, tests, control and Report changes between `7aa3cd25187be930c798dc11798b5b4b0ecdd5ae` and `60b811af0e90b685509cbec3c6916fd1e69d28b4`. The earlier batching race is fixed in its reproduced cases. The new final inspection discards evidence of unsaved files, as Finding 2 describes.

Validation passed: `bun run typecheck` in `ts/`, delivery's `bun test` (74 pass, two baseline-dependent tests skipped), and CLI's `bun test` (16 pass). Delivery's run includes the real SIGKILL merge test and both new recovery regressions. Independent probes ran the real CLI in disposable clones with local bare remotes. They confirmed that recovery files and commits added while a later checkout is inspected survive, while the unchanged checkout is removed. Two additional probes reproduced Finding 2 without editing project source. No production checkout was pruned.

I did not rerun the nine-minute mutation controls or the two baseline-dependent setup tests; setup did not change in this round. The PR tool could not resolve this thread's repository despite the explicit repository argument. GitHub's [CI run for the reviewed commit](https://github.com/spadaval/atelier/actions/runs/48966261022) was still in progress when checked. Scope, unchanged checklist lines and untouched Report claims retain the earlier rounds' judgment.

## Finding 1: Critical: the sweep deletes recovery work added while it inspects other leftovers
Recommendation: fix now
Was: 2-tpqm.6
Response: fixed in b6e33cc10a649e9b616ff8d522350a7587102fcc
Now: fixed

`sweep` rereads the current registration and calls `leftoverHeld` for each removable candidate after the shared inventory. The two new regressions pass. Independent CLI probes added an ignored `.env` or a unique recovery commit to the first checkout while Git inspected the second; both now survive, and the clean second checkout is removed. The separate defect below is in the subsequent file scan.

## Finding 2: Critical: the final file scan detects recovery work but the sweep removes it anyway
Recommendation: fix now

`ts/packages/delivery/src/worktrees.ts:356` runs `dirt` again after `leftoverHeld` succeeds. Line 357 uses only `d.missing` to choose the force flag and discards `d.unsaved`. A file added between those two scans is therefore deleted even when the last inspection explicitly reports it. An ignored local file is deleted without force; if a tracked file is missing too, the newly selected `--force` also deletes untracked or changed recovery work. This affects the shared sweep used by prune and merge.

Reproduced twice through `atelier-next prune --apply --repo <clone>` in disposable clones with local bare remotes and one clean detached checkout at `.git/atelier-next-merge-4300`. A temporary Git wrapper forwards every Git command, but just before that checkout's fourth `status` (the final `dirt` call), it writes an ignored `.env`. The actual Git status output is `!! .env`, yet the CLI exits 0, reports the checkout removed and deletes the file. In the second probe, the wrapper removes the committed `saved.txt` and writes untracked `recovery.txt` at the same point. Git reports both ` D saved.txt` and `?? recovery.txt`; the sweep chooses `--force` and deletes the recovery file. Both probes log the real final status output. This is work already seen by the last check, rather than the acknowledged window after that check.

Use the same final file inspection to decide both whether the checkout holds unsaved work and which force flag is permitted. Keep it whenever that inspection reports unsaved files. Add regressions that introduce an ignored local file and a missing tracked file plus untracked recovery work after the preceding inspection but before this final scan; both must survive, while an unchanged clean checkout remains removable.
