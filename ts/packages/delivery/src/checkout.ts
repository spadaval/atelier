// What moving the base would destroy in the checkout that has it out. Both
// ways the base moves (the merge without a forge, and catching up with the
// forge's merge) push into this repository with
// `receive.denyCurrentBranch=updateInstead`, and Git then updates a clean
// checkout itself. It refuses a changed tracked file and an untracked file in
// the way, but overwrites a file Git ignores where the incoming tree starts
// tracking its path, as `git merge` does unless given
// `--no-overwrite-ignore`. A file Git ignores is still someone's work, so the
// move is held while one stands in the way.
import { Effect } from "effect"
import { lstatSync } from "node:fs"
import { join } from "node:path"
import { type Git, type GitError, pathNames } from "@atelier/core"

/**
 * The paths in the checkout that has `base` out which moving it from `from`
 * to `to` would overwrite or remove: a file or directory where `to` adds a
 * path `from` lacks, or a file where `to` needs a directory. Tracked work is
 * Git's to refuse; this finds what Git would not protect. Empty with no
 * checkout of the base.
 */
export function inTheWay(git: Git, base: string, from: string, to: string): Effect.Effect<string[], GitError> {
  return Effect.gen(function* () {
    const checkout = (yield* git.worktrees()).find((w) => w.branch === base)
    if (!checkout) return []
    const added = pathNames(yield* git.run(["diff", "--name-only", "-z", "--no-renames", "--diff-filter=A", from, to])).map((p) => p.path)
    const hit = new Set<string>()
    for (const path of added) {
      const parts = path.split("/")
      for (let i = 1; i <= parts.length; i++) {
        const prefix = parts.slice(0, i).join("/")
        let isDir: boolean
        try {
          isDir = lstatSync(join(checkout.path, prefix)).isDirectory()
        } catch {
          break
        }
        // The path itself, of any kind; or a file where a directory has to be.
        if (i === parts.length || !isDir) {
          hit.add(prefix)
          break
        }
      }
    }
    return [...hit].sort()
  })
}
