// Which commit is the base's tip, from Git alone. Nothing here imports or
// reads the project's `atelier.ts`, so a reader that must never run
// repository code (the server's `programs`, `findProject`, `atelier trust`)
// can use it, and no branch can choose which commit's code runs.
import { Effect } from "effect"
import { PROJECT_FILE } from "./evaluation.ts"
import { Git, GitError } from "./git.ts"

export class ConfigError extends Error {}

/** The clone has not run `atelier trust`, which the command needs. */
export class Untrusted extends ConfigError {}

/** The local Git setting that names this clone's base branch where its forge remote names none. */
export const BASE_KEY = "atelier.base"
/** The local Git setting that names this clone's forge remote, when that is not `origin`. */
export const FORGE_KEY = "atelier.forge"
const DEFAULT_REMOTE = "origin"

/** The base every reader of a repository uses. */
export interface Base {
  readonly branch: string
  readonly tip: string
  /** The remote whose default branch may name the base, and whose copy of it counts. */
  readonly remote: string
  readonly namedBy: "forge" | "clone config"
}

const decoder = new TextDecoder()

/** The value of the clone's own Git setting `key`; empty when unset. */
export function localSetting(git: Git, key: string): Effect.Effect<string, GitError> {
  const args = ["config", "--local", "--get", key]
  return Effect.gen(function* () {
    const r = yield* git.exec(args)
    // Exit 1 means the setting is absent; anything else is a config Git cannot read.
    if (r.code > 1) return yield* Effect.fail(new GitError({ args, message: r.stderr.trim() || `git config exited ${r.code}` }))
    return r.code === 0 ? decoder.decode(r.stdout).trim() : ""
  })
}

/** This clone's forge remote: the one `atelier.forge` names, else `origin`, whether or not it exists. */
export const forgeRemote = (git: Git): Effect.Effect<string, GitError> => localSetting(git, FORGE_KEY).pipe(Effect.map((r) => r || DEFAULT_REMOTE))

/** What names the base branch: the forge remote's default branch, else `atelier.base`; undefined when neither does. */
export function namedBase(git: Git): Effect.Effect<Pick<Base, "branch" | "remote" | "namedBy"> | undefined, GitError> {
  return Effect.gen(function* () {
    const remote = yield* forgeRemote(git)
    const prefix = `refs/remotes/${remote}/`
    const head = yield* git.exec(["symbolic-ref", "-q", "--no-recurse", `${prefix}HEAD`])
    const target = decoder.decode(head.stdout).trim()
    if (head.code === 0 && target.startsWith(prefix)) return { branch: target.slice(prefix.length), remote, namedBy: "forge" as const }
    const branch = yield* localSetting(git, BASE_KEY)
    return branch ? { branch, remote, namedBy: "clone config" as const } : undefined
  })
}

/**
 * Resolves the base. Its tip is the forge remote's copy, saved remote or
 * not, unless the local branch is strictly ahead of it. A ref Git cannot
 * read is an error that names it, and nothing falls back to the checkout.
 */
export function resolveBase(git: Git): Effect.Effect<Base, GitError | ConfigError> {
  return Effect.gen(function* () {
    const named = yield* namedBase(git)
    if (!named) {
      const head = yield* git.commit("HEAD")
      if (!head || (yield* git.file(head, PROJECT_FILE)) === undefined)
        return yield* Effect.fail(new ConfigError(`this is not an Atelier repository: nothing names its base, and HEAD holds no ${PROJECT_FILE}`))
      return yield* Effect.fail(new Untrusted(`nothing outside the branches names this clone's base: run \`atelier trust\` with the base branch checked out, or \`git remote set-head <remote> --auto\` if its remote has a default branch`))
    }
    return yield* baseNamed(git, named)
  })
}

/** The base `named` gives, at its tip. */
export function baseNamed(git: Git, named: Pick<Base, "branch" | "remote" | "namedBy">): Effect.Effect<Base, GitError | ConfigError> {
  return Effect.gen(function* () {
    const { branch, remote } = named
    const local = yield* git.ref(`refs/heads/${branch}`)
    const tracking = yield* git.ref(`refs/remotes/${remote}/${branch}`)
    if (!local && !tracking) return yield* Effect.fail(new ConfigError(`the base branch ${branch} (named by ${named.namedBy === "forge" ? `${remote}'s default branch` : `this clone's ${BASE_KEY}`}) does not exist in this clone`))
    const tip = !local ? tracking! : tracking && tracking !== local && !(yield* git.isAncestor(tracking, local)) ? tracking : local
    return { ...named, tip }
  })
}
