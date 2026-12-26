---
schema: atelier.item
schema_version: 3
id: atelier-7am6
title: Take this host's tailnet address, host names, home paths and repository list out of the Desk documents and the installer, and keep them out
status: in_review
mission: atelier-5t88
labels: []
priority: high
blocked_by: []
implementers:
- thread:delegated-task:command%3Amcp%3A6f990792-cfa9-4e5e-a611-c7c7e916397d%3Adelegate-task%3A4feca799-d2a6-4472-8ad5-18e0aad6d987
ready: null
trivial: null
caused_by: null
created_at: 2026-12-26T07:07:26.531Z
---

## Goal

This repository is public, and its Desk documents and installer name one
host: its tailnet address and DNS name, its host name, home directory paths,
and the five repositories of one person, which the installer writes into
every new configuration. Take them out and keep the network details from
coming back.

Git history keeps what earlier commits held, and is not rewritten. Finished
records under `.atelier/` and `docs/architecture/quality/scorecard-baseline/`
are left as they are (`decisions.md`, "What the scrub covers").

## Ready for review

- [x] No tracked file outside `.atelier/` and
  `docs/architecture/quality/scorecard-baseline/` holds a tailnet address
  (`100.64.0.0/10`), a `.ts.net` name, this host's name as a host, or a home
  directory path that is not a placeholder. Examples use the placeholders in
  `.atelier/missions/atelier-5t88/architecture.md`, "Documents".
- [x] The installer writes into a new configuration only the repositories
  and roots the caller names with `--repo <dir>` and `--root <dir>`. Writing
  a new configuration without at least one of them stops before anything
  is changed, since the server refuses a configuration that names no
  repository. The usage text and the document that describes the installer
  say so, and a test covers a run with them and a run without. The test
  follows "Rules for tests and checks" in
  `.atelier/missions/atelier-5t88/architecture.md` as far as the installer
  then allows; `atelier-uhu3` completes the installer's test.
- [x] A test in `ts/`, run by CI's `ts` job, fails when a tracked file
  outside the two excepted directories holds a tailnet address, a `.ts.net`
  name or a non-placeholder home directory path, and names the file and
  line. It passes on this branch. The test itself holds none of the removed
  values.
- [x] The Report lists, without repeating the values, each kind of detail
  removed and the files it was in, and each mention of another personal
  repository that was left because it is that file's subject.
- [x] `bun run typecheck` and the changed tests pass locally; CI passes on
  the pull request.

## Scope

`docs/`, `desk/README.md`, the installer (`desk/service/install.sh`, or
`ts/service/install.sh` once `atelier-926l` has moved it), any other tracked
file the search finds outside the two excepted directories, and the guard
test. No rename and no move. Do not put a removed value in a commit
message, the Report or the pull request. Do not run the installer against
the real home directory.

## Report

The Desk's documents no longer name a real host, and a first install serves
only the repositories its caller names. A test now refuses the network
details and home paths in any tracked file outside the two excepted
directories.

### What was removed

| Kind | Files |
| --- | --- |
| Tailnet address | `docs/architecture/desk.md` |
| Tailnet DNS name | `docs/architecture/desk.md`, `desk/README.md` |
| Bare host name | `docs/architecture/desk.md` |
| Home directory path | `evals/agent-factory/results/2026-11-07-clean-baseline.md` |
| List of one person's repositories | `docs/architecture/desk.md` (the example configuration and "Running it as a service"), `desk/README.md`, `desk/service/install.sh` |

### The installer

- `--repo <dir>` and `--root <dir>` are repeatable and are written as
  absolute paths. A directory that does not exist is refused.
- Without a configuration it needs `--caller` and at least one of them. It
  now makes its directories after that check; before, it had already made
  them when it refused.
- An existing configuration is still kept. If `--repo` or `--root` is given
  then, it says they change nothing.
- It still asks `tailscale` for the host's address and names when it runs.
  `atelier-uhu3` removes that.

### The tests

- `ts/packages/cli/test/public-files.test.ts` is the guard. It names the file,
  the line and the kind of detail, and not the detail, because CI's log is
  public. Run on the base's version of the three documents, it failed on
  all nine lines that held one.
- It runs in the `ts` job and also in CI's `changes` job. The `ts` job does
  not run for a change to `docs/` alone, which is where most of these details
  were. `ts/atelier-component.toml` says why `watch` does not list every file.
- It cannot find a bare host name without holding it. I searched for the
  names of the hosts I know of, and none is left outside the excepted
  directories.
- `ts/packages/cli/test/service-install.test.ts` runs the installer from a
  scratch checkout with a temporary `HOME` and stubs for `bun`, `pnpm`,
  `systemctl`, `tailscale` and `curl`. All four tests fail against the old
  installer. The installer has no `--no-build` yet, so the builds are stubs.
- That test asks Git where the installer is, so it needs no edit when
  `atelier-926l` moves it. Until then a change to `desk/service/install.sh`
  alone does not run the `ts` job, so CI would not run this test for it. I
  left `scripts/ci-jobs.sh` as it is because the move settles this.

### Other repositories' names that were left

Where the repository is the file's subject or its evidence:

- the cutover kit: `scripts/cutover/README.md`, `common.sh`, `cutover.sh`,
  `rehearse.sh`, `trials.sh`, and the workflow file named for one of them;
- the scorecard: `docs/architecture/quality/scorecard-baseline-2026-11.md`,
  `scripts/scorecard/README.md`, `draw_samples.py`, `freeze.py`;
- the recorded parity evidence: `ts/parity/README.md`,
  `ts/parity/real-repositories.json`;
- history and upgrade notes: `CHANGELOG.md`, `docs/design.md`,
  `docs/product.md`, `docs/upgrade.md`;
- the evals' recorded inputs and cases:
  `evals/agent-factory/results/2026-11-04-mission-shaping/input.md`,
  `results/2026-11-08-saying-no.md`, and `case.toml` in the scenarios
  `after-merge-checks`, `base-done-claims`, `base-record-commits` and
  `project-slug`.

One more is left that is not a subject: the Desk's test fixtures
(`desk/e2e/fixtures.ts`, `actions.spec.ts`, `pages.spec.ts` and
`desk/src/lib/threads.test.ts`) call their second repository by a real
service's short name. The mission's third step deletes `desk/`.

### Checks

`bun run typecheck` and `bun run build` pass locally, and so do the two new
test files, `dogfood.test.ts`, `repository-checks.test.ts` and
`scripts/ci-jobs.test.sh`. The server's own `loadConfig` read a
configuration made from the installer's template. The full suites run in CI
on the pull request. The installer was not run against a real home directory.
