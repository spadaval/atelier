// Whether a commit's `atelier.ts` may be run here. Every reader of a project
// asks here, and nothing else decides.
import { Effect } from "effect"
import { BASE_KEY, type Base, ConfigError, Untrusted, baseNamed, forgeRemote, localSetting, namedBase, resolveBase } from "./base.ts"
import { PROJECT_FILE } from "./evaluation.ts"
import { Git, GitError } from "./git.ts"

/** The local Git setting that says this clone trusts its base's `atelier.ts`. A committed file never sets it. */
export const TRUST_KEY = "atelier.trust"
/** Trusts it for one process, as CI does: `ATELIER_TRUST_EXTENSIONS=1`. */
export const TRUST_ENV = "ATELIER_TRUST_EXTENSIONS"

export type Env = Readonly<Record<string, string | undefined>>

/** Whether this clone runs its project's code, and what says so. An older `atelier trust` wrote the slug, which counts as any value does. */
export function trusted(git: Git, env: Env): Effect.Effect<{ trusted: boolean; by: "config" | "environment" | null }, GitError> {
  return Effect.gen(function* () {
    if (env[TRUST_ENV] === "1") return { trusted: true, by: "environment" as const }
    const value = yield* localSetting(git, TRUST_KEY)
    return value && value !== "false" ? { trusted: true, by: "config" as const } : { trusted: false, by: null }
  })
}

/**
 * Succeeds when `commit`'s `atelier.ts` may be run with the caller's
 * privileges. `commit` is the base's tip, or a revision the caller named to
 * be read as the base (`--at`, `affected <base>`). What a branch, a merged
 * tree, the index or a checkout declares is `mayRunChange`'s.
 */
export function mayRun(git: Git, commit: string, env: Env): Effect.Effect<void, GitError | ConfigError> {
  return Effect.gen(function* () {
    if ((yield* trusted(git, env)).trusted) return
    if ((yield* git.file(commit, PROJECT_FILE)) === undefined) return yield* Effect.fail(noProject(commit))
    return yield* Effect.fail(new Untrusted(`this clone has not trusted ${PROJECT_FILE}, so none of it was run: read it at ${commit.slice(0, 12)}, then run \`atelier trust\``))
  })
}

/** A project whose handlers may not run, since it was not read at the base's tip, or since nothing says what that is. */
export class NotTheBase extends ConfigError {}

/**
 * Succeeds when the handlers of the project at `commit` may run: in a trusted
 * clone, and at the base's tip alone. A validator judges a change, so neither
 * a branch's nor an older base's may stand in for it.
 */
export function mayRunHandlers(git: Git, commit: string, env: Env): Effect.Effect<void, GitError | ConfigError> {
  return Effect.gen(function* () {
    const base = yield* resolveBase(git).pipe(Effect.mapError((e) => (e instanceof GitError ? e : new NotTheBase(e.message))))
    if (commit !== base.tip) return yield* Effect.fail(new NotTheBase(`the policy was read at ${commit.slice(0, 12)}, which is not the tip of ${base.branch} (${base.tip.slice(0, 12)})`))
    yield* mayRun(git, commit, env)
  })
}

/**
 * Succeeds when the `atelier.ts` a change declares (`where` names the change)
 * may be run, to read what it declares. Trusting a clone trusts its branches'
 * policy files too: such a file runs with the caller's privileges, and nothing
 * confines it. Only `declaredIn` asks.
 */
export function mayRunChange(git: Git, where: string, env: Env): Effect.Effect<void, GitError | ConfigError> {
  return Effect.gen(function* () {
    if (!(yield* trusted(git, env)).trusted) return yield* Effect.fail(new Untrusted(`this clone has not trusted ${PROJECT_FILE}, so none of it was run ${where}: run \`atelier trust\``))
  })
}

export const noProject = (commit: string) => new ConfigError(`${commit.slice(0, 12)} has no ${PROJECT_FILE}: this is not an Atelier repository there`)

/**
 * Records in this clone's Git config that it trusts its base's `atelier.ts`,
 * without running it. Where nothing names the base, the branch `dir` has out
 * is recorded as the base, and `recorded` says so.
 */
export function trust(git: Git): Effect.Effect<{ base: Base; recorded: boolean }, GitError | ConfigError> {
  return Effect.gen(function* () {
    let named = yield* namedBase(git)
    const recorded = !named
    if (!named) {
      const on = yield* git.exec(["symbolic-ref", "-q", "--short", "HEAD"])
      if (on.code !== 0) return yield* Effect.fail(new ConfigError("nothing names this clone's base, and this checkout has no branch out: run `atelier trust` with the base branch checked out"))
      const branch = new TextDecoder().decode(on.stdout).trim()
      const tip = yield* git.ref(`refs/heads/${branch}`)
      if (!tip || (yield* git.file(tip, PROJECT_FILE)) === undefined)
        return yield* Effect.fail(new ConfigError(`nothing names this clone's base, and the branch checked out, ${branch}, holds no ${PROJECT_FILE}: run \`atelier trust\` with the base branch checked out`))
      named = { branch, remote: yield* forgeRemote(git), namedBy: "clone config" }
    }
    const base = yield* baseNamed(git, named)
    if ((yield* git.file(base.tip, PROJECT_FILE)) === undefined) return yield* Effect.fail(noProject(base.tip))
    if (recorded) yield* git.text(["config", "--local", BASE_KEY, base.branch])
    yield* git.text(["config", "--local", TRUST_KEY, "true"])
    return { base, recorded }
  })
}

/** Takes the trust back. It reads nothing of the project, so it works whatever state that is in. */
export function revokeTrust(git: Git): Effect.Effect<void, GitError> {
  return Effect.gen(function* () {
    const args = ["config", "--local", "--unset-all", TRUST_KEY]
    const r = yield* git.exec(args)
    // Exit 5 means the setting was already absent; anything else is a failed write.
    if (r.code !== 0 && r.code !== 5) return yield* Effect.fail(new GitError({ args, message: r.stderr.trim() || `git config exited ${r.code}` }))
  })
}
