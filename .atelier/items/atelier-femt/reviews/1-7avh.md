---
schema: atelier.review
schema_version: 3
round: 1
commit: f13cc468b9767670b3472a97ebb9bf4709115f48
reviewers:
- thread:delegated-task:command%3Amcp%3A77f9e82b-33cb-4deb-8533-8f43529e28b3%3Adelegate-task%3Accd95b2f-6ec6-435e-abf2-2800ed0828dd
model: gpt-6.1-sol
verdict: conditional
created_at: 2026-12-12T12:05:07.829851875Z
---

## Summary

The delivery adapter, leased pushes, pull-request closure, partial-stop recovery and page confirmation meet the three Done when lines on the covered paths. Two details need fixing before merge: the recovery command changes some valid reasons when pasted into a shell, and the push omits the Desk's unattended Git settings.

I reviewed `master...f13cc468b9767670b3472a97ebb9bf4709115f48`, the relevant core and Desk readers, the controlled forge, and the architecture contract. `bun run typecheck` and `bun test` in `ts/` passed: 449 pass, 3 skip, 0 fail. The 40 action and stop-forge tests also passed separately. `pnpm typecheck` and `pnpm test` in `desk/` passed, with 88 tests. `atelier check` passed.

The live `action-is-a-record.ts --next` comparison passed against the existing `ts/dist/atelier-desk-next`, built app and installed Rust CLI. Its `--differ` negative control exited 1 at the changed record line. I separately checked shell argument preservation and captured the push child's environment with a controlled Git wrapper; those exposed the findings below. I did not rebuild the executables, rerun the source-mutating controls script, or contact a live forge. I could not verify PR #403's CI: T3's `pull_request_read` reports that this review thread has no recognised remote even with the repository supplied.

## Finding 1: Quote the recovery comment for a shell, rather than as JSON
Recommendation: fix now

`ts/packages/desk/src/act.ts:251` interpolates `JSON.stringify(comment)` into the command printed after a failed close. JSON quoting does not preserve a shell argument: dollar expressions still expand inside its double quotes. In a harmless shell probe, the valid reason `Keep $ATELIER_REVIEW_LITERAL literal.` became `Keep expanded literal.` when that environment variable was set to `expanded`. The direct adapter call preserves the original reason, so following the advertised recovery command produces a different forge comment. The same helper is used by both the initial partial-success answer and the finishing refusal.

For conditional approval, make the printed comment one literal POSIX shell argument and add a regression that passes the generated command through a shell with a stand-in `gh`, then checks the exact comment argument. Cover dollar text, quote characters, backslashes and a tab in the accepted one-line reason. I accept that outcome without another review; the diff and the regression in `bun test`, run by the merge-gating `ts` CI job, establish it.

## Finding 2: Preserve unattended authentication settings on the actual push
Recommendation: fix now

`ts/packages/delivery/src/writes.ts:82` runs the network push with core's `Git.exec`. That subprocess only adds `GIT_OPTIONAL_LOCKS` and `LC_ALL` (`ts/packages/core/src/git.ts:84`); it receives neither `GIT_TERMINAL_PROMPT=0` nor the default `ssh -o BatchMode=yes`. The settings used by `prepareClone`'s `bounded` calls are scoped to those children and do not carry into this push. A controlled Git wrapper confirmed both variables were unset in the push process. Rust's Desk explicitly applies `git::unattended` to its push.

A repository can fetch over public HTTPS and push through a separate SSH push URL. If that push needs a password, key passphrase or host-key confirmation, it can ask interactively even though the Desk has no way to answer. An unresolved push also holds the service's shared action queue and shutdown wait.

For conditional approval, pass the Desk's unattended authentication environment into the push itself: disable Git terminal prompts and use SSH batch mode by default, preserving an explicitly configured `GIT_SSH_COMMAND` as `bounded` does. Add a controlled subprocess regression proving the actual push receives these settings. I accept that outcome without another review; the environment change is directly visible in the diff and the regression runs in the merge-gating `ts` CI job's `bun test`.
