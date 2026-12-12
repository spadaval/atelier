// Pushing a branch to the forge's remote: never forcing, so a push that
// would drop a commit someone else pushed is refused by Git, and with the
// repository's own pre-push hook run as for any push.
import { Effect } from "effect"
import type { Git } from "@atelier/core"

export type Pushed = { readonly pushed: true; readonly remote: string; readonly branch: string; readonly commit: string } | { readonly pushed: false; readonly remote: string; readonly branch: string; readonly reason: string }

/** Pushes `commit` to `branch` on `remote`, unless the remote's copy is that commit already. */
export function pushBranch(git: Git, remote: string, branch: string, commit: string): Effect.Effect<Pushed> {
  return Effect.gen(function* () {
    const r = yield* git.exec(["push", "--quiet", "--porcelain", remote, `${commit}:refs/heads/${branch}`])
    if (r.code !== 0) return { pushed: false as const, remote, branch, reason: r.stderr.trim() || `git push exited ${r.code}` }
    return { pushed: true as const, remote, branch, commit }
  }).pipe(Effect.catch((e) => Effect.succeed({ pushed: false as const, remote, branch, reason: String((e as Error).message ?? e) })))
}
