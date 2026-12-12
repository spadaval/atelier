// The lock that serialises merges in a clone: an exclusive `flock` on a file
// in the Git directory every worktree shares, the same file the installed
// Rust tool locks, so the two never merge at once either. The operating
// system releases it when its holder ends, killed or not, so there is no
// stale lock to judge or remove: what the file says never decides who holds
// it. The holder writes its process ID there only so a waiting merge can
// name it.
import { Effect } from "effect"
import { dlopen, FFIType } from "bun:ffi"
import { closeSync, ftruncateSync, openSync, readFileSync, writeSync } from "node:fs"
import { join } from "node:path"
import type { Git, GitError } from "@atelier/core"
import { commonDir } from "./checks.ts"

export const LOCK_FILE = "atelier-merge.lock"

/** Another live merge holds the lock. */
export class Locked extends Error {
  readonly _tag = "Locked"
}

const LOCK_EX = 2
const LOCK_NB = 4
let libc: { flock: (fd: number, op: number) => number } | undefined
function flock(fd: number, op: number): number {
  libc ??= dlopen(process.platform === "darwin" ? "libSystem.B.dylib" : "libc.so.6", { flock: { args: [FFIType.i32, FFIType.i32], returns: FFIType.i32 } }).symbols
  return libc.flock(fd, op)
}

/**
 * Takes the lock at `path` without waiting: an open file descriptor that
 * holds it until closed, or undefined while another holds it. Each call
 * opens the file anew, so two calls in one process exclude each other too.
 */
export function tryLock(path: string): number | undefined {
  const fd = openSync(path, "a+", 0o600)
  if (flock(fd, LOCK_EX | LOCK_NB) === 0) {
    ftruncateSync(fd, 0)
    writeSync(fd, String(process.pid))
    return fd
  }
  closeSync(fd)
  return undefined
}

/** The path of the merge lock of `git`'s repository. */
export function lockPath(git: Git): Effect.Effect<string, GitError> {
  return commonDir(git).pipe(Effect.map((d) => join(d, LOCK_FILE)))
}

/** Runs `body` holding the merge lock of `git`'s repository, waiting up to `waitMs` for another merge. */
export function withLock<A, E, R>(git: Git, body: Effect.Effect<A, E, R>, waitMs = 60_000): Effect.Effect<A, E | GitError | Locked, R> {
  return Effect.gen(function* () {
    const path = yield* lockPath(git)
    const until = Date.now() + waitMs
    let fd: number | undefined
    while ((fd = tryLock(path)) === undefined) {
      if (Date.now() > until) {
        let who = ""
        try {
          who = readFileSync(path, "utf8").trim()
        } catch {}
        return yield* Effect.fail(new Locked(`another merge${/^[1-9][0-9]*$/.test(who) ? ` (process ${who})` : ""} holds ${path}; run the merge again once it ends`))
      }
      yield* Effect.sleep(200)
    }
    const held = fd
    return yield* body.pipe(
      Effect.ensuring(
        Effect.sync(() => {
          try {
            ftruncateSync(held, 0)
          } catch {}
          closeSync(held)
        }),
      ),
    )
  })
}
