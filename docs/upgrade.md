# Moving a host to the Bun build, and back

Atelier 0.13.0 is the Bun build in `ts/`: two executables, `atelier` and
`atelier-server` (`atelier-desk` before 0.13.0), compiled with `bun build
--compile`. There is no web app: the Atelier frontend in the T3 Code fork
shows what the server reads. Both executables read the same records in Git as the Rust 0.10.0 and 0.12.0 releases, and the hooks and
session hooks call them by the same names. This page is for whoever installs
it on a host. No tag `v0.13.0` exists yet, so there is no release archive to
download: install from a checkout.

What changes for a user is in [Differences from the Rust tool](rust-differences.md).
What was rehearsed, and what was not, is at the end of this page.

## Before you start

- The Rust source is gone from `master` (atelier-zsqd). Its last commit is
  `694df136d`; any commit from there back to `3066eb0ba` builds Rust 0.12.0.
  The cutover kit in `scripts/cutover/` builds the Rust tool from the checkout
  it runs in, so run it from a checkout of `694df136d`, not `master`.
- Find what each repository's clones run today: `atelier --version`, and
  `command -v atelier`. A Rust install from source is usually
  `~/.cargo/bin/atelier`.
- Records written by the Bun tool name an item's checklist `## Ready for
  review`. Rust 0.10.0 and 0.11.0 cannot read that heading: their `check`,
  pre-commit hook and `merge` refuse such an item, and once one is on the
  base, every merge. The rollback target is therefore Rust 0.12.0, never
  0.10.0. A host on 0.10.0 should be able to install 0.12.0 from `694df136d`
  before it upgrades, so it has somewhere to go back to.

## Upgrade from Rust 0.10.0 or 0.12.0

1. Build and install from a clean checkout of `master` (Bun 1.4.5, as
   `ts/.bun-version` pins it):

   ```sh
   cd ts
   bun scripts/install.ts --prefix ~/.local   # installs ~/.local/bin/atelier and ~/.local/bin/atelier-server
   ```

   `--prefix` has no default. The script installs the locked dependencies,
   builds both executables and replaces each with one rename. It changes no
   PATH, service or other installation.

2. Put `<prefix>/bin` ahead of the Rust tool's directory on PATH, for login
   shells and for whatever starts agents (T3 Code, Claude Code, Codex, Pi).
   Check from a new shell: `command -v atelier` names the new file and
   `atelier --version` prints `atelier 0.13.0`. Leave the Rust binary where it
   is; it is the rollback.

3. In each clone, run `atelier trust`, once its repository has an
   [`atelier.ts`](#one-atelierts-in-place-of-the-toml-files). Nothing else in a
   clone needs changing:
   - The Git hooks `atelier setup` installed run `exec atelier check --hook
     <name>`, found on PATH. Both tools write them byte for byte the same,
     and each tool's `setup` recognises the other's. After step 2 they run
     the Bun tool.
   - The session hooks in `.claude/settings.json` and `.codex/hooks.json`
     run `atelier status` and `atelier check`, also found on PATH.
   - A hook that finds no `atelier` on PATH fails, and so does the Git
     command that ran it: `post-checkout` makes `git checkout` and `git
     worktree add` exit 1 with `exec: atelier: not found`. Keep one of the
     two tools on PATH at every moment.

4. The server: move it as [the next
   section](#from-atelier-desk-to-atelier-server) says. The Bun server reads
   the Rust server's configuration as that did, less what the next section
   deletes. It never touches the clones the Rust server keeps in
   `<state>/work/`. Delete them only after you are sure you will not go back.

5. The T3 Code fork reads `atelier-server`, and Pi's extension needs the Bun
   `atelier` for `status --json`. Update the server and the command before
   their clients.

6. A project's `atelier.ts`, and the `review`, `plan` and `validate` handlers
   it may have, run only in a clone where someone ran `atelier trust`.
   That is a per-clone opt-in, never committed, and every command that needs
   the project refuses without it. CI sets `ATELIER_TRUST_EXTENSIONS=1`.

## One atelier.ts in place of the TOML files

A repository's policy is the root [`atelier.ts`](product.md#configuration).
Builds before atelier-mob2 read `.atelier/config.toml`,
`.atelier/workflow.toml` and an `atelier-component.toml` for each component.
No build reads both forms, and `atelier --version` prints 0.13.0 for builds on
either side, so tell them apart by what they say: where the base has only the
TOML files, this build says it "has no atelier.ts", and where it has only
`atelier.ts`, an older one says it "has no .atelier/config.toml".

One installed `atelier` serves every repository on a host, so convert them all,
and install, in one sitting. Until then a repository left on the TOML files
cannot be used with this build: its commits and pushes are refused too,
wherever `atelier setup` ran.

### Prepare each repository

Do this with the older build still installed, on an item's branch, from an
atelier checkout of `master` with this build in `ts/dist/` (`bun run build` in
`ts/`):

```sh
bun <atelier>/scripts/cutover/convert_policy.ts .
git rm .atelier/config.toml          # and each atelier-component.toml it names
git add atelier.ts && git commit
ATELIER_TRUST_EXTENSIONS=1 <atelier>/ts/dist/atelier check --at HEAD
```

The converter prints the `git rm` to run, and the old files' lines with a `#`,
since it carries no comment over. It refuses what it cannot carry, and a base
or forge remote other than the one Git names. `check` needs `--at HEAD`, since
the base has no `atelier.ts` yet.

