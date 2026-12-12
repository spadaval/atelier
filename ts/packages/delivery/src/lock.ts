// The lock that serialises merges in a clone: a file in the Git directory
// every worktree shares, created exclusively and holding the owner's process
// ID. A lock whose process is gone, as after a merge was killed, is taken
// over; a live one is waited for, then refused.
import { Effect } from "effect"
import { closeSync, openSync, readFileSync, unlinkSync, writeSync } from "node:fs"
import { join } from "node:path"
import type { Git, GitError } from "@atelier/core"
import { alive, commonDir } from "./checks.ts"

export const LOCK_FILE = "atelier-next-merge.lock"

/** Another live merge holds the lock. */
export class Locked extends Error {
  readonly _tag = "Locked"
}

function take(path: string): boolean {
  try {
    const fd = openSync(path, "wx", 0o600)
    writeSync(fd, String(process.pid))
    closeSync(fd)
    return true
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "EEXIST") return false
    throw e
  }
}

/** Runs `body` holding the merge lock of `git`'s repository, waiting up to `waitMs` for another merge. */
export function withLock<A, E, R>(git: Git, body: Effect.Effect<A, E, R>, waitMs = 60_000): Effect.Effect<A, E | GitError | Locked, R> {
  return Effect.gen(function* () {
    const path = join(yield* commonDir(git), LOCK_FILE)
    const until = Date.now() + waitMs
    for (;;) {
      if (take(path)) break
      let pid = NaN
      try {
        pid = Number(readFileSync(path, "utf8").trim())
      } catch {
        continue // Released between the two reads.
      }
      // A file with no live owner is what a killed merge left; one being
      // written right now holds no pid yet, and is waited for.
      if (Number.isInteger(pid) && pid > 0 && !alive(pid)) {
        try {
          unlinkSync(path)
        } catch {}
        continue
      }
      if (Date.now() > until) return yield* Effect.fail(new Locked(`another merge (process ${Number.isInteger(pid) ? pid : "unknown"}) holds ${path}; run the merge again once it ends`))
      yield* Effect.sleep(200)
    }
    return yield* body.pipe(
      Effect.ensuring(
        Effect.sync(() => {
          try {
            if (readFileSync(path, "utf8").trim() === String(process.pid)) unlinkSync(path)
          } catch {}
        }),
      ),
    )
  })
}
