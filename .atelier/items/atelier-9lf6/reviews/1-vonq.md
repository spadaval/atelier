---
schema: atelier.review
schema_version: 3
round: 1
commit: 78e8c17d9748f6daac5ea183aa3af4d4295b8054
reviewers:
- thread:delegated-task:command%3Amcp%3Af2b470e6-e8ec-43d2-b409-8b0755e3c973%3Adelegate-task%3A0914c772-e1c3-4e2b-bc3b-a675cd7f12d7
model: null
verdict: approve
created_at: 2026-12-27T00:23:40.137Z
---

## Summary

- **Complexity:** medium. Moves bundled guidance off `skills/agent-factory/` into `ts/packages/workflow/guidance/`, splits five roles from their tracked procedures across both workflows, updates `SEATS`, `PROCEDURES`, `pointers()`, and `readGuide()`, and updates the server prompt, docs, CI routing, and tests together.
- **Value:** high. Delivers the core split for mission `atelier-crnm` so all five role perspectives and `standard/engineering` work outside a project while tracked seats load their procedures.
- **Risk of merging it:** low. Existing procedures and review scales move mostly verbatim, `role/reviewer` stays on demand until `atelier-0tvd` compares it, existing project additions and `0.13.0` skill readers keep working, and any part is easy to revert.

### What was checked and how

- **Requirements and diff:** Read `item.md`, `artifacts/handoffs.md`, `mission.md`, `decisions.md`, `architecture.md`, `docs/product/agent-factory.md`, and the full diff of `master...78e8c17d9748` (PR #506).
- **Moved vs. rewritten text:** Diffed all eight files in `ts/packages/workflow/guidance/default/procedures/` directly against `master:skills/agent-factory/`. Only H1 headings changed, plus `backlog.md` updating `role/planner` to `procedure/planning` and `lead.md` (and `skills/agent-factory/roles/lead.md` and `AGENTS.md`) stating that `## Result` must be committed before `atelier close`. Diffed every `latest` procedure against `master` and verified every sentence from deleted `latest/roles/planner.md` and `latest/roles/gardener.md` moved verbatim or in full substance into `default/roles/{planner,gardener}.md` and `latest/procedures/{planning,garden}.md`.
- **Departure on `role/reviewer`:** Checked `SEATS` in `ts/packages/workflow/src/bundled.ts` and `pointers()` in `ts/packages/workflow/src/guide.ts` against `docs/product/agent-factory.md` section 6 and `mission.md`. Sending tracked reviewers to `procedure/review` (and still routing to `role/reviewer` when a project adds `.atelier/guidance/roles/reviewer.md`) is the right call until `atelier-0tvd` produces eval evidence for the new reviewer prose.
- **New role prose and `standard/engineering`:** Read all five role files and `standard/engineering`. They are short, tracker-free, consistent with `decisions.md`, do not hand one role another role's assignment, and read the same in scratch and tracked reads (with the project-only procedure pointer placed in the footer comment and top-level JSON `steps`).
- **Build, tests, and CLI smoke checks:** Checked out `78e8c17d9748` in a disposable detached worktree outside this tree, ran `bun install --frozen-lockfile`, `bun run typecheck`, `bun run build`, and ran:
  - `packages/workflow/test/{workflow,moments}.test.ts`, `packages/cli/test/{forms,dogfood}.test.ts` (86 pass)
  - `packages/cli/test/guide.test.ts` (56 pass)
  - `packages/cli/test/guidance.test.ts` (7 pass) and `scripts/ci-jobs.test.sh` (all cases ok)
  - `packages/delivery/test/repository-checks.test.ts` and `packages/cli/test/public-files.test.ts` (9 pass; confirms `ts/` typechecks with no `skills/agent-factory/`)
  - `evals/agent-factory/harness/test_handoffs.py` against `ts/dist/atelier` (3 pass; verified `STATEMENTS` requires `"read"`, not `"named"`, and `drive()` exercises `new`, `respond`, `submit`, `review`, `verdict`, and `merge`)
  - Direct CLI runs of `ts/dist/atelier` in disposable directories outside Git (verifying no writes, full catalogs for both workflows, no `steps` footer), in a plain Git repo, in a broken `.atelier/config.toml` repo (exits 1 instead of falling back), and in a tracked `latest` repo (verifying unassigned/planner/implementer/reviewer pointers, `steps` footer and JSON, and that `latest` holds back `## Ready for review` and `## Report` until `atelier brief <id> --details`).
- **Consumers and compatibility:** Grepped the tree to verify `ts/` has no build imports from `skills/agent-factory/`, no guide names `merge --trivial`, `SESSION_MESSAGE` in `ts/packages/server/src/config.ts` and `docs/architecture/desk.md` points at `role/planner` and `procedure/planning`, `ts/atelier-component.toml` and `scripts/ci-jobs.sh` match, and `skills/agent-factory/SKILL.md` works against both installed `0.13.0` and the new build.
- **PR CI:** Verified all 12 checks on PR #506 passed (`CI/changes`, `CI/ts`, `CI/controls`, `CI/server-controls`, `CI/evals (1)` through `CI/evals (4)`, and all four `Release/build` targets).

### What could not be checked

- Live model behavior on the new role prose (`role/{planner,lead,reviewer,gardener}`, `standard/engineering`) has not been run yet (tracked in `atelier-0tvd`).
- Full `evals/agent-factory/test.sh` and `controls.ts` were not run locally due to host memory limits; their results were verified from PR #506's passing `CI/evals (1)-(4)` and `CI/controls` jobs.
- macOS and Windows binaries were not executed locally (cross-platform builds passed in `Release/build`).

No blocking or deferred findings. Ready to merge.