- **An `atelier.ts` that is there already**, for `atelier eval`, is refused.
  Write it by hand: keep its exports, and add
  `export default defineProject({ slug, base, workflows: { ... } })` with the
  kinds it exported as `workflows` ([an example](../ts/examples/program/atelier.ts)).
- **A repository whose own typecheck or formatter covers `.ts` files at its
  root** fails on the new file, with `Cannot find module 'atelier'` from the
  typecheck. Format the file with the repository's formatter, and exclude it in
  its `tsconfig.json`.
- **A CI job that installs a pinned `atelier`** must move its pin in the same
  change, to a build that reads `atelier.ts`, and set
  `ATELIER_TRUST_EXTENSIONS=1`.

### The sitting

[`scripts/cutover/policy_sitting.sh`](../scripts/cutover/policy_sitting.sh) is
the order: `ready`, `merge` once for each repository, `install`, `server`,
`push`, `check`, and `back` from any point. Its first lines say how to give it
the repositories. `ready` also looks for each approved change in the notes of
the mission that moved the first host; on another host, point `notes` in it at a
file with the same lines. What it does, and why:

- **It reads each new policy with the new build first,** made from the item's
  branch in the script's own directory and not installed, and stops if one does
  not load or names another base or forge remote than Git does. `atelier check
  --at` does not compare those, and `atelier trust` does not load the file.
  Before `install` replaces anything, it fetches and asks the same of every
  clone itself, since the build takes the remote's tip as the base where the
  local one lacks it. If a remote moved, `back <name>` undoes that repository
  alone, and `ready`, `merge` and `install` follow again. It asks once more after
  `atelier trust`, since a fetch may land in between, and puts the older
  executables back if a clone is refused. Nobody should push any of the bases
  during the sitting.
- **It takes each item over first.** Only an item's holder or its mission's lead
  may merge it, and `atelier start <id>` keeps the approval.
- **It merges with the older `atelier merge`,** which reads the policy from the
  base, so the old checks judge the change that removes them. That build then
  says "Could not finish the local cleanup", which is expected: it merged. From
  there until `atelier trust`, every command, every commit on the base and every
  push from that clone is refused. A branch without the change still commits.
- **A repository with no items,** which the script calls `vault`, has its change
  as one commit on a branch, and `merge` fast-forwards the base to it. If the
  base moves first, rebase that branch and run `ready` again.
- **It installs only when every base is converted,** because one left behind
  could not be used at all.
- **It pushes after the install,** since the older hook refuses every push of a
  converted base. The hook passes it only from the clone that merged.

Another clone of a repository needs `git fetch` and then `atelier trust`. All
the worktrees of a clone share that one trust, and the Git hooks `atelier setup`
installed need no change. A branch that forked before the conversion can be
committed to, reviewed and merged as it is. Merge the base into it before
`atelier check` passes in its checkout, or if it changed one of the deleted
files, since that is a conflict.

### Going back to the TOML files

**Before `push`, going back is one command and touches no remote,** except that a
repository merged by a forge has its conversion on the remote already. **After
`push`, it is commands that `back` prints,** for someone who can see what else is
on each base to run: a push may deploy a live site.

