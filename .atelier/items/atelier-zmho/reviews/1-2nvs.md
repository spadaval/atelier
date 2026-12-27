---
schema: atelier.review
schema_version: 3
round: 1
commit: 63e8b06204dcd25a07cf43f15eb5e906c7fc0ae1
reviewers:
- thread:delegated-task:command%3Amcp%3A402aa4a8-093a-412d-a741-18fe75bf371b%3Adelegate-task%3A74753514-321b-45bc-bd55-7b2ca286488f
model: gemini-4-neon
verdict: approve
created_at: 2026-12-26T23:06:28.271Z
---

## Summary

- **Complexity:** medium, spanning 22 files of skill text, repository docs, CI/component wiring, a live CLI regression test (`guidance.test.ts`), and a host-side skill snapshot pin.
- **Value:** high, removing refused commands from the live linked skill and `AGENTS.md`, aligning new-record wording to `Ready for review`, retiring `skills/atelier/SKILL.md`, and decoupling the live home link from mutable checkouts before `atelier-9lf6` and `atelier-z3ka`.
- **Risk of merging it:** low, because the tracked diff is guidance, docs, CI routing, and tests, the live home link reads a verified immutable snapshot with a rollback pair, and text mistakes are cheap to fix or revert.

### What I checked and how

- **Requirements and diff:** Read `.atelier/items/atelier-zmho/item.md`, `.atelier/missions/atelier-crnm/architecture.md` ("Installation order" and "Evidence and migration"), `decisions.md` ("Retire the entry point last"), `ts/README.md` ("The Rust tool's command forms"), and the full diff `master...63e8b06204dc`.
- **Commands and regression test:** Checked every command named in `skills/agent-factory/SKILL.md`, all eight default guides, `AGENTS.md`, `CONTRIBUTING.md`, and `README.md` against `ts/packages/cli/src/main.ts`, `ts/packages/delivery/src/publish.ts`, and `ts/packages/core/src/lifecycle.ts`. Verified that `ts/packages/cli/test/guidance.test.ts` runs real CLI parsing/dispatch on item, mission, and backlog branches and catches refused forms including `atelier submit` on a mission or backlog branch, `merge --trivial`, `log --summary`, and `new --in <mission>` without a title. Ran a disposable end-to-end flow covering `plan`, detached `review` + `verdict`, `respond --declined`, `gate`, `merge`, `publish lead`, mission `close`, and backlog `new` + `publish` with the built binary.
- **Checklist wording, reviewer advice, and eval fixtures:** Verified `Ready for review` across all four roles, `garden.md`, and `backlog.md`, with `Done when` appearing only as a reference to older items. Confirmed `roles/reviewer.md` changes only the checklist heading name and leaves the scales and review advice intact. Confirmed `SKILL.md` keeps fresh-thread launch advice reachable and confines tracker instructions to configured repositories while reporting broken `.atelier/config.toml` as a fault. Confirmed no eval fixtures changed (only `evals/agent-factory/README.md`).
- **Removed entry point and build imports:** Confirmed `skills/atelier/SKILL.md` is deleted with no remaining caller in tracked files or home skill links, and every file imported by `ts/packages/workflow/src/bundled.ts` remains in place.
- **Local builds and tests (at `63e8b06204dc`, `TMPDIR` under `~/.local/state/atelier-tmp`):**
  - `bun install --frozen-lockfile`, `bun run typecheck`, `bun run build` in `ts/` all passed.
  - `bun test packages/cli/test/guidance.test.ts` (6 pass, 0 fail).
  - `bash scripts/ci-jobs.test.sh` (all ok) and `bun test packages/cli/test/dogfood.test.ts packages/cli/test/public-files.test.ts packages/workflow/test/workflow.test.ts packages/workflow/test/moments.test.ts` (74 pass, 0 fail).
  - Copied `ts/dist/atelier` away from the source tree to a temp directory: `atelier check` passed, all eight compiled default guides matched `skills/agent-factory/*` byte-for-byte, and `submit` refused unticked checklist items in both `## Ready for review` and legacy `## Done when` formats.
