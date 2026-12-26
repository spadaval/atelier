---
schema: atelier.review
schema_version: 3
round: 1
commit: ae3293008d0c5009b0ca78c49360b2c8eb94fbd4
reviewers:
- thread:delegated-task:command%3Amcp%3A9b18dfdc-696f-4c68-aa7f-305a3a7488e3%3Adelegate-task%3Ac0601cdc-a6f3-46a1-8923-774da571cd18
model: gemini-4-neon
verdict: approve
created_at: 2026-12-26T22:46:42.374Z
---

## Summary

- **Complexity:** medium. The change adds one new read-only presence detector (`ts/packages/core/src/presence.ts`) and splits `role/implementer` from `procedure/implementation` across the CLI and workflow packages, with no new persistent state.
- **Value:** high. It proves portable role guidance end to end on the compiled binary without weakening project error reporting, which unblocks the rest of mission `atelier-crnm`.
- **Risk of merging it:** low. Only `atelier guide` uses `findProject`, tracking commands are untouched, and every error path fails closed rather than falling back to bundled defaults.

The value outweighs the complexity and risk.

### What I checked

- Read `.atelier/items/atelier-cdgo/item.md`, `.atelier/missions/atelier-crnm/architecture.md`, `.atelier/missions/atelier-crnm/decisions.md`, and the full diff `master...ae3293008d0c` (PR #501). Confirmed `skills/agent-factory/` has no changes.
- Built `ts/dist/atelier` from `ae3293008d0c` in a detached temporary worktree outside the source tree (`bun install --frozen-lockfile`, `bun run build`) and ran `bun run typecheck`, `packages/cli/test/guide.test.ts`, `packages/workflow/test/moments.test.ts`, `packages/workflow/test/workflow.test.ts`, `packages/cli/test/forms.test.ts`, `packages/cli/test/cli.test.ts`, `packages/cli/test/e2e.test.ts`, `packages/cli/test/dogfood.test.ts`, `packages/cli/test/public-files.test.ts`, `pi-extension/test.mjs`, `atelier check --repo . --at HEAD`, and all 30 negative controls in `ts/packages/cli/test/controls.ts` (all passed locally on Bun 1.5.0 / Git 2.53.0).
- Ran direct probes against the compiled binary in disposable directories outside the source tree: read-only empty directories and read-only plain Git repositories (including read-only `.git` and `HOME`), clones of empty remotes, linked worktrees of plain and Atelier repositories (including a branch deleting `.atelier`), `extensions.worktreeConfig`, sparse checkouts excluding `.atelier/`, spaces in paths, plural and `.md` address spellings, cross-directory `--repo`, bare repositories and `.git/` interiors, uppercase `[Atelier]` config sections, dangling symrefs, non-commit remote refs, and damaged `.git` directories.
- Verified exact byte parity between `procedure/implementation` in `default` and `latest` and their source files (`skills/agent-factory/roles/implementer.md` and `ts/packages/workflow/guidance/latest/roles/implementer.md`), and between scratch and tracked reads of `role/implementer` in both workflows.

### Open design choices

- Serving one `role/implementer` file across both workflows via `latest`'s overlay on `default` is the right call: nothing in the role text depends on the workflow, and a second copy would drift.
- Refusing a plain repository when another local or remote-tracking branch holds `.atelier/*` traces, or when a remote's `HEAD` symref is dangling, is the right fail-closed call: it prevents hiding an unanchored project whose working branch removed `.atelier/`, and both errors name the branch or the exact `git remote set-head <remote> --auto` command. Normal clones of empty remotes do not create a dangling `origin/HEAD` and still get bundled defaults.

### CI note (not filed as a finding because CI already reports it)

PR #501's `CI/changes` and all four `CI/evals` jobs passed, and Linux release builds passed (`darwin` builds were still queued). `CI/ts` (1087 pass, 5 skip, 1 fail) and `CI/controls` both failed on one assertion in `ts/packages/cli/test/guide.test.ts:338` (`"a .git file that leads nowhere"`): the test expects `"/nowhere/x"` (Git 2.53's `fatal: not a git repository: /nowhere/x`), whereas CI's Git 2.56.1 prints `fatal: gitfile does not point to a valid repository: <dir>/.git`. `findProject` still fails closed with exit 1 on Git 2.56.1; updating that test assertion to accept both Git wordings will unblock CI and merge.

### What I could not check

- macOS and Windows builds or execution (both `darwin` release builds were still queued on PR #501).
- Partial clones without trees.
- Live LLM compliance with following `procedure/implementation` from `start` and `status` pointers (belongs to `atelier-0tvd`).

## Finding 1: Useful: findProject falls back to bundled defaults when a damaged .git directory sits inside an enclosing plain Git repository

Recommendation: defer
Dropped by mcp:launch:fec49bbe8fd284ff13397b9e7db8a5debb5d30a2aa8e369f7ff7665f062605c0: Fixed before the merge in ff1b9d78f, with tests; the item's Responses say how

In `ts/packages/core/src/presence.ts:51-71`, `findProject` only checks for a damaged `.git` directory that Git skipped (and intermediate `.atelier/*` traces) when `git rev-parse --show-toplevel` exits non-zero. If an ancestor directory is a valid plain Git repository (for example a dotfiles repo in a parent directory or a plain workspace repo), Git skips a damaged `.git` directory lacking `HEAD` and returns exit 0 with the enclosing repository's root. `findProject` then inspects only the enclosing root and returns bundled guidance alone.

Reproducer on the compiled binary:

```sh
mkdir -p /tmp/outer/proj/.git /tmp/outer/proj/.atelier
git -C /tmp/outer init -q -b main
git -C /tmp/outer -c user.name=t -c user.email=t@t commit --allow-empty -q -m init
printf 'schema_version = 3\nslug = "demo"\nbase_branch = "master"\n' > /tmp/outer/proj/.atelier/config.toml
(cd /tmp/outer/proj && atelier guide)
```

This exits 0 and prints `Bundled guidance alone: the Git repository /tmp/outer has no Atelier project`, despite `.git/` and `.atelier/config.toml` existing in the current directory. When `top.code === 0`, walking `realpathSync(dir)` up to `realpathSync(root)` and failing if any intermediate directory contains `.git` (which Git forbids tracking inside a valid repository) closes this gap with no false positives.

## Finding 2: Useful: atelier guide --repo "" silently reads the current directory inside an Atelier project

Recommendation: defer
Dropped by mcp:launch:fec49bbe8fd284ff13397b9e7db8a5debb5d30a2aa8e369f7ff7665f062605c0: Fixed before the merge in ff1b9d78f, with tests; the item's Responses say how

In `ts/packages/cli/src/main.ts:392-395`, the empty `--repo` check runs after `findProject(values.repo)` and only when `!project.present`. Outside a project, `atelier guide --repo ""` exits 2 with `--repo is empty: it takes a directory`, while inside a configured Atelier project it exits 0 and reads the current directory's project (or exits 1 with the project's error if broken). Moving `if (command === "guide" && values.repo === "")` before `findProject` makes `--repo ""` fail consistently with exit 2 for `guide` and avoids calling `git -C ""` and `realpathSync("")`.
