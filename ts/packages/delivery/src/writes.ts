// What the Desk writes to the forge (atelier-femt): the push of a record
// change an action committed in the Desk's own clone, and the close of a
// stopped plan's pull request. The Desk defines the interface it calls
// (`ForgeWrites`, re-exported by `@atelier/server`'s forge.ts); this is its
// implementation on delivery's forge adapter, so the Desk and `merge` reach
// the forge the same way: Git for refs, core's `Forge` for pull requests.
//
// Nothing here keeps a record of what it meant to do. A push either moves
// the forge's branch from the tip the clone read to the commit core wrote,
// or changes nothing; a close either closes the open pull request or says
// why it did not. The Desk's next action reads Git and the forge again.
import { Effect } from "effect"
import { type Config, type Forge, Git, GitHubForge } from "@atelier/core"
import { ask, forgeOf, LOCKED_ANSWER, until } from "./forge.ts"

/** A push the forge's remote refused, or one this side would not make. Nothing was published. */
export class PushRefused extends Error {}

/** The pull request could not be found or closed. Whatever was pushed stands. */
export class CloseFailed extends Error {}

/** What the Desk's actions write to the forge. */
export interface ForgeWrites {
  /**
   * Pushes `commit` from the clone `dir` to `branch` on `remote`, leased on
   * the remote's branch being at `from`, or absent when `from` is null, and
   * never forcing: `commit` must descend from `from`. Rejects with
   * `PushRefused`, having changed nothing, when the lease is lost (the
   * branch moved, appeared or was deleted on the remote since the clone
   * fetched it) or the remote refuses.
   */
  push(dir: string, remote: string, branch: string, from: string | null, commit: string): Promise<void>
  /**
   * Closes the open pull request from `branch` into the base `config`
   * names, on the forge `config` names, with `comment`, read from the clone
   * `dir`. Resolves with its number, or null when the branch has no open
   * pull request. Rejects with `CloseFailed` when the forge cannot be named,
   * asked or made to close it.
   */
  closePullRequest(dir: string, config: Config, branch: string, comment: string): Promise<number | null>
}

const short = (commit: string) => commit.slice(0, 12)

/** A push with no one to answer it: no terminal prompt, and SSH in batch mode unless the environment names its own SSH command. */
export const unattended = (): Record<string, string> => ({ GIT_TERMINAL_PROMPT: "0", GIT_SSH_COMMAND: process.env.GIT_SSH_COMMAND ?? "ssh -o BatchMode=yes" })

/** Runs `effect`; a failure of any kind rejects with `fail` of its message, unless it is already `kind`. */
async function settle<A>(effect: Effect.Effect<A, unknown>, kind: typeof PushRefused | typeof CloseFailed): Promise<A> {
  const r = await Effect.runPromise(Effect.result(effect))
  if (r._tag === "Success") return r.success
  const e = r.failure
  if (e instanceof kind) throw e
  throw new kind(e instanceof Error ? e.message : String(e))
}

/** Why a porcelain push of `branch` was refused, in the reader's words. */
function pushRefusal(branch: string, remote: string, from: string | null, out: string): string {
  if (/stale info/.test(out))
    return from
      ? `${branch} on ${remote} is no longer at ${short(from)}, where the Desk read it, so the push was refused`
      : `${branch} appeared on ${remote} after the Desk read it, so the push was refused`
  if (/\[rejected\]|non-fast-forward|fetch first/.test(out)) return `${remote} has commits on ${branch} the Desk did not read, so the push was refused`
  const said = out
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .join(" ")
  return `${remote} refused the push of ${branch}: ${said || "git push failed"}`
}

/**
 * The forge writes the Desk publishes through: Git pushes to the forge's
 * remote, and `forge`, GitHub through `gh` when absent, for pull requests.
 */
export function forgeWrites(forge?: Forge): ForgeWrites {
  const f = forge ?? new GitHubForge()
  return {
    push: (dir, remote, branch, from, commit) => {
      const git = new Git(dir)
      return settle(
        Effect.gen(function* () {
          // A lease alone would let a non-fast-forward through; the Desk only ever adds a commit.
          if (from && !(yield* git.isAncestor(from, commit))) return yield* Effect.fail(new PushRefused(`${short(commit)} does not descend from ${short(from)}, where ${branch} was read, so the Desk does not push it`))
          const r = yield* git.exec(["push", "--porcelain", `--force-with-lease=refs/heads/${branch}:${from ?? ""}`, "--end-of-options", remote, `${commit}:refs/heads/${branch}`], undefined, unattended())
          if (r.code !== 0) return yield* Effect.fail(new PushRefused(pushRefusal(branch, remote, from, new TextDecoder().decode(r.stdout) + r.stderr)))
          // The clone's tracking ref follows, as a push from a checkout's does.
          yield* git.exec(["update-ref", `refs/remotes/${remote}/${branch}`, commit])
        }),
        PushRefused,
      )
    },
    closePullRequest: async (dir, config, branch, comment) => {
      const at = await settle(
        forgeOf(new Git(dir), config, f).pipe(Effect.mapError((e) => new CloseFailed("conditions" in e ? e.conditions.map((c) => c.message).join("; ") : e.message))),
        CloseFailed,
      )
      const pull = await Effect.runPromise(ask(() => at.forge.openPullRequest(until(at.repo, LOCKED_ANSWER), branch, config.baseBranch)))
      if (!pull.ok) throw new CloseFailed(`could not read ${branch}'s pull request: ${pull.error}`)
      if (!pull.value) return null
      const number = pull.value.number
      const closed = await Effect.runPromise(ask(() => at.forge.closePullRequest(until(at.repo, LOCKED_ANSWER), number, comment)))
      if (!closed.ok) throw new CloseFailed(`could not close pull request #${number}: ${closed.error}`)
      return number
    },
  }
}
