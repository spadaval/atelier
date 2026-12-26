---
schema: atelier.item
schema_version: 3
id: atelier-cdgo
title: Read implementer guidance in a scratch directory without hiding project errors
status: approved
mission: atelier-crnm
labels: []
priority: medium
blocked_by: []
implementers:
- thread:delegated-task:command%3Amcp%3Aa30f5e34-8089-4fbc-866f-3b46e89e6557%3Adelegate-task%3A8dac4bfe-9105-466b-af88-2d06a1e43988
ready: null
trivial: null
caused_by: null
created_at: 2026-12-26T19:24:39.585Z
---

## Goal

An implementer starting a throwaway experiment can read the priorities
of the role without creating a project. Prove the route end to end on the
compiled binary before extending it to every role.

## Ready for review

- [x] Run `atelier guide` and `atelier guide role/implementer` in an empty directory and an ordinary Git repository without Atelier, including from a subdirectory and with `--repo`. Show bundled origins in text and JSON. Use the selected bundled workflow, diagnose bad workflow names and addresses, and invent no base commit or assignment.
- [x] Within each workflow, compare the bundled part of `role/implementer` across scratch and tracked reads. It must be identical. Put the existing tracking steps in `procedure/implementation`. Verify that a tracked implementer finds it through status and command pointers and can still submit, respond and merge.
- [x] The result helps an implementer choose the evidence a spike needs without requiring a record, submission or handoff. No repository initialization, file changes, extension execution or tracking actions. Check directory state and a project-code marker.
- [x] In a configured checkout, preserve base-tip policy, selected workflow and additions, unanchored warnings, existing JSON consumers and extension trust. Include a branch that removes the working copy config while the base still has it. A missing explicit path, malformed config or policy, broken configured base or unreadable Git state must not silently select bundled defaults.
- [x] A disposable project exercises those paths with the built CLI. Include negative controls for silently swallowing a configuration error and leaking a tracker step into the scratch role. Verify unchanged behavior of tracking commands outside projects.

## Scope

CLI resolution, one role and its procedure in both workflows, tests and
command documentation. Reuse the existing procedure text by import so the
linked skill stays untouched. Leave the other roles to atelier-9lf6.

## Report

`atelier guide` and `atelier guide role/implementer` now work in any
directory. `role/implementer` holds an implementer's priorities with no
tracker steps, and the steps moved unchanged to `procedure/implementation`.
`start` and `status` name both.

How a missing project is recognized (`ts/packages/core/src/presence.ts`):
Git and `resolveBase` report a missing project and a broken one alike, so no
error is ever read as absence. `guide` looks for a trace of a project and
prints the bundle alone only when it finds none. A trace is an `atelier.*`
setting in the clone's config, or `.atelier/config.toml`, `workflow.toml`,
`guidance/`, `items/` or `missions/` in the checkout, at HEAD or at the tip
of any local or remote-tracking branch. Outside Git it looks in the
directory and its parents, and in a checkout also in each directory between
the one named and the checkout's top. With a trace, `guide` opens the project as before
and shows its error, now followed by the trace that was found. Anything
unreadable on the way is an error. Only `guide` does this.

Evidence is `ts/packages/cli/test/guide.test.ts`, which builds the CLI into a
temporary directory outside the source tree and runs only that executable.

1. Scratch reads: an empty directory, a plain repository, its subdirectory,
   an unborn branch, a detached HEAD, remotes that disagree on the default
   branch, and absolute and relative `--repo`. Each is read in text and JSON
   with no flag and with both workflows. JSON gives `base: null` and only
   bundled sources. A bad workflow, address or empty `--repo` exits 2, and a
   missing path exits 1.
2. Under each workflow the bundled part is equal in scratch and in a project
   that adds to the role. The old `role/implementer` text of master's build
   equals the new `procedure/implementation` for both workflows. An
   implementer follows the pointers of `start` and `status`, submits, answers
   a finding, submits again and merges, under both workflows and with both
   `## Done when` and `## Ready for review`.
3. The size, mode, time and contents of every file, `.git` included, are the
   same after reading, and the home directory stays empty. `atelier.ts`, an
   extension and a Bun preload in the directory do not run, even with
   `ATELIER_TRUST_EXTENSIONS=1`.
4. On a branch that deleted `.atelier/`, every read equals the one from
   master: policy, workflow, additions and base, with a trusted extension
   not run. The unanchored warning is unchanged. 23 broken cases each exit 1
   with their own message in text and JSON, among them that same deletion
   with nothing naming the base, a malformed configuration and policy, a
   missing or unreadable base, a damaged `.git` and a project's files
   outside Git.
5. `bun test/controls.ts` in `ts/packages/cli` catches all 31 guards. Seven are
   new: two that swallow an error, four that skip part of the search, and
   one that puts `atelier submit` in the role. Outside a project, 29 other
   command forms gave the same output and exit status as master's build in
   an empty directory, an unborn repository and a plain one. `setup` was
   also run, but the older build ran first and had already installed the
   hooks, so its output is not a comparison.

Choices to check:

- Both workflows serve one portable file, through the existing overlay of
  `latest` on `default`. Nothing in the text depends on the workflow, and a
  copy would drift.
- A plain repository where some branch holds a project's files, or whose
  `origin/HEAD` names a branch that is gone, gets an error. It names the
  branch, or the command that repairs `origin/HEAD`. The bundle would be
  friendlier there, but could hide a project.

Not covered:

- A clone with no local trace of its project, such as a single-branch clone
  of a branch that deleted `.atelier/`, gets the bundle.
- A thread told only to run `atelier guide role/implementer` in a project no
  longer sees the tracker steps there. It finds them through `start` and
  `status`. Whether agents do was not tried with a live model.
- Whether the text improves an agent's choice of evidence is for
  atelier-0tvd. Here it was only checked for tracker words.
- A partial clone without trees was not tried. Git may fetch while `guide`
  looks at its branches. macOS and Windows were not tried.
- Inside a healthy Atelier project, `guide` still reads that project from a
  subdirectory holding its own `.atelier/` or a damaged `.git`, as every
  command does. This repository's test fixtures are such directories.
- The skill's files are unchanged. No component descriptor or
  `scripts/ci-jobs.sh` change was needed, since the tests read nothing new
  outside `ts/`.

### Responses

- 1-wbfg.1: fixed in ff1b9d78f4a2fba8239a10e25cecfcb53bc1799a
- 1-wbfg.2: fixed in ff1b9d78f4a2fba8239a10e25cecfcb53bc1799a
