// The merge commits this clone's `merge` made, so the pre-push hook can let
// a base with no forge publish them and nothing else (atelier-09av).
//
// Without a forge, `merge` moves only the local base, and publishing it is a
// plain `git push` of the base, which the pre-push hook judges. The Rust tool
// passed each new commit on the base's first-parent line that had two parents
// and an `Atelier-Merge:` trailer, which `git merge --no-ff` with a typed
// message also makes. Here `merge` writes each merge commit's ID, under its
// lock and before it moves the base, to a file in the clone's common Git
// directory, which every worktree shares and no push or fetch carries. The
// hook passes a commit only when that file names it, so a merge made by hand
// is refused whatever its message says. Writing that file by hand passes the
// hook, as `--no-verify` does; the hooks guard against mistakes, and a
// deliberate bypass stays visible on the base as a merge Atelier never made.
import { Effect } from "effect"
import { appendFileSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import type { Git, GitError } from "@atelier/core"
import { commonDir } from "./checks.ts"

export const LANDED_FILE = "atelier-merged"

const path = (git: Git) => commonDir(git).pipe(Effect.map((d) => join(d, LANDED_FILE)))

const read = (file: string): string[] => {
  try {
    return readFileSync(file, "utf8").split("\n").filter(Boolean)
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return []
    throw e
  }
}

/** Records `commit` as a merge this clone's `merge` made. Called under the merge lock. */
export function recordLanded(git: Git, commit: string): Effect.Effect<void, GitError | Error> {
  return path(git).pipe(Effect.flatMap((file) => Effect.try({ try: () => appendFileSync(file, `${commit}\n`), catch: (e) => new Error(`the merge could not be recorded in ${file}: ${(e as Error).message}`) })))
}

/** Takes back the record of `commit`, a merge that did not land. Called under the merge lock. */
export function forgetLanded(git: Git, commit: string): Effect.Effect<void, GitError | Error> {
  return path(git).pipe(
    Effect.flatMap((file) =>
      Effect.try({
        try: () => {
          const kept = read(file).filter((l) => l !== commit)
          writeFileSync(file, kept.map((l) => `${l}\n`).join(""))
        },
        catch: (e) => new Error(`the record of a merge that did not land could not be taken out of ${file}: ${(e as Error).message}`),
      }),
    ),
  )
}

/** The merge commits this clone's `merge` made. */
export function landedMerges(git: Git): Effect.Effect<ReadonlySet<string>, GitError | Error> {
  return path(git).pipe(Effect.flatMap((file) => Effect.try({ try: () => new Set(read(file)), catch: (e) => new Error(`${file} could not be read: ${(e as Error).message}`) })))
}
