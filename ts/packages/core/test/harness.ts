// Runs lifecycle operations the way the CLI does, one fresh read per
// command, against a disposable repository.
import { expect } from "bun:test"
import { Effect } from "effect"
import { mkdirSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { type Done, type OperationError, type Session, type SessionOptions, Work, openRepository, openSession } from "../src/index.ts"
import { type Fixture, ownText } from "./fixture.ts"

export type Op<A = Done> = (s: Session) => Effect.Effect<A, OperationError | unknown>

/** Runs `op` as `caller` in checkout `dir`, and returns what it did or why it was refused. */
export async function run<A>(dir: string, caller: string, op: Op<A>, options: SessionOptions = {}): Promise<{ ok: true; value: A } | { ok: false; error: OperationError & { conditions?: readonly { message: string; kind: string; reason?: string; resolver: string; decision: boolean }[] } }> {
  const r = await Effect.runPromise(Effect.result(Effect.flatMap(openSession(dir, caller, options), (s) => op(s) as Effect.Effect<A, OperationError>)))
  return r._tag === "Success" ? { ok: true, value: r.success } : { ok: false, error: r.failure as never }
}

export async function ok<A>(dir: string, caller: string, op: Op<A>, options: SessionOptions = {}): Promise<A> {
  const r = await run(dir, caller, op, options)
  if (!r.ok) throw new Error(`expected success, got: ${(r.error as Error).message}`)
  return r.value
}

/** The reasons an operation was refused, as `kind:reason` strings, and asserts that it was. */
export async function refused(dir: string, caller: string, op: Op<unknown>): Promise<string[]> {
  const r = await run(dir, caller, op)
  if (r.ok) throw new Error("expected a refusal, but the operation succeeded")
  const e = r.error as { _tag?: string; conditions?: readonly { kind: string; reason?: string }[]; reason?: string; message: string }
  if (e._tag === "WriteRefused") return [`write:${e.reason}`]
  expect(e._tag).toBe("Refused")
  return (e.conditions ?? []).map((c) => (c.kind === "refused" ? `refused:${c.reason}` : c.kind))
}

export async function work(dir: string) {
  return new Work(await Effect.runPromise(openRepository(dir)))
}

export function writeFile(dir: string, path: string, text: string) {
  const full = join(dir, path)
  mkdirSync(dirname(full), { recursive: true })
  writeFileSync(full, text)
}

/** The committed text of `path` on `branch`, with its body replaced: a reviewer's or implementer's draft. */
export function withBody(f: Fixture, branch: string, path: string, body: string): string {
  const text = f.git("show", `${branch}:${path}`) + "\n"
  const end = text.indexOf("\n---\n", 4)
  return text.slice(0, end + 5) + "\n" + body
}

/** Commits `change` on `branch` in a temporary worktree, as a thread working there would. */
export function commitOn(f: Fixture, branch: string, files: Record<string, string>, message = "Work"): string {
  const listed = f.git("worktree", "list", "--porcelain").split("\n\n")
  const out = listed.find((w) => w.includes(`branch refs/heads/${branch}\n`) || w.endsWith(`branch refs/heads/${branch}`))
  const existing = out ? out.split("\n")[0]!.slice("worktree ".length) : undefined
  const wt = existing ?? `${f.dir}-wt-${Math.random().toString(36).slice(2, 8)}`
  if (!existing) f.git("worktree", "add", "-q", wt, branch)
  for (const [path, text] of Object.entries(files)) writeFile(wt, path, ownText(f.dir, path, text))
  const g = (...args: string[]) => {
    const p = Bun.spawnSync(["git", ...args], { cwd: wt, stdout: "pipe", stderr: "pipe" })
    if (!p.success) throw new Error(p.stderr.toString())
    return p.stdout.toString().trim()
  }
  g("add", "-A")
  g("commit", "-q", "-m", message)
  const head = g("rev-parse", "HEAD")
  if (!existing) f.git("worktree", "remove", "--force", wt)
  return head
}

/** A detached worktree, as a reviewer works blind in. */
export function detached(f: Fixture, at: string): string {
  const wt = `${f.dir}-wt-${Math.random().toString(36).slice(2, 8)}`
  f.git("worktree", "add", "-q", "--detach", wt, at)
  return wt
}

/** Where ATELIER_BASELINE names a Rust `atelier`, its `check` accepts every record written here. */
/** Every local branch of `f`, as Rust's check reads them, where ATELIER_BASELINE names a build. */
export const localBranches = (f: Fixture) => f.git("branch", "--format=%(refname:short)").split("\n").filter(Boolean)

/**
 * Checks every branch each fixture holds with the Rust \`atelier check\`, then disposes of it. A test file
 * that promises every branch it writes reads in Rust runs this after each test, so no test can forget it;
 * a test that deletes a branch checks it first.
 */
export async function checkAndDispose(fixtures: Fixture[]) {
  for (const f of fixtures.splice(0)) {
    try {
      await rustCheck(f, localBranches(f))
    } finally {
      f.dispose()
    }
  }
}

export async function rustCheck(f: Fixture, branches: string[]) {
  const baseline = process.env.ATELIER_BASELINE
  if (!baseline) return
  for (const b of branches) {
    const wt = detached(f, b)
    const p = Bun.spawnSync([baseline, "check"], { cwd: wt, stdout: "pipe", stderr: "pipe", env: { ...process.env, T3CODE_THREAD_ID: "checker" } })
    if (p.exitCode) console.log(p.stdout.toString(), p.stderr.toString())
    expect(`${b}: ${p.exitCode}\n${p.stdout.toString()}${p.stderr.toString()}`).toBe(`${b}: 0\n${p.stdout.toString()}${p.stderr.toString()}`)
  }
}
