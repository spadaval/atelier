// Whether a directory has an Atelier project at all, for a reader that still
// has something to say without one (`atelier guide`). Git and `resolveBase`
// report a missing project and a broken one with the same kinds of error, so
// absence is never inferred from a failure here. It is established by looking
// everywhere a project could leave a trace and finding none, and anything on
// the way that cannot be read is an error.
import { Effect } from "effect"
import { lstatSync, realpathSync } from "node:fs"
import { dirname, join } from "node:path"
import { Git, GitError } from "./git.ts"
import { ConfigError, forgeRemote } from "./base.ts"
import { PROJECT_FILE } from "./evaluation.ts"

/** What a project keeps in its repository: any one of them is a trace of it. */
const TRACES = [PROJECT_FILE, ...["workflow.toml", "guidance", "items", "missions"].map((name) => `.atelier/${name}`)]

export type Presence =
  /** No trace of a project; `root` is the plain Git repository's checkout, or null outside Git. */
  | { readonly present: false; readonly root: string | null }
  /** Something says there is a project, whether or not it can be read. */
  | { readonly present: true; readonly evidence: string }

/** Whether `path` exists, a dangling link included. Only its absence is false: a path that cannot be examined throws. */
function exists(path: string): boolean {
  try {
    lstatSync(path)
    return true
  } catch (e) {
    const code = (e as NodeJS.ErrnoException).code
    if (code === "ENOENT" || code === "ENOTDIR") return false
    throw e
  }
}

const look = <A>(read: () => A): Effect.Effect<A, ConfigError> => Effect.try({ try: read, catch: (e) => new ConfigError(e instanceof Error ? e.message : String(e)) })

/** `dir` and its parents, below `top`, or to the filesystem's root when `top` is null. None when `dir` is not under `top`. */
const upTo = (dir: string, top: string | null) =>
  look(() => {
    const end = top === null ? null : realpathSync(top)
    const out: string[] = []
    for (let at = realpathSync(dir); at !== end; at = dirname(at)) {
      out.push(at)
      if (dirname(at) === at) return end === null ? out : []
    }
    return out
  })

const traceIn = (dir: string) => look(() => TRACES.find((t) => exists(join(dir, t))))

/**
 * Looks for an Atelier project at `dir`.
 *
 * Outside Git, a project is present when `dir` or a parent holds a trace. In
 * a Git checkout it is present when the clone's config has an `atelier.*`
 * setting, or when the checkout, HEAD, or any local or remote-tracking branch
 * holds a trace, or a directory between `dir` and the checkout's top does.
 * Every branch counts, not only the one HEAD is on: a branch
 * may have deleted the configuration its base still has, and with nothing
 * naming the base, `resolveBase` cannot tell which branch that is. A branch
 * or a remote's default branch that cannot be read is an error.
 */
export function findProject(dir: string): Effect.Effect<Presence, GitError | ConfigError> {
  return Effect.gen(function* () {
    const probe = new Git(dir)
    const args = ["rev-parse", "--show-toplevel"]
    const top = yield* probe.exec(args)
    if (top.code !== 0) {
      const failure = new GitError({ args, message: top.stderr.trim() || `git rev-parse exited ${top.code}` })
      if (!/^fatal: not a git repository/m.test(top.stderr) || process.env.GIT_DIR) return yield* Effect.fail(failure)
      // Git says the same of a damaged .git directory, which it passes over, as of none.
      for (const at of yield* upTo(dir, null)) {
        if (yield* look(() => exists(join(at, ".git")))) return yield* Effect.fail(new ConfigError(`${join(at, ".git")} exists, but Git cannot read it as a repository: ${failure.message}`))
        const trace = yield* traceIn(at)
        if (trace) return { present: true, evidence: `${join(at, trace)} exists` }
      }
      return { present: false, root: null }
    }
    const root = new TextDecoder().decode(top.stdout).trim()
    const git = new Git(root)

    const settings = ["config", "--local", "--name-only", "--get-regexp", "^atelier\\."]
    const set = yield* git.exec(settings)
    if (set.code === 0) return { present: true, evidence: `this clone's Git config sets ${new TextDecoder().decode(set.stdout).trim().split("\n")[0]}` }
    if (set.code !== 1) return yield* Effect.fail(new GitError({ args: settings, message: set.stderr.trim() || `git config exited ${set.code}` }))

    const trace = yield* traceIn(root)
    if (trace) return { present: true, evidence: `${join(root, trace)} exists` }

    const tips = new Map<string, string>()
    const head = yield* headCommit(git)
    if (head) tips.set(head, "HEAD")
    for (const prefix of ["refs/heads/", "refs/remotes/"]) for (const ref of yield* git.listRefs(prefix)) if (!tips.has(ref.target)) tips.set(ref.target, ref.name.replace(/^refs\/(heads|remotes)\//, ""))
    const found = yield* Effect.forEach(
      tips,
      ([commit, name]) =>
        git.text(["ls-tree", "-z", "--full-tree", "--name-only", commit, "--", ...TRACES]).pipe(
          Effect.map((out) => (out ? `${name} has ${out.split("\0")[0]}` : undefined)),
          Effect.mapError((e) => new GitError({ args: e.args, message: `${name} cannot be read: ${e.message}` })),
        ),
      { concurrency: 8 },
    )
    const evidence = found.find((e) => e !== undefined)
    if (evidence) return { present: true, evidence }

    // Git passes over a damaged .git directory inside another repository too, and answers for the outer one. The outer one is no project, so what lies between counts.
    for (const at of yield* upTo(dir, root)) {
      const nested = join(at, ".git")
      if (yield* look(() => exists(nested))) return yield* Effect.fail(new ConfigError(`${nested} exists, but Git passed over it and answered for the repository ${root}`))
      const trace = yield* traceIn(at)
      if (trace) return { present: true, evidence: `${join(at, trace)} exists` }
    }

    // Git leaves a remote's default branch that is gone out of its listing without a word. It names the base `resolveBase` would read, so nobody can say what that held.
    const saved = new TextDecoder().decode(yield* git.run(["remote"])).split("\n").filter(Boolean)
    for (const remote of new Set([...saved, yield* forgeRemote(git)]))
      yield* git.ref(`refs/remotes/${remote}/HEAD`).pipe(Effect.mapError((e) => new ConfigError(`${e.message}: \`git remote set-head ${remote} --auto\` names ${remote}'s default branch again`)))
    return { present: false, root }
  })
}

/** HEAD's commit, or undefined only on an unborn branch. A HEAD that names something unreadable is an error. */
function headCommit(git: Git): Effect.Effect<string | undefined, GitError> {
  return Effect.gen(function* () {
    const on = yield* git.exec(["symbolic-ref", "-q", "HEAD"])
    if (on.code === 0) return yield* git.ref(new TextDecoder().decode(on.stdout).trim())
    return (yield* git.text(["rev-parse", "--verify", "HEAD^{commit}"])).trim()
  })
}
