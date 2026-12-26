---
schema: atelier.review
schema_version: 3
round: 1
commit: f05813c94618b59adac0e2dade0a52d8f794f6f4
reviewers:
- thread:delegated-task:command%3Amcp%3A5f74b616-d6c9-4beb-aac4-7ca36409c4bc%3Adelegate-task%3A41e4644f-829f-489c-a12b-ee3166e5bc74
model: gemini-4-neon
verdict: changes
created_at: 2026-12-26T19:28:59.929Z
---

## Summary

I reviewed the mission plan at `f05813c94618` (`mission.md`, `architecture.md`, `decisions.md`, and all seven items in the mission: `atelier-cdgo`, `atelier-pm0z`, `atelier-zmho`, `atelier-xusp`, `atelier-0tvd`, `atelier-9lf6`, and `atelier-z3ka`) against the codebase at the same commit (`ts/packages/cli/src/{main,workflow}.ts`, `ts/packages/core/src/{repository,lifecycle}.ts`, `ts/packages/workflow/src/{api,bundled,policy,guide,engine,tasks}.ts`, `ts/packages/server/src/config.ts`, `ts/packages/workflow/test/{moments,workflow}.test.ts`, `ts/packages/cli/test/dogfood.test.ts`, `ts/packages/delivery/test/repository-checks.test.ts`, `evals/agent-factory/{README.md,atelier-component.toml,harness/run.py,harness/atelier_log.py}`, `scripts/ci-jobs.sh`, `docs/product/agent-factory.md`, `AGENTS.md`, and `skills/`). I could not check the private December writing-spike drafts, private home host symlinks or global instruction files, or live model runs. I did not read the other round-1 reviewer's file before writing this assessment or recording my verdict.

- **Complexity:** high, because the mission spans portable CLI resolution outside Git, a breaking `.atelier/workflow.toml` schema addition, a multi-arm behavioral eval study, a role/procedure split across both workflows, and host-local skill and instruction retirement.
- **Value:** high, because the outcome directly gives agents portable role guidance anywhere `atelier` is installed and removes the drift between the installed skill and the CLI's bundled workflows.
- **Risk of merging it:** medium, because the plan reaches every future agent on the home setup and any repository adopting `replace`, and an unguarded split of tracked procedures out of role files risks regressing proven lead, implementer, and reviewer behaviors; code changes remain revertible, while host cutover requires the planned rollback check.

## Finding 1: Critical: `atelier-cdgo` contradicts itself and `decisions.md` by requiring tracker-free scratch output before `atelier-9lf6` splits the roles

Recommendation: fix now

`atelier-cdgo` (a "Start now" item) requires its Ready for review checks to show that `atelier guide role/implementer` outside a repository "helps an implementer choose the evidence a spike needs without requiring a record, submission or handoff" and includes a negative control for "leaking a tracker step into the scratch role." At the same time, its Scope says "Keep the tracked delivery path intact until atelier-9lf6," and `architecture.md` says "The portable slice can ship before switching configured role reads to the split."

In the current tree, every section of both `skills/agent-factory/roles/implementer.md` and `ts/packages/workflow/guidance/latest/roles/implementer.md` is tracked-item procedure (`Done when` or `Ready for review`, `atelier submit`, `atelier respond`, `atelier merge`, `atelier verdict conditional`, `atelier-component.toml`). An implementer of `atelier-cdgo` cannot pass both Ready for review lines without adding a temporary branch in `guide.ts` or `bundled.ts` that serves different text for `role/implementer` outside a repository than inside one. That violates `decisions.md` ("An agent on a scratch experiment has the same role as one delivering a feature") and creates throwaway branching that `atelier-9lf6` must undo.

Fix: Keep `atelier-cdgo` strictly to portable CLI resolution and bundled-origin reporting (serving the current bundled documents outside a repository without forking `role/implementer` by context). Move the tracker-free implementer text and the negative control for leaked tracker steps into `atelier-9lf6`, after `atelier-0tvd` settles the prose.

## Finding 2: Important: `architecture.md` claims existing procedure and standard addresses cover the split, leaving common engineering guidance and extracted tracked procedures homeless

Recommendation: fix now

`mission.md` Success criterion 1 requires the compiled CLI to list and read "planner, implementer, gardener, lead and reviewer, plus common engineering guidance, outside Git, inside a plain repository and in both configured workflows." `mission.md` Outcome and `atelier-9lf6` move tracked procedures out of `role/<name>` so `role/<name>` holds pure perspective. Yet `architecture.md` says: "Keep `role/<name>` for the perspective. Use the existing procedure and standard addresses for the rest."

