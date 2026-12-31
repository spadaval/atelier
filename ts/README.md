# Atelier in TypeScript and Effect

The replacement for the Rust tracker (mission atelier-lbf7) is built here as
two executables with the names the hooks, the service and the clients
call, `atelier` and `atelier-server` (atelier-43ls; the second was
`atelier-desk` until 0.13.0). The first host has run it since 2026-12-24, and
the work host keeps the Rust tool until its cutover (atelier-7w9s). Install it
into a directory of your own choosing (see [Build, install and release](#build-install-and-release)). It reads Atelier's v3 records from Git and
tells a thread what it holds and what to do next, from one typed model that
every client reads (atelier-9i5w). Its lifecycle operations plan, lead, claim, submit, review, give verdicts, answer findings and close
(atelier-8ich), set fields and drop work (atelier-gz5j), record a lead's
override and ruling at the round cap (atelier-6tem), and amend an agreed
plan and settle deferred findings (atelier-xzg8), each committing one record
change to the right branch. `submit` pushes the item's branch to the forge's
remote and opens its pull request, and `merge` lands a branch, on a base
with no forge (atelier-2463) or through its forge (atelier-00p7).

## Layout

- `packages/core` (`@atelier/core`): the model. Records and their Markdown
  (`records.ts`, `markdown.ts`), findings and responses (`findings.ts`), Git
  (`git.ts`), where each record is read from (`repository.ts`), whether a
  directory has a project at all (`presence.ts`), what a thread does next
  (`actions.ts`), and the orientation every client renders
  (`orientation.ts`), and what leaves the host about it (`snapshot.ts`, with
  the scrub every string of it passes in `scrub.ts`). The write side: record editing (`edit.ts`), new IDs
  (`ids.ts`), the compare-and-swap commit (`commit.ts`) and the operations
  (`lifecycle.ts`, with `set` and `drop` in `planning.ts`, amendments of an
  agreed plan in `amendment.ts`, deferred findings in `deferred.ts`), and a
  plan's standing (`standing.ts`). The lead's override, check naming and
  rulings (`override.ts`), and `rule` and the history view (`rulings.ts`).
  Its entry point is `src/index.ts`.
- `packages/workflow` (`@atelier/workflow`): guidance, briefs and validators
  from the bundled workflows and a project's own handlers (atelier-svrd).
  See [Guidance and handlers](#guidance-and-handlers).
- `packages/workflows` (`@atelier/workflows`): opt-in public TypeScript API
  for typed per-item-type workflows, runtime graph and eligibility inspection,
  and durable Git-friendly YAML/Markdown persistence under `.atelier/work/`
  (atelier-dz9w). Independent of v3 records and CLI commands; see
  [packages/workflows/README.md](packages/workflows/README.md).
- `packages/delivery` (`@atelier/delivery`): landing reviewed work
  (atelier-2463). The merge (`merge.ts`), the base's merge checks
  (`checks.ts`), whether the components an `atelier.ts` declares are valid
  and which checks a merge selects (`components.ts`, with globset's globs in
  `globs.ts`; atelier-wee0, atelier-sff0) and the forecast of a merge's checks (`forecast.ts`; atelier-2k5x), the merge lock
  (`lock.ts`) and pushing a branch (`push.ts`); a clone's hooks (`setup.ts`),
  its checkouts (`worktrees.ts`) and pruning landed work (`prune.ts`,
  atelier-65c9). It reads `branchChanges` and the gates from core and the
  validators from the workflow package. See [Delivery](#delivery).
- `packages/cli` (`@atelier/cli`): `atelier`, which words what the core
  decided (`src/render.ts`) and provides the opt-in `atelier eval` command
  and trusted accepted-base project loader (`src/eval.ts`,
  `src/eval-loader.ts`, `src/eval-js.ts`; atelier-8kyf). `src/send.ts` is the
  one place that sends a snapshot off the host. See
  [Project workflows and `atelier eval`](#project-workflows-and-atelier-eval).
- `packages/server` (`@atelier/server`): `atelier-server`, the HTTP
  service that reads records for T3 Code's Atelier frontend (atelier-9gat).
  See [The server](#the-server).
- `service/`: the service's systemd unit, its installer, and the mail and
  `t3` helpers it installs (see [Running it as a
  service](../docs/architecture/server.md#running-it-as-a-service)).
- `examples/`: six supported, editable `@atelier/workflows` projects
  (Atelier, Kiln, Journal, Construction, Localization, Film), a shared
  engineering module, a multi-step `--file` script, and an isolated-repo CLI
  runner (`bun examples/run.ts`; atelier-zhpk). See
  [examples/README.md](examples/README.md).
- `trials/`: historical architecture experiments preserved as evidence for
  `atelier-75lp` (not the supported runtime; see
  [trials/README.md](trials/README.md)).
- `scripts/`: `build.ts` builds both executables and `install.ts` installs
  them (see [Build, install and release](#build-install-and-release));
  `compare.ts` and `parity.ts` compare the reader with a Rust
  `atelier` binary; `history.ts` reads every revision of a repository's base;
  `replay.ts` replays every recorded item verdict through the verdict rule,
  with negative controls; `mirror.ts` makes the read-only temporary copy the
  comparisons read.

Bun 1.4.5 (`.bun-version`), Effect 4.2.1 and TypeScript 7.0.2 are pinned in
`bun.lock`.

## Commands

From `ts/`:

```sh
bun install --frozen-lockfile
bun run typecheck
bun test                 # set ATELIER_BASELINE=<a Rust atelier> to compare with it live (parity/README.md)
bun run build            # dist/atelier and dist/atelier-server, standalone executables
bun packages/cli/src/main.ts status --repo ..
```

## Portable project links

`atelier open` follows a Markdown destination from any working directory,
including outside Git. The link names a project, never a machine or a grant:

```markdown
[Radio decision](atelier://kite/docs/Power%20plan.md#dusk)
[Radio mission](atelier://kite/@mission/kite-q123)
```

Use ordinary relative links such as `[Sibling](Decision.md)` within a
checkout. No folder registration or target-file annotation is required.

The reader explicitly supplies a local JSON binding file with `--sources`.
Keep it outside every named source checkout. For fictional checkouts:

```json
{
  "version": 1,
  "sources": [
    { "key": "kite", "root": "/canonical/radio/project", "branch": "main", "read": true },
    { "key": "notes", "root": "/canonical/notes/project", "branch": "main", "read": true }
  ]
}
```

```sh
atelier open 'atelier://kite/docs/Power%20plan.md#dusk' --sources /reader/sources.json
atelier open 'atelier://kite/@mission/kite-q123' --sources /reader/sources.json --json
atelier open --help
```

Keys are lowercase ASCII letters, digits and hyphens, starting with a
letter or digit, at most 63 characters. Paths are case-sensitive,
repository-relative and end in `.md`. Encode UTF-8 per path segment; raw
segments allow URI unreserved characters (`A-Z a-z 0-9 _ . ~ -`). Empty or
dot segments, encoded separators, backslashes, controls, double encoding,
queries and revision selectors fail. Only a literal leading `@mission` is
reserved; `%40mission` denotes an ordinary directory and a raw non-leading
`@mission` is invalid. A mission destination is exactly `@mission/<id>` with a lowercase hyphen-separated tracker ID, and has no
fragment. Its v3 mission schema and ID must match the directory. No other
branch is searched, even when checked out.

A Markdown hit returns the **whole source file**, project key, exact commit
and repository-relative path. A fragment adds the one-based line of its
unique ATX heading (`#` through `######`, indented at most three spaces).
Headings inside leading YAML front matter or backtick/tilde fences are
ignored. Fragments must already be lowercase canonical slugs. Slugs lowercase
Unicode letters, retain letters, numbers, underscores and hyphens, remove punctuation and replace whitespace with
hyphens: `## Dusk!` becomes `#dusk`. No duplicate-number suffixes are guessed;
two matches fail. Setext and HTML headings and inline markup interpretation
are outside this subset. Missing headings fail separately from ambiguous
ones. Mission hits return the complete record including its body.

Each read reloads the bindings. Remove an entry or set `read` to `false`
to revoke it. Unknown and ungranted keys have the same text and JSON
denial, with no target metadata, path, content or raw error. A duplicate
binding blocks that key, leaving unrelated keys usable. The link cannot
supply another mapping or choose a ref. No binding file is discovered,
and an origin, a clone's trust in its `atelier.ts` or a program summary the server
may publish gives no document permission. This command changes no grant of
the server's.

The root must be the canonical checkout root, including for linked Git
worktrees; a symlink root or a missing nested checkout cannot fall through
to its parent. The named local branch is resolved to one commit, then Git
reads only a regular blob with strict UTF-8, no binary controls and at most
1 MiB. Its size is checked before reading contents. Symlinks fail.
Working-tree edits and executable project files have no effect. Reads do
not fetch, run project code, stage, write or update bindings. An authorized
but disconnected source reports `source_unavailable`, distinct from a
broken destination (`not_found`); failures never include raw paths or Git
errors. Exit codes are 0 for a hit, 1 for refusal, and 2 for CLI usage.

Moving a checkout costs one local `root` edit, with zero incoming link edits.
Renaming a document breaks each incoming path: repair **N destinations for
N incoming links**, with zero binding edits. This reader does not track
renames, infer access, search other clones or establish identity if an
operator replaces a repository in place. The operator maintains that
binding. Remote access, client rendering and long-term recall are untested.

Run the isolated before/after trial from `ts/`:

```sh
bun examples/project-links/run.ts
bun test packages/core/test/project-links.test.ts packages/cli/test/open.test.ts
```

It creates two fictional repositories both named `project`. Every CLI
process starts in a third directory outside Git. `show` refuses the full
addresses before `open` returns the exact Git text and heading line. The
trial checks the same-folder control separately, then a new folder, move,
duplicate binding, rename, disconnection and revocation after success.
It compares both Git states and the binding bytes around reads, and deletes
only its disposable fixture at the end. The rename takes one incoming
destination edit in this fixture. No real source binding is read or changed.

## Plain decision notes

An optional [decision-note example](examples/decision-notes/README.md) prints
copyable Markdown for a project overview and decision, and checks one chosen
decision for evidence citations, a next check and malformed Atelier addresses.
It fits an existing layout, accepts project templates or heading overrides,
and never follows links or registers folders. Run the fictional return exercise
from `ts/` with `bun examples/decision-notes/run.ts`.

## Build, install and release

`bun run build` runs `scripts/build.ts`, which compiles `atelier` (from
`packages/cli/src/main.ts`) and `atelier-server` (from
`packages/server/src/main.ts`) with `bun build --compile` into `dist/`.
`atelier-server` has the commit it is built from fixed in it. `bun
scripts/build.ts atelier-server --target bun-linux-arm64 --outdir <dir>` builds
one executable for another platform. Both print the version in
`ts/package.json`, the one place it is kept: `atelier --version` (or `-V`)
prints `atelier <version>`, and `atelier-server --version` prints
`atelier-server <version>`.

To install both from a checkout, from `ts/`:

```sh
bun scripts/install.ts --prefix <dir>   # installs <dir>/bin/atelier and <dir>/bin/atelier-server
```

It installs the locked dependencies, builds, and replaces each executable in
`<dir>/bin` with one rename. `--prefix` has no default, so it changes no
global installation, PATH or service; put `<dir>/bin` ahead of the Rust
tool's directory on PATH to use it. `packages/cli/test/install.test.ts`
installs into a temporary prefix outside the source tree and runs the
installed `atelier`'s `setup`, `status` and `check`, a commit, a refused
commit, a branch push and a refused push of the base in a disposable
repository, with a PATH where that prefix alone provides `atelier`.
`ts/service/install.sh` builds and installs the service from this build.

`.github/workflows/v-release.yml` releases a tag `v<version>`. It builds
both executables for `linux-x64`, `linux-arm64`, `darwin-arm64` and
`darwin-x64` with `scripts/build.ts`, runs both executables' `--version`
on each runner that can (`darwin-x64` is cross-compiled and checked as a
Mach-O x86_64 executable), and packs each target as
`atelier-<version>-<os>-<arch>.tar.gz` with a SHA-256 checksum. On a tag it
refuses one whose version is not `ts/package.json`'s, then publishes the
archives as the tag's release. On a pull request that changes `ts/` or the
workflow, and when started by hand, it builds and checks the archives as the
run's artifacts and publishes nothing. The Rust release through cargo-dist,
with its `dist-workspace.toml`, is gone.

## The Rust tool's command forms

The guides, `AGENTS.md` and the session hooks name this build's
commands (atelier-zmho), and `packages/cli/test/guidance.test.ts` runs every
command they name. For a caller still using the retired Rust tool's (0.10.0)
forms, where this build's commands differ, it accepts the old form when it means the same thing and
otherwise refuses it, exit 2, naming what to run instead.
`packages/cli/test/forms.test.ts` runs each.

| Rust form | Here |
| --- | --- |
| `status`, `show <id>`, `check`, `setup [claude\|codex]`, `start <id>`, `start --new "<title>"`, `submit` of an item, `publish …`, `prune [--apply]`, `merge` | Kept. |
| `-V`, `--version`, `help` | Kept: `atelier <version>`, and the help. |
| `start --mission "<title>"` | Mapped to `plan "<title>"`: a new mission on its own branch. |
| `start --backlog <slug>` | Kept: makes `backlog/<slug>` at the base's tip and refuses a slug taken here or on the forge. It pushes nothing, where the Rust tool pushed the branch as a claim; `publish` or `merge` pushes it. Any `--branch backlog/<slug>` also makes the branch. |
| `new "<title>" [--in M] [--from F]`, `set <fields> <id>`, `drop <id> --reason R`, `close <id> ["<result>"]`, `lead <mission>`, `review <id>`, `verdict <v> [--model M]`, `respond <f> --fixed\|--rebutted\|--not-built\|--declined` | Kept, but each commits its record change on the branch itself and prints that commit, where the Rust tool wrote the files in the checkout and left the commit to the caller. There is nothing left to commit; a `git commit` after it finds nothing staged. |
| `new --mission` | Refused, as the Rust tool refused it: `plan "<title>"`. |
| `submit` on a mission's branch, or `submit <mission>` | Refused: this build's `submit` submits an item. It names the replacement: push the mission's branch, then have two threads that did not plan it each run `review <mission>`. |
| `submit` on a backlog branch | Refused, naming `publish`, which lands the branch's records. |
| `respond <f> … --mission M` | Mapped to `--on M`. |
| `list --startable`, `--blocked`, `--needs-human`, `--mine`, `--proposed`, `--mission M`, `--label L`, `--done` | Kept: each narrows the list. |
| `list --deferred`, `list --disputed [--mission M]` | Kept: unsettled deferred findings of done items, and what is disputed. |
| `log [<id>] --all` | Mapped: this build always prints every record change; `--all` prints them oldest first. |
| `log --summary`, `--since T`, `--until T` | Refused: `log [<id>]`, `list --done` and `patterns`. |
| `merge --trivial "<why>"` | Refused: have it reviewed (`submit`), or, as the mission's lead, the holder of an item in no mission, or the human, pass the rules with `ATELIER_SKIP="<why>" atelier merge`. |
| `check --hook pre-commit\|pre-push\|post-checkout` (what the Git hooks run) | Kept, with the Rust rules except where [Setting up a clone](#setting-up-a-clone-and-pruning-landed-work-atelier-65c9) says otherwise. |

### Behaviours ported or dropped at the cutover (atelier-b5ms)

What the Rust tool did that this build first lacked, and what became of it.
A behaviour that guards a record or a merge is ported; one that only
presents what another command already says is dropped, with the reason.

| Rust behaviour | Here | Why |
| --- | --- | --- |
| The pre-commit hook's record rules: staged records read and are valid against the index's other records, a status changes only as an action of the lifecycle changes it, no commit on the base changes a record, a commit taking the base in may bring its records | Ported (`packages/cli/src/hooks.ts`, `packages/cli/test/hooks.test.ts`) | They guard records committed by hand, which no operation sees. Validity is Rust's `validate.rs` (`packages/core/src/validate.ts`): required sections, a `blocked_by` or `mission` naming a record, responses and decisions naming findings, review rounds. The whole index is read, a review that does not read dropping only itself, and only the staged records' problems refuse; `ATELIER_SKIP` passes them, as in Rust. `bun test/controls.ts` in `packages/cli` removes each of these guards in turn, and CI's `controls` job runs it. A record that does not read is refused whatever `ATELIER_SKIP` says. |
| pre-push lets a base with no forge receive its own merge commits | Ported, narrower (`packages/cli/src/hooks.ts`, `packages/delivery/src/landed.ts`, `packages/cli/test/pre-push.test.ts`; atelier-09av) | With no forge, `merge` moves only the local base, and a plain `git push` of the base publishes it. Each merge commit `merge` makes is written to `atelier-merged` in the clone's common Git directory before the base moves, and taken back if it does not land. The hook passes a push of the base when every commit it adds to the base's first-parent line is named there and it drops none of the remote's commits. History is read as stored, ignoring replacement refs, as `git push` sends it. A shallow clone, a remote tip the clone does not hold, or an `info/grafts` file is refused, since each hides part of what the push changes. The Rust tool passed any two-parent commit with an `Atelier-Merge:` trailer, which a merge made by hand can carry; here that is refused. A merge made in another clone and not yet pushed from it is refused here too. With a forge named, every push that moves the base is still refused. `ATELIER_SKIP` passes it, as in Rust. |
| post-checkout prints `status` on a branch switch | Dropped | Presentation: the session hooks and `atelier status` print the same, and a hook that prints on every checkout is noise in scripts. |
| The review brief's component standards | Ported (`reviewStandards` in `packages/cli/src/components.ts`) | They are a reviewer's guidance on how to weigh a change. A component the branch moves is listed under the base's directory, without the Rust brief's line saying it moved. A document a component declares in `docs`, which Rust had no form for, is listed with its kind. |
| The post-approval notice in `show` and `merge` (paths changed since the approving review, and components they enter) | Dropped | It never held a merge. `gate` and `merge` refuse an approval whose Goal, checklist or Scope changed; the review file records the commit it approved, so `git diff <that commit> <branch>` shows the rest. |
| `show`'s component line and `log --component` | Dropped | Presentation: `atelier affected [<base> [<head>]]` names the components a change touches, and `log <id>` lists an item's record commits. |
| `log --summary`, `--since`, `--until` | Dropped (refused, naming the replacement) | Presentation of history `log [<id>]`, `list --done` and `patterns` give. |
| `log --all` | Mapped | `log` always prints every record change; `--all` prints them oldest first. |
| `list --deferred`, `--disputed`, `--startable` | Kept | They find work that waits on someone (`packages/cli/test/forms.test.ts`). |
| A configuration or record whose `schema_version` is `3.0`, or a configuration without one | Refused, as the Rust tool refuses it (`packages/core/test/reader.test.ts`) | serde reads the version as an unsigned integer and has no default for it; Bun's TOML and YAML readers had read `3.0` as 3. |
| The Agent Factory evals' fixtures | Split to its own item | See the Report of atelier-b5ms: the fixtures drive the Rust tool's command forms and output, and moving them is its own change. |

Reading, which writes nothing: `atelier status | show <id> | list [--done]
| check [--staged] | gate <item>|<branch> | log [<id>] |
patterns | affected [<base> [<head>]] | docs [--links --sources FILE] |
snapshot [--send]`, of which only
[`snapshot --send`](#sending-it) reaches the network. Each takes `--json`, `--repo DIR`
and `--thread ID` (otherwise the identity comes from `T3CODE_THREAD_ID` and the
harness variables, as the Rust CLI reads it); the first four also take `--at
REV` (one revision, as the base, without branches).

Changing, each committing to one branch and pushing nothing:

| Command | Operation | Writes on |
| --- | --- | --- |
| `plan "<title>"` | `plan` | a new branch `<mission>` |
| `new "<title>" [--in M] [--branch B] [--blocked-by IDS] [--priority P]` | `file` | the checkout's branch or `--branch`, never the base |
| `new "<title>" --from <item>/<finding> [as above]` | `takeFinding` | as `new` |
| `lead <mission> [--branch B]` | `lead` | `backlog/lead-<mission>` or `--branch` |
| `start <id>`, `start --new "<title>" [--in M]` | `claim`, `claimNew` | a new branch `<id>`, or the item's branch for a take-over |
| `submit [<id>]` | `submit` | the item's branch |
| `review <id> [--branch B]` | `openReview` | the item's or mission's branch; for an agreed mission, the amendment's backlog branch |
| `verdict approve\|conditional\|changes [<id>] [--model M] [--branch B]` | `verdict` | as `review` |
| `respond <finding> --fixed [COMMIT] \| --rebutted F \| --not-built R \| --declined R [--on ID] [--branch B]` | `respond` | as `review` |
| `close <id> ["<result>"] [--branch B]` | `close` | `backlog/close-<id>` or `--branch`: a backlog branch for a mission, any branch that will merge for an open item |
| `set <id> [--title T] [--priority P] [--labels A,B] [--mission M] [--blocked-by IDS] [--caused-by C] [--branch B]` | `set` | an item: `--branch`, else the checkout's Atelier branch, else `backlog/set-<id>`; an agreed mission a backlog branch, a proposed one its own |
| `drop <id> --reason "<why>" [--branch B]` | `drop` | as `set`; a started item's own branch drops its working copy, any other its base copy |
| `drop <item>/<finding> --reason "<why>" [--branch B]` | `dropFinding` | `--branch`, else the checkout's Atelier branch, else `backlog/drop-<item>` |
| `rule <id> fix\|reshape --reason "<why>"` | `rule` | the item's branch |

Follow-up cards, which `atelier-server` keeps and no record holds: `atelier card
add | list | show <id> | settle <id> | reopen <id> | export | import [--verify]
<file>` (`packages/cli/src/card.ts`).
It is a client of the server's cards API, so it runs in any directory, reads no
record and takes no `--repo`. It has a parser of its own, because a card's text
may start with a dash, and it exits 1 with one line when the server refuses or
does not answer. [Cards from the command
line](../docs/architecture/server.md#cards-from-the-command-line) has its flags.

`ATELIER_SKIP="<reason>"` in front of `start`, `close` or `gate` is the lead's
override of the rules in the way (see The lead's override below).

A command exits 0 when it acted, 1 when it was refused (nothing changed; with
`--json`, `{refused, conditions}`), and 2 on a usage error. `submit` prints the
reviewer's task as `Task: <line>`: give that line, and nothing else, to a
thread that did not write the change. `status` names each role in the words
the session hooks read (`You are the implementer of <id>`, `You are the
reviewer of <id>`, `You lead mission <id>: <title>`). Pi's extension reads
`status --json` instead, and those words only from the Rust tracker.

Comparisons, read-only. Each source repository is mirrored into a temporary
directory first:

```sh
bun scripts/compare.ts --baseline <atelier binary> <repo>...
bun scripts/history.ts <repo>...
bun scripts/replay.ts <repo>...   # exit 1 if any control is not refused as intended
```

CI's `ts` job runs the install, type check, tests, the server's guard
controls, the build, `check` on this repository's records, and the cutover
rehearsal, `scripts/rehearse.ts` (atelier-k2if): both executables installed
into a temporary prefix and used under a PATH with no Rust and no Bun, from
`setup` through a mission and standalone items, both workflows and a trusted
extension, Pi, the server's reads and this repository's history.
[`docs/upgrade.md`](../docs/upgrade.md) gives the host's upgrade and
rollback, and [`docs/rust-differences.md`](../docs/rust-differences.md)
every intended difference from the Rust tool.
`scripts/ci-jobs.sh` runs it when a change touches `ts/`, what `ts/` reads
from outside it (`AGENTS.md`, whose commands a test runs, `pi-extension/`,
`scripts/ci-jobs.test.sh`, `scripts/cutover/convert_policy.ts` and
`docs/architecture/server.md`), the root `atelier.ts`, the CI workflow or that
script. The `atelier-ts` component in `atelier.ts` names the same paths in its
`watch`.

The Rust `atelier` these comparisons were made against is no longer built
here (atelier-zsqd). `compare.ts` and the tests that read `ATELIER_BASELINE`
still take any Rust binary, such as a host's installed 0.10.0 or one built
from history; CI sets none, and `test/baseline.test.ts` in `packages/core`
reads the Rust tool's recorded answers instead.
[`parity/README.md`](parity/README.md) records what every comparison
showed, and which tests no longer run against Rust.

This repository's root merge checks (`atelier.ts`) include two for
`ts/`: `bun install --frozen-lockfile` with `bun.lock` present, and the same
install followed by `bun run typecheck`. They run on the merged tree, which has
no `node_modules`, so each installs from the lockfile itself.
`packages/delivery/test/repository-checks.test.ts` runs them on a copy of this
checkout and on a mismatched manifest, a missing lockfile and type errors. The
Cargo checks that stood beside them failed in a tree without `Cargo.toml`, so
atelier-nuag dropped them from the configuration in a merge of its own while the
Rust workspace was still there, and atelier-zsqd then removed the workspace
and CI's Rust job in a later merge, which the base's Bun checks alone
judged.

## The shared contract

Clients read `@atelier/core`, or `atelier <command> --json`, and do not
interpret records themselves.

- `openRepository(dir, { at? })` returns an `Effect` of a `RepositoryView`:
  every item and mission with its base copy, the copy on the branch named for
  it, and copies on other unmerged branches (`Located`), and the problems of
  records that do not read. It reads commits only, never the checkout's files.
- `resolveBase(git)` is the one base every reader uses (atelier-lg09), from
  Git alone: it loads nothing, so no candidate commit's code can choose which
  runs (atelier-uckh). The forge remote is the one the clone's local setting
  `atelier.forge` names, else `origin`, saved or not. Its default branch
  (`refs/remotes/<remote>/HEAD`) names the base; where it names none, the
  local setting `atelier.base` does; where neither does, every command
  refuses and names `atelier trust`. The tip is that remote's copy of the
  branch unless the local one is strictly ahead. Any other name under
  `refs/remotes/` is ignored. A ref whose target cannot be read fails with an
  error; nothing falls back to the checkout. `Git.ref` and `Git.file` tell a
  missing ref or file from an unreadable one.
- `loadProject(git, commit, env)` is the one reader of a project, `atelier.ts`
  at a commit, and `projectAtBase(git, env)` calls it at the base's tip and
  refuses a file that names another base or forge remote than Git did.
  `openRepository` and `openSession` build on it and expose `view.base`,
  `view.project` and `view.config`. `mayRun` (`packages/core/src/trust.ts`) is
  the one place that says whether a commit's file may run. The file and its
  relative imports are read from the commit as text, written to a private
  directory and run in a child process, this executable again when it is
  compiled, for at most 10 seconds. A process runs the same files once. What
  the file prints is discarded. The limit confines nothing: the file has the
  caller's privileges.
- `new Work(view)` counts each record by the rule in `docs/design.md`: a final
  base copy wins, then the copy on its own unmerged branch, then the base,
  then the first branch that adds it (proposed). A started record on the base
  reads as done.
- `work.orient(caller, checkout?)` returns an `Orientation`
  (`schema: "atelier.orientation"`, `version` as below): what the caller holds,
  reviews and leads, what can start, what cannot and why, what waits on a
  human, what other threads hold, what is proposed, and problems. Given the
  caller's checkout, `checkout` is its branch and the record that branch
  belongs to (`work.ofBranch`); otherwise null. `guidance` is null from the
  model; `atelier status --json` fills it with the commands its text
  prints under `Guidance`, per role: `{ workflow, from, seats: [{ seat, id,
  commands }] }`, or `{ error }` when the policy cannot be read.
- `work.entry(id, caller)` is one item as an `Entry`. `readiness` says whether
  an open item can start (`startable`, `needs human`, `blocked`,
  `mission inactive`, `proposed`, `branch exists`). `next` is the caller's
  next action with the conditions that stand in its way. `decisions` lists
  what someone must decide (`human`, `lead` or `reviewer`) apart from work
  still to do; each `Condition` also says who resolves it and whether it is a
  decision.
- `work.missionView(id, caller)` is a mission with its items, plan reviews,
  unanswered plan findings, disputes and whether it can close.

### What can happen next, how work ended, whose branch (atelier-vl73)

`next` is a recommendation to the caller. Its mechanical preconditions are
`next.unmet`, and the decisions still owed are `decisions`. The model never
recommends an action with nothing unmet that the operation then refuses on
the records: `unmet(action, facts)` holds every record-dependent condition
`start` and `submit` check, and the operations read it. The checkout, an
uncommitted draft and a concurrent writer are checked by the operation alone.

- `start` is unmet for an item proposed on another branch (`refused`,
  `proposed`), a blocker not `done`, a mission not found, unagreed, done or
  dropped (`mission not open`, with `agreed`), and an existing branch. Agreement
  is read from the base (`unagreed`), so a mission that is a draft on the base
  and open on its branch is not agreed. `start --new` in a mission checks the
  same rule (`missionUnmet`). Only a blocker is a rule the lead's override
  passes.
- `submit` is unmet for a checklist with no line (`no checklist`), as well as
  an unticked line, no Report, an unanswered finding or the round cap.
- An item labelled `needs-human` that is not finished has no `next` for
  `start` or `take over` while the human's decision is open, and `decisions`
  names the human. `start` still claims it.
- A done item's `ended` says how it ended, from the base's first-parent
  history (`endings`): `merged` (its own branch's merge, named by the
  `Atelier-Merge` trailer or the merge subject Git, the forge or Atelier
  writes; an item's merge names its ID, which the branch prefix makes its
  branch, `mergeBranchOf`), `closed` (closed while open), `carried` (another named branch's
  merge brought it) or `unknown`. A `Work` built without the history, as from
  `openRepository` alone or `--at`, says `unknown`. Done is the recorded result
  of the work, not acceptance.
- `droppedWhileStarted` lists items dropped on the base whose branch is still
  there, and `droppedOnBranch` items dropped only on their unmerged branch, so
  a drop is in one list.
- `work.ofBranch(branch)` is the record a checkout's branch belongs to, by the
  configured branch prefix: `{ kind: "item" | "mission", id }` or
  `{ kind: "backlog", slug }`. `work.reviewsHeld(caller)` lists the items and
  missions whose open review the caller holds. `work.missionFact(id)` is a
  mission as an item's actions read it.

The stage predicates are exported, so no client keeps a copy: `isStarted`,
`isFinished`, `blockerSatisfied` (only `done`), `pendingReview(facts)` (the
round in review and its reviewer, also `Entry.round` and `Entry.reviewer`),
`missionBegun` (also `MissionSummary.begun`) and `waitsOnHuman` (also
`Entry.waitsOnHuman`). atelier-9gat replaces each client's copy:

| Client copy (the Desk is the web app that was removed) | Replaced by |
| --- | --- |
| Desk `MOVING`, `STARTED` (`MissionControl.tsx`, `ProjectHome.tsx`) | `isStarted` |
| Desk `begun` (`lib/mission.ts`), T3 `begun` (`home/model.ts`) | `MissionSummary.begun` (`missionBegun`) |
| Desk `waitingOnYou` (`lib/group.ts`) | `Entry.waitsOnHuman` |
| Desk `cannotStartUntil` (`lib/mission.ts`), T3 `startNote` (`mission/model.ts`) | `Entry.next.unmet` and `Entry.readiness`: a proposed item's branch is the `proposed` condition |
| T3 `started` (`home/model.ts`) | `isStarted` |
| T3 `asks` (`mission/model.ts`), for items | `Entry.decisions` and `Entry.waitsOnHuman` |
| Desk `stage` "merged" and `mergedItems` (`lib/mission.ts`, from commit subjects) | `Entry.ended` |
| CLI `finished`, `heldReview` (`cli/src/main.ts`) | `isFinished`, `work.reviewsHeld` (done here) |
| branch-to-record lookups (`branchItem`, `validate`'s, Desk's `endsWith(row.id)`) | `work.ofBranch` |

Bump `ORIENTATION_VERSION` for any change a client could notice. It is 7:
version 7 added `guidance.skipped`, the declared replacements a read left out,
present only when there are some (atelier-xusp). Version 6 added `checkout` (the caller's branch and its record, by the
configured prefix) and `guidance` (the guidance pointers as runnable
commands), so a client reads identity, role and the checkout's record without
parsing text or branch names (atelier-3dnm). Version 5 added `waitsOnHuman` and `ended` to each `Entry`, `begun` to each
`MissionSummary` and `agreed` to the `mission not open` condition; `next` is
null for an item waiting on a person, `start` lists a proposal as unmet, a
needs-human decision is listed while the item is unfinished, and a branch-only
drop is no longer also in `droppedWhileStarted`. Version 4 added `deferred` (a done item's deferred findings nobody settled) to
each `Entry` and the orientation, and `standing` to each `Planned`, whose
`firstRoundVerdicts` now counts independent verdicts only. Version 3 added
the condition kind `round cap` (an item whose round at the
cap asked for changes, until its ruling) and the reasons `not a rule`,
`check failed` and `not reshaped`; a round-cap decision on an item with no
mission is the human's. Before that,
version 2 added the `verdict conditional` action, the condition kinds
`uncarried`, `requirements changed`, `fix before verdict` and `refused` (with a
`reason`), and the CLI's own name as the command name in `next` (`atelier-next`
until atelier-43ls, `atelier` since), and `reviewingPlans` and
`planning`: the plan reviews the caller holds, and the proposed missions it
planned with what each waits on.

## Operations

`openSession(dir, caller)` reads the repository for one caller, with what each
approved item's branch head adds to its approval, and the checkout the command
runs in. Every operation takes the session and returns an `Effect` of a `Done`
(`{ action, id, written, said, task? }`) or fails with one of:

- `Refused { action, conditions }`: the caller may not act, and each
  `Condition` names who resolves it (`resolver`) and whether it waits on a
  decision (`decision`). Nothing was written.
- `WriteRefused { reason: "moved" | "exists" | "dirty" | "invalid" | "claimed" | "unfinished" }`:
  the branch moved after it was read, another thread created it first, a
  checkout of the branch holds an uncommitted change to a file the commit
  writes, the record would not read, another thread took the same claim, or a
  checkout has the branch in the middle of a merge, rebase, `git am`,
  cherry-pick, revert or bisect (the message names the command that finishes
  or aborts it). Nothing was written.

`written` is `{ branch, before, commit, synced }`. The commit is built from the
branch's tip in a private index and the branch moves by `git update-ref` from
the tip the operation read (or from nothing, to create it), so of two threads
that read the same state one wins and the other is refused. A checkout that
has the branch out gets the changed files; a file another thread changed
there, in its working tree or staged, is never overwritten. Every record written is read back by the
strict reader first. Pushing `written.commit` is the delivery item's.

The rules each operation checks:

- `plan`: anyone; the caller becomes the mission's planner. IDs never repeat
  one any record, branch or record directory has, on the base, local or
  fetched branches (atelier-jk0s).
- `file` (`new`): never on the base; the mission and blockers must exist.
- `claim`: an open item with nothing `unmet("start")` holds against it: not
  proposed, its blockers done, its mission agreed on the base and open, and no
  branch for it (only a blocker can be passed by the lead's override); otherwise a take-over of a started item, by
  anyone but its current holder or its round's reviewer, appended to
  `implementers`.
- `submit`: the holder, as the committed record names it; then
  `unmet("submit")`: a checklist with at least one line, every line ticked, a
  Report, an answer to each open finding, and the round cap. An uncommitted Report in the holder's checkout is taken, but a
  draft that changes `id`, `status`, `mission`, `implementers`, `trivial` or
  `created_at` is refused: only the commands set those.
- `openReview`: never a thread that implemented the item or planned the
  mission. A held review with no verdict is taken over, as after an
  interruption. When code changed on the branch since the review's commit,
  `review` moves the review to the branch's tip, keeping the holder's
  writeup, so the verdict judges the code that would merge. The caller's copy
  of the review file follows the record unless it holds a writeup the record
  does not. A plan has round 1 until two reviewers give verdicts, then one
  round at a time; a round-1 reviewer gives one of its two verdicts.
- `verdict` (`judgeVerdict` for items): the review's holder, never an
  implementer; the front matter as `review` wrote it; a written Summary; no
  code changed since the reviewed commit; and the verdict agrees with the
  findings (`changes` needs an open fix-now finding of its own, `conditional`
  one of its own and none uncarried, `approve` none open). A plan has no
  conditional approval.
- `respond`: the item's holder answers an open finding; a fix is a commit of
  the branch since it left the base, and a condition's fix a commit after its
  conditional verdict. A plan finding is answered `fixed` or `declined` by a
  planner or the lead.
- Where a record change may go (`merging`): a backlog branch, a started
  item's branch or a mission's branch that is not dropped. Never the base, a
  branch already landed, an item's branch once the item is done or dropped
  there or once a drop of it reaches the base, or a local branch the forge's
  copy is ahead of.
- `set`: an item that is not done or dropped, or an open mission. Anyone
  changes an open item; a started one, its holder, its mission's lead or
  planners, or the human (`--thread human`); a mission, its lead, a planner
  or the human. On a started item's own branch it edits the working copy,
  elsewhere the base's copy; an item only on its branch is changed there.
  Moving an item into or out of a proposed mission is done on that plan's
  branch. A legacy `draft` mission on the base counts as proposed here, as in
  plan review and plan responses (`unagreed`). A mission takes only `--title` and `--labels`. An empty value
  clears a list or an optional field.
- `drop`: the same actors, and a reason on one line, written as
  `Dropped: <reason>` first in the Report or Result. An open item on any
  branch that will merge. A started item on its own branch, or carried on
  another: there its base copy is dropped (an item only on its branch gets
  its front matter, Goal, checklist and Scope), which wins over its branch
  once it lands. An item dropped on its branch is carried by anyone, with
  the branch's reason. A done or merged item is refused, and once a drop
  lands `submit`, `start` and `merge` refuse the item. An agreed mission on
  a backlog branch, a proposed plan on its own. A started item's or a
  plan's drop returns `leftBehind`: each other item its branch adds or
  changes, local or as fetched (the forge's copy first where it is ahead),
  with the command that carries it over.
- An amendment of an agreed plan (`amendment.ts`): a backlog branch that
  changes, since it left the base, the mission's Why, Outcome, Success
  criteria, Scope or Authority, or a plan file of its directory (anything
  there but `mission.md`, `notes.md`, `architecture.md`, `decisions.md` and
  reviews). Its own reviews are those its branch adds; reviews on the base
  belong to earlier changes. `review`, `verdict` and `respond`
  on an agreed mission act on the amendment's branch: `--branch`, else the
  checkout's backlog branch, else the one local backlog branch that changes
  the mission. Its lead, a planner or the human may amend the plan, so none
  of them reviews an amendment, and the amender's own verdict is refused
  whoever of them wrote it. One verdict counts: not conditional, by an
  independent thread that gave no other counted verdict, of a commit in the
  branch's history that held the amendment. Its fix-now findings are
  answered `fixed` (a commit of the branch since it left the base) or
  `declined` by a planner or the lead. An edit to notes, the Result or
  the front matter is no amendment.
- `takeFinding` (`new --from`) and `dropFinding` (`drop <item>/<finding>`):
  anyone settles a deferred finding of a done item (`defer`, by its
  recommendation or a decision, and not carried later) once, on a branch
  that will merge and holds the item's review. It is refused once settled on
  the base, that branch or any other unmerged branch, a diverged branch's
  local and remote-tracking copies both counted. The settlement is
  `Taken: <item> by <thread>` or `Dropped by <thread>: <reason>` right after
  the finding's Recommendation line; a taken finding's new item quotes it in
  its Goal, in the same commit. The commit also moves the claim ref
  `refs/atelier/settlements/<item>/<finding>` in the same atomic update as
  its branch (`Claim` in `commit.ts`), so of two threads that read the
  finding unsettled, the second is refused (`WriteRefused` `claimed`). A
  claim whose commit no branch holds, its branch deleted unmerged, is
  replaced. Claim refs are local: clones that do not share refs are not
  protected, and Rust's `settle` does not make them.
- `lead`: an agreed, open mission. `close`: a mission by its lead or a planner,
  every item of it done or dropped, those proposed on any branch included,
  where the closing branch adds or changes one, with the status and mission
  its merge would leave (a field the branch did not change keeps the base's),
  and its Result written; or an open item with no branch, with its result,
  on any branch that will merge.

For the delivery item:

- `mergeGate(session, item)` is `{ ok, branch, tip, approval, conditions }`:
  the item is approved, the caller holds it or leads its mission, every
  condition of a conditional approval is fixed in a commit after the verdict,
  no finding waits on the lead, and the approved Goal, checklist and Scope
  match the branch head (`approvalChecks`).
- `proposalGate(session, mission)` is `{ mission, ok, reviews, conditions,
  standing }`: a proposed plan may merge on two independent round-1 verdicts
  with each of round 1's fix-now findings answered (a later round is
  advisory, as in Rust). Nothing in it waits for a person. A mission already
  on the base passes; an amendment is judged by `planGate`.
- `planGate(session, branch)` is `{ ok, branch, tip, amendments, conditions }`:
  the plan changes a branch holds may merge. An agreed mission's plan
  changes only on a backlog branch, with its amendment's verdict and answers;
  an item's or another branch that changes one is refused. The
  delivery item asks it of every branch, beside `mergeGate` for an item and
  `proposalGate` for a proposed plan's own branch. `atelier gate`
  shows both for an item, the plan's gate for a mission, and `planGate` for
  any other branch.
- A plan's standing (`PlanStanding`, `standing.ts`) is the one value
  `proposalGate`, the orientation's `planning` and an amendment's gate
  share: the independent verdicts it has of those it needs, its reviews with
  why any does not count, its pending reviews, its fix-now findings with
  their answers, and each outstanding requirement as a `Condition`.

An old plan may hold a line under `## Authorization`, from 2026-12-12 to
2026-12-24, when a plan needed the human's recorded go-ahead. It reads as any
other section and gates nothing. `authorize` is refused, saying so.

### The answer record

`answerQuestion(session, id, words, { from?, onto? })` (`answer` in the
item's checklist; `answer` alone names a finding's answer in
`findings.ts`) records the human's answer to an item labelled
`needs-human` that is not finished, or a thread's own where it decided the
question itself. It adds an entry to the item's
`## Decisions`, the section the removed `escalate` wrote, which both the
TypeScript and the Rust readers read, and removes the label from `labels`,
in one commit:

```
## Decisions

### <date>: <the item's title>

Answer by <whom>: <their words>
Relayed by <thread>
```

The human (`human`) records it under the name `from` gives, `human` by
default, with no `Relayed by` line.
A thread that decided the question answers under its own name. One relaying
the human's words names them with `from`, and the entry names the thread on
`Relayed by`, a line both readers pass over. A started item whose branch has not merged is answered on that
branch, whose copy is the one that lands and may be the only one that asks
(an implementer raises a question there with `set`); any other item on the
checkout's Atelier branch, else `backlog/answer-<id>`. `onto` names another
branch that will merge; for a started item that changes its base copy, and
is refused, naming its own branch, when only that branch asks. It is refused for words or a name that are not
one line (a name with `: ` would not read back), an item not found,
finished or not labelled `needs-human`, on the branch it would be written
on too, so a second answer on the same branch is refused. An earlier
Decisions entry is kept. The item is then open like any other: it no
longer waits on the human once that branch lands.

### The lead's override

The lead of the work's mission, or the human (`--thread human`), passes the
rules an operation meets by giving a reason in `ATELIER_SKIP`, as the current
tool reads it. On work with no mission the thread holding it does, since no
lead exists: an item's holder, the thread starting a blocked item, or the
thread merging a backlog branch or a proposed plan, which nobody leads. It
decides for itself and gives its own reason. An item its branch takes out of
a mission still answers to that mission's lead. Where a branch in no mission
breaks a rule about a mission's work, such as closing a mission's item
another thread has claimed, that mission's lead passes it. No rule is the
human's alone to pass. Each rule passed is a
trailer of the commit the operation makes, then the thread that passed it:

```
Atelier-Skip: <rule>: <reason>
Atelier-Skip-By: <thread>
```

The Rust `atelier log` and this build's `atelier log [<id>]` print each one as `skip
<rule>: <reason> (by <thread>)`. An empty reason, a caller who may not pass
rules on the work, and a refusal that is no rule (a record not found, proposed or
unreadable, bad input, a branch to write on, a stale or unwritten review) are
refused, each beside the conditions it would have passed. `start` (a blocker
not done), a mission's `close` (an item open, no Result) and `mergeGate` take
it; `Done.overridden` and the gate's `overridden` say what was passed.

`passChecks(scope, identities, failed)` is the rule for atelier-2463's merge
checks: a failed check passes only when the override's reason names its command,
as `<command>: <why>` at the reason's start or after a space, quote or
backtick (`namedChecks`, ported from skip.rs with its tests). A reason given
for another rule never carries a merge past a failed check.

### The round cap

From round 3 (`ROUND_CAP`), a round asking for changes waits on the lead's
ruling. `roundCap(facts)` is the one condition: `unmet("submit")`, and so
`next`, `needs` and the operation, read it, so the model recommends `submit`
with the cap unmet exactly when `submit` refuses it. The lead rules one of:

- `rule <id> fix`: the holder fixes it and submits the next round.
- `rule <id> reshape`: refused until the Goal, checklist or Scope on the
  branch differs from what the capped round reviewed. The lead commits the new
  shape there first, then rules, and the holder submits.
- merge past it: `ATELIER_SKIP` on the merge gate.
- drop it: `drop`.

A ruling is a line under `## Rulings` in the item's record, on its branch:

```
- Round <n>: fix|reshape, by <thread>, <time>: <reason>
```

It covers that round only; a later round asking for changes waits again. Only
the lead (or that holder) or the human rules, once per round. A submit whose uncommitted draft
changes `## Rulings` is refused. With no mission the item's holder rules in
the lead's place.

## Delivery

What a branch changes is one value, `branchChanges(git, view, branch, head)`
in `@atelier/core`. It holds the kind of branch (`item`, `mission` or
`backlog`, from its name and the record its head holds), its fork from the
base, every changed path with whether its name is UTF-8, the code among them
(any path outside `.atelier/`, `atelier.ts` among them: `isCode`), each record
it adds, changes or removes, and each plan it changes. A record carries:

- `raw`: the status the branch writes.
- `fork` and `base`: the status where it forked and on the base now.
- `effective`: the status the base counts once the branch lands. It takes
  the branch's value where the branch changed the status since it forked,
  else the base's. A final base copy wins, and a started item reads as done.
- `owner`: the branch named for it (`this branch`), another unmerged branch
  named for it with its status and holder, or nobody (`base`).

`changeConditions(changes, base)` turns that value into the rules every kind
of branch meets:

- Code merges only from an item's branch. This is not a rule, so no override
  passes it.
- An item's branch changes no proposed plan. A proposed plan merges only from
  its own branch, and nothing deletes a `mission.md`. Agreed plans are
  `planGate`'s (atelier-xzg8).
- No branch brings another item to the base in a started status, since it
  would read as done there.
- No branch closes an item that a branch has claimed since, or edits the open
  copy of one the base has finished.

Filing, closing an open item nobody claimed, and dropping (a started item's
base copy included) stay allowed.

`merge(dir, caller, { branch?, skip?, env?, forge? })` in `@atelier/delivery`,
and `atelier merge [<branch>]`, land a branch: on a base with no forge by
moving the local base, and through the forge where the base's configuration
names one (see "Through the forge" below). All of the judging runs under an exclusive `flock` on `atelier-merge.lock` in the common Git
directory, the same lock the installed Rust tool takes. The system releases
it when a merge ends, killed or not:

1. The base and the project at its tip are read (`projectAtBase`), again
   after each fetch. A base whose project names a forge merges through it.
   With no forge, a local base that lacks commits its remote's copy holds
   refuses until it is brought up to date, since the merge would land on it.
2. The gate collects `changeConditions`, `planGate`, and the kind's own
   gate. For an item that is `mergeGate`: approved, the holder or lead, the
   conditions fixed and the requirements unchanged. For a proposed plan it is
   `proposalGate`, two independent verdicts and the planner's answers, and
   only a planner, its lead or the human merges it. Uncommitted work in a
   checkout of the branch also holds it. The lead of the work's mission, the
   thread holding work in no mission, or the human, passes rules with
   `ATELIER_SKIP` (see [The lead's override](#the-leads-override)). A proposed plan has no lead,
   so the thread merging it passes its rules.
3. `git merge-tree` builds the merged tree, and a conflict refuses. Every
   record of the merged tree must read, and each record the merge changes
   must pass the same validation as a commit of it, findings included. A
   deferred finding's settlement that the base holds never changes or goes
   (atelier-kv6l).
4. Every merge validates what the merged tree's `atelier.ts` declares, and an
   item's branch runs the merge checks `select` chooses (see [Component
   checks](#component-checks)): the root `checks` of the base's
   own `atelier.ts`, read at the base tip, and the checks of each component
   the change touches. A root
   check runs when it has no `paths`, when a changed path matches them, or
   when `atelier.ts` or a file it imports changes. Checks run with `sh -c` from their `cwd`,
   in a detached checkout of the merge commit inside the Git directory. A
   failure passes only when the override's reason names the check
   (`passChecks`, read against every identity of the merge). The base's
   `validate` handler then judges the approval (`validate`), and one that
   cannot run refuses. An item merged past review with
   `ATELIER_SKIP` has no verdict to judge: in a project with no `validate` handler it
   skips this step, and in one with it the refusal stands. Mission and backlog branches run no checks:
   their records are what is judged.
5. Everything is read again on fresh refs. The branch, the base and the
   base's checkout must be as judged, and `changeConditions` must still hold,
   so a claim made while the checks ran stops the merge.
6. The base moves to a merge commit whose message ends with `Atelier-Merge:
   <branch>` and any `Atelier-Skip` trailers, with one Git command: a push
   into this repository of the merge commit to the base's ref, leased on the
   commit the checks judged, with `receive.denyCurrentBranch=updateInstead`
   given to the receiving side through `--receive-pack` (no stored setting
   changes, and no hook runs). A base that moved fails the lease. A checkout
   that switched to another branch is never moved, since the push names the
   base's ref. Git updates a checkout that has the base out only when it is
   clean, and otherwise refuses with the base unchanged. A checkout that has
   the base or the branch in the middle of a merge, rebase, cherry-pick,
   revert or bisect holds the merge, and no override passes it. The merged
   branch is deleted unless a checkout holds work on it. A clean checkout of
   it is left detached at the merged head.

A refusal writes nothing. Run again after an interruption, `merge` removes a
merge checkout that a dead process left and reads only where the base is: at
the judged commit it merges again, holding the merge it finishes the cleanup
of an Atelier branch that already landed (it never deletes any other branch),
and anywhere else it refuses. Exit status is 0 when it merged or had nothing
left to do, 1 for a refusal, and 3 when another live merge holds the lock.

`submit` pushes the item's branch to the forge's remote without forcing, then
finds or opens its pull request (`share`). A failed push, or a forge that
cannot open the pull request, leaves the submit standing and says why.

### Through the forge (atelier-00p7)

The forge is one interface, `Forge` in `@atelier/core`, which the server
shares: the server reads pull requests and their checks, and delivery finds,
opens, merges and closes pull requests and reads CI runs. `GitHubForge` runs
`gh` (`gh api` with fixed fields, `gh pr merge`, `gh pr view`, `gh pr close`)
through a `GhTransport`, which tests replace with a controlled forge over a
local bare repository (`packages/delivery/test/fake-forge.ts`). The
repository on GitHub is the one the forge remote's URL names as configured,
before `insteadOf` rewrites it; GitHub is the only provider known. An answer
that lacks a field a decision needs is a `ForgeError`, never a default.

With a forge, `merge` runs in two halves:

1. Before the lock, so a wait holds up no other merge: fetch the forge's
   base, judge the branch's gate, refuse a conflict, check that `gh` is
   signed in, push the branch without forcing, find or open its pull
   request, and, for an item's branch whose configuration names
   `ci_workflow`, wait up to 9 minutes for CI, asking every 15 seconds.
2. Under the lock, everything as without a forge, judged against the
   forge's base as just fetched, whose configuration names the forge and
   its CI workflow: one that changed since the wait refuses, so a newly
   required workflow is never judged by the old. The base's checkout is not
   merged into. A local base with commits the forge's lacks is refused, since
   the forge merges onto its own. The head must be the one CI was waited
   for. At the reread the forge's base is fetched again, and one that moved
   refuses. CI is read once more. Then the forge merges the pull request as
   a merge commit with the merge's message and trailers, with
   `--match-head-commit` on the judged head.

Two clones (atelier-kv6l). Before the gate, in both halves, `merge`
fetches the owner branch of each item the branch closes from the forge's
remote, by name (`fetchBranches`: `git ls-remote` of those names, a fetch
of the ones the forge has, and the tracking ref removed for the ones it has
not). So a close of an item another clone has started is refused, and a
remote that cannot be read holds the merge. A diverged owner branch is
judged by both copies, so a started copy is never hidden by an open one,
and a copy whose record does not read holds the close. Settlement claim refs
(`refs/atelier/settlements/<item>/<finding>`) stay in the clone that wrote
them and are never pushed or fetched: two clones that settle one finding
each insert their line after the same `Recommendation:` line, so the second
merge conflicts. Keeping both lines leaves a finding the validator rejects,
and keeping only the second replaces a settlement the base holds, so both
refuse at merge. An item `new --from` filed lands only where the merged
review marks its finding taken into it, so a take that lost the conflict
cannot land its item by keeping the winning line.

CI counts only for the branch's head (atelier-hlvq): a run counts when it
ran on the head, or on an earlier commit the head differs from only under
`.atelier/items/` and `.atelier/missions/`. Of the runs that count, the
latest to pass or fail decides, by the time each was created, unless a later
one still runs; a run whose time cannot be read makes the runs unreadable. A cancelled
run decides nothing. With none, CI is pending and the merge waits. A failed
run refuses; a pending one waits. An `ATELIER_SKIP`
from whoever may pass rules on the item passes either only when its reason names the workflow (`ci.yml: <why>`),
and the forge's merge commit records it as a trailer. Runs the forge cannot
list are a wait that no override passes.

A `gh pr merge` that succeeds may only have queued the merge or enabled
auto-merge, so the merge counts only once the forge says the pull request
merged at the judged head; still open, it is a wait, and nothing is cleaned
up. Run again once it lands, `merge` only cleans up.

When the forge will not merge, where the pull request stands says why. A
pull request the forge reports merged at the judged head is taken as merged
(an answer that came too late). Merged at another head, or a head that
moved, refuses. `DIRTY` refuses as a conflict. `BEHIND`, `BLOCKED`, a review
required or changes requested, and `UNKNOWN` are waits. Any other state
refuses.

After the forge's merge, `merge` fetches the base and moves the local base
forward to it by the same leased push into this repository, so Git updates
a clean checkout of it and leaves a changed one alone. Git would overwrite a
file it ignores where the merge starts tracking that path, so an untracked
or ignored path, as `git status --ignored` lists it, that the merge's
changed paths touch, at, under or above it, leaves the base behind with a
message. Names are compared as bytes, so a name that is not UTF-8 is
guarded too, and a nested repository, which Git lists as one directory,
holds every path under it. A tracked path the merge replaces, a file by a directory or a
directory by a file, is Git's to replace and passes. A merge without a forge
refuses for the same reason. It closes the open pull request of each item
whose drop the landing merge on the forge's base brought, read from that
merge commit, so a rerun after a kill closes them too. It deletes the branch on the
forge's remote with `--force-with-lease` on the merged head, once the
forge's base holds it, so a commit pushed after the merge survives. Then it
deletes the local branch as without a forge.

Run again after an interruption, `merge` reads the forge's base first, so a
branch the forge merged reads as landed, and only the cleanup is done.
Exit status 3 means not yet: CI, the forge's protection, or the lock.

Differences from the Rust `atelier merge` through a forge:

- The forge's base is fetched before judging and again at the reread. Rust
  judged the base as last fetched, so a base the forge had moved merged on
  GitHub's own judgment. Here a base moved during the checks refuses, and the
  next attempt judges the new base.
- A local base ahead of the forge's is refused. Rust judged the local tip.
- The forge's merge state is read strictly: an unknown `mergeStateStatus`,
  a missing field, or a pull request merged at a head other than the
  judged one refuses. Rust took any `MERGED` as merged.
- A CI failure or pending run passes only by a reason that names the
  workflow, as a failed merge check does. Rust passed it with any reason.
- The local base catches up by a leased push into this repository, which
  Git applies to a clean checkout. Rust ran `git merge --ff-only` in that
  checkout.
- The pull request's title and body are Atelier's own wording, not Rust's.

Not yet here: `--trivial` is not ported.

### Publish (atelier-tjyv)

`publish(dir, caller, { command?, resume?, ... })` in `@atelier/delivery`,
and `atelier publish`, land backlog records in one command, through the
same `merge` as every other branch.

- `publish lead <MISSION>`, `publish set <ID> [set's flags]`, `publish drop
  <ID> --reason "<why>"` and `publish close <ID> "<result>"` fetch the
  forge's base, then make a backlog branch `backlog/publish-<command>-<nonce>`
  at it, in a private checkout `atelier-publish-<command>-<nonce>` under the
  Git directory every worktree shares (mode 0700, no hooks). Core's
  operation writes the record change on that branch, and `merge` lands it. A
  refused command removes the checkout and the branch, so nothing stays. A
  clone whose base has commits the forge's lacks is refused before anything
  is made. Closing a mission is refused here: its Result is written on a
  backlog branch, closed there with `close <M> --branch <B>`, and published
  bare.
- Bare `publish`, in a backlog branch's checkout or with `--resume
  <BRANCH>`, commits the record files that checkout holds and merges the
  branch. Every uncommitted path must be under `.atelier/items/` or
  `.atelier/missions/`, none both staged and unstaged, and when any is staged
  all are. A new item needs its checklist and Scope written. Each Markdown
  record it commits, and each the branch changed before, is trimmed as
  record writes are. A branch with nothing beyond the base and no merge of it
  is refused.

A private checkout carries an ownership record, `atelier-publish.json` in its
own Git administration directory, naming the branch it was made for and
nothing else, and a lock, an exclusive `flock` on `atelier-publish.lock`
beside it, which a publish holds while it acts there. A checkout under the
Git directory without that record, or naming another branch, is refused and
left alone. Another live publish holding the lock exits 3.

Nothing records what a run meant to do or how far it got. `publish --resume
<BRANCH>`, which every stopped publish prints, reads Git and the forge again:

- A checkout detached, or a branch gone: a merge already landed it and
  cleaned up, so only the checkout is removed.
- A branch with nothing beyond the base and no merge of it on the base: the
  command never wrote. The checkout and branch are removed, and the caller
  runs the command again.
- A branch behind the base (the forge's moved while it waited, as the
  forge's `BEHIND` asks): the base is merged into the private checkout,
  without hooks, and a conflict is left there to resolve and commit.
- Otherwise the branch is merged, and `merge` itself cleans up a branch the
  forge has already merged.

Publish writes in a checkout (its record commits, or taking the base in)
only when that checkout has the branch itself out and no merge, rebase,
cherry-pick, revert or bisect in progress, so it never moves another branch
or ends an operation that is the author's. A record it would trim or commit
must be a regular file: a symbolic link is refused before anything is
written, so no file outside the checkout changes.

One function, `finalRead`, makes the last read of a private checkout before
anything removes it, holding its lock. It returns the reason to keep it or
the whole removal instruction: the checkout must be publish's own, hold no
change, tracked or untracked, have no Git operation in progress, and be
either on its branch at a commit the base holds, or detached there. The
branch is deleted only at the head read. A checkout kept after landing is
named, with the resume command that finishes the cleanup.

`ownedCheckout` is exported for `prune` (atelier-65c9), which keeps every
checkout under the Git directory as another command's for now.

### Differences from the Rust `merge` and `publish`

The Rust tool is the reference. These differences are intended:

- Merge, local (atelier-2463):
  - Rust refuses uncommitted changes in the checkout `merge` runs in. Here
    the merge reads refs, so it refuses uncommitted work only in a checkout
    that has the merged branch out, or one that has the base out.
  - Rust fast-forwards the base's checkout with `git merge --ff-only`, which
    moves whatever branch that checkout has out. Here a leased push names the
    base's ref, and Git's `updateInstead` updates a clean checkout. An
    untracked file is refused only where the merge would overwrite it, or
    under `.atelier/`.
  - A plan amendment is judged by `planGate`. The Rust merge message's plan
    summary is not ported, and neither is `--trivial`.
  - The merge lock is the Rust tool's `flock` on `atelier-merge.lock`, taken
    through `bun:ffi`, so `merge` runs on Linux and macOS only.
- Merge through the forge: the list under "Through the forge" above.
- Publish:
  - Rust journals each run (`Command`, `Behind`, `Prepared`) and replays a
    command killed before its commit. Here only ownership is recorded, and a
    resume reads Git and the forge again; a command killed before it wrote
    is removed and must be run again.
  - Rust takes the base into its private checkout only after the forge said
    `BEHIND`. Here a resume takes it in whenever the private branch lacks the
    base's tip.
  - Rust accepts only the prepared head, or a merge of it with the base, on
    a private branch. Here whatever the private branch holds is judged by the
    ordinary gate, as any backlog branch is.
  - The ownership record keeps Rust's file name with a different content
    (`{"schema": "atelier.publish", "branch": ...}`). Each tool refuses the
    other's, so neither acts on a checkout the other made. Finish a stopped
    publish with the tool that started it.
  - Rust requires a checkout for bare publish. Here a backlog branch with no
    checkout is merged as it is.
  - After landing, Rust ran its `prune` over every landed branch and
    checkout. Here publish removes only its own private checkout; `prune` is
    atelier-65c9's.
  - Exit 3 means not yet: CI, the forge's protection, or a held merge or
    publish lock. Every stop that leaves a branch prints `Resume with
    atelier publish --resume <BRANCH>`.

### From creation to closure (atelier-tjyv)

`packages/cli/test/e2e.test.ts` runs the assembled workflow through
`atelier` built with `bun build --compile`, against a controlled forge:
a `gh` on the CLI's `PATH` (`packages/cli/test/fake-gh.ts`) that answers as
`FakeGitHub` does over a local bare repository, keeping its state in a JSON
file that the test edits to act as CI and the forge's protection. Each role
is its own thread: a planner, two plan reviewers, the human, a lead, two
implementers and two item reviewers. It shows:

- A proposed mission with two items, refused self-review of the plan, two
  independent plan reviews (one asking for a change), the merge refused for
  the unanswered finding, then the planner's answer and the plan merged
  through the forge with no human step.
- `publish lead`, landing in one command.
- Two threads starting the same item at once: one wins, the other is refused
  and nothing of it is kept.
- The item submitted with a pull request, refused self-review, a `changes`
  verdict, the next submit refused for the unanswered finding, the fix and
  its answer, and a second reviewer's approval in round 2.
- A base merge check failing on the merged tree, a CI run that is stale for
  a code fix after approval (exit 3, run in process for a short wait), a head
  another clone pushed to the forge (refused, not forced), then the merge
  through the forge.
- A `publish drop` killed after the forge merged and before it heard back;
  the resume only cleans up, with no second `gh pr merge`.
- The mission's Result written on a backlog branch, `close` refused without
  it and accepted with it, then bare `publish` closing the mission.
- A standalone item started with `start --new`, reviewed and merged.
- At the end every record reads, the mission and its items are finished, no
  pull request is open, and the clone's base is the forge's.

Not covered there: `setup` (atelier-65c9; the test sets `atelier.base` by
hand), settlement refs across clones
(atelier-kv6l), and a project's own handlers (atelier-svrd's tests).

### Component checks

`merge` runs the checks of the components a change touches (atelier-wee0,
atelier-sff0); docs/product.md's Components section is the contract, and
docs/design.md's says how it is built. `select(git, policy, merged, changed,
env)` in `@atelier/delivery` is the one answer:

- What judges a merge comes from the base core resolves, never from the
  branch: the root checks, and the checks of each component the merged tree
  still declares by the same name in the same directory. A component the
  branch adds, moves (keeping its name) or renames in place runs the merged
  tree's. A base component that no component of the merged tree has the name
  of runs none of its checks: `Merged.gone`, `said` and the merge commit name
  it, as atelier-w3cd decided.
- What the merged tree declares comes from `declaredIn` in `@atelier/core`,
  which runs the merged `atelier.ts` only where it, or a file it imports, is
  not the base's byte for byte.
- The paths are `git diff --no-renames --ignore-submodules=none` between the
  base tip and the merged tree, so a submodule pointer that `.gitmodules` or
  local configuration hides still counts. A component is touched by a path
  in its directory or its positive `watch` globs and in no `!` exclusion, or
  by an edit to its declaration. A check runs where a touching path also
  matches its `paths`, when it has them. A change to `atelier.ts` or a file
  it imports selects every check.
- Every merge, records branches included, validates what the merged tree
  declares, so two branches that each add a component named `ui` cannot both
  land. The base tip's must validate too. An `atelier.ts` that throws, runs
  past ten seconds, is gone or breaks a rule (a slug name no other component
  has, a directory the tree holds, globs that compile and can match, a `cwd`
  and documents inside the repository, no empty command, no check named `setup`, distinct identities) is a refusal no
  override passes: the merged tree's for the implementer, the base's for the
  human. Git failing is an error. Neither is ever read as no components.
- A merged `atelier.ts` that names another base branch or forge remote than
  Git does is refused as a rule, `renames base`, which `ATELIER_SKIP` passes.
  `status` and `affected` do not forecast it.
- Two identities that read the same on one line, across the root checks,
  component checks and setups, refuse before any check runs.
- On one checkout of the merge commit, the root checks run in the order
  declared, then each component by name: its `setup` commands once, in its
  directory, then its checks. A setup that fails stops its component's
  checks, which are recorded as not run (`notRun`); the failure is
  `<component>:setup` and only a reason naming that passes it. A `cwd` that
  is missing, or leads out of the merged tree through a link, fails by name.
  With nothing selected no checkout is made.

`test/components.test.ts` tests selection and pins globset's matching, and
`test/scoped-checks.test.ts` goes through `merge`.

Intended differences from the Rust tool:

- Components are declared in `atelier.ts`. Rust reads them from
  `atelier-component.toml` files where the base sets `components = true`,
  and caches them in the Git directory. This build reads neither the files,
  the key nor the cache.
- An edit to any component's declaration runs every check, where Rust runs
  the edited component's.
- A changed path whose name is not UTF-8 is matched as core names it, with
  its bad bytes written `\xNN`, where Rust decodes them as U+FFFD. Its
  component's directory matches in both.
- All selected checks run before the refusal, which lists every failure;
  Rust stops at the first failure a reason does not name.

The review brief's component standards are ported; the post-approval notice
(`touch.rs`) and `show`'s and `log --component`'s component lines are
dropped. [Behaviours ported or dropped at the
cutover](#behaviours-ported-or-dropped-at-the-cutover-atelier-b5ms) says why.

### `atelier.ts` in `check`, and the forecast

`check` and `status` catch what `merge` would refuse before the merge
(atelier-2k5x), from the same `catalogIn` and `select`. Nothing here runs a
merge check or a setup command.

- `atelier check` validates what the checkout's `atelier.ts` declares as it
  stands, its imports tracked or untracked and not ignored, and then the
  documents it declares, among the files Git tracks.
  `check --staged` validates the index's, the index `GIT_INDEX_FILE` names
  when set, as the pre-commit hook does, and `check --at REV` REV's. Each
  reads from the checkout's root, wherever it is run from, and exits 1 on any
  problem. An `atelier.ts` that is missing is a problem, and so are
  unmerged paths in the index, since what a commit would hold cannot be told.
- `status` forecasts what `merge` would run for each item the caller holds
  whose next action is to merge it: the item's local branch, as `merge`
  reads it, merged virtually into the base tip with `git merge-tree`, and
  selected by `select`, judged by the base tip's policy. Where the branch
  conflicts, it is the branch's changes since it forked, and the forecast
  says so. A declaration `merge` would refuse is said as a refusal. The text
  prints it under `Merge checks for <id>`; `status --json` adds `forecasts`,
  one per such item, beside the orientation's fields.
- `status` also names the `userFacing` components that each item the caller
  holds touches, from its local branch, whatever the item's state. The text
  prints them under `What <id> touches that people use`; `status --json` adds
  `userFacing`, one entry per item with something to say: its `components`,
  each a `name` and what to `run`, and `unknown`, why there may be more.
- `affected` with no revision forecasts `HEAD` the same way, and says there
  is nothing to forecast on a mission's or backlog branch (by
  `deliveryKind`, `merge`'s own answer) or when `HEAD` is in the base.
  `affected <base> [<head>]` runs `select` on the two commits, by `<base>`'s
  policy. A revision that names no commit, a missing `atelier.ts`, and one
  that does not load or validate refuse; a diff that fails is an error. None
  of them is an empty answer.

Differences from the Rust tool:

- `check --staged` is only the pre-commit hook's rule on `atelier.ts`. The
  hook itself, `check --hook pre-commit`, also judges the staged records, the
  status changes they make, and records committed on the base.
- Neither `check` nor the hook passes an `atelier.ts` that is not valid for an
  `ATELIER_SKIP` reason: once merged it would stop every command.
- `status` forecasts every held item that may merge, from its local branch,
  where Rust forecasts the checked-out item from `HEAD`. It does not list
  the forge's steps after the checks, as Rust's `status` does.
- A refusal of `affected` is printed on standard output with exit status 1,
  as every `atelier` refusal is, where Rust writes it to standard
  error.

### Setting up a clone and pruning landed work (atelier-65c9)

`atelier setup` writes the three Git hooks (`pre-commit`, `pre-push`,
`post-checkout`) into the hooks directory every worktree shares, and
`setup claude` and `setup codex` merge the harness's session hooks into
`.claude/settings.json` and `.codex/hooks.json`. Each writes the same bytes
the Rust `atelier setup` writes, keys of a settings file sorted as that tool
writes them, so either tool's `setup` finds the other's work its own and
changes nothing. The hooks run whichever `atelier` is first on PATH
(`TRACKER` in `setup.ts`): on a host, the installed Rust tool until the
cutover, whose `check --hook` holds the rules. This build's `check --hook`
(`packages/cli/src/hooks.ts`, atelier-43ls) keeps a clone it set up working
with the same rules, except as [Behaviours ported or dropped at the
cutover](#behaviours-ported-or-dropped-at-the-cutover-atelier-b5ms) says:
pre-commit refuses staged records that do not read or are not valid against
the index's other records, an `atelier.ts`
in the index that does not load or is not valid, a status changed as no action changes it
(unless the commit takes the base in and brings the base's record), and a
record changed in a commit on the base; pre-push refuses any push that
moves the base, except that a base with no forge takes the merge commits
this clone's `merge` made, where the Rust tool took any commit that reads as
an Atelier merge; post-checkout prints nothing, where the Rust tool prints
`status` on a branch switch. `ATELIER_SKIP="<reason>"` passes every rule
but a record that does not read or an `atelier.ts` in the commit that does not load or is not valid. Each then runs the clone's own
`<name>.local` with Git's arguments and input, as the Rust tool does:
directly, and through `/bin/sh` only when the kernel will not execute it
(a script with no `#!` line). A hook the
clone already has moves to `<name>.local`; where that name is taken, or
`core.hooksPath` points outside the shared Git directory, or a settings file
does not read (a `null` where hooks belong included) or is a link,
nothing changes and the refusal says what to do. The test compares both tools byte for byte when `ATELIER_BASELINE` is
set.

`atelier prune` lists what it would remove and why it keeps the rest;
`--apply` removes it, under the merge lock, and only once something outside
the branches names the base. It removes the clean checkouts of landed Atelier
branches, clean detached checkouts at commits the base holds, the checkouts
killed merges left, and the landed local branches those removals free. A
branch landed when the base holds its tip and the base's record of its item
or mission is done or dropped (a started item there reads as done), or, for
a backlog branch, when its tip was a merge's second parent. The base's own
branch never lands, whatever its name. It keeps the
main and current checkouts; locked ones; those under `~/.t3/worktrees` and
`~/.cache`; a private checkout of another command in the Git directory; a
checkout that is gone, reached through a moved path, or no longer linked to
the repository; one a process on this host is using (its working directory
or an open file, from `/proc` or `lsof`); one with a Git operation under
way; and one holding work no commit has: a changed or new file, an ignored
local file such as `.env`, or a file Git skips checking. Ignored build output
(`target/`, `node_modules/`, `dist/` and the like) goes with its checkout. A
tracked file that is only missing is not unsaved, since its commit holds it.
Just before each removal one function reads the checkout a last time (its
registration, commit and branch, lock, processes, Git operation and files)
and returns either the reason to keep it or the whole instruction to remove
it, force flag included. The removal uses nothing else, and nothing decides
from an earlier read. Git's removal is forced only when tracked files are
missing and nothing is untracked or modified; any untracked or modified file
keeps the checkout. Between that read and Git's own removal there is still a
window of a few milliseconds in which a process can write into the checkout. A branch goes only while no checkout has it out or a rebase or
bisect holds it, and only at the tip judged.

After a merge, with or without a forge, `merge` deletes every other landed
Atelier branch that no checkout has out, and touches no checkout. With a
forge this comes last, after the catch-up of the local base. It never moves
the base or deletes a branch on the forge's remote. Here and in `prune`, work
counts as landed only once the local base branch holds it too, so when the
catch-up left the local base behind, the merged branch and checkouts of it
stay for the rerun that finishes the catch-up.

Nothing records what a command meant to do. A checkout a killed command left
is recognised from what Git shows of it now: a merge's checkout of the merged
tree by its name in the Git directory (`atelier-next-merge-<pid>`, or the Rust
tool's `atelier-merge-<pid>`), found under the merge lock so no live merge
owns it, with Git's `initializing` lock when `worktree add` never finished;
a removal killed part way by its missing tracked files. Each is removed only
when nothing in it is unsaved, and otherwise kept with the reason. In a
merge's checkout that includes any commit its HEAD or HEAD's reflog reaches
that no branch, remote-tracking branch or tag holds, other than its trial
merge unchanged (two parents whose clean merge Git rebuilds into the same
tree). A merge's checkout holding the command's own directory or repository
is kept, and a directory with a merge checkout's name that Git has not
registered is kept, since nothing says what in it is saved. Only these
registrations are dropped when their directory is gone: a user's checkout on
a disk that is not mounted stays registered. `bun test/controls.ts`, from
`packages/delivery`, removes each guard of `setup`, `prune`, the merge's
cleanup and `publish` (atelier-tjyv's guards, first run by a script that was
not committed) in turn, and fails unless a test fails without it. Each guard
names the test files that cover it, and only those run, judged by Bun's
JUnit report as `packages/server/test/controls.ts` judges its own
(`test/run-controls.ts`); `--texts` only checks, in seconds, that each
guard's text is still in its file once. CI's `controls` job runs it. One
publish guard has no control: the branch check in `unwritable`, since land
and bare publish each read the checkout's branch just before it, and only a
switch between the two reads reaches it.

Four choices differ from the Rust tool on purpose, each the more cautious:

- A checkout whose only change is missing tracked files counts as holding
  nothing unsaved, since its commit holds them, so a removal killed part way
  can be finished. Any untracked or modified file still keeps it.
- A checkout a process on this host is using is kept.
- `prune` refuses when nothing outside the branches names the base.
- In a killed merge's checkout, a commit that only HEAD's reflog reaches keeps
  the checkout. In a user's checkout it does not, as in the Rust tool.

The sweep of killed merges' checkouts also no longer runs a repository-wide
`git worktree prune` or forces a removal by default, and `prune` keeps the
private checkouts other commands make in the Git directory.

## Guidance and handlers

A project gets guidance from three places, read in this order:

1. The bundled workflow the base's `atelier.ts` selects: `default`, or `latest`
   for what is being tried. `--workflow` overrides it for one command.
   Both are embedded in the executable from `packages/workflow/guidance/`,
   where a document's path is its address: `default/roles/lead.md` is
   `role/lead`. `latest` is `default` with its own additions and
   replacements. A role is what to weigh in any setting, one text for both
   workflows, and names no tracker step. The steps are the procedure beside
   it: `planning`, `lead`, `implementation`, `review` or `garden`.
2. The project's Markdown, `.atelier/guidance/{roles,procedures,standards}/<name>.md`.
   A file at the address of a bundled document is printed after it, or
   [in its place](#replacing-a-bundled-role-or-standard) if `atelier.ts` says
   so; any other is a document of its own. Markdown is data and runs nothing.
   [Steps a project added to a role](#moving-a-projects-steps-out-of-a-role)
   belong with the procedure now.
3. The project's own handlers, `review`, `plan` and `validate`, which add to
   briefs and validate verdicts.

The settings and the handlers are fields of the base's `atelier.ts`, every one
optional:

```ts
import { defineProject } from "atelier"
import * as handlers from "./tools/handlers.ts"

export default defineProject({
  slug: "shop",
  base: "main",
  guidance: {
    workflow: "latest",     // "default" when left out
    replace: ["role/lead"], // bundled roles and standards the project's own stand in for
  },
  handlers, // or written here: { review: (t) => …, plan: (t) => …, validate: (t) => … }
})
```

`tools/handlers.ts` is a file of the repository, anywhere outside `.atelier/`:

```ts
import type { ReviewTask, ValidateTask } from "atelier"

export const review = (t: ReviewTask) => ({ guidance: [`Run the printed command in a fresh checkout of ${t.id}.`] })
export const validate = (t: ValidateTask) =>
  t.verdict !== "changes" && t.paths.includes("src/cli.ts") && !t.review.includes("Transcript:")
    ? { problems: ["A CLI approval needs a transcript of the suggested command."] }
    : {}
```

`review` and `plan` each return `{ guidance?, details? }`: `details` are held
back until the reader asks with `--details`. `validate` returns
`{ problems? }`, and none is a pass. `packages/core/src/define.ts` has the
tasks they are given.

A setting or a handler `atelier.ts` does not know, a workflow that does not
exist, and a handler that is no function are refused as any other mistake in
that file is: every command that needs the project stops, and the hook and
`merge` load a branch's file first, so one cannot land. An address in
`replace` that is wrong stops only the guides
([below](#replacing-a-bundled-role-or-standard)).

**What judges a branch is the base's.** The settings, the Markdown and the
handlers are read at the base's tip: never from the checkout's files, the
branch it has out, or a branch under review. A branch that edits any of them,
or a file they import, changes what applies after it merges, never what applies
to its own review. The commands that run a branch's own `atelier.ts` to learn
what it declares ([docs/product.md](../docs/product.md#configuration)) learn
the names of its handlers and call none.

**A handler runs in a process of its own**, the one that loads `atelier.ts`
(`runHandler` in `packages/core/src/project.ts`), and only for `brief`,
`review`, `validate` and `merge`. `guide`, `status` and the others call none,
and `atelier-server` calls none. The task goes in as JSON and the answer comes
back as JSON, so:

- it has its own copy of the task, and is synchronous;
- loading the file and answering share the 10 seconds a file has to load;
- it starts in a private directory that holds only the modules `atelier.ts`
  imports, so it finds no checkout around it and what it prints is discarded;
- it has your full privileges. The process confines nothing.

An answer counts only when the process then ends cleanly, exit listeners
included. A validator that throws, hangs, ends its process, fails as it exits,
is gone when it is to run or answers in another shape refuses the verdict, and
a `review` or `plan` handler that does refuses the brief.

The base is core's one base (`resolveBase`, see the shared contract): the
session, the policy, guidance and handlers all read it, so a branch that
rewrites `atelier.ts` to name another base, slug, prefix or forge
changes nothing about what judges it. A base core cannot resolve or read
refuses every command, `guide` and `brief` included. `guide` alone also
works where there is no project or the clone does not trust it
([below](#guidance-without-a-project)).

`atelier.ts` runs with the user's full privileges, so a clone
runs it only once someone has trusted it: `atelier trust` sets
`atelier.trust` to `true` in the clone's local Git config, and `trust
--revoke` removes it. Any value but `false` counts, the slug an older
`atelier trust` wrote included. Neither runs or loads anything of the
project. Where nothing names the base, `trust` records the branch checked out
as `atelier.base` and says so; it never replaces a base the clone or its
remote names. CI opts in with `ATELIER_TRUST_EXTENSIONS=1`. Nothing
committed trusts anything, so a fresh clone of an unfamiliar repository
runs none of its code. For the variable that rests on the build: without
`--no-compile-autoload-dotenv` (`scripts/build.ts`) Bun would read the
clone's `.env` into both executables, and the rehearsal checks that neither
does. Run from source, Bun does read the `.env` of the directory it starts in,
so run only the built executables in a clone you do not trust. Trust names the clone, not a commit: the base's
review rules govern later changes.

What `latest` has of its own: the role `product-manager`; the procedures
`implementation`, `lead`, `review`, `planning` (problem map, competing designs
and a solution tree, spikes, presenting a fork, getting a mission agreed),
`design-first-review` (items and plans), `checkpoint` (a fresh architect's
assessment), `garden` (an investigation that ends in items) and `backlog`; and
the standards `plan` and `writing`. A `latest` document at a default address
replaces the default's. The five shared roles, `procedure/readiness` and
`standard/engineering` are the default's.

The commands point at the guidance that fits the caller (`SEATS` in
`bundled.ts`, read with `pointers`). `status` adds a `Guidance` block that
names, for each role the caller holds, its role and its procedure and, for a
reviewer, its brief; a thread holding nothing gets the roles it can ask for,
the gardener among them. A reviewer is sent to `procedure/review`, whose scales
the evals tested, and not to `role/reviewer`, unless the project adds to that
role. In a project, `guide role/<name>` ends with the command for that role's
procedure, and `--json` gives it as `steps`, for a reader who was told only
the role.
Each line of the block is one command to run as printed, and keeps a
`--workflow` the caller gave. `--workflow` is checked before any command acts.
`plan`, `lead`, `start` and `review` print the same block after they act,
and `submit` names the reviewer's brief. `review` prints the workflow's
brief itself: core's review text says only what to diff, where to write and
what to run, so under `latest` the checklist and Report wait for
`--details`. A plan's brief tells each round-1 reviewer that the other's
review is on the same branch, names it once it exists, and asks each to say
whether it read it before its verdict. These pointers read the policy's
Markdown only and call no handler; a policy that cannot be read
is said in their place, and the command still succeeds. `status --json` has
them under `guidance`.

Commands:

- `guide [ADDRESS] [--workflow W]`: the documents and where each part comes
  from, or one document with its parts' sources. It names the
  handlers the project has, as `handlers` in `--json`, or says that there is
  no project and it prints the bundled documents alone.
- `brief <ID> [--details] [--workflow W]`: an item's review brief or a
  mission's plan brief, each line under its source. `review` prints it.

`guide` and `brief` with `--json` give `base: { branch, tip }`.
`guide` gives `base: null` where it prints the bundled documents alone.
- `validate [<ID>] [--verdict V]`: runs the base's `validate` handler on the review
  whose verdict counts and the paths the item's unmerged branch changes, and
  exits 0 only when it ran and found nothing, or there is none. For an approved item that
  is the approval the merge gate reads, with its recorded verdict (a
  different `--verdict` is refused). For an item in review it is the round's
  pending review, the caller's if it holds one, with the verdict `--verdict`
  proposes. Anything else is refused, as is an item whose branch is merged
  or gone. With no ID it takes the item of the checkout's branch.

For the delivery item, `validate(git, project, env, task)` in
`@atelier/workflow` returns `{ passed, refused, problems, ran }`, with the
project from `session.view.project` and the task from
`validateTask(session, id, verdict?)`. It fails closed: a project not read at
the base's tip (`refused: "base"`), a clone whose trust was taken back
(`refused: "untrusted"`) and a handler that cannot run or answers in
the wrong shape (`refused: "broken"`) never pass.

### Moving a project's steps out of a role

Since atelier-9lf6 a bundled role holds no tracker steps, and the procedure
beside it does. A project's `.atelier/guidance/roles/<name>.md` is still printed
after the role, and its readers are still pointed there, so nothing has to
change. Steps in it read better after the bundled steps. Move them on a branch,
and the new place counts once it is on the base:

```sh
mkdir -p .atelier/guidance/procedures
git mv .atelier/guidance/roles/reviewer.md .atelier/guidance/procedures/review.md
atelier guide procedure/review   # after the merge: the bundled steps, then yours
```

`planner` goes to `planning`, `lead` to `lead`, `implementer` to
`implementation`, `reviewer` to `review` and `gardener` to `garden`. Leave in
the role what an agent should weigh, and move only what it should run.

A project may already have a document of its own at an address the bundle now
fills: `role/gardener`, `procedure/planning`, `procedure/lead`,
`procedure/review` or `standard/engineering`. It used to be the whole guide and
is now printed after the bundled one. Rename the file to keep it alone. To
check, list the addresses with two sources:

```sh
atelier guide | grep '; this project'
```

### Replacing a bundled role or standard

Adding is the default, and needs no setting. To have a project's text read
instead of the bundled one, write it on a branch and name its address in
`atelier.ts`:

```sh
mkdir -p .atelier/guidance/roles
$EDITOR .atelier/guidance/roles/lead.md    # the whole role, not an addition to it
$EDITOR atelier.ts    # guidance: { replace: ["role/lead"] }, beside `slug`
```

If the project already adds to that role, the file is there, and the
declaration alone drops the bundled text before it.

Nothing changes until the branch is on the base, for its own review included.
To see what it will give, commit it and, from the top of the checkout, read it
in a new repository whose base (`master` here) is the branch, which `trust`
records:

```sh
d="$(mktemp -d)" && git init -q -b master "$d" && git -C "$d" pull -q "$PWD" HEAD &&
  atelier trust --repo "$d" && atelier guide --repo "$d"
```

A clone would not do: it carries the real base along as `origin/master`, and
reads that one once it has moved past the branch.

`atelier guide` then lists the address as `this project, <file> at <commit>;
replaces the bundled default workflow's`, the document's first line says the
same, and `--json` adds `replaces: { source, file }`, the bundled document left
out. No other address changes.

To undo it, remove the address from `replace`. The text is then printed after
the bundled one, so remove the file too unless it still reads well there.

- **What can be replaced:** any role or standard of the workflow the policy
  configures.
- **What cannot:** a procedure. Each holds the steps and rules of tracked work,
  or a review's scales, so a project adds to it and the bundled part stays. A
  replaced role still ends with the command for its procedure, and `status`,
  `start` and `review` still name that procedure.
- **What is refused:** an address listed twice, one the configured workflow
  does not bundle (a document of the project's own needs no declaration), and
  one whose file is missing, blank or a symbolic link. `guide` exits 1 and
  names the address, and `status` says the guidance could not be read. `brief`,
  `validate` and `merge` do not read these documents and go on working, so the
  fix can merge.
- **What is left out, and said:** a replacement the workflow given with
  `--workflow` has no document for. The bundled text and the project's
  additions are still served, the replacement's text is not, and the command
  exits 0. `guide` and `status` print a line that starts `Not
  applied:`, and their JSON has `skipped: [{ address, file, reason }]`, in
  `status --json` under `guidance`.
- **Where nothing outside the branches names the base,** or the clone does not
  trust the project, `guide` prints the bundled documents alone, with neither
  replacements nor additions, says why and exits 0. Every other command that
  needs the project refuses.

### Guidance without a project

`atelier guide` and `atelier guide <address>` work in any directory, such as
one for a throwaway experiment. Outside an Atelier project they print the
bundled documents of `default`, or of the workflow `--workflow` names, say
so, and write nothing. Every other command still needs a project.

A project that is there and broken is an error, never the bundled
documents. Git reports a missing project and a broken one alike, so
`findProject` (`packages/core/src/presence.ts`) does not read absence from a
failure. It looks for a trace, and there is no project only when it finds
none:

- outside Git, `atelier.ts`, or `guidance/`, `items/` or
  `missions/` under `.atelier/`, in the directory or a parent;
- in a Git checkout, an `atelier.*` setting in the clone's config, or any of
  those paths in the checkout, at HEAD, at the tip of any local or
  remote-tracking branch, or in a directory between the one named and the
  checkout's top.

With a trace, `guide` reads the base as every command does, and an error
also names the trace. A clone that has not trusted the project is no error:
`guide` prints the bundled documents alone and says the project's own was not
read. So on a branch that deleted the project, `guide` reads
the base the clone or its remote names, and where nothing names one, it
fails and says which branch has a trace. Anything it cannot read
on the way is an error too: a path that does not exist, a damaged `.git`
(also one inside another repository, which Git passes over), a branch whose commit is missing, or a remote's default branch that is gone.

What it cannot see is a project this clone holds no trace of, such as a
single-branch clone of a branch that deleted `.atelier/`. A bare repository
is refused, as by every other command.

`bun test/controls.ts` in `packages/cli` makes `guide` swallow such an error
and puts a tracker step in the role, among its other guards, and fails
unless `test/guide.test.ts` notices.

## Patterns in delivered work

`atelier patterns [--top N] [--at REV]` is the gardener's history and
change analysis (atelier-kw1a). It reports which paths and components merged
items changed most often, how many of those items needed more than one review
round, and for each path or component an item to inspect and one to compare.
`patterns(git, view, { top })` in `@atelier/core` returns the same account
(`atelier.patterns`, version 1). It only reads.

- An item's changes are what the one merge of its own branch on the base's
  first-parent history brought in, against that merge's first parent, with
  records left out. A done item with no such merge (closed with a result,
  carried on another branch, or delivered before merges named branches), with
  more than one, or whose merge also made another item done or changed an item
  record that does not read there, is listed as unattributed with its reason
  and counts nowhere. Statuses are read with the record reader. An item record
  that does not read at the base tip is listed under `unread`, and the text
  leads with "Incomplete" while any is.
- Review rounds are those recorded at the item's merge. An item with none is
  counted in no share. The baseline is the share of attributed items with
  reviews that needed more than one round. A row is marked above baseline
  only when at least two of its items have reviews and its share is larger.
  A frequently changed path at or below the baseline is not marked.
- The item to inspect has the most rounds among the row's items. The item to
  compare is the one-round item that shares the most changed paths with it,
  then the nearest merge in time. Each names its merge and the merge's first
  parent. Components are those the base tip's `atelier.ts` declares, each its
  directory.
- Every run prints the command that reads the same base again (`--at <tip>`),
  which reproduces every count, item and commit. Each row has an evidence
  paragraph and the open items whose title or body names the path or
  component (`bearsOn`). Each names where it was read (`from`, `base` or an
  unmerged branch) and the `commit`. A branch suggestion is live, so the
  re-run does not reproduce it. Follow-up uses
  existing items: add the evidence to one of those, or file one with
  `atelier new` and put the evidence under its Goal.
- A count of rounds says how a review went, not why. Nothing here judges a
  model or a reviewer.

## The snapshot

`atelier snapshot [--at REV]` prints one repository's state as a small JSON
document for a reader on another machine (atelier-vkxn): what waits on a
person, the missions, what is in review, what can start next. `snapshot(dir,
{ at, env })` in `@atelier/core` returns the same object. It changes nothing
and reaches no network; in a partial clone that lacks a record it fails
where `status` would fetch it (Git 2.45 or later). Like every read of a
project, it runs the base's `atelier.ts`, so the clone must trust it.

This is an example from this repository, each list cut to one entry:

```json
{
  "schema_version": 1,
  "slug": "atelier",
  "base_branch": "master",
  "revision": "8315dbde0481513ec426d25cc3754b9ded377c1e",
  "view": "branches",
  "generated_at": "2026-12-31T12:15:35.939Z",
  "last_commit_at": "2026-12-31T12:10:42.000Z",
  "forge_url": "https://github.com/spadaval/atelier",
  "incomplete": false,
  "waiting_on_human": {
    "total": 4,
    "first": [
      {
        "id": "atelier-7w9s",
        "title": "Convert the work host with the cutover runbook",
        "priority": "medium",
        "mission": null
      }
    ]
  },
  "missions": {
    "total": 4,
    "first": [
      {
        "id": "atelier-94jg",
        "title": "Publish each repository's state as a snapshot that a reader on another machine can show",
        "state": "in_progress",
        "has_lead": true,
        "items": { "open": 2, "building": 1, "in_review": 0, "changes_requested": 0, "approved": 0, "done": 0, "dropped": 0 },
        "last_activity_at": "2026-12-31T12:10:42.000Z"
      }
    ]
  },
  "finished_missions": {
    "total": 28,
    "first": [
      {
        "id": "atelier-w6hj",
        "title": "Delete the Desk web app and the routes only it used, and bind atelier-server to loopback alone",
        "state": "done",
        "finished_at": "2026-12-31T02:14:07.000Z"
      }
    ]
  },
  "in_review": { "total": 0, "first": [] },
  "startable": {
    "total": 47,
    "first": [
      {
        "id": "atelier-2vny",
        "title": "Spike: program records and delivery through one set of ordinary commands",
        "priority": "high",
        "mission": null
      }
    ]
  },
  "counts": { "open_in_no_mission": 53, "blocked": 11, "unsettled_deferred_findings": 56 }
}
```

| Field | What it holds |
| --- | --- |
| `schema_version` | 1. It goes up on any change but an added field |
| `slug`, `base_branch` | As `atelier.ts` names them |
| `revision` | The commit the base was read at |
| `view` | `branches`: the base and the unmerged branches, as `status` reads. `base`: `revision` alone, with `--at`, for a caller with no branches such as a CI checkout. Work in review and proposed missions are on branches, so this view has none |
| `generated_at` | When it was made |
| `last_commit_at` | The newest commit on the base or on an unmerged branch that was read, so it can be later than `revision`'s |
| `forge_url` | The repository's page, only where its forge remote (`origin` where none is named) is on github.com. It is built from the owner and the name, so no user name or token in the remote's URL is kept. Any other host may be an SSH alias or a private machine, so the field is left out |
| `incomplete` | True when a record on the base or a branch did not read, and so is missing here. `atelier check` names those on the base and the branches |
| `waiting_on_human` | Open items labelled `needs-human`, and nothing else, most urgent first |
| `missions` | Unfinished missions, the last active first. `state` is `proposed` (a plan on a branch), `open` or `in_progress`. `items` counts its items by status, those a branch proposes included. `last_activity_at` is the newest commit to its records or its items', or on their own branches; null where a shallow clone's history does not say |
| `finished_missions` | Done and dropped missions, the last finished first. `finished_at` may be null, as above |
| `in_review` | Items in review, with the `round` they are in, most urgent first |
| `startable` | What `atelier start` would take now, most urgent first |
| `counts` | Open items on the base in no mission, open items with an unfinished blocker, and deferred findings nobody has settled |

Each list gives its `total` and the `first` 10, 15, 3, 10 and 5 entries in
the order above. A string over 160 characters is cut and ends in `…`. So
the size does not grow with the repository: the fullest one that
`ts/packages/cli/test/snapshot.test.ts` builds is 48 KB, and the receiver
takes 64 KiB.

What it keeps private comes in two parts.

**By construction, with no exceptions,** it has no record body, Report, review
text, skip reason, lead or other thread address field, checkout path, or
branch name but the base's. `project` in `snapshot.ts` copies only the fields
above.

**By the scrub, for the forms below and nothing else,** every string is
cleaned, titles above all. `scrub` puts `[path]`, `[host]`, `[address]` or
`[thread]` in place of each match and keeps the rest:

- paths in a home directory, under `/root`, `/tmp`, `/var`, `/mnt`, `/media`,
  `/srv`, `/opt`, `/Volumes` and `/private`, and those that start with `~/`,
  `~name/`, `$HOME/`, `file:`, a drive letter, `\\server\` or
  `//server/share`. A path right after one of the quotation marks `"`, `'`,
  `` ` ``, `“`, `”`, `„`, `‘`, `’`, `‚`, `«` and `»` runs to the next mark of
  its kind; any other ends at the first space;
- tailnet DNS names and addresses, with the user in front of one;
- thread addresses, and bare session IDs.

A title is free text, so the scrub cannot find everything private in one. It
does not catch:

- a bare host name, or one under a custom domain;
- a path under a directory not listed above, such as `/data` or `/etc`: it
  reads as a route, such as `/api/history`, and is kept;
- a listed path that continues something else, as in `-I/home/...` or
  `../home/...`;
- an encoded or escaped spelling of a listed form, but for a thread address
  with `%3A` for its colons;
- what follows the first space of an unquoted path: `~/My Notes/x` leaves
  `Notes/x`. Inside any quotation mark but those listed above, such as `‹›` or
  `「」`, a path counts as unquoted;
- what follows a mark of the same kind inside a quoted path, as the apostrophe
  in `'~/Carol's notes/x'`;
- a path whose first directory after the root starts with a space, as in
  `"/home/ name/x"`;
- `~name/` where the name starts with anything but a letter or `_`:
  `~10ms/request` reads as an amount, and so does `~9name/x`;
- `//server/share` where the server's name holds anything but ASCII letters,
  digits and `.-_[]`;
- a tailnet IPv4 address directly after a digit and a dot, as after `node7.`,
  or with another number joined to it: it reads as part of a longer run of
  numbers, such as a version.

A private repository's titles are in its snapshot, so its snapshot is as
private as its titles.

### Sending it

`atelier snapshot --send` sends the snapshot to one receiver in place of
printing it (atelier-u50w). `atelier-server` can [run it when a repository
changes](../docs/architecture/server.md#sending-snapshots). It takes no
`--at`, because the base alone would replace a fuller snapshot with one that
shows no work on a branch.

The receiver is named by a file on the host,
`~/.config/atelier/snapshot-receiver.toml`, or the one that
`ATELIER_SNAPSHOT_RECEIVER_FILE` names. A test must set that variable, or it
sends to the host's own receiver. With made-up values:

```toml
url = "https://receiver.example/snapshots"

[headers]
X-Client-Id = "made-up-id"
X-Client-Secret = "made-up-secret"
```

- `url` is the address the slug is added to: this one gives
  `https://receiver.example/snapshots/atelier`. It may have a port and a path,
  and one slash at its end counts for nothing. It is `https`; plain `http` is
  taken only for `127.0.0.0/8` and `[::1]`, written as addresses, since a name
  such as `localhost` is whatever the host's resolver says. A user, a query, a
  fragment, an empty path segment, and any spelling that a URL parser would
  rewrite (`..`, a default port, a capital in the host) are refused.
- `[headers]` holds any number of headers, or none. Each value is plain ASCII
  with no space at its ends. A header the request sets itself, such as `Host`
  or `Content-Type`, is refused.
- The file is refused when others can read or write it, when it is inside a
  Git repository, and when it holds any other key.

The contract with the receiver:

| | |
| --- | --- |
| Request | One `PUT <url>/<slug>` with the snapshot as `application/json`, at most 64 KiB, the file's headers, and only `Host`, `Content-Type`, `Content-Length` and `Connection` beside them |
| Accepted | Status 200 and a JSON object of at most 64 KiB whose `slug` and `revision` are those sent, and whose `received_at` is a string |
| Failed | Any other status, any redirect, any other body, or no whole answer within 30 seconds |

It follows no redirect, uses no proxy that the environment names, and checks
the receiver's certificate whatever `NODE_TLS_REJECT_UNAUTHORIZED` says, so
the credential and the body reach that address alone. The authorities it
trusts to sign that certificate include any that `NODE_EXTRA_CA_CERTS` or
`SSL_CERT_FILE` names in its environment. A snapshot over 64 KiB, or one whose
slug the scrub or the length cap changed, is refused before any request.

It exits 0 once the receiver acknowledged the snapshot, 1 with a message on
standard error when it was not delivered, and 2 when the command does not
read. The message about a receiver gives its file and an error code or status,
and never the address, a header or anything the receiver answered.

## The server

`atelier-server` serves data to the T3 Code fork from `@atelier/core`. `ts/service/install.sh` installs it as the host's service
(atelier-43ls); hosts that have not run it since keep the Rust
`atelier-desk`. It answers [its
API](../docs/architecture/server-api.md) in the shapes of
`ts/packages/server/src/api/`, which its code type-checks against, with T3
Code's threads joined to them. It has no web app, changes no record and starts
no thread.

[atelier-server](../docs/architecture/server.md) says how to configure it and
run it as a service, and [Upgrade
notes](../docs/upgrade.md#from-atelier-desk-to-atelier-server) how to move a
host from `atelier-desk`. To build and run it by hand:

```sh
bun scripts/build.ts atelier-server     # writes dist/atelier-server
dist/atelier-server --config ~/.config/atelier-server/config.toml
# atelier-server: built from <commit>, serving on http://127.0.0.1:3780
```

`bun packages/server/src/main.ts --config <file>` runs it from source. While
another one runs, give this one a copy of the file with another port in
`listen`, and another `state` and `data`. It serves until SIGINT or SIGTERM.

It reads the keys the Rust service reads, as it does, and refuses by name
those that were removed (`REMOVED` in `src/config.ts`). Of `state` it uses
`news.json`, in the Rust service's format less each event's `link`. A key neither service knows is refused.

`data`, which the Rust service does not know, is the directory of its SQLite
database of follow-up cards (atelier-t3ky): `src/database.ts` holds the
schema, `src/store.ts` opens it, `src/cards.ts` has the operations,
`src/cards-file.ts` the export and import (atelier-hrym) and `src/backup.ts`
the backups. `src/cards-api.ts` serves them over HTTP on a
loopback listener (atelier-tho0) to a caller with the token of
`src/cards-token.ts`; `cards_token_file`, which the Rust service does not
know either, names that token's file. [Data](../docs/architecture/server.md#data)
describes the files and how to restore one, and [The cards
API](../docs/architecture/server.md#the-cards-api) the routes.

T3 Code (`[t3]`) is read as the Rust service reads it
([`GET /api/threads`](../docs/architecture/server-api.md#get-apithreads)):
`src/t3.ts` is the MCP client, `src/threads.ts` polls the live threads
every 10 seconds and joins them to the records' identities, whole. The only
token it asks for is one that reads. A token
lives in a private field that printing and JSON leave out, and no error,
log line or response quotes what the `t3` command printed. Stopping the
service revokes the token it holds. `src/news.ts` keeps the news of plans
proposed and merged in `<state>/news.json` and runs `[notify] command` for
each piece, after each round of fetches; a repository with a record that
does not read is not looked at in that round, so the record reading again
is not news.

It computes every view for the configured `caller`, never for a value from a
request, and
has no sign-in, as the Rust service has none: anyone who reaches its
address and passes the Host check reads every repository it serves, so
`listen` takes a loopback address only (atelier-wyy7). A request names a repository only among those served,
and a name with a slash, `.` or `..` is none. An ID must read
`<slug>-<suffix>`, a pull request is a number of up to nine digits, a
document's path is resolved inside the repository and must name a `.md`
file, and a commit is 40 hexadecimal digits. Only values that pass reach a
command line: Git is given refs after `--end-of-options`, and `gh` runs
from an argument list with no shell, no prompt and a time limit.

A response is kept while the repository's `HEAD`, the tips of its local and
remote-tracking branches and the clone's `atelier.*` settings are unchanged,
with the session that read it; a commit, a fetch or a change of trust between
two requests builds it again, with no restart. [The threat
model](../docs/architecture/server-threat-model.md) says what the server
defends and what it does not.

The response types are this service's (`ts/packages/server/src/api/`, atelier-dmqp),
re-exported by `src/api.ts`, and `test/contract.test.ts` fails when a
response and its type disagree. They carry the shared model's facts
(atelier-uzmq): an item's row has `started`, `waits_on_human`, `ended`,
`next` with its `unmet` conditions, `decisions` and a proposal's `branch`
and `reason`; a mission's row has `begun`; a plan change's standing has the
`requirements` still owed and its `head`. The T3 Code fork reads these and
keeps no copy of the stage predicates.

[Differences from the Rust tool](../docs/rust-differences.md#atelier-server)
lists where its answers differ from the Rust service's, and why.

Its tests (`packages/server/test/`) run on Git repositories built from
scratch, with a forge answered from memory and a stand-in for T3 Code
(`test/t3-stand-in.ts`: an MCP server on a loopback port and a `t3` command
that records what it issues and revokes). No test calls the real T3 Code.
Every response and console line of `test/t3.test.ts`, and the service's
own output run as a process, is checked for the token. `bun test/controls.ts`, from
`packages/server`, removes each guard in turn and fails unless a test fails
without it. CI's `ts` job runs the tests, and its `server-controls` job the
controls.

## Project workflows and `atelier eval`

`atelier eval` (mission atelier-ghx8, item atelier-8kyf) is an **opt-in**
command in the TypeScript build that runs short TypeScript expressions,
statement sequences, or `--file script.ts` against a project's `atelier.ts`
workflows (`@atelier/workflows`) and `.atelier/work/` records.

### Opt-in boundary vs. installed v3 behavior

- Installed v3 commands (`status`, `show`, `list`, `check`, `start`, `submit`,
  `review`, `verdict`, `merge`, `publish`, `guide`, `brief`, `validate`) keep
  their existing v3 behavior on `.atelier/items/` and `.atelier/missions/`.
- They run the base's `atelier.ts` for the policy its default export holds
  (`defineProject`), **never** its `workflows`, and **never** read or write
  `.atelier/work/`.
- Only `atelier eval` opens the live workflow store.
  `atelier-server` can separately [read published program summaries](../docs/architecture/server-api.md#local-program-reads)
  from committed YAML on an explicit local allowlist. It never runs project code.

### Usage

```sh
atelier eval '<code>' [--actor A] [--repo DIR] [--json]
atelier eval <ID> '<code>' [--actor A] [--repo DIR] [--json]
atelier eval --file <PATH> [--actor A] [--repo DIR] [--json]
atelier eval <ID> --file <PATH> [--actor A] [--repo DIR] [--json]
atelier eval --help
```

`--actor` (or `--thread` when `--actor` is omitted) sets the current actor;
otherwise it resolves via Atelier's thread identity (`T3CODE_THREAD_ID`,
`CLAUDE_CODE_SESSION_ID`, `CODEX_SESSION_ID`/`CODEX_THREAD_ID`,
`GROK_SESSION_ID`, or `"human"`). Passing both `--actor` and `--thread` with
different values is refused. `--at` and `--workflow` do not apply to `eval`.

### Project module (`atelier.ts`), trust boundary, and privileges

A project opts in with `workflows`, a map of its record kinds by item type, in
the default export of the `atelier.ts` that holds its policy
(`export default defineProject({ slug, base, workflows: { … } })`), alongside
ordinary named TypeScript helpers. A `workflows` exported by name is not read.

`eval` reads the file as every command does, through `mayRun` and
`readModules`, refuses a default export any other command would refuse, and
imports it into its own process, since it runs the
workflows' functions: the 10-second limit does not apply to it.

`atelier eval` uses the existing clone trust boundary (`resolveBase` +
`mayRun`: `atelier.trust` / `ATELIER_TRUST_EXTENSIONS=1`):

- **Accepted project code**: `atelier.ts` and all of its **statically
  discoverable** transitive relative local imports (`.ts`, `.tsx`, `.mts`,
  `.js`, `.jsx`, `.mjs`, `.json`, extensionless, `.js`/`.jsx` -> `.ts`/`.tsx`,
  and `/index.*`, scanned with the matching TS, TSX, JS, or JSX parser) are
  materialized strictly from the accepted base commit into a private
  temporary directory. Branch commits and dirty working-tree edits to
  `atelier.ts` or its local helpers do not take effect until accepted on the
  base. Computed runtime dynamic imports (such as `const p = "./lazy.ts";
  await import(p)`) are not statically discoverable, will not be materialized
  from the accepted base, and never fall back to the working tree. Symbolic
  links, files under `.atelier/`, `../` root escapes, absolute paths, and
  unsupported external packages are refused before any module is imported. In compiled standalone builds and
  out-of-tree projects, native `Bun.plugin` module registrations expose
  `@atelier/workflows` and the full `effect` module without requiring this
  workspace or `node_modules` on disk and without rewriting project or caller
  source files.
- **Fail closed before execution**: when nothing names the base (`unanchored`) or the clone
  has not trusted the repository (`atelier trust`, or
  `ATELIER_TRUST_EXTENSIONS=1` for one process), `atelier eval` refuses before
  materializing or importing any project module.
- **Caller-specified code vs. accepted project code**: inline `'<code>'` and
  `--file <PATH>` are explicitly supplied by the caller on the command line,
  whereas `atelier.ts` and its local helpers come from the accepted base.
  Caller `--file` ES modules and their helpers load natively from their real
  file paths so `import.meta.url` / `import.meta.dir`, sibling assets,
  computed relative imports, and local `node_modules` resolution work as in
  native Bun while injected eval bindings stay lexically scoped. Both trusted
  project code and caller-specified code run with the user's normal process
  privileges (there is no sandbox).

### Bindings and name collisions

Every evaluation receives these built-in bindings:

| Binding | Meaning |
| --- | --- |
| `store` | Live `ProjectStore` from `openProject({ root, workflows, actor, env })` on `.atelier/work/` |
| `workflows` | The `workflows` of `atelier.ts`'s default export |
| `collections` | Frozen map of workflow type key to typed `WorkflowCollection` (`store.collection(type)`) |
| `actor` | Resolved current actor string |
| `inspect` | Read-only helper: `inspect()` -> `store.inspect(itemId)` (with `<ID>`) or `inspectProject({ workflows })` (without `<ID>`); `inspect(workflow)` -> `inspectWorkflow(workflow)`; `inspect(id, actor?)` -> `store.inspect(id, actor)` |
| `project` | Frozen object holding every export of `atelier.ts`, and its record kinds as `workflows` |
| `api` | The `@atelier/workflows` public module namespace (`Schema`, `WorkflowRefusalError`, `isWorkflowRefusalError`, `inspectWorkflow`, `inspectProject`, ...) |
| `item` | Live `WorkItem` handle for `<ID>` when given and valid; `undefined` otherwise. Exposes direct `item.update(patch, options?)` and `item.transition(toState, patch?, options?)` delegating to the same observed `store`. Property reads (`item.id`, `item.status`, `item.data`, ...) stay current after writes through `item`, `store`, `collections`, or `collection` in the same script, and display/serialize as a clean `WorkItem` snapshot (methods are non-enumerable). Invalid items leave `item` `undefined` while keeping `inspect()` usable. |
| `itemId` | The `<ID>` string when given; `undefined` otherwise |
| `workflow` | The item's `Workflow` when `<ID>` is given and its type is registered; `undefined` otherwise |
| `collection` | The item's `WorkflowCollection` when `<ID>` is given and its type is registered; `undefined` otherwise |

In addition, every ordinary named export of `atelier.ts` whose name is a valid
JavaScript identifier (and not `default`) is injected into the caller's lexical
scope without overwriting host JavaScript globals (`Date`, `Object`, `Symbol`,
`globalThis`, etc.) used by the CLI, `@atelier/workflows`, or `effect`.

**Collisions and limits**:
- The built-in names above always win in the top-level scope and are never
  overwritten by project exports. Any colliding project export (other than
  `workflows`, which matches the project's workflows map) remains available on
  `project.<name>` and is listed in `--json`'s `collisions` array.
- In `--file` ES modules, the script's own top-level `import` and declaration
  names take precedence over injected bindings (while `export default (ctx) =>
  ...` still receives the full bindings object).
- `item.update` and `item.transition` are thin delegates to the observed public
  `store` (no separate operations layer or transactional rollback). `item`
  tracks writes made through `item`, `store`, `collections`, `collection`, and
  `store.as(...)` (plus `store.get`/`read`), not direct raw filesystem edits
  that bypass `store`; destructuring a snapshot field earlier in a script (e.g.
  `const { data } = item`) keeps the snapshot object from that moment.

### Code modes and result display

- **Inline expressions** (including bare object literals like `'{ a: 1 }'`)
  evaluate directly and return their value.
- **Statement sequences** support TypeScript annotations (and `import type`),
  returning either an explicit top-level `return` value or the final
  expression statement's ECMAScript completion value. Inline code cannot use
  runtime `import` or `export` statements (use the injected bindings or
  `--file`).
- **`--file <PATH>`** evaluates plain scripts (with the same expression,
  completion-value, and `return` support) as well as ES modules containing
  runtime `import` / `export` statements (`.ts`, `.tsx`, `.mts`, `.js`, `.jsx`,
  `.mjs`; resolving `@atelier/workflows`, `effect`, and paths relative to the
  script file; if `export default` is a function it is called with the bindings
  object, otherwise the default export value is used).
- **Text result display**: `undefined` prints nothing; `string` prints
  verbatim; scalars (`number`, `boolean`, `bigint`, `null`) print via
  `String()`; `Date` prints its ISO string; plain JSON-safe objects/arrays
  (including the live `item` handle) print pretty JSON without running `--json`
  conversion; functions, circular structures, and non-JSON values print via
  `Bun.inspect`.
- **`--json` output**: prints `{ ok: true, hasResult, result?, actor, source,
  itemId?, collisions?, completedWrites }` on success (preserving own
  `__proto__` keys on result objects) and `{ ok: false, kind, message, ...,
  completedWrites? }` on refusal or error.
- **Error boundaries**: compilation errors produce `syntax_error`; runtime
  `SyntaxError`s (such as `JSON.parse("{")`) and exceptions raised while
  displaying or converting a result (such as throwing getters or proxies) are
  caught inside the eval diagnostic boundary as `runtime_error` (exit `1`) with
  truthful `completedWrites` in both text and JSON output.

### Durability, invalid items, and Git

- Each `create`, `update`, or `transition` writes immediately to
  `.atelier/work/` in the current checkout. If a later step throws an uncaught
  `WorkflowRefusalError` or runtime exception, earlier successful writes stay
  on disk (no rollback) and are listed truthfully in `completedWrites` (and
  in the error output).
- Catching a `WorkflowRefusalError` inside the script (e.g. with
  `api.isWorkflowRefusalError(e)`) lets the script handle it and exit `0`
  while leaving the refused target unchanged.
- Read-only scripts do not create `.atelier/work/`.
- If an accepted `atelier.ts` change removes an occupied state or invalidates
  an existing record, the item remains inspectable via `atelier eval <ID>
  'inspect()'` and `store.problems()`, refuses writes until manually repaired
  in `.atelier/work/<ID>/item.yaml`, and resumes normally afterward.
- `atelier eval` never stages, commits, pushes, or publishes Git changes.

### Exit statuses

| Exit code | Meaning |
| --- | --- |
| `0` | Evaluation succeeded (including scripts that catch a refusal) |
| `1` | Operational refusal or failure: no base named, missing `atelier.ts`, untrusted clone, project load/validation error, unknown/invalid item ID, unreadable `--file`, syntax error, uncaught `WorkflowRefusalError`, or uncaught runtime error |
| `2` | CLI usage error (invalid flags, missing or extra arguments, empty inline code, conflicting `--actor`/`--thread`, `--at`/`--workflow` on `eval`, or `--file`/`--actor` on non-`eval` commands) |

Unit tests live in `packages/cli/test/eval.test.ts`; standalone compiled-binary
tests outside the source tree live in `packages/cli/test/eval-standalone.test.ts`.
Six editable consumer projects exercising `@atelier/workflows` and `atelier eval`
end to end live in [`examples/README.md`](examples/README.md)
(`(cd ts && bun install --frozen-lockfile && bun examples/run.ts)`).

## Not yet here

`next` still prints `atelier merge`, the installed tracker's.
`ATELIER_SKIP` reaches only
`start`, a mission's `close` and the merge gate; the other operations refuse
as before. `log` lists record commits with their subjects, not the Rust log's
derived actions, summary or filters. The orientation does not list open
amendments or the amendment reviews a thread holds: a reviewer names the
mission and the branch.
A drop's `leftBehind` reads committed changes only, not a checkout's
uncommitted ones. A plan
review's brief points at `git show <commit>:<path>` instead of preparing a
blind checkout.
