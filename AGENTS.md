# Repository Map

This file is a map to the repository's durable guidance. Keep process and
product policy in the linked sources instead of duplicating it here.

## Starting

Run `atelier status` first; Claude Code and Codex run it at session start
through the hooks in `.claude/settings.json` and `.codex/hooks.json`. It
says who you are in this repository, what you hold, and the next command.
`atelier guide` lists the guidance: `role/<name>` is what your role weighs,
and the procedure `status` names beside it holds the steps. Before you start
work in a role, read that role's guide. `atelier --help` says what each
command does.
Start a fresh agent for each handoff Atelier assigns to another thread.
If a session starts in a different repository from its task, run `atelier
status` again in the task's checkout.

## Work

Records live in `.atelier/`: a mission in `missions/<id>/mission.md`, an
item in `items/<id>/item.md` with its reviews beside it. They are committed
with the code they describe. The repository's policy, its base, forge, merge
checks and components, is the root `atelier.ts`, which is code: it changes on
an item's branch. A new clone runs `atelier trust` once, or every command
that needs the policy refuses.

- Every change lives on an Atelier branch and reaches `master` only by
  `atelier merge`. There are three kinds: `<item-id>` for an item's code and
  records, `<mission-id>` for a new mission's plan, items and reviews, and
  `backlog/<slug>` for record changes tied to neither, such as changing
  or dropping an item, leading or closing a mission, or a lead's notes.
- File or update an item on any Atelier branch that will merge. This includes
  `new --from`, `set`, `drop`, closing an open item and settling a deferred
  finding of a done item. Each commits its own change on the branch, and it
  lands with the branch. Use `start --backlog <slug>` if you need a branch.
  A plan reviewer files separately after recording the verdict.
- Every command that changes a record commits that change to one branch.
  `start` makes a branch and leaves your checkout where it was, so `git
  switch` to it. `submit` sends an item to review and pushes its branch,
  `merge` lands a branch, and `publish` lands backlog records.
  From any checkout, `atelier publish` accepts `lead`, `set`, `drop` or
  `close <item> '<result>'` with their usual arguments. For batches,
  `new`, `new --from` or a mission Result, author on a backlog branch and
  run bare `atelier publish`. To close a mission, commit its `## Result`
  there, then run `atelier close <mission> --branch backlog/<slug>`, which
  reads the commit. Resume with the command it prints.
- Nothing here waits for a person to approve it. Decide, ship a change a
  revert undoes, and tell the human. Ask first only before a step a revert
  cannot undo (lost data, money spent, credentials, anything sent outside).
  Label an item `needs-human` only for such a step, for one only a person
  can do, or when the human set it aside.
- An item is open from the moment it is filed: once
  its record is on `master` and its blockers are done, `atelier start <id>`
  takes it. To hold later work back, give it a blocker (`atelier set <id>
  --blocked-by <ids>`).
- A mission is planned in conversation with the human: `atelier plan
  "<title>"`, write the plan and its items, commit and push its branch, and
  two reviewers who did not plan it each run `atelier review <mission>` and
  `atelier verdict approve` or `changes`, which commit to the branch. Both
  count. Commit a fix before `atelier respond <finding> --fixed`, or record
  why with `--declined '<reason>'`. Each answer lands under `## Plan
  responses`. Once all round-1 fix-now findings have answers, `atelier merge`
  lands the plan. A mission is never submitted. Later
  rounds are optional, including after plan edits or split verdicts.
- An item, in order: `atelier start <id>` (a branch named `<id>`), switch to
  it, implement, tick every box under `## Ready for review` (legacy `## Done
  when`), write the `## Report`, commit, and `atelier submit`. A reviewer, in
  a thread that did not write the change, runs `atelier review <id>` and
  `atelier verdict approve`, `conditional` or `changes`. After `changes` the
  implementer fixes and submits again. After `conditional` it fixes each open
  finding in a later commit and runs `atelier respond <finding> --fixed`. The
  approved item lands with `atelier merge`.
