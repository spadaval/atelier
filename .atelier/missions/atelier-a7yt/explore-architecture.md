# Architecture and failure modes

Source paths start at `ts/packages/` unless they name another root directory.

## Fork 1: how every command reads `atelier.ts`

**Choose the commit before importing anything.** In `cli/src/eval-loader.ts`,
`loadTrustedProject` calls `resolveBase` before it checks trust. In
`core/src/repository.ts`, `resolveBase` reads config from the local base and
remote copies to choose the forge, sometimes even from HEAD to name the base.
In `workflow/src/policy.ts`, `trusted` needs the slug and `setTrust` needs a
resolved base. Importing each candidate to find its forge would run code
from remotes that have no say in the final selection. Calling
the loader from `readConfig` would also recurse.

One option is to require literal exports for slug, base and forge in the
same `atelier.ts`. Read just those declarations as syntax, including when
`trust` runs, and reject computed values there. Keep the current rules for
disagreeing remotes and a local base ahead of its forge. Import only the
selected commit after trust. This costs a restricted syntax and a parser.
It also lets `server/src/programs.ts` (`programs`) resolve a tip without
running project code, even when no explicit program branch was configured.
Keep `trust --revoke` independent of a successful import so a broken module
cannot prevent revocation (`cli/src/main.ts`, `run`, opens a session first).

Two corrections matter for the cost estimate. `workflow/src/engine.ts`
already loads trusted project code in `sources` and `validate`, including
from `delivery/src/merge.ts` in `land`. Validation already refuses an untrusted
extension. In `delivery/src/components.ts`, `catalogAt` lists
the tree and reads descriptor blobs on each call. The disk cache described
in `docs/design.md` under Components is absent from this Bun path.

At `34d408d2b`, seven runs of installed `atelier status` (0.13.0) in the
repository took a median 1,227 ms. In seven fresh `bun -e` processes from
`ts/packages/cli`, `Effect.runPromise(loadTrustedProject(...))` through
cleanup took a median 71 ms, or 200 ms including process startup. I mapped
only the entry's `git ls-tree` request and returned path to present
`ts/examples/journal/atelier.ts` as the root file, using the real repository
refs, Git blobs and CI trust setting. In one process, seven calls took a
median 49 ms including base resolution, which alone took 34 ms. These are
separate measurements. Adding 71 ms per command would double-count work.

Try sharing one load per resolved tip within a command before caching across
commands. `land` and `beforeLock` in `delivery/src/merge.ts` reread after
fetches. `materializeGraph` in `cli/src/eval-loader.ts` scans imports but
permits built-ins, so blob IDs alone cannot identify environment-dependent
output. A server child with a timeout still has the caller's file access.
`Desk.read` in `server/src/server.ts` also reuses sessions by refs and HEAD.
Revoking trust changes neither. Check trust before reusing executable policy.

**Test first.** Give HEAD and a losing remote modules that throw if imported.
Run `trust`, `status` and CI's `check --at HEAD`, then revoke trust without
moving a ref. Only the trusted winning base may execute. The check must
still diagnose a malformed candidate. `openRepository(dir, { at })` in
`core/src/repository.ts` currently reads config at the requested revision.

## Fork 2: moving a host's repositories with no reader of both forms

**Try one reviewed replacement per repository under the old binary.** A
second deletion merge leaves two sources in circulation and makes the new
binary responsible for removing the old one. The November record conversion
in `docs/design.md` changed records the old tool had to read. Here
`core/src/changes.ts` (`isCode`) treats the replacement as item work,
`cli/src/hooks.ts` (`preCommit`) excludes deletions from staged config
parsing, and `delivery/src/merge.ts` (`land` and `recordsKept`) reads the
old policy from the base and the records from the merged tree. It need not
parse a replacement config to enforce existing checks, review and CI.

The old tool cannot validate the new policy. Have the new reader check the
candidate declarations as data in that same change. In this repository
`.github/workflows/ci.yml` builds the candidate CLI and runs `check --at HEAD`.
Its first conversion PR still has a TOML-only accepted base. That check must
work without importing the PR or requiring new policy on the old base.
`ts/scripts/rehearse.ts` also opens the checkout's TOML in its history step,
and `delivery/test/repository-checks.test.ts` reads it at module load.

Prepare the replacements together, land each once and switch the installed
CLI and server in that window. Expect a short outage per converted clone.
`delivery/src/prune.ts` (`afterMerge`) reopens the repository and reports
cleanup failure without undoing the merge. Even a base push without a forge
needs the new CLI because `cli/src/hooks.ts` (`runHook`) opens the repository.
`server/src/config.ts` (`isRepository`) checks HEAD and `Desk.github` in
`server/src/server.ts` parses TOML separately. A stale checkout can hide a
converted base from discovery even after a simple filename substitution.

**Test first.** Rehearse a deletion and replacement on one item with the
released merge command, a failing old root check, then a passing one. Verify
the first refusal and the second landing, new trust and status, a no-forge
pre-push and discovery while HEAD still names an older branch. Include a
project already exporting workflows. `extractProjectExports` in
`cli/src/eval-loader.ts` requires that map and `server/src/programs.ts`
imports its reader from `@atelier/workflows`. Retiring the separate path
requires moving those consumers even if the record model stays unchanged.

## Fork 3: where a component is declared

**Read proposed components without executing the branch.**
`merging` and `select` in `delivery/src/components.ts` use the merged
catalog for additions, moves and renames. `forecast` in
`delivery/src/forecast.ts` can read a virtual tree or a conflicting head.
`checkDescriptors` and `reviewStandards` in `cli/src/components.ts` also
read the index, checkout or review head. Importing arbitrary expressions
from those sources would defeat the accepted-base rule. Reading only the
base loses new checks and cannot tell a move from a deletion.

One option extends the literal reader from fork 1 to a typed component
array with explicit directories and optional direct imports of literal
objects. Reject calls, dynamic spreads and ambiguous declarations there.
This costs expressiveness but preserves one entry point. Validate directory
existence and uniqueness explicitly. Today `scan` derives directories from
descriptor paths and `validate` checks duplicate names and document paths.
For moved components, keep the base's review guidance by name even when
`merging` selects checks from the new directory (`reviewStandards`).

Track which modules declared each component. `Catalog.selected` currently
forces all checks on config edits and all of one component's checks on
descriptor edits, even outside its globs. An imported policy edit can now
match neither. A simpler option runs all checks for any declaration change.
Include those paths in `scripts/ci-jobs.sh` (`needs_ts`), which misses a
root `atelier.ts` edit today, and replace the independent TOML scan in
`core/src/patterns.ts` (`componentsAt`). `git ls-files '*atelier-component.toml'`
lists two files here. Neither declares a check, so this repository alone
cannot demonstrate that selection still works.

Restrict policy imports to code paths or classify them as code explicitly.
`core/src/changes.ts` (`isCode`) treats almost everything under `.atelier/`
as records. A backlog branch could otherwise edit an imported module there
without the item checks that `delivery/src/merge.ts` (`land`) runs.

**Test first.** Edit only an imported declaration to weaken a check whose
globs exclude that file. Both forecast and merge must select the old check.
Then move the component with its name intact. Expect its new check, the old
review guidance and no gone warning. Put a throwing top-level statement in
the candidate to expose any accidental import during either comparison.
