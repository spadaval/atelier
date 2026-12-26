# Contributing To Atelier

Atelier tracks its own work in its committed `.atelier/` records, which are
the source of truth for planned and active work. Do not open or treat GitHub
issues as the work queue for this repository.

Before changing code or docs:

1. Read [AGENTS.md](AGENTS.md), and run `atelier status`.
2. Find the open item the change belongs to (`atelier list --startable`).
   To file one: make a branch with `atelier start --backlog <slug>`, switch
   to it, run `atelier new "<title>"`, write its Goal, Ready for review and
   Scope, and run `atelier publish`.
3. Start it with `atelier start <id>`, which makes its branch, and switch to
   it.
4. Tick its Ready for review lines, write its Report, commit, and `atelier
   submit` it for an independent review.

`atelier submit` opens the pull request, and `atelier merge` merges it once
the review approves and CI passes. Pull requests are not opened or merged by
hand. Dependency update pull requests are welcome, but they still go through
an item before merge.

## Building and testing

Atelier is written in TypeScript on Bun, in `ts/`. From `ts/`, with Bun
1.4.5:

```console
$ bun install --frozen-lockfile
$ bun run typecheck
$ bun test
$ bun run build                              # ts/dist/atelier and ts/dist/atelier-server
$ bun scripts/install.ts --prefix <dir>      # both, into <dir>/bin, and nothing else
```

`ts/README.md` says what each covers. CI runs them, and the Desk's, the T3
Code extension's and the evals' tests, on every pull request that needs them
(`scripts/ci-jobs.sh`). The Rust implementation was removed (atelier-zsqd);
Git history keeps it, and `docs/design.md` says where.

What the tool does is in the [product specification](docs/product.md).
