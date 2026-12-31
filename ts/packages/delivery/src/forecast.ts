// What `merge` would run for a branch as it stands, which `status` shows on
// an approved item and `affected` prints. It is `select`, the one
// answer `merge` acts on, judged by the base's policy read at the base tip,
// never the branch's. Nothing here runs a check.
import { Effect } from "effect"
import { type Env, type Git, type GitError, type Project, treeFiles } from "@atelier/core"
import { ChecksUnreadable, type Policy, policyOf } from "./checks.ts"
import { type Invalid, type Selection, select } from "./components.ts"
import { mergeTree } from "./merge.ts"

/** What a merge of a branch would select, and from which comparison. */
export interface Forecast {
  readonly selection: Selection | Invalid
  /**
   * The branch does not merge cleanly into the base, so the selection is
   * from the changes it made since it forked, with the components it declares.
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
 * What `merge` would run for `branch`, at `head`, merged into the base whose
 * policy is `policy`: a virtual merge selected as `select` selects the real
 * one, so a change the base made since the branch forked counts for neither.
 * Where the branch does not merge cleanly, the changes it made since it
 * forked, with the components it declares. A diff or merge that fails is an
 * error, never an empty forecast.
 */
export function forecast(git: Git, policy: Policy, branch: string, head: string, env: Env): Effect.Effect<Forecast, GitError> {
  return Effect.gen(function* () {
    const { project } = policy
    const merged = yield* mergeTree(git, project.commit, head)
    if (merged.tree !== null)
      return { selection: yield* select(git, policy, treeFiles(git, merged.tree, `on ${branch} merged into ${project.config.baseBranch}`), yield* git.changedPaths(project.commit, merged.tree), env), conflicts: false }
    const fork = (yield* git.text(["merge-base", project.commit, head])).trim()
    return { selection: yield* select(git, policy, treeFiles(git, head, `on ${branch}`), yield* git.changedPaths(fork, head), env), conflicts: true }
  })
}