`policy_sitting.sh back` never commits and never pushes. It does three things:

- It puts the saved executables and server back, and restarts the server until
  the older build answers. First take a `[snapshots]` table out of the server's
  configuration, which an older server refuses; it stops if there is one.
- It drops a conversion that was never pushed, has nothing on top and sits on the
  remote's tip, and restores its item branch. That repository can go through
  another sitting unchanged. A conversion is whatever took `config.toml` off the
  base, so a half-made one is dropped too.
- For any other it changes nothing, lists what else is on the base, on its remote
  and staged, and prints the commands. They revert the conversion in a worktree of
  its own and push that commit alone. The delivery records stay, so the item stays
  done, and converting that repository again takes a new item.

It ends with the older `atelier check` in every repository, and fails naming each
one that is not undone. After running what it printed, run it again.

The revert is made by hand because neither build's `atelier merge` can land it:
the older one cannot read the base, and this one refuses a change that takes
`atelier.ts` away. The revert is merged into the local base before the push,
since the older push hook cannot read a converted base, `ATELIER_SKIP` or not.

**Known limit:** if the local base and the remote each took the TOML files away in a
commit of their own, the printed merge keeps the local deletion and the older push
hook then refuses the push. Reset the local base to the remote's tip first (`git
reset --keep origin/<base>`, noting the commit it leaves), then run `back <name>`
again and what it prints.

Another clone that had already advanced to a conversion must fetch and advance
its base again after the revert, or the older build still finds no `config.toml`
there.

Where `atelier eval` is used, the older build needs `atelier trust` again, since
it does not count the trust this one writes. `back` prints that for the notes
vault.

## From atelier-desk to atelier-server

This is for any host that runs `atelier-desk.service`, the Rust one or an
earlier Bun one, and for a host whose `atelier-server.service` was installed
from a checkout before 0.13.0 was finished. The server's executable, unit and
directories were renamed, and its port was not. The web app it served is gone,
and so are the routes that only the app or an older frontend called:
`GET /api/embed`, `POST /api/action`, `POST /api/sessions`,
`POST /api/private-notes` and `POST /api/library`.

### What to delete from the configuration

The server does not start on a file that still holds one of these keys, or an
address in `listen` that is not loopback, and its log names what to delete.

| Delete | What it was for |
| --- | --- |
| `app` | The web app's files |
| `embed_origins` | The pages that could show the web app in a frame |
| `url`, above the tables | Links to the web app's pages. The `url` under `[t3]` stays |
| `session_message`, under `[t3]` | The planning sessions the web app started |
| `private_notes_file` | `POST /api/private-notes` |
| `library_sources`, `library_origins` | `POST /api/library` |
| In `listen`, every address but `127.0.0.1:<port>` and `[::1]:<port>` | A browser on another machine, which opened the web app there. The old installer added the host's network address by itself |

The server's reads have no sign-in, so it listens on loopback only. A T3 Code
frontend on another machine reaches it through T3 Code's own tunnel, and needs
no address in place of the one you delete.

If `[notify]` `command` names a program of your own, change the program too:
it is run with two arguments added, a title and a line of text. The third, a
link to the web app, is gone. The `notify-mail` that the installer copies
already takes two.

### Move the service

The service is down for a few seconds. On a host that already runs
`atelier-server.service`, delete what the table names from
`~/.config/atelier-server/config.toml` and go to step 3.

1. Copy the configuration, point the paths into the old installed directory
   at the new one, and delete the removed keys:

   ```sh
   mkdir -p ~/.config/atelier-server
   cp ~/.config/atelier-desk/config.toml ~/.config/atelier-server/config.toml
   sed -i 's|/\.local/share/atelier-desk/|/.local/share/atelier-server/|g' ~/.config/atelier-server/config.toml
   sed -i -E -e '1,/^\[/{/^(app|embed_origins|url|private_notes_file|library_sources|library_origins) *=/d}' -e '/^session_message *=/d' ~/.config/atelier-server/config.toml
   ```

   The first `sed` changes `[t3]` `command` and, where it is turned on,
   `[notify]` `command`. Left as they were, they would keep running the old
   installation's files. The second deletes a removed key written on one line,
   as the installer wrote them.

2. Take the addresses out of `listen` by hand. Every other key stays, `hosts`
   among them. Leave `state` as it is for as long as you may go back: the two
   servers never run at once, and sharing the directory means that neither
   forgets the news in the inbox or tells you of a plan a second time.

3. From a clean checkout of `master`, run `ts/service/install.sh` with no
   argument. It builds the server, installs it under
   `~/.local/share/atelier-server/`, disables `atelier-desk.service` if that is
   enabled, starts `atelier-server.service` in its place, and checks that it
   answers. It leaves the old unit, directories and configuration as they were.

To go back:

```sh
systemctl --user disable --now atelier-server.service
systemctl --user enable --now atelier-desk.service
```

To swap again, with no reinstall:

```sh
systemctl --user disable --now atelier-desk.service
systemctl --user enable --now atelier-server.service
```

### What you can remove

The installer deletes nothing of these:

- The web app's files, `~/.local/share/atelier-server/app/`, where an earlier
  build installed them. Nothing reads them now.
- The files that `private_notes_file` and `library_sources` named, unless
  `atelier-desk` still reads them.

Once you are sure you will not go back to `atelier-desk`:

- `~/.config/systemd/user/atelier-desk.service`, `~/.config/atelier-desk/` and
  `~/.local/share/atelier-desk/`, which holds that version's copy of the web
  app.
- `<prefix>/bin/atelier-desk`, if an earlier `ts/scripts/install.ts` put one
  there.
- `~/.cache/atelier-desk/`, but only after you move `state`: stop the service,
  copy `news.json` from there into `~/.cache/atelier-server/`, set `state` to
  that directory and start the service.

## From the Agent Factory skill

`atelier guide` replaces the installed skill, `/agent-factory`. This is for a
host on an earlier Bun build. A host on Rust follows the sections above first,
and its rollback is the Rust tool.

A build without `role/gardener` in `atelier guide` is too old to stand in for
the skill: it serves text that the skill corrected. An older build and the
skill therefore go back together, so save both before you install anything.
The commands assume the prefix `~/.local` and a skill at
`~/.agents/skills/agent-factory` that each client links to. Name your own
paths where they differ.

1. Save the skill and the executables, and the server's files if this host
   runs `atelier-server.service`:

   ```sh
   keep=~/.local/share/atelier/before-guide
   mkdir -p ~/.local/share/atelier && mkdir $keep   # stops if an earlier copy is there
   cp -RL ~/.agents/skills/agent-factory $keep/skill
   cp ~/.local/bin/atelier ~/.local/bin/atelier-server $keep/
   # Only with the server. Its data/ beside these is the live database: leave it.
   mkdir $keep/service
   (cd ~/.local/share/atelier-server && cp atelier-server t3 notify-mail $keep/service/)
   cp ~/.config/systemd/user/atelier-server.service $keep/unit
   # Then, on every host:
   (cd $keep && find . -type f ! -name SHA256SUMS -exec sha256sum {} + > SHA256SUMS)
   ```

2. If this host runs the server, first [delete from its
   configuration](#what-to-delete-from-the-configuration) what the new build
   refuses. Then, from a clean checkout of `master`, install the executables
   and the server, which restarts it:

   ```sh
   (cd ts && bun scripts/install.ts --prefix ~/.local)
   ts/service/install.sh   # only with the server
   (cd / && atelier guide role/gardener)
   ```

   The last command must print a guide. Go no further if it does not.
3. Add the instruction in the [README](../README.md#agent-factory-the-guidance)
   to what your agents load everywhere, and the handoff sentence to the
   `AGENTS.md` of each repository Codex works in.
4. Remove the skill from each client that has it, and the shared copy last:

   ```sh
   for d in ~/.claude/skills ~/.codex/skills ~/.gemini/config/skills ~/.agents/skills; do
     rm -rf $d/agent-factory   # without a trailing slash, a link goes and its target stays
   done
   ```

   A session that starts after that does not list `/agent-factory`.

To go back, check the saved copy, and go on only if this prints nothing:

```sh
keep=~/.local/share/atelier/before-guide
(cd $keep && sha256sum -c --quiet SHA256SUMS)
```

Then restore the skill first, so that agents can read it or the guides at
every moment:

```sh
cp -R $keep/skill ~/.agents/skills/agent-factory
for d in ~/.claude/skills ~/.codex/skills ~/.gemini/config/skills; do   # the clients that had it
  ln -s ~/.agents/skills/agent-factory $d/agent-factory
