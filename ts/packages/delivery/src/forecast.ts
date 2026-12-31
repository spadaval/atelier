// What `merge` would run for a branch as it stands, which `status` shows on
// an approved item and `affected` prints. Ported from `forecast` in
// crates/atelier-core/src/components/select.rs. It is `select`, the one
// answer `merge` acts on, judged by the base's policy read at the base tip,
// never the branch's. Nothing here runs a check.
import { Effect } from "effect"
import type { Git, GitError, Project } from "@atelier/core"
import { ChecksUnreadable, policyOf } from "./checks.ts"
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

/** The merge policy of `project` as `merge` reads it, or why it cannot be read, which `merge` refuses on. */
export function readablePolicy(project: Project): Policy | { readonly unreadable: string } {
  try {
    return policyOf(project)
  } catch (e) {
    if (e instanceof ChecksUnreadable) return { unreadable: `the merge checks at ${project.commit.slice(0, 12)} cannot be read: ${e.message}` }
    throw e
  }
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
