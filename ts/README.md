# Atelier in TypeScript and Effect

The replacement for the Rust tracker (mission atelier-lbf7) is built here, beside
the current CLI, until the cutover. This first slice reads Atelier's v3 records
from Git and tells a thread what it holds and what to do next, from one typed
model that every client reads. It writes nothing.

## Layout

- `packages/core` (`@atelier/core`): the model. Records and their Markdown
  (`records.ts`, `markdown.ts`), findings and responses (`findings.ts`), Git
  (`git.ts`), where each record is read from (`repository.ts`), what a thread
  does next (`actions.ts`), and the orientation every client renders
  (`orientation.ts`). Its entry point is `src/index.ts`.
- `packages/cli` (`@atelier/cli`): `atelier-next`, which only words what the
  core decided (`src/render.ts`).
- `scripts/`: `compare.ts` and `parity.ts` compare the reader with a Rust
  `atelier` binary; `history.ts` reads every revision of a repository's base.

Bun 1.4.5 (`.bun-version`), Effect 4.2.1 and TypeScript 7.0.2 are pinned in
`bun.lock`.

## Commands

From `ts/`:

```sh
bun install --frozen-lockfile
bun run typecheck
bun test                 # set ATELIER_BASELINE=<atelier binary> to also compare with it
bun run build            # dist/atelier-next, a standalone executable
bun packages/cli/src/main.ts status --repo ..
```

`atelier-next status | show <id> | list [--done] | check`, each with `--json`,
`--repo DIR`, `--at REV` (one revision, as the base, without branches) and
`--thread ID` (otherwise the identity comes from `T3CODE_THREAD_ID` and the
harness variables, as the Rust CLI reads it).

Comparisons, read-only. Each source repository is mirrored into a temporary
directory first:

```sh
bun scripts/compare.ts --baseline <atelier binary> <repo>...
bun scripts/history.ts <repo>...
```

CI's `ts` job runs the install, type check, tests (with the Rust `atelier` built
from the same commit as the baseline), the build, and `check` on this
repository's records. It uploads that baseline binary as the `atelier-baseline`
artifact.

## The shared contract

Clients read `@atelier/core`, or `atelier-next <command> --json`, and do not
interpret records themselves.

- `openRepository(dir, { at? })` returns an `Effect` of a `RepositoryView`:
  every item and mission with its base copy, the copy on the branch named for
  it, and copies on other unmerged branches (`Located`), and the problems of
  records that do not read. It reads commits only, never the checkout's files.
- `new Work(view)` counts each record by the rule in `docs/design.md`: a final
  base copy wins, then the copy on its own unmerged branch, then the base,
  then the first branch that adds it (proposed). A started record on the base
  reads as done.
- `work.orient(caller)` returns an `Orientation`
  (`schema: "atelier.orientation"`, `version: 1`): what the caller holds,
  reviews and leads, what can start, what cannot and why, what waits on a
  human, what other threads hold, what is proposed, and problems.
- `work.entry(id, caller)` is one item as an `Entry`. `readiness` says whether
  an open item can start (`startable`, `needs human`, `blocked`,
  `mission inactive`, `proposed`, `branch exists`). `next` is the caller's
  next action with the conditions that stand in its way. `decisions` lists
  what someone must decide (`human`, `lead` or `reviewer`) apart from work
  still to do; each `Condition` also says who resolves it and whether it is a
  decision.
- `work.missionView(id, caller)` is a mission with its items, plan reviews,
  unanswered plan findings, disputes and whether it can close.

Bump `ORIENTATION_VERSION` for any change a client could notice.

## Not yet here

Writing records, the lifecycle commands, merge and forge delivery, Desk's API
and workflows belong to later items of the mission. `next` reads the record
alone: it does not compare the approved requirements with the branch head or
check that a conditional fix's commit follows the verdict, which the Rust CLI
does on the item's checkout.
