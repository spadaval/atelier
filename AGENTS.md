# Repository Map

This file is a map to the repository's durable guidance. Keep process and
product policy in the linked sources instead of duplicating it here.

## Starting

Run `atelier status` first; Claude Code and Codex run it at session start
through the hooks in `.claude/settings.json` and `.codex/hooks.json`. It
says who you are in this repository, what you hold, and the next command.
Agent Factory (`skills/agent-factory`, loaded as `/agent-factory`) says how
to decide; `atelier <command> --help` says what each command does.
If a session starts in a different repository from its task, run `atelier
status` again in the task's checkout.

## Work

Records live in `.atelier/`: a mission in `missions/<id>/mission.md`, an
item in `items/<id>/item.md` with its reviews beside it, and the rules in
`config.toml`. They are committed with the code they describe.

- Every change lives on an Atelier branch and reaches `master` only by
  `atelier merge`. There are three kinds: `<item-id>` for an item's code and
  records, `<mission-id>` for a new mission's plan, items and reviews, and
  `backlog/<slug>` for record changes tied to neither, such as changing
  or dropping an item, leading or closing a mission, or a lead's notes.
- File or update an item on any Atelier branch that will merge. This includes
  `new --from`, `set`, `drop`, closing an open item and settling a deferred
  finding of a done item. Commit the paths the command prints. They land
  with the branch. Use `start --backlog <slug>` if you need a branch.
  A plan reviewer files separately after pushing the verdict.
- Four workflow commands act on Git. `start` claims a branch, `submit`
  sends it to review, `merge` lands it, and `publish` lands backlog records.
  From any checkout, `atelier publish` accepts `lead`, `set`, `drop` or
  `close <item> '<result>'` with their usual arguments. For batches,
  `new`, `new --from` or a mission Result, author on a backlog branch and
  run bare `atelier publish`. Resume with the command it prints.
- An item is open from the moment it is filed and needs no go-ahead: once
  its record is on `master` and its blockers are done, `atelier start <id>`
  takes it. To hold later work back, give it a blocker (`atelier set <id>
  --blocked-by <ids>`).
- A mission starts from the human's direction: `atelier start --mission
  "<title>"`, write the plan and its items, `atelier submit`, and two
  reviewers who did not plan it each run `atelier review <mission>` and push
  their verdict to the branch. Both `approve` and `changes` count. Commit a
  fix before `atelier respond <finding> --fixed`, or record why with
  `--declined '<reason>'`. Commit the answers under `## Plan responses`.
  Once all round-1 fix-now findings have answers the plan can merge. Later
  rounds are optional, including after plan edits or split verdicts.
- An item, in order: `atelier start <id>` (a branch named `<id>`),
  implement, tick every box under `## Ready for review` (legacy `## Done when`)
  and write the `## Report`, `atelier
  submit`. A reviewer, in a thread that did not write the change, runs
  `atelier review <id>` and `atelier verdict approve`, `conditional` or
  `changes`. After `changes` the implementer fixes and submits again. After
  `conditional` it fixes each open finding in a later commit, runs
  `atelier respond <finding> --fixed` and commits the Report's
  `### Responses`. The approved item lands with `atelier merge`.
- A question the implementer cannot settle goes to the thread that started
  it, as advice. A finding it disputes is rebutted in the Report's
  Responses, and a fresh reviewer in the next round keeps or withdraws it; `atelier
  list --disputed` lists each one.
- A mission is read with `atelier show <mission>`, which lists its items,
  their status and what is disputed in them, and with the files in its
  directory. `atelier list` shows all open work.

## Merge Policy

- Nothing is committed on `master` directly. A branch merges on what it
  holds. Only an item's branch may change code. It needs independent
  approval and passing CI on its latest code. Code edits and base merges
  after approval need no new review. Changing the Goal, Ready for review checklist or Scope
  does. A backlog amendment to an agreed plan needs one independent
  verdict on the amendment and answers to its fix-now findings. Deleting
  `mission.md` is refused. Each new mission still needs both round-1 reviews.
- Atelier trims trailing spaces, tabs and final blank lines on Markdown record
  writes. `submit` and `publish` also trim records changed on the branch.
- `atelier submit` pushes the branch and opens its pull request, so CI runs
  during the review. `atelier merge` waits for CI on the branch's
  latest code for up to 9 minutes, runs the merge checks in `config.toml`
  on the merged tree, and has the forge merge the pull request. Exit status
  3 means the forge or CI is not ready. An item can reuse ancestor CI
  when its diff to the head touches only `.atelier/items/` and
  `.atelier/missions/`. Changing `.atelier/config.toml` needs fresh CI.
  Record-only merges skip the workflow wait and still run local
  `atelier check` on the merged tree. Branch protection still applies. Use
  Atelier to open and merge pull requests.
- Git hooks guard the rules: pre-commit validates every record a commit
  changes, and pre-push refuses every push that moves `master`, since the
  forge makes its merges. `atelier setup` installs them in a
  new clone. A rule can be passed on purpose with `ATELIER_SKIP="<reason>"`
  on the command, which the commit records; use it only when you mean to.
