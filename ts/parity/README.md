# What the comparisons with the Rust tool showed

The Bun `atelier` replaced a Rust implementation that was removed from this
repository by atelier-zsqd. Until then CI built that Rust `atelier` and ran
parts of the Bun test suite against it. This directory keeps what those
comparisons showed, in files that need no Rust to read, and says which tests
still compare and how.

Git history keeps the Rust workspace: its last change is 694df136d, and any
commit from there to the first parent of atelier-zsqd's merge holds all of
it.

## In short

- **Live in CI: nothing.** CI builds no Rust, so no test there calls a Rust
  `atelier`.
- **Replayed whenever CI's `ts` job runs:** the fixture comparison below, against
  Rust's answers recorded in `fixture-baseline.json`.
- **Live by hand:** `scripts/compare.ts` on a mirror of a real repository,
  and any test file run with `ATELIER_BASELINE` set, against a Rust binary
  named on the command line. The last such run is in
  [`real-repositories.json`](real-repositories.json) as `latest`.
- **Saved summaries only:** the comparisons of the other repositories
  (astromech, buildbook, cosplay-studio, demiurge, life-on-rails) and the
  earlier runs on this one. They are copied from the Reports that made
  them and are not rerun, in CI or since: CI has no Rust binary and no
  copy of those repositories, and rerunning them by hand reads repositories
  this one does not own, which none of its items since has been allowed
  to do.

## What a comparison compares

`scripts/parity.ts` reads Rust's `list`, `list --done` and `list
--proposed`, and its `status` for each thread that holds an item or leads a
mission. For every item it compares with the Bun reader:

- its status, whether it is proposed, and its holder;
- for an open item, whether it can start, waits on a human or is blocked;
- its labels, from the heading Rust lists it under;
- the identity and status of each blocker that is not done (atelier-rd78);
- whether it waits on a human: on an open item's line, where Rust says
  `waits on a human`, and for a started item by the `needs-human` label of
  its heading, which is what Rust reads (atelier-rd78);
- its next action: where the reader recommends `start` with nothing unmet,
  Rust must say it can start, and no recommendation may contradict what
  the operation refuses.

For each such thread it compares what `status` says it holds and leads.

Not compared, because Rust's output does not carry it:

- A blocker that is done. Rust's `blocked by` names only blockers that are
  not done, so a done blocker's identity is never compared.
- Whether a finished item waits on a human. Rust says nothing of waiting on
  a finished item, and the reader holds that it waits on nobody.
- An item's unmet conditions, open decisions, deferred findings, review
  round, and a mission's plan standing. `list` and `status` print none of
  them; `show` prints some in prose, which no comparison parses.

Carried by Rust's `list` but not compared: an item's priority, its
reviewer while in review (`review held by`, `no reviewer yet`), the time
since it was approved and the branch it is on. The comparison has never
read them.

## The fixture comparison, replayed whenever CI's `ts` job runs

`packages/core/test/baseline.test.ts` builds one synthetic repository that
holds every case the reader distinguishes and compares, item by item, what
the Bun reader says with what Rust's `list`, `list --done`, `list
--proposed` and `status` (for each thread that holds or leads something)
say, as listed above.

It now reads Rust's answers from [`fixture-baseline.json`](fixture-baseline.json)
through `scripts/rust-baseline.ts`, which stands in for the binary.
CI recorded them in run
[49015537588](https://github.com/spadaval/atelier/actions/runs/49015537588)
on commit aa748b604 (this branch's first commit merged with master at
ed1dbde97), from the Rust `atelier 0.12.0` built from that tree, whose
crates are as of 694df136d. On that record the test finds:

- 18 items and 3 thread statuses compared, with 0 differences, including
  3 blockers (two open, one not found) and 16 items' waiting on a human;
- 1 intended difference, t-drafty: Rust lists it as startable although its
  `start` refuses it, since its mission is a draft;
- more next actions checked than items.

The fixture holds no started item labelled `needs-human`, and the record
cannot grow a case without a Rust binary, so the label check on a started
item is shown only by the control test, which also shows a blocker
difference and a label difference reported.

The record's answers are Rust's output verbatim, except that each
fixture's temporary directory reads `<fixture>`; the comparison reads the fields
listed under What a comparison compares above. A fixture change that asks Rust something the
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
| `packages/server/test/act.test.ts` | 45 | Rust's `check` accepts the answer branch the Desk pushed | As above |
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
[`real-repositories.json`](real-repositories.json) records each run, with
what it compared:

- Latest (atelier-rd78), this repository at 5f7826294 against the hosts'
  installed `atelier 0.10.0`: 371 items, 4 thread statuses, 19 blockers,
  62 items' waiting on a human, 372 next actions, 0 differences and 0
  intended differences. It is the first run to compare blockers, labels and
  waiting on a human.
- At removal (atelier-zsqd), this repository at ed1dbde97 against the same
  0.10.0: 370 items, 6 thread statuses, 373 next actions, 0 differences.
- Earlier runs, from the Reports of atelier-9i5w, atelier-lg09 and
  atelier-vl73: six repositories, 0 differences in each. The JSON keeps
  their summaries, not their output.

Only the latest run compared blockers, labels and waiting on a human. The
other repositories have not been compared on them.

To compare again, name any Rust binary: a host's installed 0.10.0, or one
built from 694df136d. From `ts/`:

```sh
bun scripts/compare.ts --baseline "$(command -v atelier)" <a checkout>
```

## What never needed Rust

`scripts/history.ts` (every historical revision reads) and
`scripts/replay.ts` (every recorded verdict replays through the rule
`verdict` uses, and each deliberate mutation is refused) read Git alone, and
`packages/core/test/lifecycle.test.ts` runs `replay` whenever CI's `ts` job runs. The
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
