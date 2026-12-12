// What moving the base would destroy in the checkout that has it out. Both
// ways the base moves (the merge without a forge, and catching up with the
// forge's merge) push into this repository with
// `receive.denyCurrentBranch=updateInstead`, and Git then updates a clean
// checkout itself. It refuses a changed tracked file and an untracked file in
// the way, but overwrites a file Git ignores where the incoming tree starts
// tracking its path, as `git merge` does unless given
// `--no-overwrite-ignore`. A file Git ignores is still someone's work, so the
// move is held while one stands in the way.
//
// Git names what is untracked or ignored, and what the move changes, as
// bytes: a name need not be UTF-8, so the two are compared byte for byte and
// only shown escaped. Tracked files are Git's own to replace.
import { Effect } from "effect"
import { Git, type GitError, pathNames } from "@atelier/core"

/** NUL-separated names as byte strings (one character per byte), so names that are not UTF-8 compare exactly. */
const names = (out: Uint8Array) => Buffer.from(out).toString("latin1").split("\0").filter(Boolean)

/**
 * The untracked or ignored paths in the checkout that has `base` out which
 * moving it from `from` to `to` would overwrite or remove: one the move adds
 * a file at, one where the move needs a directory, and one inside a directory
 * the move turns into a file. Each is shown as `pathNames` shows it. Empty
 * with no checkout of the base.
 */
export function inTheWay(git: Git, base: string, from: string, to: string): Effect.Effect<string[], GitError> {
  return Effect.gen(function* () {
    const checkout = (yield* git.worktrees()).find((w) => w.branch === base)
    if (!checkout) return []
    const changed = names(yield* git.run(["diff", "--name-only", "-z", "--no-renames", from, to]))
    if (!changed.length) return []
    // Every untracked and ignored file, one by one, even inside an ignored
    // directory. A nested repository is still one entry, its directory, which
    // Git names with a trailing slash; the slash goes, so what the merge brings
    // under it is found.
    const status = names(yield* new Git(checkout.path).run(["status", "--porcelain=v1", "-z", "--ignored=traditional", "--untracked-files=all"]))
    const loose = status.filter((row) => row.startsWith("?? ") || row.startsWith("!! ")).map((row) => row.slice(3).replace(/\/+$/, ""))
    const hit = loose.filter((u) => changed.some((c) => c === u || c.startsWith(u + "/") || u.startsWith(c + "/")))
    return hit.map((u) => pathNames(Buffer.from(u + "\0", "latin1"))[0]!.path).sort()
  })
}