done
for f in atelier atelier-server; do
  cp $keep/$f ~/.local/bin/$f.new && mv -f ~/.local/bin/$f.new ~/.local/bin/$f
done
# Only with the server:
share=~/.local/share/atelier-server
for f in atelier-server t3 notify-mail; do
  cp $keep/service/$f $share/$f.new && mv -f $share/$f.new $share/$f
done
cp $keep/unit ~/.config/systemd/user/atelier-server.service
systemctl --user daemon-reload
systemctl --user restart atelier-server.service
```

The server's database stays as it is. An older server does not open one that a
newer build has brought up to date, and then serves everything but the cards:
[Data](architecture/server.md#data) says how to restore a backup.

Take the instruction of step 3 out again too: an older build prints no guide
outside a project. If you saved no copy of the skill, `6940654c1` on `master`
holds its final text. A host still on Rust keeps its own copy, because Rust
0.10.0 has no `atelier guide`.

## Pinned installs from source (astromech, atelier-pv58)

A CI job that runs `cargo install --git https://github.com/spadaval/atelier
--rev <commit>` cannot use any commit after atelier-zsqd's merge: there is
no Cargo workspace there. Two ways forward:

- Keep the Rust tool, pinned to `694df136d` (Rust 0.12.0, the last commit
  with the workspace). It reads `## Ready for review`, which is what
  atelier-pv58 needs, and every record the Bun tool writes.
