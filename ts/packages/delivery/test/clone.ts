// Disposable clones for setup and prune: a Fixture's repository pushed to a
// local bare remote and cloned from there, so the clone's base is named by its
// remote's default branch, as on a real host. Every path is beside the
// fixture, so `Fixture.dispose` removes it.
import { Effect } from "effect"
import { mkdirSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { Fixture } from "../../core/test/fixture.ts"

export const CLI = join(import.meta.dir, "../../cli/src/main.ts")

export interface Clone {
  readonly fixture: Fixture
  readonly dir: string
  readonly bare: string
  git(...args: string[]): string
  gitIn(dir: string, ...args: string[]): string
  write(dir: string, path: string, text: string): void
  /** A new checkout beside the clone, named for `name`, added with `args` (default: detached at master). */
  worktree(name: string, ...args: string[]): string
}

export function gitIn(dir: string, ...args: string[]): string {
  const p = Bun.spawnSync(["git", ...args], { cwd: dir, stdout: "pipe", stderr: "pipe" })
  if (!p.success) throw new Error(`git ${args.join(" ")} in ${dir}: ${p.stderr.toString()}`)
  return p.stdout.toString().trim()
}

/** A clone of `f` through a bare remote beside it, which trusts its project. */
export function cloneOf(f: Fixture): Clone {
  const bare = f.dir + "-origin.git"
  gitIn(f.dir, "init", "-q", "--bare", bare)
  f.git("push", "-q", bare, "master")
  const dir = `${f.dir}-wt-clone`
  gitIn(f.dir, "clone", "-q", bare, dir)
  for (const [k, v] of [["user.name", "Clone"], ["user.email", "clone@atelier.invalid"], ["commit.gpgsign", "false"], ["atelier.trust", "true"]] as const) gitIn(dir, "config", k, v)
  const write = (at: string, path: string, text: string) => {
    const full = join(at, path)
    mkdirSync(dirname(full), { recursive: true })
    writeFileSync(full, text)
  }
  return {
    fixture: f,
    dir,
    bare,
    git: (...args) => gitIn(dir, ...args),
    gitIn,
    write,
    worktree(name, ...args) {
      const path = `${dir}-${name}`
      mkdirSync(dirname(path), { recursive: true })
      gitIn(dir, "worktree", "add", "-q", ...(args.length ? [path, ...args] : ["--detach", path, "master"]))
      return path
    },
  }
}

/** Runs `atelier` from source in `cwd`, as thread `thread`, with `env` added. */
export function cli(cwd: string, args: string[], env: Record<string, string | undefined> = {}, thread = "pruner") {
  const p = Bun.spawnSync(["bun", CLI, ...args, "--thread", thread], { cwd, stdout: "pipe", stderr: "pipe", env: { ...process.env, ...env } })
  return { code: p.exitCode, out: p.stdout.toString(), err: p.stderr.toString() }
}

export const run = <A, E>(e: Effect.Effect<A, E>) => Effect.runPromise(e)
