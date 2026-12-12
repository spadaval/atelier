// The root merge checks: read from the base's own configuration at its tip,
// never from the branch being merged, chosen by the paths the merge changes,
// and run in a detached checkout of the merge commit, so they judge exactly
// the tree that lands. Ported from crates/atelier-core/src/components
// (`selected_root_checks`, `Globs`, `root_check_problems`) and merge.rs
// (`run_named`, `run_check`, `MergedCheckout`). Which component checks a
// merge selects is `components.ts`; they run here, after the root checks.
import { Effect } from "effect"
import { existsSync, readdirSync, realpathSync, rmSync, statSync } from "node:fs"
import { join, relative, sep } from "node:path"
import { CONFIG_PATH, type ChangedPath, type Git, GitError } from "@atelier/core"
import { type CheckSpec, type Policy, type Selection, checkProblems, setupId } from "./components.ts"
import { Globs, resolve } from "./globs.ts"

/** One root merge check as `config.toml` writes it. */
export interface MergeCheck {
  /** What names it: its `name`, else its `run`. */
  readonly id: string
  readonly run: string
  /** Where it runs, from the repository's root. */
  readonly cwd: string
  readonly paths: readonly string[]
}

/** The configuration's checks do not read: the merge cannot tell what to run. */
export class ChecksUnreadable extends Error {
  readonly _tag = "ChecksUnreadable"
}

/**
 * The merge policy of the configuration `text`: whether `components` is on,
 * and its root checks in their order. A field the Rust reader does not know,
 * a name that is not a slug, an empty `run`, a `cwd` outside the repository,
 * a pattern that is not a glob, or two checks one identity names refuse
 * (`checkProblems`, as in Rust): what runs must be known before anything
 * runs.
 */
export function parsePolicy(text: string): Policy {
  let raw: unknown
  try {
    raw = Bun.TOML.parse(text)
  } catch (e) {
    throw new ChecksUnreadable(`${CONFIG_PATH} does not parse: ${(e as Error).message}`)
  }
  const components = (raw as { components?: unknown }).components ?? false
  if (typeof components !== "boolean") throw new ChecksUnreadable("components is not true or false")
  const list = (raw as { merge_check?: unknown }).merge_check
  if (list === undefined) return { components, checks: [] }
  if (!Array.isArray(list)) throw new ChecksUnreadable("merge_check is not a list of tables")
  const specs: CheckSpec[] = list.map((entry, n) => {
    const at = `merge_check ${n + 1}`
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) throw new ChecksUnreadable(`${at} is not a table`)
    const e = entry as Record<string, unknown>
    const extra = Object.keys(e).filter((k) => !["name", "run", "cwd", "paths"].includes(k))
    if (extra.length) throw new ChecksUnreadable(`${at} has fields no merge check has: ${extra.join(", ")}`)
    if (typeof e.run !== "string") throw new ChecksUnreadable(`${at} has no command to run`)
    if (e.name !== undefined && typeof e.name !== "string") throw new ChecksUnreadable(`${at}'s name is not text`)
    if (e.cwd !== undefined && typeof e.cwd !== "string") throw new ChecksUnreadable(`${at}'s cwd is not text`)
    const paths = e.paths ?? []
    if (!Array.isArray(paths) || paths.some((p) => typeof p !== "string")) throw new ChecksUnreadable(`${at}'s paths are not a list of globs`)
    return { ...(e.name !== undefined ? { name: e.name as string } : {}), run: e.run, ...(e.cwd !== undefined ? { cwd: e.cwd as string } : {}), paths: paths as string[] }
  })
  const problems = checkProblems(specs, null)
  if (problems.length) throw new ChecksUnreadable(problems.map(([field, message]) => `${field}: ${message}`).join("; "))
  return { components, checks: specs.map((c) => ({ id: c.name ?? c.run, run: c.run, cwd: resolve("", c.cwd ?? ".") as string, paths: c.paths })) }
}

/** The root checks of the configuration `text`, in its order (`parsePolicy`). */
export function parseMergeChecks(text: string): MergeCheck[] {
  return [...parsePolicy(text).checks]
}

/** Whether `path` matches one of the inclusions in `patterns` and none of its exclusions. `*` and `?` stay within a segment, `**` crosses them, as globset's do. */
export function matches(patterns: readonly string[], path: string): boolean {
  return Globs.valid(patterns).matches(path)
}

/** The checks a merge whose changed paths are `changed` runs: every check when the configuration changes, else each with no paths or a path that matches. */
export function selectChecks(checks: readonly MergeCheck[], changed: readonly ChangedPath[]): { selected: MergeCheck[]; skipped: MergeCheck[] } {
  const all = changed.some((p) => p.path === CONFIG_PATH)
  const selected: MergeCheck[] = []
  const skipped: MergeCheck[] = []
  for (const c of checks) (all || !c.paths.length || changed.some((p) => matches(c.paths, p.path)) ? selected : skipped).push(c)
  return { selected, skipped }
}

/** What became of one check. */
export interface CheckOutcome {
  readonly id: string
  readonly run: string
  readonly passed: boolean
  /** A component's setup command, named `<component>:setup`. */
  readonly setup?: true
  /** Not run, since this setup of its component failed; `passed` is false. */
  readonly notRun?: string
  /** How it failed: its exit status, or why it could not run there. */
  readonly how?: string
  /** The last 20 lines of its output, when it failed. */
  readonly tail?: string
}

const MERGE_DIR = "atelier-next-merge-"

