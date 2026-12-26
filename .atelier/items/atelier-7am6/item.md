---
schema: atelier.item
schema_version: 3
id: atelier-7am6
title: Take this host's tailnet address, host names, home paths and repository list out of the Desk documents and the installer, and keep them out
status: building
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

- [ ] No tracked file outside `.atelier/` and
  `docs/architecture/quality/scorecard-baseline/` holds a tailnet address
  (`100.64.0.0/10`), a `.ts.net` name, this host's name as a host, or a home
  directory path that is not a placeholder. Examples use the placeholders in
  `.atelier/missions/atelier-5t88/architecture.md`, "Documents".
- [ ] The installer writes into a new configuration only the repositories
  and roots the caller names with `--repo <dir>` and `--root <dir>`. Writing
  a new configuration without at least one of them stops before anything
  is changed, since the server refuses a configuration that names no
  repository. The usage text and the document that describes the installer
  say so, and a test covers a run with them and a run without. The test
  follows "Rules for tests and checks" in
  `.atelier/missions/atelier-5t88/architecture.md` as far as the installer
  then allows; `atelier-uhu3` completes the installer's test.
- [ ] A test in `ts/`, run by CI's `ts` job, fails when a tracked file
  outside the two excepted directories holds a tailnet address, a `.ts.net`
  name or a non-placeholder home directory path, and names the file and
  line. It passes on this branch. The test itself holds none of the removed
  values.
- [ ] The Report lists, without repeating the values, each kind of detail
  removed and the files it was in, and each mention of another personal
  repository that was left because it is that file's subject.
- [ ] `bun run typecheck` and the changed tests pass locally; CI passes on
  the pull request.

## Scope

`docs/`, `desk/README.md`, the installer (`desk/service/install.sh`, or
`ts/service/install.sh` once `atelier-926l` has moved it), any other tracked
file the search finds outside the two excepted directories, and the guard
test. No rename and no move. Do not put a removed value in a commit
message, the Report or the pull request. Do not run the installer against
the real home directory.