- A question the implementer cannot settle goes to the thread that started
  it, as advice. A finding it disputes is rebutted in the Report's
  Responses with `atelier respond <finding> --rebutted '<fact>'`, and a fresh
  reviewer in the next round keeps or withdraws it; `atelier list --disputed`
  lists each one. From round 3 a round that asks for changes waits for the
  lead's `atelier rule <id> fix|reshape --reason '<why>'`.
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
- `atelier submit` pushes an item's branch and opens its pull request, so CI
  runs during the review. For any other branch `merge` or `publish` does both.
  `atelier merge` waits for CI on the branch's latest code for up to 9
  minutes, runs the merge checks in `atelier.ts` on the merged tree, and has
  the forge merge the pull request. Exit status 3 means the forge or CI is not
  ready. An item can reuse ancestor CI when its diff to the head touches only
  `.atelier/items/` and `.atelier/missions/`. Changing `atelier.ts`
  needs fresh CI. Record-only merges skip the workflow wait and still run
  local `atelier check` on the merged tree. Branch protection still applies.
  Use Atelier to open and merge pull requests.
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
- The server behind T3 Code's Atelier frontend, `atelier-server`:
  `docs/architecture/server.md`. What it defends and does not:
  `docs/architecture/server-threat-model.md`. Its routes and responses:
  `docs/architecture/server-api.md`. It has no web app: `docs/design.md`,
  "Tried and removed", says why the Desk went.
- T3 Code integration lives in the spadaval/t3code fork under apps/web/src/atelier/.
- Agent Factory's constitution and authoring rules:
  `docs/product/agent-factory.md`; its evals: `evals/agent-factory`.
- Components, declared in `atelier.ts`, and diff-scoped merge checks: the
  Components sections of `docs/product.md` and `docs/design.md`.

## Command References

- Installed CLI: `atelier`, the Bun build, whose commands the workflow above
  uses. It installs with `bun scripts/install.ts --prefix <dir>` from `ts/`,
  into `<dir>/bin` alone. It accepts the retired Rust tool's commands or
  refuses them naming the replacement (`ts/README.md`, "The Rust tool's
  command forms"), and `ts/packages/cli/test/guidance.test.ts` runs every
  command this file and the default guidance name. A host still on Rust
  0.10.0 (atelier-7w9s) keeps the skill copy that matches it. The Rust source
  left this tree with atelier-zsqd and stays in Git history (`docs/design.md`,
  "Workspace and crates").
- The server: `ts/packages/server`, whose `src/api/` holds the response types
  T3 Code's frontend reads; its unit, installer and helpers are in
  `ts/service/`. Its executable and unit are `atelier-server`, `atelier-desk`
  before 0.13.0.
- The tool itself (mission atelier-lbf7): `ts/`, with `bun install
  --frozen-lockfile`, `bun run typecheck`, `bun test` and `bun run build`
  there. The build writes `ts/dist/atelier` and
  `ts/dist/atelier-server`; see `ts/README.md`. CI's `ts` job runs them, and
  `.github/workflows/v-release.yml` builds both for Linux and macOS on a
  pull request that changes `ts/`, publishing only on a `v*` tag.
- Locally, run the typecheck and the test files that cover your change
  (`bun test <file>` from `ts/`), each file whole: tests share a process, so
  one that passes alone with `-t` can fail in its file. A test that writes an
  `atelier.ts` does it through `Fixture`, `commitOn` or `ownText`
  (`ts/packages/core/test/fixture.ts`), which make its text its own. The full suites run on Linux in CI on the
  pull request (`.github/workflows/ci.yml`), and that run gates the merge.
  CI's jobs are `ts` (the tool's typecheck, tests, build, `atelier check`
  on the records, and Pi's extension), `controls` (the delivery and CLI
  guard controls), `server-controls` (the server's guard controls) and
  `evals`. Each runs only for the paths `scripts/ci-jobs.sh` names for it, so a change
  to tracker records, or to top-level docs other than this file, runs none of
  them. The
  `changes` job, which runs on every change, also refuses a tailnet address
  or name or a home directory path in a tracked file
  (`ts/packages/cli/test/public-files.test.ts`). The parity test
  against the retired Rust tool reads its recorded answers
  (`ts/parity/README.md`).
- The root merge checks in `atelier.ts` run `bun` on the merged
  tree of every item's merge, so the host that merges needs Bun.
- Each subsystem is a component in `atelier.ts`: what its tests read beyond
  its directory (`watch`), and how a reviewer should weigh a change to it. When
  you change what a subsystem's tests read, or `scripts/ci-jobs.sh`, change
  its component in the same item: `ts/packages/cli/test/dogfood.test.ts`
  fails when the two disagree in a way it does not list.
- The cutover kit, `scripts/cutover/`, stays until the work host has
  adopted the new tool (`scripts/cutover/README.md`). It builds and installs
  the Rust tool from the checkout it runs in, so run it from a checkout of
  694df136d or another commit that still holds `crates/`. Only two of its
  files run from this tree: `convert_policy.ts` writes a repository's
  `atelier.ts` from the TOML files older builds of `atelier` read, and
  `policy_sitting.sh` moves a host's repositories to it in one sitting
  (`docs/upgrade.md`).
