// The lock that serialises merges in a clone: a file in the Git directory
// every worktree shares, holding the owner's process ID. The file appears
// whole: the ID is written to a file of the owner's own, which is then linked
// into place, and the link fails if a lock is there. So a lock never lacks
// its owner, and one that does (empty or garbled, as a killed writer of an
// older version left) has none and is taken over, as is a lock whose process
// is gone; a live one is waited for, then refused.
import { Effect } from "effect"
import { linkSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import type { Git, GitError } from "@atelier/core"
import { alive, commonDir } from "./checks.ts"

export const LOCK_FILE = "atelier-next-merge.lock"

/** Another live merge holds the lock. */
export class Locked extends Error {
  readonly _tag = "Locked"
}

function take(path: string): boolean {
  const mine = `${path}.${process.pid}`
  writeFileSync(mine, String(process.pid), { mode: 0o600 })
  try {
    linkSync(mine, path)
    return true
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "EEXIST") return false
    throw e
  } finally {
    try {
      unlinkSync(mine)
    } catch {}
  }
}

/** The text of the file at `path`, or undefined when there is none. */
function read(path: string): string | undefined {
  try {
    return readFileSync(path, "utf8")
  } catch {
    return undefined
  }
}

/**
 * Removes the ownerless lock at `path`, whose text was `seen`. It is moved
 * aside first and checked there, so a lock a live merge took meanwhile is put
 * back rather than removed.
 */
function clear(path: string, seen: string) {
  const aside = `${path}.stale-${process.pid}-${Date.now()}`
  try {
    renameSync(path, aside)
  } catch {
    return // Gone already.
  }
  if (read(aside) !== seen) {
    try {
      linkSync(aside, path)
    } catch {}
  }
  try {
    unlinkSync(aside)
  } catch {}
}

/** Runs `body` holding the merge lock of `git`'s repository, waiting up to `waitMs` for another merge. */
export function withLock<A, E, R>(git: Git, body: Effect.Effect<A, E, R>, waitMs = 60_000): Effect.Effect<A, E | GitError | Locked, R> {
  return Effect.gen(function* () {
    const path = join(yield* commonDir(git), LOCK_FILE)
    const until = Date.now() + waitMs
    for (;;) {
      if (take(path)) break
      const seen = read(path)
      if (seen === undefined) continue // Released between the two reads.
      const pid = /^[1-9][0-9]*$/.test(seen.trim()) ? Number(seen.trim()) : NaN
      // A lock with no live owner is what a killed merge left.
      if (Number.isNaN(pid) || !alive(pid)) {
        clear(path, seen)
        continue
      }
      if (Date.now() > until) return yield* Effect.fail(new Locked(`another merge (process ${pid}) holds ${path}; run the merge again once it ends`))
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
