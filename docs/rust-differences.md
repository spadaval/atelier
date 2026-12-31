# Differences from the Rust tool

The Bun build (0.13.0) replaced the Rust tracker (0.10.0 on hosts, 0.12.0 the
last built). This page lists every behaviour that differs on purpose, in one
place, each with where its detail and tests live. Anything not listed should
behave as the Rust tool did; a difference found that is not here is a defect.
How to move a host across is in [the upgrade notes](upgrade.md).

On this repository's history at `4c777431c`, the Bun reader and both Rust
releases agree on every item's status, every held thread's status and every
next action: 370 items, 372 next actions, 0 differences
(`ts/scripts/compare.ts`; `ts/parity/README.md` keeps each run).

## Decisions that changed who may do what

- **Who may set or drop work is narrower.** Rust let any thread set or drop
  any item. Here anyone may change an open item; a started item only its
  holder, its mission's lead or planners, or the human; a mission only its
  lead, a planner or the human. Another thread takes an item over with
  `start`. (`ts/README.md`, Operations, `set` and `drop`; atelier-gz5j.)
- **A project extension runs only where a clone trusts it.** Rust had no
  extensions. Here `.atelier/workflow.toml` may name one TypeScript or
  JavaScript module, which adds to review briefs and validates verdicts.
  It runs with the user's privileges, so it loads only in a clone where
  `atelier trust` recorded the repository (local Git config, never
  committed), or under `ATELIER_TRUST_EXTENSIONS=1`. An untrusted or broken
  extension refuses validation, so an approval it would judge cannot merge.
  Policy is read from the base tip only, so a branch cannot relax its own
  review. (`ts/README.md`, "Guidance and extensions"; atelier-svrd.)
- **Plan amendments.** Its lead, a planner or the human may amend an agreed
  plan, so none of them reviews an amendment, and one independent verdict
  counts. (`ts/README.md`, Operations; atelier-xzg8.)
- **The lead's override is narrower.** `ATELIER_SKIP` passes a blocker on
  `start`, a mission's `close`, and the merge gate; a failed merge check
  only when the reason names its command. It never passes a proposal, an
  unagreed, done or dropped mission, or a landed settlement. Only the lead of
  the work's mission, the thread holding work in no mission, or the human
  passes rules; in Rust any thread did.
  (`ts/README.md`, "The lead's override"; atelier-6tem, atelier-vl73,
  atelier-kv6l, atelier-i72a.)

## What a thread is told to do next

- An item of a mission that is a draft on the base and open on its unmerged
  branch is not startable. Rust's `list` and `status` called it startable
  while its `start` refused it. This is the one difference the fixture
  comparison expects (`t-drafty`).
- An item labelled `needs-human` has no recommended next action and waits on
  the human; Rust listed it as waiting on a human without a per-item next.
- `start` of an item whose mission is done is refused, and `start --new` in
  a proposed, missing, done or dropped mission is refused.
- `submit` with an empty checklist is refused (as in Rust), and the
  recommendation says so beforehand.
- A done item says how it ended: `merged`, `closed`, `carried` or
  `unknown`.

(`ts/packages/core/test/next.test.ts`, `baseline.test.ts`; atelier-vl73.)

## Commands

The full table is `ts/README.md`, "The Rust tool's command forms", tested by
`ts/packages/cli/test/forms.test.ts`. In short:

- `new`, `set`, `drop`, `close`, `lead`, `review`, `verdict` and `respond`
  commit their own record change on the branch and print the commit. Rust
  wrote files and left the commit to the caller.
- `start --mission "<title>"` is `plan "<title>"`; `respond --mission M` is
  `--on M`.
- `start --backlog <slug>` pushes nothing. Rust pushed the branch as a claim.
- `submit` submits an item only. A mission's plan goes to review by pushing
  its branch and having two threads run `review <mission>`; a backlog
  branch lands with `publish`.
- `log` lists record commits with their subjects; `--all` is oldest first.
  `log --summary`, `--since`, `--until` and `log --component` are refused
  with the replacement (`list --done`, `patterns`, `affected`).
- `merge --trivial` is refused: have it reviewed, or pass the rules with
  the lead's `ATELIER_SKIP`.
- A refusal prints on standard output with exit 1 (with `--json`,
  `{refused, conditions}`); exit 2 is a usage error and exit 3 means not
  yet (CI, the forge's protection or a held lock).
- `status` names roles in the words the session hooks read, and `status
  --json` is the versioned orientation clients read.

## Behaviours ported or dropped

From `ts/README.md`, "Behaviours ported or dropped at the cutover"
(atelier-b5ms):

- Ported: the pre-commit hook's record rules (staged records valid, status
  changes only by lifecycle actions, no record commits on the base); the
  pre-push exception for a base with no forge, narrower (atelier-09av: only
  merge commits this clone's `merge` made pass, where Rust passed any
  two-parent commit with an `Atelier-Merge:` trailer); the review brief's
  component standards; `list --deferred`, `--disputed` and `--startable`.