- Branches are pushed over `origin`, whose URL here is HTTPS. A host without
  HTTPS credentials for GitHub needs one command in a fresh checkout:
  `git config remote.origin.pushurl git@github.com:spadaval/atelier.git`,
  or `gh auth setup-git`. `gh` must be signed in either way.
- Never force-push `master`. Never delete a remote branch by hand without
  the human: `atelier merge` alone deletes one, the branch it just merged,
  and only while that is still at the merged commit.

After merge, Atelier cleans up its landed private publish worktrees and
unused landed Atelier branches. To inspect eligible local checkouts and
branches, run `atelier prune`. Only `atelier prune --apply` removes them.

## Sources

- What it is for and what it does: `docs/product.md`. How it is built, what
  was tried and removed, and the decisions that govern it: `docs/design.md`,
  the one design record.
- The Desk, the human's web tool: `docs/product/desk.md` and
  `docs/architecture/desk.md`.
- The T3 Code extension, which shows the Desk inside T3 Code:
  `t3-extension/README.md`, and `t3-extension/AGENTS.md` for how to write its
  code.
- Agent Factory's constitution and authoring rules:
  `docs/product/agent-factory.md`; its evals: `evals/agent-factory`.
- Components, `atelier-component.toml` and diff-scoped merge checks: the
  Components sections of `docs/product.md` and `docs/design.md`.

## Command References

- Installed CLI: `atelier`. Hosts run the Rust 0.10.0 release until the
  cutover (atelier-en75); the workflow above uses its commands. Its source
  left this tree with atelier-zsqd and stays in Git history (`docs/design.md`,
  "Workspace and crates").
  The Bun build installs with `bun scripts/install.ts --prefix <dir>` from
  `ts/`, into `<dir>/bin` alone. It accepts those commands or refuses them
  naming the replacement (`ts/README.md`, "The Rust tool's command forms").
- The Desk's app: `desk/` (`pnpm test`, `pnpm e2e`; see `desk/README.md`).
- The experimental desktop frontend: `t3-frontend/`. Follow its README
  to build and test against the upstream pin. Edit the overlay and patches,
  never the generated source in `.cache/`. The `frontend` CI job tests the
  integration and builds the selectable folder.
- The T3 Code extension: `t3-extension/`. Its sources in `src/` build into
  `dist/custom.js` with `pnpm install && pnpm build`; `pnpm watch --outDir
  "<install folder>"` rebuilds into an installed copy on each save, and
  `python3 install.py` installs from the checkout after a build. Its tests,
  `node t3-extension/run-tests.mjs`, run that build in Chrome against a Desk
  built from this checkout (set `DESK` and `BROWSER`; see
  `t3-extension/README.md`).
- The tool itself (mission atelier-lbf7): `ts/`, with `bun install
  --frozen-lockfile`, `bun run typecheck`, `bun test` and `bun run build`
  there. The build writes `ts/dist/atelier` and
  `ts/dist/atelier-desk`; see `ts/README.md`. CI's `ts` job runs them, and
  `.github/workflows/v-release.yml` builds both for Linux and macOS on a
  pull request that changes `ts/`, publishing only on a `v*` tag.
- Locally, run the typecheck and the test files that cover your change
  (`bun test <file>` from `ts/`). The full suites run on Linux in CI on the
  pull request (`.github/workflows/ci.yml`), and that run gates the merge.
  CI's jobs are `ts` (the tool's typecheck, tests, guard controls, build,
  `atelier check` on the records, and Pi's extension), `controls` (the
  delivery and CLI guard controls), `desk` (the Desk's app), `extension`
  (the T3 Code extension's tests against `atelier-desk` and its app built
  from the same commit, and its release script's test) and `evals`; each
  runs only for the paths `scripts/ci-jobs.sh` names for it, so a change
  to tracker records or top-level docs alone runs none of them. The parity test
  against the retired Rust tool reads its recorded answers
  (`ts/parity/README.md`).
- The root merge checks in `.atelier/config.toml` run `bun` on the merged
  tree of every item's merge, so the host that merges needs Bun.
- Each of the four subsystems has an `atelier-component.toml`: what its tests
  read beyond its directory (`watch`), its fast merge checks, and how a
  reviewer should weigh a change to it. This repository has not set
  `components = true` yet (`atelier-oz72`), so they add no merge check or
  brief section here, though `atelier check`, pre-commit and `merge`
  validate them. When you change what a subsystem's tests read, or
  `scripts/ci-jobs.sh`, change its descriptor in the same item:
  `ts/packages/cli/test/dogfood.test.ts` fails when the two
  disagree in a way it does not list.
- The cutover kit, `scripts/cutover/`, stays until the work host has
  adopted the new tool (`scripts/cutover/README.md`). It builds and installs
  the Rust tool from the checkout it runs in, so run it from a checkout of
  694df136d or another commit that still holds `crates/`.