- Or build the Bun tool at a pinned commit of `master`:

  ```yaml
  - uses: actions/checkout@v4
    with:
      repository: spadaval/atelier
      ref: ${{ env.ATELIER_REV }}
      path: .atelier-tool
  - uses: oven-sh/setup-bun@v2
    with:
      bun-version-file: .atelier-tool/ts/.bun-version
  - run: bun scripts/install.ts --prefix "$HOME/.local"
    working-directory: .atelier-tool/ts
  - run: echo "$HOME/.local/bin" >> "$GITHUB_PATH"
  - run: atelier check
  ```

  Once a `v0.13.0` release exists, download its archive instead
  (`atelier-0.13.0-linux-x64.tar.gz`, checked against its `.tar.gz.sha256`).

Neither was run in astromech: that repository is outside this one's reach.

## Rollback

Use one checkout of `e7d88f83a` for the clients and the server: it is the
last commit whose Pi extension, T3 Code extension and Desk app read both
the Rust and the Bun backends. From `694df136d` on they need the Bun
backends: Pi's extension, given Rust 0.12.0, gets exit 2 from `status
--json` and loses its standing, so its reviewer edit guard and record
reminders stop; the T3 extension fails on a Rust Desk's item rows, which
have no `decisions`.

1. First, before either backend goes back, put the clients back:
   - Pi: name that checkout's `pi-extension` in `~/.pi/agent/settings.json`
     (`"extensions": ["<checkout of e7d88f83a>/pi-extension"]`, as its
     `pi-extension/README.md` says), then restart Pi.
   - T3 Code: from that checkout's `t3-extension/`, `pnpm install && pnpm
     build`, then `python3 install.py`, which keeps the installed
     `config.json` (its `t3-extension/README.md`, "Install"). Then reload T3
     Code's scripts, or restart its injector (`stop`, then `launch`).
   Where a repository is on `atelier.ts`, no Rust build reads it: [go back to
   the TOML files](#going-back-to-the-toml-files) there first.
2. Take `<prefix>/bin` off PATH, or remove `<prefix>/bin/atelier` and
   `atelier-server`, in the same step as putting Rust 0.12.0 back first on
   PATH. Hooks need one of the two at every moment (above).
3. In each clone, `atelier check` with the Rust tool should pass. The Bun
   tool writes the records the Rust tool reads, with three things to know:
   - Rust 0.10.0 and 0.11.0 refuse every item the Bun tool created, for its
     `## Ready for review` heading. Roll back to 0.12.0.
   - A merge check with `name`, `cwd` or `paths` in `config.toml` does not
     read in 0.10.0, which knows only `run`. The Bun tool never writes one;
     a person might.
   - A publish the Bun tool stopped part way leaves an ownership record the
     Rust tool refuses, and the other way round. Finish it with the tool that
     started it, or remove its checkout with `git worktree remove`.
