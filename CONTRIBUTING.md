# Contributing To Atelier

Atelier tracks its own work in its committed `.atelier/` records, which are
the source of truth for planned and active work. Do not open or treat GitHub
issues as the work queue for this repository.

Before changing code or docs:

1. Read [AGENTS.md](AGENTS.md), and run `atelier status`.
2. Find the open item the change belongs to (`atelier list --startable`).
   To file one: `atelier new`, then write its Goal and Done when, on a
   branch from `atelier start --backlog <slug>` that you commit, `atelier
   submit` and `atelier merge`. It needs no go-ahead.
3. Start it with `atelier start <id>`, which makes its branch.
4. Tick its Done when lines, write its Report, and `atelier submit` it for an
   independent review.

`atelier submit` opens the pull request, and `atelier merge` merges it once
the review approves and CI passes. Pull requests are not opened or merged by
hand. Dependency update pull requests are welcome, but they still go through
an item before merge.

## Building and testing

Atelier is being rewritten in TypeScript on Bun in `ts/` (mission
atelier-lbf7), beside the Rust workspace in `crates/`, which hosts still run.
From `ts/`, with Bun 1.4.5:

```console
$ bun install --frozen-lockfile
$ bun run typecheck
$ bun test
$ bun run build                              # ts/dist/atelier and ts/dist/atelier-desk
$ bun scripts/install.ts --prefix <dir>      # both, into <dir>/bin, and nothing else
```

`ts/README.md` says what each covers. The Rust workspace builds and tests
with `cargo build` and `cargo nextest run` until it is removed. CI runs both
on every pull request that needs them (`scripts/ci-jobs.sh`).

What the tool does is in the [product specification](docs/product.md).