- Dropped: `post-checkout` printing `status`; the post-approval notice in
  `show` and `merge`, and the server's post-approval comparison
  (`changed_since` is null); `show`'s component line; `log --summary`,
  `--since`, `--until`, `--component`.
- Refused, as Rust refuses it: a `schema_version` of `3.0`, or a
  configuration with none.

## Merge and publish

From `ts/README.md`, "Through the forge" and "Differences from the Rust
`merge` and `publish`":

- `merge` reads refs, so it refuses uncommitted work only in a checkout that
  has the merged branch or the base out. The base moves by a leased local
  push, which Git applies to a clean checkout; an untracked file is refused
  only where the merge would overwrite it, or under `.atelier/`. Rust ran
  `git merge --ff-only` in the base's checkout.
- The merge lock is the same `flock` on `atelier-merge.lock`, taken through
  `bun:ffi`, so `merge` runs on Linux and macOS only.
- Through the forge: the base is fetched before judging and again at the
  reread, a local base ahead of the forge's is refused, the forge's merge
  state is read strictly, a CI failure passes only by a reason naming the
  workflow, and the pull request's wording is Atelier's own.
- A merge's base checks all run before a refusal, which lists every
  failure. Rust stopped at the first.
- A landed settlement (a drop or close recorded on the base) cannot be
  changed by any merge, a typo fix included (atelier-kv6l).
- `publish` keeps no journal and replays nothing: a resume reads Git and
  the forge again, takes the base in whenever the private branch lacks it,
  and judges the private branch by the ordinary gate. Its ownership record
  keeps Rust's file name with different content, so each tool refuses the
  other's stopped publish. A backlog branch with no checkout can be
  published. After landing it removes only its own checkout, not every
  landed branch.

## Components and `check`

From `ts/README.md`, "Component checks" and "`atelier.ts` in `check`":

- Components are declared in `atelier.ts`, not in `atelier-component.toml`
  files, and need no `components = true`. There is no cache file.
- An edit to what `atelier.ts` declares runs every check, where Rust ran
  only the edited component's.
- A problem names the component and its field; a changed path that is not
  UTF-8 is written with `\xNN` escapes.
- `check --staged` validates only the index's `atelier.ts`; the hook itself
  judges the staged records too. `ATELIER_SKIP` passes neither a file that
  does not load nor a component that is not valid.
- `status` forecasts every held item that may merge, from its local branch.
- `affected` prints a refusal on standard output.

## Setting up a clone and pruning

From `ts/README.md`, "Setting up a clone and pruning landed work"
(atelier-65c9), each the more cautious choice:

- `setup` writes the hooks byte for byte as Rust does, and each tool finds
  the other's its own.
- A checkout missing only tracked files holds nothing unsaved; one that a
  process on this host is using is kept; `prune --apply` refuses when the
  base is not anchored; in a killed merge's checkout, a commit only HEAD's
  reflog reaches keeps it.
- The merge's sweep no longer runs `git worktree prune` or forces a removal,
  and `prune` keeps other commands' private checkouts.
- `status` does not print Rust's "no hooks" line or the pile-up count.

## atelier-server

What a client of the Rust `atelier-desk` sees change:

- Times end in `Z`, not `+00:00`, in answers and news. Both are RFC 3339
  times in UTC, and the core writes `Z` in every record.
- It has no web app, stops no mission and starts no planning session, so
  `POST /api/action` and `POST /api/sessions` are 404, a mission's page has no
  `can_stop`, an item's has no `can_answer`, and news has no `link`
  (atelier-z5cd, atelier-ey7h).
- It listens on loopback only (atelier-wyy7).
- A needs-human item reads as not startable, with a `cannot_start` line, as
  core decides (atelier-vl73), so the launch and motion routes do not offer it
  as ready.
- A plan change's standing has its `head`.
- A mission history's `action` is its commit subject's first word, and
  `passed_over` is empty: core reads history from commit subjects, as
  `atelier log` does, and skips a version that does not read without naming
  it.
- An item review's post-approval comparison is not made: `changed_since` is
  null, and `comparison_conflicts` and `comparison_error` are absent.
  atelier-b5ms dropped the notice it served, since `merge` refuses an approval
  whose Goal, checklist or Scope changed.
- A record that does not read is its repository's error in every list and
  fails its own page. The repository's other pages still read.

## Not ported

From `ts/README.md`, "Not yet here":

- The orientation does not list open amendments or the amendment reviews a
  thread holds; a reviewer names the mission and the branch.
- A drop's `leftBehind` reads committed changes only.
- A plan review's brief points at `git show <commit>:<path>` instead of
  preparing a blind checkout.