4. The server: run `systemctl --user disable --now atelier-server.service`,
   then reinstall the Rust service with `desk/service/install.sh` from the
   checkout of `e7d88f83a`, the base just before atelier-43ls's merge.
   That is the last commit whose script builds the Rust `atelier-desk`, and
   its app still reads the Rust service's answers; later commits' scripts
   build the Bun service, and from `694df136d` the app and the T3 extension
   need the Bun service's facts. An early Bun service's `work-next/` clones
   can then be deleted.
   The Rust service does not read a `news.json` that `atelier-server` has
   written, whose events have no `link`: the inbox's news starts empty, and
   nothing is told twice.
5. To undo the change to this repository itself, revert atelier-zsqd's merge,
   which restores the workspace.

## Known limits

- `merge` runs on Linux and macOS only: its lock is a kernel `flock` through
  `bun:ffi`.
- An untracked file under `.atelier/`, or one the merge would overwrite, in a
  checkout that has the base out, is refused. A dirty base checkout is
  refused, as in Rust.
- An item written by hand from a review finding, without the "Taken from
  deferred finding" line `new --from` writes, is not tied to the finding.
- A claim pushed between the merge's reread of the forge and the forge's
  merge call is not seen.
- The workflow sections of `AGENTS.md` name the Bun tool's commands
  (atelier-zmho) and `atelier guide`, which Rust 0.10.0 does not have. A host
  still on Rust keeps the copy of the Agent Factory skill that matches its
  binary, and rolls the two back together.

## What the rehearsal covered

`ts/scripts/rehearse.ts` runs on every CI run of the `ts` job. It installs
both executables with `scripts/install.ts` into a temporary prefix and,
under a PATH holding that prefix, a stand-in `gh`, `/usr/bin` and `/bin`
(no `cargo`, `rustc`, `rustup`, Rust `atelier` or `bun`), runs:

- `setup`, `setup claude` and `setup codex` in a new project, the session
  hooks as the harness runs them, and the pre-commit hook refusing a broken
  record;
- a mission from `plan` to `close`: two plan reviews (one asking for a
  change), the planner's answer, the plan's merge,
  `publish lead`, an item sent back in round 1, fixed, approved in round 2
  and merged, and the Result and close published, with each refusal on the
  way leaving the forge's base where it was;
- standalone items under the bundled `latest` workflow and a project
  extension: validation refused while untrusted, a merge refused for the
  extension's finding once trusted, and a merge that passes;
- Pi's extension library reading the installed tool's `status --json`;
- the server on loopback serving the project, with the question that waits
  on the human among its items;
- a full clone of this repository's history read by `check`, `list`, `list
  --done` and `status`, with no ref, file or HEAD changed;
- rollback, until atelier-uckh moved the policy to `atelier.ts`, which no
  Rust binary reads, and dropped this step: Rust 0.12.0 passing `check` on everything the
  Bun tool wrote, reading the mission and items as done, and running the
  installed hooks; Rust 0.10.0 refusing only the `## Ready for review`
  items.

The forge is the end-to-end test's controlled `gh` over a local bare
repository. The rollback was run by hand with the hosts' installed 0.10.0
and a 0.12.0 built by CI from `694df136d`'s crates (atelier-k2if's Report
gives the run).

Not tested:

- macOS. `darwin-arm64` is built and run only by the release workflow on a
  pull request; `darwin-x64` is cross-compiled and checked as a Mach-O file,
  never run.
- The release's publish job, which runs only on a tag.
- `ts/service/install.sh` on a real host, and the systemd unit: it
  restarts the host's service, which no rehearsal may touch. Its test
  (`ts/packages/cli/test/service-install.test.ts`) runs it with a temporary
  home, stand-in builds and a stub `systemctl`.
- A real forge: every merge went through the controlled `gh`.
- T3 Code itself. Its desktop integration is tested in the T3 Code fork.
- Live model runs: the evals' fixtures and graders run in CI with no model
  called.
- `handoff-guard`, the hook every delegated task passes through: its test in
  `ts/packages/cli/test/integration.test.ts` is skipped unless
  `handoff-guard` is on PATH, and CI does not install it, so CI skips it.
  It runs on a host that has it installed.
- The pinned-install recipes above, and a host adopting with the cutover kit.