/** Whether the process `pid` is alive on this host. */
export function alive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "EPERM"
  }
}

/** The repository's common Git directory, which every worktree shares. */
export function commonDir(git: Git): Effect.Effect<string, GitError> {
  return git.text(["rev-parse", "--path-format=absolute", "--git-common-dir"]).pipe(Effect.map((s) => s.trim()))
}

/**
 * Removes the merge checkouts that merges killed during their checks left,
 * each named for a process that is gone. Run under the merge lock.
 */
export function sweep(git: Git, common: string): Effect.Effect<string[], GitError> {
  return Effect.gen(function* () {
    const removed: string[] = []
    for (const w of yield* git.worktrees()) {
      const name = w.path.slice(common.length + 1)
      if (!w.path.startsWith(common + sep) || !name.startsWith(MERGE_DIR) || w.branch !== null) continue
      const pid = Number(name.slice(MERGE_DIR.length))
      if (!Number.isInteger(pid) || alive(pid)) continue
      yield* git.run(["worktree", "remove", "--force", "--", w.path])
      removed.push(w.path)
    }
    yield* git.run(["worktree", "prune"])
    // A directory a killed `worktree add` left without registering it.
    if (existsSync(common))
      for (const name of readdirSync(common))
        if (name.startsWith(MERGE_DIR) && !alive(Number(name.slice(MERGE_DIR.length)))) rmSync(join(common, name), { recursive: true, force: true })
    return removed
  })
}

/** Runs `run` with `sh -c` in `dir`; its exit status and the end of its output. */
async function runOne(dir: string, run: string): Promise<{ code: number; tail: string }> {
  const p = Bun.spawn(["sh", "-c", run], { cwd: dir, stdin: "ignore", stdout: "pipe", stderr: "pipe" })
  const [out, err, code] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text(), p.exited])
  const lines = (out + err).split("\n").filter((l, i, a) => l || i < a.length - 1)
  return { code, tail: lines.slice(-20).join("\n") }
}

/** Runs one check in the checkout at `path`, inside it, in its directory; one whose directory is missing or leads outside fails without running. */
function runIn(path: string, inside: string, c: { id: string; run: string; cwd: string }, setup: boolean) {
  return Effect.gen(function* () {
    const base = { id: c.id, run: c.run, ...(setup ? { setup: true as const } : {}) }
    let real: string | undefined
    try {
      real = realpathSync(join(path, c.cwd))
    } catch {
      real = undefined
    }
    if (!real || !statSync(real).isDirectory()) return { ...base, passed: false, how: `its directory ${c.cwd || "."} is not in the merged tree` }
    if (relative(inside, real).startsWith("..")) return { ...base, passed: false, how: `its directory ${c.cwd} leads outside the merged tree` }
    const r = yield* Effect.promise(() => runOne(real, c.run))
    return r.code === 0 ? { ...base, passed: true } : { ...base, passed: false, how: `exit ${r.code}`, tail: r.tail }
  })
}

/** Runs `body` with a detached checkout of `commit` made in the Git directory, outside every working tree, and removes it afterwards. */
function inCheckout<A>(git: Git, commit: string, body: (path: string, inside: string) => Effect.Effect<A, GitError>): Effect.Effect<A, GitError> {
  return Effect.gen(function* () {
    const common = yield* commonDir(git)
    const path = join(common, `${MERGE_DIR}${process.pid}`)
    yield* git.run(["-c", "core.hooksPath=/dev/null", "worktree", "add", "--quiet", "--detach", path, commit])
    return yield* Effect.suspend(() => body(path, realpathSync(path))).pipe(Effect.ensuring(git.run(["worktree", "remove", "--force", "--", path]).pipe(Effect.ignore)))
  })
}

/**
 * Runs `checks` in order in a detached checkout of `commit` made in the Git
 * directory, outside every working tree, and removes it afterwards. A check
 * whose directory is missing or leads outside the checkout fails without
 * running.
 */
export function runChecks(git: Git, commit: string, checks: readonly MergeCheck[]): Effect.Effect<CheckOutcome[], GitError> {
  if (!checks.length) return Effect.succeed([])
  return inCheckout(git, commit, (path, inside) => Effect.forEach(checks, (c) => runIn(path, inside, c, false)))
}

/**
 * Runs what `selection` selected on one detached checkout of `commit`: the
 * root checks in the config's order, then each component by name, its
 * `setup` commands once in its directory and then its checks. A setup that
 * fails stops its component's checks, which are recorded as not run. With
 * nothing selected, no checkout is made.
 */
export function runSelection(git: Git, commit: string, selection: Selection): Effect.Effect<CheckOutcome[], GitError> {
  if (!selection.root.length && !selection.components.length) return Effect.succeed([])
  return inCheckout(git, commit, (path, inside) =>
    Effect.gen(function* () {
      const out: CheckOutcome[] = []
      for (const c of selection.root) out.push(yield* runIn(path, inside, c, false))
      for (const component of selection.components) {
        let failed: string | undefined
        for (const run of component.setup) {
          const o = yield* runIn(path, inside, { id: setupId(component.name), run, cwd: component.dir }, true)
          if (!o.passed) {
            out.push(o)
            failed = o.id
            break
          }
        }
        for (const c of component.checks) out.push(failed ? { id: c.id, run: c.run, passed: false, notRun: failed } : yield* runIn(path, inside, c, false))
      }
      return out
    }),
  )
}

export { GitError }
