# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/).

## [0.13.0] - Unreleased

Atelier is now the Bun build in `ts/`: `atelier` and `atelier-server`, built
with `bun build --compile` and installed with `bun scripts/install.ts
--prefix <dir>`. The Rust workspace is gone from `master`; its last commit
is `694df136d`. Records, hooks and session hooks are unchanged, so a host
switches by putting the new executables ahead of the Rust ones on PATH.
[docs/upgrade.md](docs/upgrade.md) says how, and how to roll back to Rust
0.12.0 (not 0.10.0, which cannot read `## Ready for review`).
[docs/rust-differences.md](docs/rust-differences.md) lists every
intended behaviour difference, among them who may set or drop work, and that a clone must trust its project's code. No tag
exists yet.

The Agent Factory skill is gone (atelier-z3ka): agents read how to decide
from `atelier guide`, in or out of a repository. A host that installed the
skill keeps its copy until you remove it, and that copy will not be updated.
[docs/upgrade.md](docs/upgrade.md#from-the-agent-factory-skill) has the steps
and the short instruction your agents need in its place, without which Codex
may ask before it starts a reviewer.

The Desk's server is renamed from `atelier-desk` to `atelier-server`
(atelier-uhu3), because it now serves T3 Code's frontend and outlives the web
app. The executable, the unit (`atelier-server.service`) and the directories
(`~/.config/atelier-server/`, `~/.local/share/atelier-server/` and, for
`state`, `~/.cache/atelier-server/`) have the new name. The port is
unchanged.

**A project's settings and root merge checks come from `atelier.ts`, no longer
from `.atelier/config.toml`** (atelier-uckh). A repository without the file is
refused, and there is no fallback. Run `atelier trust` once in every clone,
the server's included: until then every command that needs the project, and
the pre-commit hook, refuse in one line that says so, and CI needs
`ATELIER_TRUST_EXTENSIONS=1`. The base is now the default branch of `origin`,
or of the remote the clone's setting `atelier.forge` names, before
`atelier.base` is read. `guide` and `brief --json` no longer give
`base.anchored`. `atelier.ts` may import other files of the repository, but
none under `.atelier/`. [docs/product.md](docs/product.md#configuration) has the
file's shape and rules.

**Components are declared in `atelier.ts`, and `atelier-component.toml` files
are no longer read** (atelier-sff0). Move each file's contents into a
`component({ name, dir, ... })` in `components`, there or in a file it
imports; `components: true` is refused. To learn what a branch adds, moves or
removes, `status`, `affected`, `review`, `check`, the pre-commit hook and
`merge` now run the branch's own `atelier.ts` where it differs from the
base's, with your rights and unconfined, so `atelier trust` covers a clone's
branches too. A commit or merge that would leave an `atelier.ts` that does not
load is refused, and `ATELIER_SKIP` does not pass it. `merge` also refuses one
that names another base branch or forge remote than Git does, which a reason
passes. In JSON, `check` gives
`project` in place of `descriptors`, and `status`' forecasts give `scoped` in
place of `policy`. [docs/product.md](docs/product.md#components) has the
rules.

**A project's guidance settings and handlers move into `atelier.ts`, and
`.atelier/workflow.toml` is no longer read** (atelier-sabl). `workflow` and
`replace` become `guidance: { workflow, replace }`, and the extension's
`review`, `plan` and `validate` become `handlers`. Move an extension out of
`.atelier/`, where nothing may be imported from; it may now import other files
of the repository. A handler runs in a process of its own with the 10 seconds
`atelier.ts` has to load, and no longer in the checkout. Types come from
`atelier`, not `@atelier/workflow/api`. A setting that is wrong, except an
address in `replace`, now stops every command, and cannot be merged.
`guide` and `brief --json` give `handlers`, a list of names, in place of
`extension`. `atelier eval` reads the record kinds from
`workflows` in the default export alone: write `defineProject({ slug, base,
workflows })` where a file has `export const workflows`.

**Convert a repository once, with `scripts/cutover/convert_policy.ts`**
(atelier-mob2). It writes `atelier.ts` from `.atelier/config.toml` and the
`atelier-component.toml` files. Every repository on a host moves in one sitting
with the install, since no build reads both forms:
`scripts/cutover/policy_sitting.sh` does that and goes back, and
[docs/upgrade.md](docs/upgrade.md#one-atelierts-in-place-of-the-toml-files) says
how to prepare for it.

**`atelier snapshot` prints one repository's state as a small JSON document**
(atelier-vkxn), so that a reader on another machine can see what waits on a
person, where each mission stands and what is next. It holds no record text
but titles, and paths on a host, tailnet names and thread addresses are taken
out of those. [ts/README.md](ts/README.md#the-snapshot) has the schema.

**`atelier docs` says which declared document to read first** (atelier-lskr):
for each one a component names in `atelier.ts`, what has changed in the
component since the document did, the paths it names that are gone and, with
`--links --sources <file>`, the `atelier://` links that lead nowhere. It is a
report, and nothing fails on it
([docs/product.md](docs/product.md#documents-that-may-have-drifted)).

**`atelier snapshot --send` sends that document to a receiver of yours, and
`atelier-server` can run it whenever a repository changes** (atelier-u50w).
Nothing is sent until a host names the receiver in
`~/.config/atelier/snapshot-receiver.toml` ([its
format](ts/README.md#sending-it)) and the server's configuration has a
`[snapshots]` table with the `command` to run ([when it
runs](docs/architecture/server.md#sending-snapshots)).

**The server no longer changes a record or starts a T3 Code thread**
(atelier-ey7h). `POST /api/action` and `POST /api/sessions`, which only the
web app sent, are gone: to stop a mission or
answer a question use `atelier` or ask an agent, and start a planning thread
in T3 Code. Three fields went with them: `can_stop` on a mission's page,
`can_answer` on an item's page and `link` on a piece of news in the inbox.
The keys `url` (above the tables) and `[t3]` `session_message` are gone and
refused by name like `app`. If `[notify]` `command` is a program of your
own, it is now run with two arguments added, a title and a line of text; the
third, a link, is gone.

The Desk's web app is gone (atelier-z5cd): the pages at `/` and `/embed`,
which T3 Code's Atelier frontend replaces, and `GET /api/embed`. The server
answers under `/api` alone, and any other path is 404. The configuration keys
`app` and `embed_origins` went with it. **The server does not start on a file
that still holds one**: it names the key, and you delete the line.

`POST /api/private-notes` and `POST /api/library` are gone (atelier-zhj8),
with the readers in `@atelier/core` that only they used: T3 Code's own file
search replaces them. A host must delete `private_notes_file`,
`library_sources` and `library_origins` from its configuration, or the server
does not start. The files those keys named are no longer read, so delete them
too. `atelier open` still opens a link into a granted project.

**`atelier-server` listens on loopback only** (atelier-wyy7). Its reads have
no sign-in, and only the web app needed them on a network. A configuration
whose `listen` names any address but `127.0.0.1` or `[::1]` is refused with a
line that names the address: take it out before you update. A T3 Code
frontend on another machine reaches the server through T3 Code's own tunnel.

The mail that `notify-mail` sends has the subject `atelier-server: ...`
instead of `Desk: ...`, so change a mail filter that looks for the old one
(atelier-kvsh). [docs/upgrade.md](docs/upgrade.md#what-to-delete-from-the-configuration)
lists in one table all that a host deletes from its configuration, and
[docs/architecture/server-api.md](docs/architecture/server-api.md) describes
every route that stays.

To move a host that runs `atelier-desk.service`:

1. Copy `~/.config/atelier-desk/config.toml` to `~/.config/atelier-server/`,
   and in the copy change `~/.local/share/atelier-desk/` to
   `~/.local/share/atelier-server/` in `[t3]` `command` and `[notify]`
   `command`, and delete `app`, `embed_origins`, `url` above the tables,
   `session_message` under `[t3]`, `private_notes_file`, `library_sources`
   and `library_origins`. Take every address but `127.0.0.1` and `[::1]` out
   of `listen`.
2. Run `ts/service/install.sh` from a clean checkout. It swaps the two
   units, prints the two commands that go back, and leaves the old unit,
   files and configuration in place.

[docs/upgrade.md](docs/upgrade.md#from-atelier-desk-to-atelier-server) gives
the commands, and [docs/architecture/server.md](docs/architecture/server.md)
is the server's own page.

The installer moved with it, from `desk/service/install.sh` to
`ts/service/install.sh`. A new configuration now listens on `127.0.0.1:3780`
alone, where it used to add the host's tailnet address, and the installer no
longer needs `tailscale`.
`--no-build` installs the executables already built. An existing
configuration is still never edited.

`atelier-server` now has a database, for follow-up cards (atelier-t3ky). The
new configuration key `data` names its directory,
`~/.local/share/atelier-server/data` unless set, and one inside the cache
directory is refused. An existing configuration needs no change.
The server backs the database up every day and keeps 14 backups;
`atelier-server backup --config <file>` writes one now.
[docs/architecture/server.md](docs/architecture/server.md#data) has the
steps that restore one.

`atelier-server` now serves those cards at `/api/v1/cards` (atelier-tho0), so
T3 Code's sidebar can keep them here. The seven routes list, make, read,
settle, snooze, answer and deliver a card. They exist only on a loopback
listener, and need a token that the server writes at its next start to
`cards-token` beside its configuration, readable by its owner only; the new
key `cards_token_file` names another file. An existing configuration needs no
change, and no other route changed.
[docs/architecture/server.md](docs/architecture/server.md#the-cards-api) has
the routes, the errors and how to change the token.

`atelier card` leaves and reads those cards (atelier-ue0o), in place of
`lor card`: `add`, `list`, `show`, `settle` and `reopen`, with the same flags,
from any directory. Two things differ for a script: it prints text unless given
`--json`, and an empty `list` exits 0.
[docs/architecture/server.md](docs/architecture/server.md#cards-from-the-command-line)
has the flags and the two variables that name another server.

`atelier card export` writes every card to standard output as JSON Lines, and
`atelier card import <file>` stores such a file's cards with every value as it
is, all of them or none (atelier-hrym). A complete export of Life on Rails'
`follow_up_card` table is such a file, so the cards kept there can move here.
`atelier card import --verify <file>` changes nothing and names each card that
is missing, differs or is not in the file.
[docs/architecture/server.md](docs/architecture/server.md#the-export-and-import-file)
defines the file for another program to write. `--thread` and `--json` now also
work before `card`, and `card add --project <name>` works where `git` is not
installed. A reply's id may now be a UUID of any version.

Nothing waits for a person to approve it any more (atelier-6bt0). A plan
merges once two agents have reviewed it and its planner has answered them.
`atelier authorize`, the Desk's go-ahead form and the rules only the human
could pass are gone. Plans that hold an `## Authorization` section still
read. The guidance now says to act, make the change easy to revert, and ask
first only before a step a revert cannot undo.

`atelier guide` now works where there is no Atelier project (atelier-cdgo), so
an agent on a throwaway experiment can read `role/implementer`. It prints the
bundled guidance, and `--json` gives `base: null`. A project that is there and
broken is still an error. `role/implementer` now holds only an implementer's
priorities, and its tracker steps moved to `procedure/implementation`;
`status` and `start` name both. A project's
`.atelier/guidance/roles/implementer.md` is still printed after the role, so
move steps in it to `procedures/implementation.md`. A project that already has
a file there now finds it printed after the bundled procedure.

The other roles are split the same way (atelier-9lf6). `role/planner`,
`role/lead`, `role/reviewer` and a new default `role/gardener` hold only what to
weigh. Their steps moved, mostly word for word, to `procedure/planning`,
`procedure/lead`, `procedure/review` and `procedure/garden`, and `status` and the
commands name them. A lead is no longer pointed at `procedure/checkpoint`
directly: `procedure/lead` names it. `standard/engineering` is new, on demand.
The build embeds all of it from `ts/`, so the skill in `skills/agent-factory/`
is only a copy for a host that has not installed this build. A project
document already at one of those addresses is now printed after the bundled
one; `ts/README.md`, "Moving a project's steps out of a role", says how to check
and how to move steps.

A project can put its own text in place of a bundled role or standard
(atelier-xusp): `guidance: { replace: ["role/lead"] }` in `atelier.ts`, with the
text at `.atelier/guidance/roles/lead.md`. Procedures can only be added to. A
project that declares nothing reads what it read before.
`ts/README.md`, "Replacing a bundled role or standard", says how to undo it. `status --json` is version 7.

`ts/service/install.sh` no longer writes a fixed list of repositories
into a new configuration (atelier-7am6). Name what the server serves with
`--repo <dir>` and `--root <dir>`, each repeatable; a first install needs at
least one of them beside `--caller`. An existing configuration is kept as it
is, so an update needs no argument.

## [0.12.0] - 2026-12-10

An agent can now update any item from the branch it is already on. `set`,
`drop`, `close` on an open item, `new --from` and settling a finding work
on a backlog branch, on a started item's branch and on a mission's branch
that is not dropped. Before, an implementer who found an item to relabel,
drop or close had to open a separate backlog branch. New items name their
checklist `## Ready for review`, which says what the section gates:
`submit` refuses until every box is ticked, so review approval and merge
steps do not belong in it.

0.12.0 changes the item format that older readers accept. It reads both
`## Ready for review` and the legacy `## Done when`, and always will. It
writes `## Ready for review` in every new item, which 0.10.0 and 0.11.0
refuse:

- `atelier check` exits 1 with "Done when: the item has no `## Done when`
  section".
- The pre-commit hook refuses any commit that stages such an item.
- `atelier merge` refuses any branch whose merged tree holds one. Once one
  such item is on the base, that is every merge in the repository.
- `status`, `list` and `show` still run, and a Desk built before 0.12.0
  shows the item with an empty checklist.

So every reader of a repository must run 0.12.0 before any agent files an
item there with it. The readers are each host's CLI, the Desk server, and
each CI pin of an older Atelier. Existing records, configuration and
hooks need no change, and no `atelier setup` is needed.

### Updating a host

Upgrade every reader first, and switch the records and the skill last.
Steps 1 to 4 are `atelier-en75`. Do not file an item with 0.12.0 in a
repository until steps 1 to 3 are done for every reader of it. If a
0.12.0 item reaches a base that an older reader still uses, upgrade that
reader. In order:

1. Install the CLI on every host in one sitting. Pull the released
   `master` and run `cargo install --path crates/atelier-cli --locked`.
   `atelier --version` then says 0.12.0. The skill that `master` holds
   still says `Done when`, so pulling it into the checkout that supplies
   the symlinked `skills/agent-factory/` is safe at this step.
2. In the same item, rebuild the Desk server and app with
   `desk/service/install.sh` from a clean 0.12.0 checkout.
3. In the same item, move each CI pin to the 0.12.0 commit before its
   repository files an item. astromech's `ATELIER_REV` is tracked in
   `atelier-pv58`. Its pin must reach the 0.12.0 commit, not only
   3f97eaae8, which that item names. This repository's CI builds the
   binary from the head and needs nothing.
4. Optionally, rebuild the T3 Code extension in `t3-extension/` with
   `pnpm install && pnpm build`, then `python3 install.py`. It labels the
   checklist "Ready for review". The Desk's JSON still names the field
   `done_when`, so an old extension and a new Desk work together in any
   order.
5. Close `atelier-en75`. Then `atelier-jz1b` renames the heading of this
   repository's open items to `## Ready for review`, and `atelier-pm0z`
   switches the live `skills/agent-factory/` to the new name. Both wait
   on `atelier-en75`: an older reader refuses a migrated item, and the
   new skill wording leads agents to write the heading by hand.

### For agents using `atelier`

- An item update can travel on any branch that will merge: a backlog
  branch, a started item's branch, or a mission's branch that is not
  dropped. It is refused on the base's checkout, on a detached HEAD, on a
  branch Atelier did not make, which `merge` cannot land (the refusal
  points to `atelier start --backlog`), and on a branch that will not
  merge: a done or dropped item's, or a dropped plan's. An item's branch
  cannot edit a mission's plan, move an item into or out of a proposed
  mission, or land another item in a started status.
- `atelier set` changes an open item, including one filed on this branch,
  and this branch's own item in any started status, keeping body edits
  and approvals. On another thread's started item it changes the base's
  open copy, names the owner branch and its holder, and warns that
  `--title`, `--mission` and `--blocked-by` can conflict with the owner's
  edits. It never copies a started status, and it refuses an item that
  exists only on another branch made by `start --new`. Off the base it
  says the change reaches the base when this branch merges.
- `drop` of an open or started item, `close <item> '<result>'` of an open
  item, `new --from <finding>` and `drop <finding>` follow the same rule.
  Mission `drop`, `close`, `set` and `lead` stay on backlog branches.
- A write is followed by `atelier publish <command>` only when the target
  item is already on the base. It is never suggested for a finding, a
  mission, or an item filed on the branch.
- `merge` refuses three stale writes. It refuses an approved item whose
  Goal, Ready for review or Scope in the merged tree differs from what
  was approved, because the base changed them meanwhile. It refuses
  `merge --trivial` when the base added an unticked box. It refuses a
  branch whose edit or `close` of another item was overtaken: that item
  has since started on an unmerged branch, or is done or dropped on the
  base.
- `start` and a closing `merge` take the same lock in one clone, so a
  start cannot slip in while a merge that closes its item runs checks.
  Before landing, `merge` fetches the closed items' owner branches again.
  Between clones a small window remains, since the forge offers no atomic
  check.
- Merging any branch that drops a started item closes that item's pull
  request.
- Dropping a started item or a proposed plan names what its branch leaves
  behind: items the base lacks, edits to items the base holds, and
  settled findings, committed or not. Each comes with a command that
  carries it over without clobbering what the base changed since: `git
  checkout <ref> -- <dir>` for a new item and `git diff --full-index
  <fork> <ref> -- <dir> | git apply --3way` for the rest. A plan's own
  items are left out.
- `new`, `start --new` and `new --from` write `## Ready for review`.
  `review` briefs, `show`, `status`, help text and refusals use that name,
  even for a legacy item. A drop that copies a branch-only item keeps
  its heading as written.
- An item holds exactly one checklist heading. One with neither, or with
  both, is refused and told to keep `## Ready for review`. A heading
  inside a code fence does not count.
- Renaming the heading alone keeps an approval, also with whitespace-only
  differences. Changing a box or adding prose under it, under either
  name, makes `merge` refuse with changed requirements and `submit` run
  again for a fresh review.

### The skill

- Unchanged in this release. `skills/agent-factory/` still says `Done
  when` until `atelier-pm0z` switches it after every host runs 0.12.0.

### The Desk

- The Desk reads either heading into the same checklist. Its JSON keeps
  the field name `done_when`. The Desk's app and the T3 Code extension
  label the checklist "Ready for review" and count its ticked boxes.

### Changed

- `docs/product.md`, `docs/design.md` and `AGENTS.md` describe updates on
  any merging branch and use the new heading.
- A deterministic Agent Factory scenario reprioritizes an item from a
  second thread on a started item's branch. The historical replays keep
  their `## Done when` records as legacy-read coverage.

## [0.11.0] - 2026-12-09

A repository with several parts can now give each part its own merge
checks and its own review standards, in an `atelier-component.toml` at the
root of that part's directory. Once `.atelier/config.toml` sets
`components = true`, `atelier merge` runs only the checks of the parts a
change touches, and checks nothing out when it selects no check. The
`atelier review` brief tells the reviewer what each touched part asks of a
review, such as a threat model to apply or a prototype that needs no
hardening. `atelier affected` shows which components and checks a branch
would run, and `atelier show` and `atelier log --component <name>` show
which items touched a component. Without opting in, a root
`[[merge_check]]` can now take a `name`, a `cwd` and `paths`, so a
documentation change can skip a slow check.

0.11.0 changes no record format. It reads the existing records and uses
the existing hooks. Before upgrading, fix the legacy root-check
configurations listed below. It writes nothing an older reader cannot
read. Using the new configuration keys makes a repository unreadable to an
older reader. Setting `components = true`, or giving a root check a
`name`, `cwd` or `paths`, makes a 0.10.0 binary refuse the config:
`status` and `list` exit 2, and `check` reports the problem and exits 1.
They say "unknown field `components`, expected one of ..." or "unknown
field `name`, expected `run`". The Desk also cannot read the repository
and reports its error through the API. A 0.10.0 reader refuses outright,
so it never merges without the checks a component holds. Upgrade every reader
of a repository before it uses either.

### What changes in a repository that has not opted in

- `ATELIER_SKIP` names a failed merge check only where the check's identity
  is followed by a colon and then a space or the end of the reason.
  `ATELIER_SKIP='false:flaky'` named the check `false` in 0.10.0 and names
  nothing now. Write `false: flaky`, as the refusal's hint does. The
  reason is read once, left to right. At its start, and after a space, a
  quote or a backtick, the longest identity written there counts, and
  reading goes on after its colon.
- A root check whose `run` is empty or only whitespace, or two unnamed root
  checks whose `run` differ only in whitespace, now make the config
  invalid. 0.10.0 accepted both. 0.11.0 then refuses the config: `status`
  and `list` exit 2, and `check` reports the problem and exits 1. They say
  "merge_check 1: `run` is empty" or "merge_check 2: `cargo test` names
  another check too, so ATELIER_SKIP could not tell them apart". The Desk
  also cannot read the repository and reports its error through the API.
  Two unnamed checks with a byte-identical `run` stay allowed.
- `atelier check`, the pre-commit hook and `atelier merge` validate every
  `atelier-component.toml` present, whether or not `components` is set.
  They refuse one at the repository's root or under `.atelier/`. With valid
  descriptors, `check` adds the line "The N component descriptors are
  valid." A repository with no descriptor sees no difference.
- The diffs that decide which merge checks run, whether a branch holds
  only records, whether an ancestor's CI run can be reused, and what changed
  since approval now count changed submodule pointers, whatever
  `.gitmodules` or local Git config says to ignore. A backlog branch that
  moves a hidden submodule pointer is refused as code, and an item cannot
  reuse an ancestor's CI run across one.
- `merge` and `status` print what 0.10.0 printed for a config with no
  `components` and no root `name`, `cwd` or `paths`, with two fixes. A
  merge past two or more failed checks says "past failed merge checks",
  where it said "past a failed merge checks". A failed check that printed
  nothing no longer gets an empty "The end of its output:" line.
- `atelier affected` is new and works without opting in. It forecasts the
  root checks a branch selects, and says components are not enabled.

### Updating a host

Install the binary everywhere first, and opt a repository in last. In
order:

1. Before installing, look in each repository's `.atelier/config.toml` for
   a root check with an empty `run`, or for two unnamed root checks whose
   `run` differ only in whitespace. 0.11.0 refuses such a config. Delete
   the empty check, or make the two commands identical or different in
   more than whitespace. Do not give them a `name` yet, since 0.10.0
   refuses that.
2. Pull the released `master` into the checkout that supplies this host's
   symlinked `skills/agent-factory/`, and install the CLI in the same step
   with `cargo install --path crates/atelier-cli --locked`. The skill goes
   live as soon as that checkout pulls. `atelier --version` then says
   0.11.0. Records and hooks stay as they are, and no `atelier setup` is
   needed: the hooks run the installed `atelier`, so the pre-commit hook
   validates descriptors from this step on. Refresh any repository's own
   copy of the skill here.
3. Rebuild the Desk server from a clean 0.11.0 checkout with
   `desk/service/install.sh` before any repository it serves opts in.
   Nothing the Desk shows changed in this release, and it has no view of
   components. The T3 Code extension needs no reinstall.
4. Move each CI pin of a repository to the `v0.11.0` commit before that
   repository opts in. astromech's `ATELIER_REV` is tracked in
   `atelier-pv58`. A repository that never opts in can keep its pin.
5. Only then opt a repository in, on an item's branch: set `components =
   true`, or give a root check a `name`, `cwd` or `paths`. `atelier`
   itself opts in through `atelier-oz72`, after this rollout.

### For agents using `atelier`

- A component is a directory with an `atelier-component.toml` at its root:
  `schema_version = 3`, a slug `name` unique in the repository, and
  optional `description`, `lifecycle` (`experimental`, `production` or
  `deprecated`), `watch` globs for paths outside it that count (a `!` glob
  excludes), `setup` commands, `[review]` with `guidance` and `docs`, and
  `[[merge_check]]` entries with `name`, `run`, `cwd` and `paths`. Prose
  goes in the Markdown files `review.docs` names.
- A root `[[merge_check]]` in `.atelier/config.toml` may take a `name`, a
  `cwd` from the repository's root, and `paths`, with or without
  `components`. A root check without `paths` runs on every merge that runs
  checks.
- `merge` diffs the base's tip against the merged tree with `git diff
  --no-renames`, so a moved file counts at both paths. It runs each root
  check with no `paths` or whose `paths` match, in config order. With
  `components = true` it then runs, for each touched component by name,
  its `setup` once in its directory and its selected checks in their `cwd`.
  A check's `paths` only narrow it within the component. A change to
  `.atelier/config.toml` runs every check, and a change to a descriptor
  runs all of that component's. When nothing is selected, `merge` checks
  nothing out.
- Which descriptor decides a component's checks depends on what the branch
  did to it. Edited in place, keeping its name and directory, it runs the
  base tip's checks, so editing a descriptor cannot loosen them. Moved,
  keeping its name, it runs the branch's descriptor's checks from the new
  directory. Deleted or renamed, its old name's checks do not run, and
  `status`, `merge` and the merge commit say so by name. `atelier-w3cd`
  asks the human whether those last two cases should stay.
- Each check ends one of four ways, which `merge` prints and writes into
  the merge commit from one list: passed; skipped, since no file it
  watches changed; failed and passed by `ATELIER_SKIP`; or not run, since
  its component's `setup` failed. `status` on an approved item forecasts
  the same selection.
- A check's identity is a root check's `name`, else its `run`;
  `<component>:<name>`, else `<component>:<run>`; and `<component>:setup`
  for a failed setup. `ATELIER_SKIP` takes `<identity>: <why>`, as the
  hint prints it, and `failed: flaky; api:setup: registry down` names
  both. Two identities that read the same on one line are refused before
  any check runs.
- With `components = true`, the `atelier review` brief has a Component
  standards section before the diff. It lists each touched component's
  directory, lifecycle, guidance and a `git show <revision>:<path>` line
  for each of its documents. The section asks the reviewer to weigh them
  as it sizes the risk, toward more scrutiny or less, and adds no rule the
  verdict must pass. Standards follow the name, not the directory: where
  the base's tip has a component of that name, the base's copy holds
  wherever the branch keeps or moves it. A branch that edits
  `config.toml`, a descriptor or a document one names gets a line listing
  those edits.
- Where changes since an approval enter a component the approved change
  did not cover, `merge` and `show` name it and its documents. The notice
  never stops a merge.
- `atelier affected` prints one fact a line: `Changed paths:`,
  `Components:`, `Runs:` and `Skips:` by identity, `Not run:` for a
  removed component, and `Merge checks:` with counts. With no revision it
  forecasts this branch as `merge` would merge it now. `atelier affected
  <base> [<head>]` compares two revisions, for a CI job choosing its work.
- With `components = true`, `atelier show <item>` adds a `Components:`
  line after the blockers, and `atelier log --component <name>` keeps the
  actions of items whose change touched that component.
- Component checks, the brief's section, the post-approval notice, `show`'s
  line and `log --component` all need `components = true` at the base's
  tip. Root `name`, `cwd` and `paths`, and descriptor validation, do not.

### Known limits

- An item merged before merges carried the `Atelier-Merge:` trailer
  (2026-11-11) has no footprint. It gets no `Components:` line in `show`
  and is never listed by `log --component`.
- `log --component` reads history against today's components. A change to
  a directory before it joined the component counts, and a change to a
  component's old directory before a move does not.

### The skill

- `roles/implementer.md` says to add a file to a component's `watch` when
  a change makes that component's code or tests read it.
  `roles/planner.md` says that, where `components = true`, the item that
  creates a new part of the code also adds its descriptor. Both hold on a
  0.10.0 binary, and the skill names neither `affected` nor `log
  --component`. `roles/reviewer.md` is unchanged, since the brief carries
  the component guidance.

### Changed

- `docs/product.md` and `docs/design.md` have a Components section each,
  and `README.md` and `AGENTS.md` describe component checks.
- `atelier` carries descriptors for its six parts. They are validated and
  add no check until `atelier-oz72`.
  `crates/atelier-cli/tests/dogfood_components.rs` proves them in a
  scratch copy that opts in, against every case of
  `scripts/ci-jobs.test.sh`.
- A deterministic Agent Factory scenario, `component-standards`, reviews a
  change in a repository that sets `components = true`.

## [0.10.0] - 2026-12-04

A planner can merge a new mission after two independent first-round
verdicts and an answer to each first-round fix-now finding. The planner
decides when a revision needs another look. `atelier respond` records
answers for both plans and items. A lead can now land a backlog change
with one `atelier publish` command, even from the base checkout.

0.10.0 adds no record-schema break for 0.9.0 or 0.8.0 readers. Item
answers use the existing `### Responses` under `## Report`. Plan answers
have their own `## Plan responses` section in `mission.md`, which older
readers ignore. They can still tell whether the lead has written the
mission's `## Result`. Hosts can keep their records, configuration and hooks.
Repository CI pins, including astromech's `ATELIER_REV`, need no change
for this format. The 0.9.0 restriction on `verdict: conditional` still
applies to a repository with a 0.8.0 reader.

### Updating a host

1. If upgrading directly from 0.8.0, follow the reader-first rollout in
   the 0.9.0 entry below. Update every reader, including the Desk and CI
   pins, before a writer records its first conditional item verdict.
   `atelier-pv58` tracks astromech's pin. The 0.9.0 instructions for the
   live eval (`atelier-f2ii`) also apply to that upgrade.
2. Update the Desk and T3 Code extension from a clean 0.10.0 checkout
   for the new plan-review and answered-finding views. Run
   `desk/service/install.sh` for the Desk server and app together. In
   `t3-extension/`, run `pnpm install && pnpm build`, then
   `python3 install.py`. The new extension reads plan readiness from the
   updated Desk.
3. Pull the released `master` into the checkout that supplies this host's
   symlinked `skills/agent-factory/` and install the CLI at the same time
   with `cargo install --path crates/atelier-cli --locked`. Once
   `atelier --version` says 0.10.0, agents following the updated skill can
   run `respond`, `publish` and `prune`. Refresh any repository's own copy
   of the skill at this step.

### For agents using `atelier`

- Round 1 stays open until two distinct threads other than the planner
  each give a blind verdict on the original snapshot. Both `approve` and
  `changes` count. Once the planner has answered every round-1 fix-now
  finding, the proposal can merge even after plan edits or split verdicts.
  Plan staleness and the `two-split-rounds` stop rule are gone. From round
  2 on, `atelier submit` requests an advisory review of the diff and the
  earlier answers. A later verdict can neither replace a first-round
  review nor reopen the merge decision.
- Amending an agreed plan in `mission.md` or `design.md` needs one
  independent verdict on the amendment and answers to its fix-now
  findings. A backlog branch changing several plans meets each plan's
  requirements separately. Deleting an agreed `mission.md` is refused
  even with `ATELIER_SKIP`.
- On an item's branch, `atelier respond <finding> --fixed` records the
  current `HEAD` in the Report. Give a commit after `--fixed` if the fix
  landed earlier. The commit must be on the branch and, for a conditional
  fix, after the verdict. Use `--rebutted '<fact>'` to dispute a finding
  or `--not-built '<reason>'` to take it to the lead. On a mission or
  backlog branch, answer a plan finding with `--fixed [<commit>]` or
  `--declined '<reason>'`. The command writes the answer and prints how
  to commit it. Repeating the same answer leaves the record alone.
- `status` names the plan findings that need answers and shows plan edits
  since review. The merge output and commit record the required verdicts,
  the number fixed and the reasons for declines. `show` closes answered
  findings, and `list --disputed` includes declined findings.
- Atelier trims trailing spaces, tabs and final blank lines when it
  writes Markdown records. `submit` and `publish` also trim records
  changed on the branch. `verdict` trims only what it writes. Untouched
  legacy records keep their bytes, and trimming approved requirements
  costs no new review.
- An item branch can reuse a passing ancestor CI run when every path
  changed since that run is under `.atelier/items/` or
  `.atelier/missions/`. Editing `.atelier/config.toml` or code needs
  fresh CI. Mission and backlog merges skip polling the CI workflow.
  They still run `atelier check` on the merged tree, and exit 3 if
  branch protection holds the pull request.
- From any checkout, `atelier publish` takes `lead`, `set`, `drop` or
  `close <item> '<result>'` with their usual arguments. It commits the
  change in a private backlog worktree and lands it through `merge`.
  For a batch, a hand-written `new`, `new --from` or a mission's Result,
  author the records on a backlog branch and run bare `atelier publish`.
  If landing pauses, the printed `atelier publish --resume <branch>`
  continues with the existing branch and pull request.
- After landing, Atelier removes its own clean, landed private publish
  worktrees and unused local Atelier branches with evidence they landed.
  `atelier prune` previews eligible worktrees and branches and explains
  what it keeps. `atelier prune --apply` can also remove clean checkouts
  of landed work and clean detached checkouts whose commits reached the
  base. T3 and cache worktrees, active backlog claims and checkouts with
  local files such as an ignored `.env` are protected. The pile-up count
  in `status` uses the same eligibility rules.

### The skill

- Agent Factory's planner keeps round 1 blind, answers with `respond` and
  requests a later review when the revision warrants one. Implementers use
  `respond` for item findings. The lead and backlog guidance uses
  `publish` for record changes. The garden procedure inspects landed work
  with `prune`.

### The Desk

- Proposed and the mission page show whether each plan change can merge,
  how many independent verdicts it still needs and which findings need an
  answer. Each amendment appears on the branch that changes the plan,
  including a backlog branch. Changing only the lead is a record change.
- An answered finding shows as closed, with its fix commit or the
  planner's reason for declining. Disputed includes declines from
  unmerged amendments alongside rebuttals and split rounds. The T3 Code
  extension shows each plan change's readiness in This thread and on the
  mission page.

### Changed

- The product and design docs, Agent Factory constitution and CLI help
  describe the new review and publish rules. After a mission record
  edit the CLI points to `atelier status` for the next step. After a
  backlog edit it points to `atelier publish`.
- Two deterministic Agent Factory scenarios cover the new workflows.
  `advisory-plan` checks that the original findings need answers even
  after a dissenting second round. `publish-prune` lands a priority
  change, publishes a hand-written item and checks that cleanup keeps a
  local draft and a newly claimed backlog branch. Existing item scenarios
  exercise fixed, rebutted and not-built answers through `respond`.

## [0.9.0] - 2026-12-03

An item reviewer can now approve on conditions. `atelier verdict
conditional` approves an item whose remaining fix-now findings each have a
fix the reviewer would accept without reading it, and the implementer makes
those fixes and merges with no second round. An item's approval no longer
goes stale when its code changes. A base merge, a formatting or CI fix, or a
conditional fix merges once CI passes on the branch's head. Only an edit to
the item's Goal, Done when or Scope, or an unticked Done when box, sends it
back to review. `merge` and `show` list what changed after the approval, and
`atelier log --summary` gives a window's lifecycle numbers.

0.9.0 reads a 0.8.0 repository's records, configuration and hooks as they
are. No migration and no new `atelier setup` are needed. It writes one
spelling that no older reader accepts: `verdict: conditional` in an item's
review file. One such file, open or merged, makes a 0.8.0 binary's
`status`, `list` and `show` exit 2 for the whole repository, and its `check`
fails. A 0.8.0 `atelier-desk` reads records through the same code and
fails the same way. A merged review stays on the base, so an older reader
cannot read that repository again until it is updated.

### Updating a host
Update the readers first, and install the binary that writes `verdict:
conditional` last. In order:

1. Update every reader on every host and in every repository that runs
   Atelier:
   - The Desk: run `desk/service/install.sh` from a clean checkout at or
     after `c27adac5f`, the merge of `atelier-nct8`. It builds
     `atelier-desk` and the app together.
   - The T3 Code extension: install a `t3-extension-v*` release newer than
     `t3-extension-v0.3.0`, or install from a checkout at or after
     `c27adac5f` (`pnpm install && pnpm build`, then `python3 install.py`).
     No such release exists yet. `t3-extension-v0.3.0` does not break on a
     conditional review, but it shows the review as having no verdict and
     calls an item with open conditions "merging".
   - CI that pins `ATELIER_REV`: move the pin to the `v0.9.0` commit. Any
     commit before `2e556157f`, the merge of `atelier-8y7q`, fails `atelier
     check` on the first conditional review. astromech's pin is tracked in
     `atelier-pv58` and waits on the human.
2. Settle `atelier-f2ii`, the paid live eval of when reviewers choose
   `conditional` over `changes`. It runs before a host installs the binary
   whose item review brief offers `conditional`. A host installs that binary
   before the eval only when the human says so explicitly.
3. Install the tracker: `cargo install --path crates/atelier-cli --locked`
   from this tree, or the release's archive. `atelier --version` then says
   0.9.0. A binary built from `master` at or after `2e556157f` and before
   this release also writes `conditional` but still says 0.8.0, so judge an
   installed binary by the commit it was built from.
- A host whose Agent Factory skill is a symlink into a checkout of this
  repository, such as `~/.claude/skills/agent-factory` pointing at
  `<checkout>/skills/agent-factory`, takes the new skill as soon as that
  checkout pulls `master`, whatever binary is installed. From `a65d20186`,
  the merge of `atelier-7mw8`, the skill tells implementers and leads how
  to finish a conditional approval, which a 0.8.0 binary cannot record.
  Pull it with step 3, or expect the skill to name a verdict the installed
  binary refuses until then.
- A repository that keeps its own copy of the skill, such as under
  `.agents/skills/agent-factory`, refreshes it from this tree's
  `skills/agent-factory` at step 3.

### For agents using `atelier`
- `atelier verdict conditional` approves an item on conditions and moves it
  from `in_review` to `approved`. The item review brief lists `changes`,
  `conditional` and `approve`, with the test for `conditional`: every open
  fix-now finding has one specified outcome the reviewer would accept
  without reading it, shown by the diff alone or by a check `merge` runs
  that the finding names. A `Critical:` finding, or one whose fix edits the
  Goal, Done when or Scope, takes `changes`. The verdict needs at least one
  open fix-now finding in the review file, and is refused when an earlier
  open finding is not carried. A plan review refuses it, and `check`
  reports a plan review file that holds it.
- The fix-now findings open in the review file when the conditional
  verdict is first committed become the conditions. Later edits to that
  file add or remove none. The implementer commits each fix, answers
  `<finding>: fixed in <commit>` with the fix commit's hash, and runs
  `atelier merge`, not `submit`. `merge` holds until each answer names
  exactly one commit by hex hash, in the branch's history and strictly after
  the verdict commit. Citing the verdict commit, a ref such as `HEAD`, or a
  commit off the branch holds it, and so do two different answers to one
  finding. A condition answered `rebutted:` sends the holder to `atelier
  submit` for a fresh reviewer, and one answered `not built:` waits on the
  lead as before.
- `status` and `show` say `approved, N fixes to make` while conditions are
  open, and `N conditions wait on the lead` for one answered `not built`,
  in every view: the holder's, the lead's mission lines and items held by
  others. `log` prints `<review> conditional`, and commit subjects say
  "conditionally approved". The lead's review pace line counts the items
  that merged on a conditional approval with no further round. Once the
  item is done, `show` prints a discharged condition as `fix now, fixed in
  <commit>, not re-reviewed`, and a fix a later round confirmed as `fix now,
  fixed, confirmed in round N`.
- An item's approval no longer goes stale when the branch's code or files
  change. A merge of the base, a formatting or CI fix, or a conditional fix
  needs no new round, and `merge` still requires CI to pass on the branch's
  latest head. `merge` holds, and `status` sends the holder to `atelier
  submit`, when the Goal, Done when or Scope differ from the approving
  round's commit, or when a Done when box is unticked at the head. An
  `ATELIER_SKIP` that let `submit` pass unticked boxes no longer carries to
  `merge`; give it at `merge`, whose commit records it. Plan reviews still
  go stale as before.
- `merge` and `show <item>` list the paths whose committed content changed
  since the approving review, and hold nothing up. The comparison merges
  the base the branch took in into the review's commit, so a clean base
  merge lists nothing, even one that touched another hunk of a file the
  item changed. A conflicted comparison names its paths, and missing history
  is reported as the reason no list could be made.
- A mission's lead may run `atelier merge` on an approved item of its
  mission without holding it and without `ATELIER_SKIP`, and the lead's
  `status` offers that merge.
- A mission's `architecture.md` and `decisions.md` join `notes.md` as
  living documents. A backlog branch may change them with no plan review.
  `mission.md` and `design.md` still need one.
- `atelier log --summary` summarizes the items merged in a window: median
  and worst time in each status, rounds, take-overs, skips by rule and
  disputes by outcome. It also gives the current open, blocked and
  unsettled deferred counts, and up to 6 threads worth reading.
  `atelier log <mission> --summary` scopes it to a mission. `--summary`
  cannot be combined with `--all`.
- `atelier log --until <TIME>` bounds the window from above, like
  `--since`, on plain, `--all` and `--summary` output. `--since` later than
  `--until` is refused.

### The skill
- `roles/implementer.md` has a Conditional Approval section: commit each
  fix after the verdict, answer `fixed in <commit>`, and run `atelier merge`.
  Rebut a wrong condition and run `atelier submit`, or answer `not built`
  for the lead. An implementer also asks the lead to shrink or rewrite a
  Done when line that turns out much bigger than the Goal justifies, and to
  split a non-trivial blocking bug in shared fixtures, harnesses or platform
  code into its own `enabler` item, or files a large tangential one as a new
  item and moves on. A fix in round 2 or later fixes the underlying
  invariant and checks sibling code paths, not only the cited case.
- `SKILL.md` is shorter (521 to 403 words): the rules for working with the
  human moved to `roles/planner.md` and `procedures/garden.md`, and
  Independent Review keeps its core rule plus one sentence on conditional
  approval.
- `roles/reviewer.md` no longer asks for every finding whatever the
  verdict, which fought its Severity rule against nits, and says `Shrink:`
  also applies to a Done when line that asks for more than the Outcome
  needs. The test for `conditional` lives in the review brief, not here.
- `roles/lead.md` sets new rules for running a mission:
  - Start each mission with a fresh lead thread.
  - Before Item 1, check that the base's CI and core test suite pass, and
    land a small `enabler` fix first when they do not.
  - Split a blocking bug in shared fixtures, harnesses or platform code
    into an `enabler` item and merge it first.
  - Run items in parallel only on disjoint modules, and only when the build
    work clearly outweighs merge and CI catch-up. Keep one at a time across
    shared hotspot files, migrations or build locks.
  - When the same ambiguity or finding bounces twice, write the missing
    contract or decision once in `architecture.md` or `decisions.md` before
    the next attempt, and keep both files current on backlog branches.
  - When a reviewer hits a quota, a 402 or a provider outage, start a fresh
    reviewer on another lab or model at once.
  - Roughly every 8 to 10 merged items, or when the pace line shows rising
    rounds or stalled items, pause new starts and run the new
    `procedures/checkpoint.md`: a mid-run checkpoint, read-only by a fresh
    thread or as a handoff to a fresh lead, ending in at most three next
    moves.
  - Before `atelier close`, verify each Success criteria line and the items'
    integration on the base, and record the evidence in `## Result`. Once
    the core Outcome is delivered and only `needs-human` or externally
    blocked items remain, move those out of the mission and close it.
  - A lead merges a conditionally approved item only once its conditions
    are fixed.
- `roles/planner.md` sizes a mission to the uncertainty the human will
  delegate, plans in Explore, Decide and Check (DACI) steps, and splits a
  larger mission into up to four files: `mission.md` and `design.md`, which
  are frozen, and `decisions.md` and `architecture.md`, which stay current.
  In Explore, cross-lab contributors add options and risks to
  `decisions.md`. The human decides product direction, UX and one-way
  doors, and the planner decides reversible engineering forks. A plan
  orders its items as enablers, a walking skeleton first, then delivery.
  Each Success criteria line names its check and what will still not be
  proven at close, Authority names the human-only limits and forbidden
  shortcuts, and an unverified fact is written as `Assumption: ...
  verified by: ...`. A plan reviewer removes its detached worktree once its
  verdict is pushed.
- `procedures/garden.md` and `procedures/readiness.md` no longer name this
  repository's items and scripts. The garden procedure reads its numbers
  and its threads to read from `atelier log --summary` instead of `awk` and
  `grep` over `log` and `list`, and carries a repository's own Scorecard
  measures without running its scripts.
- The Agent Factory constitution is back, outside the skill, as
  `docs/product/agent-factory.md`.

### The Desk
- A conditional review shows its verdict, never "no verdict yet". An
  approved item with open conditions says how many fixes remain or wait on
  the lead, in items, the inbox, the mission page and loose items
  (`approval_note`).
- Once an item is done, a discharged condition shows the commit that fixed
  it (`findings[].discharged_in`, with `open: false`), and a fix a later
  round confirmed shows that round.
- The approving item review's `changed_since` lists the paths changed after
  approval, from the same comparison as `show`, with
  `comparison_conflicts` or `comparison_error` when the comparison cannot
  be made cleanly.
- The mission summary counts items with open conditions apart from those
  merging, and its timeline shows the conditional approval span.
- The T3 Code extension does not call an item with open conditions
  "merging", shows the conditions on loose started items on the project
  home, and places a conditional verdict in a mission's history.

### Changed
- The Agent Factory evals grade `conditional` verdicts and add five
  deterministic scenarios: `conditional-mechanical`, `conditional-logic`
  (two cells replaying the first submissions of `atelier-prx5` and
  `atelier-8e8e`), `conditional-loop`, `conditional-rebut` and
  `conditional-lead`. The paid live run is `atelier-f2ii`.
- This repository's merge checks and CI no longer run `git diff --check`.
  CI's `evals` job runs only when `evals/`, `.github/workflows/ci.yml` or
  `scripts/ci-jobs.sh` change.

## [0.8.0] - 2026-11-27

An item now needs no go-ahead: it is open from the moment it is filed, and
`atelier start` takes it once its blockers are done. `status` puts what
waits on the reader first and gives a lead a line of review pace, `log`
prints the 30 newest actions, and a failed merge check is passed only by a
reason that names it. An implementer can answer a finding `not built`,
which goes to the mission's lead, and can file an item on the branch it
works on.

0.8.0 reads a 0.7.0 repository's records, configuration and hooks as they
are. No record changes form: `draft` and `ready` read as `open`, and no
migration and no new `atelier setup` are needed. It does write two
spellings a 0.7.0 binary refuses: `status: open` on a new or changed item,
and the Response `<finding>: not built: <reason>`.

### Updating a host
- Install the tracker as before: `cargo install --path crates/atelier-cli
  --locked` from this tree, or the release's archive. `atelier --version`
  then says 0.8.0.
- Update every reader of a repository before any repository holds an open
  item: this host's `atelier`, the Desk (`desk/service/install.sh`) and the
  T3 Code extension (`t3-extension-v0.3.0` or later), and any CI that pins
  `ATELIER_REV` to v0.7.0. A 0.7.0 binary exits 2 from `status` and `list`
  for the whole repository, and its `check` fails, on one open item.
- A script that reads plain `atelier log` must pass `--all`. Plain `log`
  now prints the 30 newest actions, newest first, cuts a line at 300
  characters and ends with how many older actions it left out. `--all`
  prints exactly what 0.7.0's `log` printed. This tree's garden procedure,
  freeze script and scorecard already pass `--all`.
- A repository that keeps its own copy of the Agent Factory skill, such as
  under `.agents/skills/agent-factory`, refreshes it from this tree's
  `skills/agent-factory` when it installs the binary. An old copy's garden
  procedure counts merges from plain `log` and would see only the 30
  newest actions.
- A lead who passed a failed merge check with any `ATELIER_SKIP` reason
  must now name the check: `ATELIER_SKIP="<check>: <why it may fail>"
  atelier merge`, with the check's command as `config.toml` gives it. The
  refusal prints that line ready to copy.

### For agents using `atelier`
- Items need no go-ahead. `new` writes `status: open`, `start` takes any
  open item on the base whose blockers are done, and `atelier ready` is
  refused with "Items need no go-ahead". `list --startable` replaces `list
  --ready`.
- `status` puts what waits on the reader first, one line per item. A lead
  sees, in order, what it holds, what waits on its ruling, each mission it
  leads with a review pace line and its items, and then the backlog. The
  pace line gives rounds per item, the reviewer's time a round, the time
  from one verdict to the next, and the new findings after round 1. With
  nothing held, `status` lists the 10 most urgent items that can start and
  how many more `list --startable` shows. In the base's checkout it ends
  with the `cd` or `git worktree add` that reaches the held branch.
- `log`, `log <item>` and `log <mission>` print the 30 newest actions,
  newest first; `--all` prints every one, oldest first, each line whole.
  `log` also prints `plan` when a mission's plan is written and
  `plan-merge` when it merges, where a plan merged past a rule printed
  `merge`.
- A failed merge check stops `merge` unless the `ATELIER_SKIP` reason
  names it. In 0.7.0 a reason given for another rule carried the merge
  past it, and the merge commit listed the check as passed. A merge that
  goes past one now ends with a line saying so, and its commit lists the
  check under the checks that failed.
- An implementer may answer a finding `<finding>: not built: <reason>`.
  `submit` counts it as the answer, the lead's `status`, `show <mission>`
  and `list --disputed` list it, the next round's reviewer is told not to
  judge it again, and `merge` refuses until the lead passes it with
  `ATELIER_SKIP="<ruling>" atelier merge`.
- `new` files an item on any started item's branch, as implementer or
  reviewer, and the new record makes no approval stale. `merge` refuses
  while a filed item is uncommitted, and `drop` names what the dropped
  branch filed.
- `merge` deletes the branch it merged, on the remote and locally, and
  leaves the checkout detached at the merged commit. `drop` on a
  `backlog/*` branch ends a started item. `status` counts merged branches
  and detached worktrees when they pile up. Planning commands refuse a
  detached HEAD.
- Review rounds end in a ruling. A later plan round gets the diff of the
  plan since the last round. Two split plan rounds stop `submit`, which
  sends the plan to the human. From round 3 of a code review, changes
  requested go to the mission's lead. A later code round reviews the
  commits since the last round, not the whole change again. An item's
  brief prints its mission's Outcome and asks for a `Shrink:` finding
  against a Done when line that asks for more than it needs.
- A commit that passes a rule records who passed it, as `Atelier-Skip-By:
  <thread>`. `log` shows that thread, and `show <mission>` lists every
  rule the mission's commits passed, with its reason and thread.
- The handoffs name a step that works: `submit` tells the reviewer `In
  <path>, run atelier review <id>`, the pre-push hook prints the one
  `atelier start --new` line that moves refused commits to a branch, and a
  Response that does not read is refused with the three forms quoted.

### The skill
- The lead is in charge of its mission: the process is its default, and
  any departure is made with its reason. It settles a dispute either way,
  and may split, shrink or rewrite an item's Done when within the Outcome.
- A plan is written as outcomes, and a plan reviewer defers findings about
  how an item is built.
- The reviewer's role holds the severity scale for findings.
- An approved garden run merges at once; its proposals and bugs follow on
  `backlog/garden-proposals`. A lead or gardener files what it finds on
  the branch it holds.

### The Desk
- No page shows `draft` or `ready`. Loose open items are one list, most
  urgent first, and each unstarted item says whether it can start or what
  it waits on.
- `GET /api/repos/{repo}/missions/{id}/history` serves a mission's
  timeline: its plan, its plan's merge and its items' actions.
- The item page shows a `not built` Response. `/api/thread` carries how
  many requests, such as an approval, wait on a thread, so the extension's
  mission page lists that thread under Needs you.

### Changed
- The T3 Code extension is released on its own `t3-extension-v*` tags and
  updates itself from them (`t3-custom update`); see
  `t3-extension/README.md`. It draws the panel, the mission page and the
  project home natively in T3 Code.
- `pi-extension/` is an experiment: it runs a Pi thread with Atelier's
  role, guard and Done when reminders, for comparison with Codex. No CI
  job runs it.
- A release build of `atelier` prints no warning.

## [0.7.0] - 2026-11-16

The Desk can now be shown inside T3 Code: in its panel beside a thread, and
over its main area as mission control and a project home. For agents,
`atelier` changes little: a catch-up merge from the base no longer trips
the pre-commit hook, and the tool says "action" where it said "act".

0.7.0 reads a 0.6 repository's records, configuration and hooks as they
are. No migration and no new `atelier setup` are needed.

### Updating a host
- Install the tracker as before: `cargo install --path crates/atelier-cli
  --locked` from this tree, or the release's archive.
- The Desk is updated by `desk/service/install.sh`, which keeps the existing
  configuration. To let T3 Code frame the Desk, add `embed_origins =
  ["t3code://app"]` to `~/.config/atelier-desk/config.toml` after the new
  Desk is installed, then restart the service. Add it only after: an older
  Desk refuses the key and will not start. A new configuration written by
  `install.sh` already has the line.
- Reload any open Desk tab once the new Desk is running. The route the app
  posts actions to moved from `POST /api/act` to `POST /api/action`, so an
  app loaded before the update cannot stop a proposed plan until it reloads.

### For agents using `atelier`
- The pre-commit hook accepts a catch-up merge from the base that imports a
  lifecycle record the base already changed, such as another item's
  `ready -> approved`. In 0.6.0 it refused that record as a status change
  the commit made itself, so the merge could not be committed without
  `ATELIER_SKIP`. The record must be byte-for-byte the base's copy, and the
  merge's one incoming parent must be the base's tip, locally or on the
  forge's remote, and `config.toml` must be unchanged. An edited import,
  an older base tip or another parent is still refused. `docs/design.md`
  gives the route: merge the base, keep its lifecycle records as it
  committed them, commit, and make any edits to them afterwards.
- The noun "act" is "action" in `atelier --help`, `atelier log --help`, and
  the refusal `check` and the pre-commit hook print for a status change.
  Nothing else a command prints changed.
- The planner's role in the Agent Factory skill says when to build a rough
  spike with the human before planning (when nobody can say what is wanted
  until it is seen), on a `spike/<slug>` branch that never merges, and what
  the plan records of it.

### The Desk
- An embedded mode for a panel: a path under `/embed` draws the page with
  its breadcrumb and an inbox link, and no sidebar, theme toggle or footer.
  Pages fit a panel 420 to 720 pixels wide.
- A host whose origin `embed_origins` lists can talk to the Desk over
  `postMessage`: it can send its colours and font (`host:theme`) and the
  thread it is showing (`host:thread`), and the Desk tells it when it is
  ready, where it navigated, when the human opens a thread link, its height
  on mission control, and an unhandled Escape. With the list empty, the
  default, the Desk sends and reads nothing. `docs/architecture/desk.md`,
  "The host contract", defines each message.
- New views for a host: "This thread" (`/embed/t`), which shows what the
  host's thread holds, the threads it started and the records it names;
  mission control (`/embed/mission/<repo>/<id>`); the project home
  (`/embed/home/<repo>`); and the inbox laid out for a wide frame.
- New reads for a host: `/api/repos` gives each repository's `identity`
  (its `origin` as `host/path`, as T3 Code names a project) and the
  configured `caller`; `/api/records/{id}` says what an ID names;
  `/api/ties?thread=` says what a thread holds and which ties are current;
  `/api/thread`, `/api/sidebar`, `/api/launch`, `/api/history`,
  `/api/roadmap`, `/api/checks` and `/api/embed` serve the views and T3
  Code's sidebar and project strip. Each read that runs `git`, `gh` or T3
  Code has a deadline and a cache, and draws what it could read when one
  fails.
- The disputed page reads again: its rows had squeezed their text into a
  column two characters wide at every width.

### Changed
- The library crates `atelier-records` and `atelier-app` are merged into
  `atelier-core`, and every `git` and `gh` call the tools make goes through
  its `git` and `forge` modules. Behaviour is unchanged; this matters only
  to code built against the crates.

## [0.6.0] - 2026-11-14

Every change now reaches the base through a branch and a merge, so Atelier
works where the base is protected, and work in motion shows from any clone.
0.6.0 reads a 0.5 repository's records as they are: no migration, and the
hooks `atelier setup` installed keep working, since they call the binary.

### Upgrading from 0.5
- A mission that was `ready` or `open` on the base is agreed and carries on
  as before.
- A mission still `draft` on the base is proposed, and `ready` no longer
  takes a mission. To carry its plan on, make a branch named for its ID from
  the base (`git worktree add -b <mission-id> <path> <base>`), run `atelier
  submit` there, and merge once two plan reviews approve it. `start
  --mission` makes a new mission instead.
- `ready` now marks items only.

### Added
- The branch model. Every change lives on a branch that `atelier start`
  makes: `<item-id>` for an item, `<mission-id>` for a new mission's plan
  (`start --mission "<title>"`), and `backlog/<slug>` for record changes tied
  to neither (`start --backlog <slug>`). `start --new "<title>"` creates an
  item already started, for work asked for directly. An optional
  `branch_prefix` in `config.toml` prefixes every branch name.
- A mission's plan is written on its branch and merges once two plan reviews
  approve it. There is no go-ahead step after.
- `merge` finishes through the forge's merge of the pull request where a
  forge is configured, so it works on a protected base. A backlog branch,
  which changes only records, merges once `check` passes on the merged tree,
  with no review.
- `list` and `show` read missions and items from every named branch the clone
  has, local and fetched, and say where each was read from, so a plan on a
  branch or an item started on another host appears.
- `atelier log`: the history of acts, read from Git, one line each, of
  everything, of one item, or of one mission with its plan reviews and items.
- `list --disputed` lists each finding an implementer has rebutted.

### Changed
- Only `start`, `submit` and `merge` act on Git. `new`, `set`, `ready`,
  `drop`, `close`, `lead`, `review` and `verdict` write files and commit
  nothing; commit and push their changes with Git.
- With a forge configured, the pre-push hook refuses every push that moves
  the base, since the forge makes its merges. Without one, it accepts only
  Atelier's merge commits on the base.
- `status` tells a thread more of what it holds and what to run next, in six
  places first use showed it fell short.

### Removed
- `escalate` and `decide`. A question goes to the thread that started the
  work, as advice; a disputed finding is rebutted in the Report's Responses
  and a fresh reviewer keeps or withdraws it.
- `new --mission`; use `start --mission`.

## [0.5.0] - 2026-11-11

The tracker is rewritten from scratch around one loop: start, submit,
review, verdict, merge. `atelier status` tells each agent thread what it
holds and the next command. Missions and items are directories under
`.atelier/missions/` and `.atelier/items/`, each review is one file beside
its item, and `.atelier/config.toml` replaces the workflow file. Git hooks
installed by `atelier setup` guard the base, and `ATELIER_SKIP="<reason>"`
passes any rule on purpose. `atelier serve`, evidence, parents, `land` and
the `work` views and the `review` subcommands are gone; the
[design record](docs/design.md) lists what was removed and why.

0.5.0 cannot read a 0.4 repository's records. Every repository on a host
moves at once, with one cutover per host: a 0.4 repository goes across by
[`scripts/cutover/README.md`](scripts/cutover/README.md).

## [0.4.0] - 2026-11-09

Reviewed work now reaches a published base in one command, a site shows each
mission's brief and debrief, and the work lifecycle has fewer records and
steps. Repositories written by 0.3.x keep working unmigrated, with one
exception: `[decision one-way]` notes must be rewritten (see Removed). The
`migrate` commands below are optional cleanup.

### Added
- `atelier serve`: a read-only site with every mission's brief, debrief and
  strategy as pages and JSON, for every Atelier repository under the given
  roots, read from each one's base branch. The release binary embeds the web
  app.
- The site also shows a board for each repository (in-progress work with its
  review state, ready work, what needs a human, and work done in the last 14
  days) and a page for each item.
- `merge --push --wait`: with a `forge` block in the workflow policy, one
  command pushes the work branch, reuses or opens its pull request, waits for
  CI, merges, pushes the base and confirms the pull request merged. A new
  `ci.passed` merge check, using `gh`, refuses a branch until CI has passed
  on its latest code; record-only commits after that run, and branches that
  change only tracker records, need no new run (ADR 0031).
- A change with no issue can be reviewed and merged: `review request` and
  `merge` with no ID, and `review approve --branch`.
- Loose ends (`--issue-type loose_end`) track work that can only happen after
  a merge or release, outside any mission. Once the workflow policy declares
  `loose_end`, `atelier migrate after-merge --apply` turns open After merge
  lines into loose ends; without `--apply` it only reports them.
- Review can say no: a won't-fix decision, a `declined` status, and deferring
  an item's findings in one command.
- `setup --link` links the Agent Factory skill to a checkout of this
  repository, which now holds the skill and its evals.
- `doctor` and `status` warn when the installed binary or skill is out of
  date, without blocking.
- `check` catches plan records with no Done when lines and broken links.
- `merge --check` and the review brief show a Done when line edited after the
  item started.
- Commands that take a commit accept a unique short ID.

### Changed
- Work has one order and no close step: start, implement, tick every Done
  when line and write the `## Report`, `review request` (which refuses until
  both hold), approve, then `merge`, whose merge commit marks the work done.
  `## Close Reason` is read as `## Report`.
- `start` on the base creates a branch named with the bare issue ID (no type
  prefix such as `task/`), and on any other unowned branch it takes that
  branch. `merge` targets the policy's `base_branch`; the recorded
  `branch_base` is still written but no longer read.
- A record write that `atelier check` would refuse is refused before any
  file changes (`record_invalid`). Review records can be corrected until they
  reach the base.
- A review finding carries its disposition as a field. Separate disposition
  events still read correctly; `atelier migrate dispositions --apply` folds
  them in.
- An approval of a later commit resolves a `fix_now` finding with no
  disposition, and an approval is judged by the code it saw, not by record
  commits around it.
- Evidence receipts record only what nothing else records, and no gate reads
  them. A pass after a failure clears it. `merge --sync` no longer reruns or
  commits receipts.
- `land` on a work branch reports what is open and exits successfully; on
  the base a refusal still stands.
- `init` refuses outside Git, picks the base branch (origin's HEAD, else
  `main` or `master`) instead of always writing `main`, and prints the commit
  that installs Atelier.
- The starter policy drops the unused `blocked` and `review` statuses.
  Policies written from the earlier starter run unchanged.
- Untracked files no longer hold up `merge` or `land`, unless merging would
  overwrite one.
- `debrief` walks history once: 7.4 s to under 1.5 s on a 45-item mission.
  Briefs show a mission's sizing and derisking first, and debriefs show each
  done child's report.
- Mission success criteria are optional.
- macOS is no longer supported. CI tests only on Linux, and releases include
  Linux binaries only (x86_64 and aarch64, glibc and musl).

### Removed
- `brief --html` and `debrief --html`. Use `atelier serve`; when
  `~/.config/atelier/site-url` names the site, brief and debrief footers link
  to the mission's page.
- `issue note --one-way` and the `[decision one-way]` note tag. Existing
  `[decision one-way]` notes now fail `atelier check`; rewrite each as a plain
  `[decision]` note, and record a costly choice as a decision record instead.
- `start --base` no longer chooses where the branch is created from. It is
  still accepted, prints a deprecation note and is ignored, so starting from
  a detached HEAD with `--base` now refuses when it would need to create a
  new branch.
- `land`'s warning about unpushed base commits.

### Fixed
- `doctor` no longer fails on review records left in the pre-Markdown YAML
  format by an earlier migration.
- Ticking an after-merge check on the base no longer makes `land` refuse
  reviewed items.
- `land` no longer refuses a done validation item whose planning approval
  predates unrelated code.

## [0.3.1] - 2026-11-04

### Fixed
- The shell installer works on Linux hosts with glibc older than 2.35 (such
  as RHEL 9). Releases now include static musl archives for x86_64 and
  aarch64 Linux, which the installer picks when the system glibc is too old
  for the glibc builds.

## [0.3.0] - 2026-10-28

The first published release. Atelier is a verified, repo-native work tracker:
missions, issues, evidence and reviews are Markdown records under `.atelier/`,
committed with the code they describe, and checked at the point of action
(ADR 0019, since replaced by the design record). It replaces the
earlier SQLite-backed tracker; there is no database or cache.

### Added
- Records: `init`, `issue` (create, show, update, transition, note, link),
  `bundle` for multi-record graphs, and `check` to validate records and the
  repository's workflow policy (`.atelier/workflow.yaml`).
- Orientation: `status` and the `work` views (ready, human, blocked, active,
  missions, mission, parent, decisions).
- Proof and review: commit-pinned `evidence` receipts, and `review`
  approvals, findings, dispositions and trivial exemptions.
- Integration: `start` prepares a work branch; `merge` integrates reviewed
  work only after the base branch's policy gates pass; `land` checks the
  handoff; `doctor` rechecks every done claim.
- Mission reviews: `brief` and `debrief`, as Markdown or a static HTML page.
- Claude Code hooks via `setup claude`, running `status` at session start and
  `land` at stop.
- Prebuilt Linux (x86_64, aarch64) and macOS (arm64, x86_64) binaries with a
  shell installer, published as GitHub Releases.
