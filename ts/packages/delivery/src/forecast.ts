// What `merge` would run for a branch as it stands, which `status` shows on
// an approved item and `affected` prints. Ported from `forecast` in
// crates/atelier-core/src/components/select.rs. It is `select`, the one
// answer `merge` acts on, judged by the base's policy read at the base tip,
// never the branch's. Nothing here runs a check.
import { Effect } from "effect"
import { CONFIG_PATH, type Git, GitError } from "@atelier/core"
import { ChecksUnreadable, parsePolicy } from "./checks.ts"
import { type Invalid, type Policy, type Selection, select } from "./components.ts"
import { mergeTree } from "./merge.ts"

/** What a merge of a branch would select, and from which comparison. */
export interface Forecast {
  readonly selection: Selection | Invalid
  /**
   * The branch does not merge cleanly into the base, so the selection is
   * from the changes it made since it forked, with its own descriptors.
   */
  readonly conflicts: boolean
}

/**
 * The merge policy at the base tip `baseTip`, as `merge` reads it: the
 * policy, or why it cannot be read, which `merge` refuses on.
 */
export function basePolicy(git: Git, baseTip: string): Effect.Effect<Policy | { readonly unreadable: string }, GitError> {
  return Effect.gen(function* () {
    const text = yield* git.file(baseTip, CONFIG_PATH)
    if (text === undefined) return { unreadable: `the base at ${baseTip.slice(0, 12)} has no ${CONFIG_PATH}` }
    try {
      return parsePolicy(text)
    } catch (e) {
      if (e instanceof ChecksUnreadable) return { unreadable: `the base's merge checks cannot be read: ${e.message}` }
      throw e
    }
  })
}

/**
 * What `merge` would run for the branch at `head` merged into the base at
 * `baseTip`, whose policy is `policy`: a virtual merge selected as `select`
 * selects the real one, so a change the base made since the branch forked
 * counts for neither. Where the branch does not merge cleanly, the changes
 * it made since it forked, with its own descriptors. A diff or merge that
 * fails is an error, never an empty forecast.
 */
export function forecast(git: Git, policy: Policy, baseTip: string, head: string): Effect.Effect<Forecast, GitError> {
  return Effect.gen(function* () {
    const merged = yield* mergeTree(git, baseTip, head)
    if (merged.tree !== null) return { selection: yield* select(git, policy, baseTip, merged.tree, yield* git.changedPaths(baseTip, merged.tree)), conflicts: false }
    const fork = (yield* git.text(["merge-base", baseTip, head])).trim()
    return { selection: yield* select(git, policy, baseTip, head, yield* git.changedPaths(fork, head)), conflicts: true }
  })
}
