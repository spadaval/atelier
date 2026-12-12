---
schema: atelier.review
schema_version: 3
round: 1
commit: bb38acd8948abccc63132efe9b69137e07d62b35
reviewers:
- thread:delegated-task:command%3Amcp%3Ab8c505f3-1fd7-4fde-9830-03b2d67220fe%3Adelegate-task%3A1dff0011-f831-49f9-8e29-0e37f44806c4
model: gpt-6.1-sol
verdict: conditional
created_at: 2026-12-12T15:25:14.469506766Z
---

## Summary

The build, install and release paths meet their checklist lines. Command
compatibility still needs the two fixes below before an installation can
reliably replace the executable called by the current guidance and hooks.

Reviewed `master...bb38acd8948abccc63132efe9b69137e07d62b35`, including
the build and installer, the release matrix and publication condition,
the Desk service installer, CI routing, renamed callers, command dispatch,
and the compatibility table against the installed skill and Rust code.

Passed locally, one Bun check at a time:

- `bun run typecheck` in `ts/`.
- `bun test packages/cli/test/install.test.ts`: both tests pass. This builds
  both executables and exercises installation outside the source tree,
  versions, setup, status, check, commits and pushes in a disposable clone.
- `bun test packages/cli/test/forms.test.ts`: nine tests pass.
- `bun test packages/cli/test/e2e.test.ts`: the compiled CLI's complete
  mission and item workflow passes, with 71 assertions.
- `bash scripts/ci-jobs.test.sh`, `bash -n desk/service/install.sh`, and
  `git diff --check master...bb38acd`.

Separately reproduced both findings with the compiled `ts/dist/atelier`
in disposable repositories. CI's Release run 48991274733 passed all four
platform builds and skipped publication. At inspection, the Rust test,
Desk, extension and extension-release checks passed; `ts` and `evals`
were still running. I did not run Cargo builds or tests on this host,
install the real Desk service, create a tag or release, or run macOS
executables locally. The service installation and publication changes
were checked statically, with the release build half also checked by CI.

## Finding 1: Submit strands planners and backlog callers without a replacement
Recommendation: fix now

`ts/packages/cli/src/main.ts:436` still sends every `submit` to the
item-only operation. The newly supported `start --mission` therefore does
not make the installed planner procedure usable: after creating and
switching to that mission's branch, `atelier submit` exits 1 with
"name the item, or run it in a checkout of the item's branch". Supplying
the mission ID instead says there is no such item. On a branch made by
`start --backlog`, bare `submit` gives the same unhelpful refusal.

The planner procedure and `AGENTS.md:43` explicitly require mission
submission. `ts/README.md:125` and the Report incorrectly classify
`submit` as kept without restricting it to items. This misses the third
checklist line's requirement to name a replacement when an old form
does not work. The compatibility tests stop after creating the mission
or backlog branch and never exercise this next command.

Condition for approval: retain item submission, and make `submit` on a
mission branch explicitly refuse with its replacement commands: push
that branch when a forge is configured and have independent reviewers
run `atelier review <mission>`. On a backlog branch, explicitly refuse
with `atelier publish`. Classify these forms separately in the README
and Report, and add regression cases following both `start` forms through
the refused `submit` and checking its replacement guidance. The diff and
the CI `ts` job's `bun test` must show these outcomes.

## Finding 2: Preserved executable hooks are incorrectly interpreted as shell scripts
Recommendation: fix now

`ts/packages/cli/src/hooks.ts:72` uses the presence of `#!` to choose
between direct execution and `/bin/sh`. A native executable has no
shebang but is a valid Git hook, so setup can preserve a working hook as
`pre-commit.local` only for the new runner to break it. With the platform's
`true` executable copied there, direct execution exits 0; the compiled
Atelier hook exits 1 after the shell reports a syntax error and exits 2.
This blocks otherwise valid commits, and the same runner handles pushes.

Git and the Rust implementation first execute the file directly and
fall back to a shell only on an executable-format error. Absence of a
shebang is not that error.

Condition for approval: execute kept hooks directly and use the shell
fallback only for an executable-format error, preserving existing
arguments and input handling. Add regression coverage for a kept native
executable and a shebangless shell script, alongside the existing script
case. The diff and the CI `ts` job's `bun test` must show that each runs
successfully and that a nonzero hook still refuses the operation.