- **Host-side snapshot pin (read-only):** Verified `~/.claude/skills/agent-factory` and `~/.codex/skills/agent-factory` both point to `~/.agents/skills/agent-factory`, which resolves outside any checkout to `~/.local/share/atelier/skill-snapshots/c11b8519cde1/skills/agent-factory` (read-only permissions). Confirmed all 9 files in `c11b8519cde1` match `63e8b06204dc:skills/agent-factory/` byte-for-byte, all 9 files in `5020882f9a95` match `5020882f9a95:skills/agent-factory/` byte-for-byte, `5020882f9a95/atelier-0.13.0` is byte-identical to `~/.local/bin/atelier` (version `0.13.0`, whose 8 compiled default guides match `5020882f9a95`), both `.sha256` manifests pass `sha256sum -c`, `previous-link-target.txt` preserves the prior checkout target, and `RESTORE.md` uses valid atomic `ln -s` + `mv -T` / `install` + `mv` commands.
- **Parallel branch `atelier-cdgo` (`4e1178749`):** `git merge-tree` and a disposable worktree merge of `63e8b06204dc` with `atelier-cdgo` succeeded without conflicts. `SKILL.md` already accommodates `procedure/implementation` and its 0.13.0 redirect (`skills/agent-factory/...`) does not shadow `atelier-cdgo`'s portable `role/implementer` (`ts/packages/workflow/guidance/default/roles/implementer.md`). On the merged tree, `bun run typecheck` and `bun test packages/cli/test/guidance.test.ts packages/cli/test/guide.test.ts packages/workflow/test/workflow.test.ts packages/workflow/test/moments.test.ts` all passed (117 pass, 0 fail).
- **CI on PR #502:** `CI/evals (1)` through `CI/evals (4)`, `CI/changes`, and Linux `Release/build` jobs passed; `CI/ts`, `CI/controls`, and macOS `Release/build` were still running at review time.

### What I could not check

- Did not re-run `evals/agent-factory/test.sh` locally (relied on PR #502's passing `CI/evals (1..4)` runs and host memory limits).
- Did not wait for PR #502's `CI/ts`, `CI/controls`, or macOS `Release/build` jobs to finish (`atelier merge` gates on them).
- Did not run live LLM trials or check the separate work or Windows installations.

## Finding 1: Useful: Closing a mission in roles/lead.md omits committing `## Result` before `atelier close`

Recommendation: defer
Dropped by mcp:launch:fec49bbe8fd284ff13397b9e7db8a5debb5d30a2aa8e369f7ff7665f062605c0: Fixed in atelier-9lf6: the lead procedure and AGENTS.md say to commit the Result before atelier close

In `skills/agent-factory/roles/lead.md` (lines 104-106), the mission-closing sequence says:

> and record the observed evidence in `## Result`. Write it on a backlog branch, run `atelier close <mission> --branch backlog/<slug>` there, and land it with `atelier publish`.

`close()` in `ts/packages/core/src/lifecycle.ts` reads `mission.md` from the committed tip of the backlog branch (`readAt(s, action, on.tip, missionPath(id))`), not from the working tree. Following those steps literally in a disposable repo with the built binary (creating `backlog/close-demo`, writing `## Result` in `.atelier/missions/demo-c2z4/mission.md`, and running `atelier close demo-c2z4 --branch backlog/close-demo` without committing first) fails with exit 1:

```
`close` refused; nothing changed.
- demo-c2z4's ## Result is not written on backlog/close-demo: say what the assembled result shows against each success criterion
```

Committing `mission.md` first lets `atelier close <mission> --branch backlog/<slug>` and `atelier publish` succeed. By contrast, lines 17-20 of `roles/lead.md` explicitly tell the reader to commit `notes.md`, `architecture.md`, and `decisions.md` before `atelier publish` (even though bare `publish` commits uncommitted files under `.atelier/missions/`), while lines 104-106 omit committing `mission.md` before `atelier close`, where a commit is actually required. `AGENTS.md` (lines 40-42) leaves out the same commit step.

Because the refusal is immediate, changes nothing, and names what is missing, and because changing `roles/lead.md` here would require rotating the live skill snapshot again right before `atelier-9lf6` rewrites the lead procedure, this is safe to defer and fix when `procedure/lead` is authored or in the next snapshot.
