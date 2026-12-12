// The root merge checks: read from the base's own configuration at its tip,
// never from the branch being merged, chosen by the paths the merge changes,
// and run in a detached checkout of the merge commit, so they judge exactly
// the tree that lands. Ported from crates/atelier-core/src/components
// (`selected_root_checks`, `Globs`, `root_check_problems`) and merge.rs
// (`run_named`, `run_check`, `MergedCheckout`). Component checks are not
// ported here.
import { Effect } from "effect"
import { existsSync, readdirSync, realpathSync, rmSync, statSync } from "node:fs"
import { join, relative, sep } from "node:path"
import { CONFIG_PATH, type ChangedPath, type Git, GitError } from "@atelier/core"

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

const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/

/** `path` resolved from the root, or why it leaves the repository. */
function resolve(path: string): string {
  if (!path) throw new ChecksUnreadable("a cwd is empty")
  if (path.startsWith("/")) throw new ChecksUnreadable(`cwd \`${path}\` starts with /: give it from the repository's root`)
  const parts: string[] = []
  for (const p of path.split("/")) {
    if (p === "" || p === ".") continue
    if (p === "..") {
      if (!parts.length) throw new ChecksUnreadable(`cwd \`${path}\` leaves the repository`)
      parts.pop()
    } else parts.push(p)
  }
  return parts.join("/")
}

/** Why `pattern` is not a glob from the root, or undefined. */
function globProblem(pattern: string): string | undefined {
  const glob = pattern.startsWith("!") ? pattern.slice(1) : pattern
  if (!glob) return `\`${pattern}\` is not a glob: it is empty`
  if (glob.startsWith("/") || glob.split("/").includes("..")) return `\`${pattern}\` is not a glob from the repository's root: drop the leading \`/\` and any \`..\``
  if (glob.startsWith("./") || glob.endsWith("/")) return `\`${pattern}\` never matches: Git names a changed file from the repository's root, with no leading \`./\` and no trailing \`/\``
  return undefined
}

/**
 * The root checks of the configuration `text`, in its order. A field the
 * Rust reader does not know, a name that is not a slug, an empty `run`, a
 * `cwd` outside the repository, a pattern that is not a glob, or two checks
 * one identity names refuse: what runs must be known before anything runs.
 */
export function parseMergeChecks(text: string): MergeCheck[] {
  let raw: unknown
  try {
    raw = Bun.TOML.parse(text)
  } catch (e) {
    throw new ChecksUnreadable(`${CONFIG_PATH} does not parse: ${(e as Error).message}`)
  }
  const list = (raw as { merge_check?: unknown }).merge_check
  if (list === undefined) return []
  if (!Array.isArray(list)) throw new ChecksUnreadable("merge_check is not a list of tables")
  const seen = new Map<string, string>()
  return list.map((entry, n) => {
    const at = `merge_check ${n + 1}`
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) throw new ChecksUnreadable(`${at} is not a table`)
    const e = entry as Record<string, unknown>
    const extra = Object.keys(e).filter((k) => !["name", "run", "cwd", "paths"].includes(k))
    if (extra.length) throw new ChecksUnreadable(`${at} has fields no merge check has: ${extra.join(", ")}`)
    if (typeof e.run !== "string" || !e.run.trim()) throw new ChecksUnreadable(`${at} has no command to run`)
    if (e.name !== undefined && (typeof e.name !== "string" || !SLUG.test(e.name))) throw new ChecksUnreadable(`${at}'s name is not a slug`)
    if (e.cwd !== undefined && typeof e.cwd !== "string") throw new ChecksUnreadable(`${at}'s cwd is not text`)
    const paths = e.paths ?? []
    if (!Array.isArray(paths) || paths.some((p) => typeof p !== "string")) throw new ChecksUnreadable(`${at}'s paths are not a list of globs`)
    for (const p of paths as string[]) {
      const problem = globProblem(p)
      if (problem) throw new ChecksUnreadable(`${at}: ${problem}`)
    }
    const id = (e.name as string | undefined) ?? e.run
    const key = id.split(/\s+/).filter(Boolean).join(" ")
    // Configs from before names existed may repeat an unnamed command.
    if (seen.has(key) && !(e.name === undefined && seen.get(key) === e.run)) throw new ChecksUnreadable(`two merge checks are named \`${key}\``)
    seen.set(key, e.run)
    return { id, run: e.run, cwd: resolve((e.cwd as string | undefined) ?? "."), paths: paths as string[] }
  })
}

/** Whether `path` matches one of the inclusions in `patterns` and none of its exclusions. `*` stays within a segment, `**` crosses them. */
export function matches(patterns: readonly string[], path: string): boolean {
  const inc = patterns.filter((p) => !p.startsWith("!"))
  const exc = patterns.filter((p) => p.startsWith("!")).map((p) => p.slice(1))
  return inc.some((p) => new Bun.Glob(p).match(path)) && !exc.some((p) => new Bun.Glob(p).match(path))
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

/**
 * Runs `checks` in order in a detached checkout of `commit` made in the Git
 * directory, outside every working tree, and removes it afterwards. A check
 * whose directory is missing or leads outside the checkout fails without
 * running.
 */
export function runChecks(git: Git, commit: string, checks: readonly MergeCheck[]): Effect.Effect<CheckOutcome[], GitError> {
  return Effect.gen(function* () {
    if (!checks.length) return []
    const common = yield* commonDir(git)
    const path = join(common, `${MERGE_DIR}${process.pid}`)
    yield* git.run(["-c", "core.hooksPath=/dev/null", "worktree", "add", "--quiet", "--detach", path, commit])
    return yield* Effect.gen(function* () {
      const inside = realpathSync(path)
      const out: CheckOutcome[] = []
      for (const c of checks) {
        const dir = join(path, c.cwd)
        let real: string | undefined
        try {
          real = realpathSync(dir)
        } catch {
          real = undefined
        }
        if (!real || !statSync(real).isDirectory()) {
          out.push({ id: c.id, run: c.run, passed: false, how: `its directory ${c.cwd || "."} is not in the merged tree` })
          continue
        }
        if (relative(inside, real).startsWith("..")) {
          out.push({ id: c.id, run: c.run, passed: false, how: `its directory ${c.cwd} leads outside the merged tree` })
          continue
        }
        const r = yield* Effect.promise(() => runOne(real, c.run))
        out.push(r.code === 0 ? { id: c.id, run: c.run, passed: true } : { id: c.id, run: c.run, passed: false, how: `exit ${r.code}`, tail: r.tail })
      }
      return out
    }).pipe(Effect.ensuring(git.run(["worktree", "remove", "--force", "--", path]).pipe(Effect.ignore)))
  })
}

export { GitError }