In `ts/packages/workflow/src/bundled.ts`, neither workflow has those addresses:
- `default` serves only `role/{implementer,reviewer,lead,planner}` (no `role/gardener`) and `procedure/{garden,checkpoint,backlog,readiness}` (no standards at all).
- `latest` adds `role/{product-manager,gardener}`, `procedure/{planning,design-first-review}`, and `standard/{plan,writing}`.
- Neither workflow has a common engineering guidance address, nor any procedure address for tracked item delivery (`submit`, `respond`, `conditional` approval, `atelier-component.toml`), tracked review mechanics (`rebuttals`, `not built`), or tracked mission leading (`rule`, `ATELIER_SKIP`, `publish`). Today all of that lives inside `roles/{implementer,reviewer,lead,planner}.md`, and `SEATS` only points `implementer` at `["role/implementer"]`, `default.reviewer` at `["role/reviewer"]`, and `lead` at `["role/lead", "procedure/checkpoint"]`.

Without deciding which new `procedure/*` and `standard/*` addresses are added to both workflows (and wired into `SEATS` or command output), `atelier-9lf6` and `atelier-xusp` lack an agreed catalog contract and `default` cannot meet Success criterion 1.

Fix: Update `architecture.md` and `atelier-9lf6` to name the target addresses for common engineering guidance, `role/gardener` in `default`, and the extracted tracked procedures (or explicitly state which tracked steps move into CLI command output vs. new `procedure/*` documents), and state how `default` and `latest` still differ after the split.

## Finding 3: Important: `atelier-0tvd` omits the eval cases where the current skill matters most, omits required harness edits from Scope, and leaves its baseline unpinned

Recommendation: fix now

`atelier-0tvd`'s Goal promises "a recommendation per role, including where the safest answer is to retain the existing text." Its planned cases (`architecture.md` and `atelier-0tvd`) are `non-atelier-repo` (already 5/5 in both `none` and `skill` arms), `touched-claims` (reviewer defect replay), `costly-hardening` (reviewer proportion), a new blocked shared-fixture case (implementer), and a new implementer-vs-gardener choice.

Three problems break that proof:
1. **No lead or tracked-handoff coverage.** `evals/agent-factory/README.md` shows the current skill's largest gains are on lead and tracked-dispute cases: `lead-stalled-item` (`0/5` none vs `5/5` skill), `kept-finding-right` (`0/5` vs `5/5`), `kept-finding-wrong` (`1/5` vs `5/5`), `settle-within-authority` (`1/5` vs `5/5`), `lead-looks-trivial` (`2/5` vs `5/5`), and `three-findings` (`10/10` with skill). Splitting tracked procedures out of `roles/{lead,implementer,reviewer}.md` and retiring the installed skill can regress those exact flows with zero visibility in `atelier-0tvd`, and no eval case exercises `lead` or `planner` at all.
2. **Harness changes missing from Scope.** `evals/agent-factory/harness/run.py` hardcodes `ROLES = ("lead", "implementer", "reviewer")` (line 200, enforced at line 1353), supports only two arms (`none` and `skill`, line 1322), injects `SKILL_LINE = "Use the agent-factory skill for this task.\n\n"` in the `skill` arm (line 1164), and marks any run invalid if `agent-factory` skill presence disagrees with `arm == "skill"` (line 960). Comparing a short discovery instruction without an installed skill or running a `gardener` fixture requires changes to `run.py` that are outside `atelier-0tvd`'s Scope ("Existing eval fixtures and small candidate documents or test builds").
3. **Shifting baseline from parallel items.** `atelier-0tvd` is blocked only by `atelier-cdgo`, so `atelier-pm0z` and `atelier-zmho` run in parallel while mutating `skills/agent-factory/`, which is both what `bundled.ts` embeds and what `run.py` stages via `--ref`.

Fix: Include at least one lead/dispute regression case (such as `lead-stalled-item` or `kept-finding-wrong`) and `three-findings` in `atelier-0tvd` to guard the split delivery, narrow the Goal so roles without eval fixtures (such as `planner`) are clearly documented as retained by inspection rather than eval-proven, add the necessary `evals/agent-factory/harness/run.py` arm and role changes to `atelier-0tvd`'s Scope, and pin the control arm's `--ref` and `EVAL_ATELIER` binary against parallel `atelier-pm0z`/`atelier-zmho` merges.

## Finding 4: Important: `atelier-xusp` leaves `--workflow` mismatch validation and unanchored-base behavior ambiguous

Recommendation: fix now

`architecture.md` says of explicit replacement: "Reject duplicate, unknown or dangling replacement targets and missing or empty replacement text. For an unanchored base retain warnings and refuse to suppress bundled text." Two normal cases are left underspecified against `ts/packages/workflow/src/{policy,guide}.ts` and `ts/packages/cli/src/workflow.ts`:

1. **`--workflow` overriding `policy.workflow`.** `default` and `latest` do not share the same catalog (for instance, `role/product-manager`, `procedure/planning`, `procedure/design-first-review`, `standard/plan`, and `standard/writing` exist only in `latest`). `readPolicy(git, commit)` currently validates `.atelier/workflow.toml` without knowing the caller's `--workflow` flag. If a `latest` repository declares `replace = ["procedure/planning"]`, the plan does not specify whether `atelier guide --workflow default` fails as an unknown target or ignores that replacement under `default`.
2. **Unanchored base behavior.** Today `atelier guide` and `atelier status` succeed (exit 0) on an unanchored clone (`ts/packages/workflow/test/moments.test.ts` lines 369-388) with `base.anchored: false` and a warning, while only `validate` exits 1. Saying "refuse to suppress bundled text" does not distinguish between failing `atelier guide` and `atelier status` with exit 1 on any unanchored clone that uses `replace` (which would break fresh clones before `atelier trust` or `git remote set-head`) versus keeping exit 0 while ignoring `replace` so bundled text still prints alongside a warning and JSON indicator.

