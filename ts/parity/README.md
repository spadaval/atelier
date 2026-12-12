# What the comparisons with the Rust tool showed

The Bun `atelier` replaced a Rust implementation that was removed from this
repository by atelier-zsqd. Until then CI built that Rust `atelier` and ran
parts of the Bun test suite against it. This directory keeps what those
comparisons showed, in files that need no Rust to read, and says which tests
still compare and how.

Git history keeps the Rust workspace: its last change is 694df136d, and any
commit from there to the first parent of atelier-zsqd's merge holds all of
it.

## The fixture comparison, still run on every change

`packages/core/test/baseline.test.ts` builds one synthetic repository that
holds every case the reader distinguishes and compares, item by item, what
the Bun reader says with what Rust's `list`, `list --done`, `list
--proposed` and `status` (for each thread that holds or leads something)
say (`scripts/parity.ts`).

It now reads Rust's answers from [`fixture-baseline.json`](fixture-baseline.json)
through `scripts/rust-baseline.ts`, which stands in for the binary.
CI recorded them in run
[49015537588](https://github.com/spadaval/atelier/actions/runs/49015537588)
on commit aa748b604 (this branch's first commit merged with master at
ed1dbde97), from the Rust `atelier 0.12.0` built from that tree, whose
crates are as of 694df136d. On that record the test finds:

- 18 items and 3 thread statuses compared, with 0 differences;
- 1 intended difference, t-drafty: Rust lists it as startable although its
  `start` refuses it, since its mission is a draft;
- more next actions checked than items.

The record's answers are Rust's output verbatim, except that each
fixture's temporary directory reads `<fixture>`; the comparison reads only
IDs and statuses from them. A fixture change that asks Rust something the
record does not hold fails the test with a message saying so. Two control
tests in the same file show that a disagreeing baseline and an unsound
next action are reported.

## The rest of the suite against Rust, as last run

In the same CI run every test file ran with the Rust tool as
`ATELIER_BASELINE`: 626 tests, 0 failures, 1 skipped (a handoff-guard case
in `packages/cli/test/integration.test.ts` that does not touch Rust). The
Rust tool was called 179 times:

| Rust command | Calls | Exit status |
| --- | --- | --- |
| `check` | 137 | 0 |
| `check --hook pre-commit` | 1 | 1, the hook refusing a deliberately broken record |
| `affected <base> <head>` | 29 | 0 |
| `setup`, `setup claude`, `setup codex` | 4 | 0 |
| `list`, `status` | 6 | 0 |
| `log <id> --all` | 1 | 0 |
| `--version` | 1 | 0 |

These comparisons are retired from CI: CI sets no `ATELIER_BASELINE`, so
each one is skipped there. Each test file below passed in that run with
every test.

| Test file | Tests | What it compared with Rust | Why it is not replayed |
| --- | --- | --- | --- |
| `packages/core/test/amendment.test.ts`, `answer.test.ts`, `deferred.test.ts`, `override.test.ts`, `planning.test.ts`, `lifecycle.test.ts`, `next.test.ts` (5, 7, 6, 12, 17, 17, 18) | 82 | Rust's `check` accepts every branch the Bun operations wrote (`checkAndDispose` and `rustCheck` in `harness.ts`); `override.test.ts` also compares `log <id> --all` | The records carry the times they were written, so no recorded answer matches a later run |
| `packages/desk/test/act.test.ts` | 45 | Rust's `check` accepts the answer branch the Desk pushed | As above |
| `packages/workflow/test/workflow.test.ts`, `moments.test.ts` (54, 10) | 64 | Rust's `check` reads a repository with a policy, guidance and an extension, and the repository its workflow moments wrote | As above |
| `packages/delivery/test/components.test.ts` | 32 | `select` against Rust's `affected` for 22 globs over 22 paths and for edits, moves, deletions, renames, setups and a configuration change | The answers name commit IDs, which change with every run |
| `packages/delivery/test/setup.test.ts` | 14 | Both tools' `setup` write the same bytes, each finds the other's hooks its own, and the installed hooks run the Rust tool's checks | It compares files on disk and runs hooks, which a record cannot stand in for |

Each still runs against a live Rust `atelier` when `ATELIER_BASELINE` names
one. While hosts run the Rust 0.10.0 release, that is the way to check that
records the Bun tool writes still read in the tool a rollback would return
to:

```sh
cd ts
ATELIER_BASELINE="$(command -v atelier)" bun test packages/core/test/planning.test.ts
```

## Real repositories

`scripts/compare.ts` runs the same comparison on a read-only mirror of real
repositories. It was never run in CI, only by hand against a Rust binary.
[`real-repositories.json`](real-repositories.json) records each run:

- At removal (atelier-zsqd), this repository at ed1dbde97 against the
  hosts' installed `atelier 0.10.0`: 370 items, 6 thread statuses, 373 next
  actions, 0 differences and 0 intended differences.
- Earlier runs, from the Reports of atelier-9i5w, atelier-lg09 and
  atelier-vl73: six repositories, 0 differences in each.

To compare again, name any Rust binary: a host's installed 0.10.0, or one
built from 694df136d.

## What never needed Rust

`scripts/history.ts` (every historical revision reads) and
`scripts/replay.ts` (every recorded verdict replays through the rule
`verdict` uses, and each deliberate mutation is refused) read Git alone, and
`packages/core/test/lifecycle.test.ts` runs `replay` on every change. The
Agent Factory evals' replay cases build their fixtures from this
repository's history with `git archive`, so CI's `evals` job checks out the
full history.

## Recording again

To re-record the fixture answers, build the Rust tool from a commit that
still holds it, then from `ts/` on a commit whose fixture you want recorded:

```sh
RUST_ATELIER=<the Rust binary> RUST_ATELIER_LOG=<a new file, by absolute path> \
  ATELIER_BASELINE="$PWD/scripts/rust-baseline.ts" \
  bun test packages/core/test/baseline.test.ts
```

Each line of the log is one answer; `fixture-baseline.json` holds them as
its `answers`, with each fixture's temporary directory written `<fixture>`.