Fix: Specify both contracts in `architecture.md` and `atelier-xusp`: validate `replace` targets against `policy.workflow` (and define how `--workflow` handles a target absent from the overridden catalog), and specify that on an unanchored base `atelier guide` and `atelier status` stay readable (exit 0) while ignoring `replace` so bundled text is not suppressed, reporting the ignored replacement in text and JSON.

## Finding 5: Shrink: `atelier-pm0z` and `atelier-zmho` churn `skills/agent-factory/` in two sequential items right before `atelier-9lf6` abandons it and `atelier-z3ka` retires it

Recommendation: fix now

`atelier-pm0z` edits six files under `skills/agent-factory/` (`Done when` to `Ready for review`), and `atelier-zmho` (blocked by `atelier-pm0z`) then rewrites `skills/agent-factory/SKILL.md`, edits default guidance and `AGENTS.md`, and resolves `skills/atelier/SKILL.md` (`atelier-next`). Immediately afterward, `atelier-9lf6` (blocked by `atelier-zmho`) moves bundled sources off `skills/agent-factory/` and rewrites all five roles and procedures, and `atelier-z3ka` retires the installed skill.

On `master`, both `atelier-pm0z` and `atelier-zmho` already noted on 2026-12-26 that they touch the same skill files. Running them as two separate sequential items that polish `skills/agent-factory/` before retiring it doubles review and merge churn for temporary files and unnecessarily gates `atelier-9lf6` behind transitional `SKILL.md` edits.

Fix: Collapse `atelier-pm0z` and `atelier-zmho` into one small transition item that updates `AGENTS.md` to supported Bun commands, removes the obsolete `skills/atelier/SKILL.md` (`atelier-next`), and fixes the broken Rust commands and `Ready for review` wording in `skills/agent-factory/` in a single pass. Keep `atelier-9lf6` blocked only on what genuinely conflicts rather than on multi-step skill-bridge polish.

## Finding 6: Important: The plan leaves the in-repo fate of `skills/agent-factory/` ambiguous and misses active consumers that will break CI or keep `/agent-factory` live

Recommendation: fix now

`mission.md` requires that "The build, active evaluations and prompts have no dependency on the retired installation," `atelier-9lf6` moves bundled sources off `skills/agent-factory/` while keeping the old installation usable, and `atelier-z3ka` retires the installed entry. The plan never states whether `skills/agent-factory/` is deleted from `master` in `atelier-z3ka` or kept in tree, and `architecture.md`'s consumer inventory misses several verified dependencies in this repository:

- `ts/packages/server/src/config.ts` lines 11-12 still define `SESSION_MESSAGE` instructing agents to "Load the Agent Factory skill (/agent-factory)" (`architecture.md` says "if it still exists after the server work" instead of verifying it; it exists at `f05813c94618` and has no explicit item owner).
- `ts/packages/delivery/test/repository-checks.test.ts` line 36 hardcodes `const READ = ["ts", "skills/agent-factory"]`.
- `evals/agent-factory/atelier-component.toml` line 10 watches `skills/agent-factory/**`, which `ts/packages/cli/test/dogfood.test.ts` cross-checks against `scripts/ci-jobs.sh` and `scripts/ci-jobs.test.sh`.
- `evals/agent-factory/harness/test_run.py` (lines 192, 199, 205, 448, 698) stages `"skills/agent-factory"` from `"HEAD"`, so removing `skills/agent-factory/` from `master` without updating `test_run.py` will break CI's `evals` job.

In addition, `atelier-z3ka` bundles in-repo retirement with host-local installation, global instruction edits, symlink removal, and other-repository coordination. If `atelier-z3ka` removes `skills/agent-factory/` in the same PR that relies on installing `atelier-9lf6`'s release first, the ordering between installing/verifying the new binary on the home host and deleting the in-repo files is unclear.

Fix: State explicitly in `decisions.md` and `architecture.md` whether `skills/agent-factory/` is removed from `master` in `atelier-z3ka` (with `test_run.py`, `evals/agent-factory/atelier-component.toml`, `ts/packages/delivery/test/repository-checks.test.ts`, `scripts/ci-jobs.sh`, `scripts/ci-jobs.test.sh`, and `dogfood.test.ts` updated together). Assign updating `SESSION_MESSAGE` in `ts/packages/server/src/config.ts` to `atelier-9lf6` so the release built after `atelier-9lf6` already stops naming `/agent-factory`, and state clearly that host installation and live cutover verification happen on the `atelier-9lf6` build before any final in-repo removal of `skills/agent-factory/`.
