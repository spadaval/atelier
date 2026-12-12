// This repository's own root merge checks (.atelier/config.toml), run as a
// merge runs them: on a detached checkout of a commit, with no node_modules.
// The commit is a scratch repository holding this checkout's ts/, and what
// ts/ reads from outside it, as Git lists them, uncommitted edits included,
// so the test judges the tree under test. Each Bun check must pass on it and fail on the defect it exists to
// catch, and the Cargo checks must still be configured until the Rust
// workspace is removed (atelier-k2if).
import { afterAll, describe, expect, test } from "bun:test"
import { Effect } from "effect"
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { Git } from "@atelier/core"
import { type MergeCheck, parseMergeChecks, runChecks, selectChecks } from "../src/checks.ts"

const ROOT = join(import.meta.dir, "../../../..")
const CONFIG = readFileSync(join(ROOT, ".atelier/config.toml"), "utf8")

const CARGO = ["cargo fmt -- --check", "cargo metadata --locked --format-version 1 > /dev/null"]
const LOCKFILE = "cd ts && test -f bun.lock && bun install --frozen-lockfile"
const TYPECHECK = "cd ts && bun install --frozen-lockfile && bun run typecheck"

const scratch: string[] = []
afterAll(() => {
  for (const dir of scratch.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function sh(cwd: string, args: string[]): string {
  const p = Bun.spawnSync(args, { cwd, stdout: "pipe", stderr: "pipe" })
  if (p.exitCode !== 0) throw new Error(`${args.join(" ")}: ${p.stderr.toString()}`)
  return p.stdout.toString()
}

const g = (cwd: string, ...args: string[]) => sh(cwd, ["git", "-c", "user.name=t", "-c", "user.email=t@t.invalid", ...args])

/**
 * What ts/ reads from outside it: the Desk's API types, the go-ahead's
 * types written by hand beside them (atelier-c63p; CI's routing of that
 * file is atelier-fgsm), and the skill its build embeds.
 */
const READ = ["ts", "desk/src/api", "desk/src/lib/goAhead.ts", "skills/agent-factory"]

/** A repository whose one commit holds this checkout's READ, as Git lists it, with `change` applied. */
function copyOfTs(change: (dir: string) => void = () => {}): { git: Git; commit: string } {
  const dir = mkdtempSync(join(tmpdir(), "atelier-repo-checks-"))
  scratch.push(dir)
  g(dir, "init", "-q")
  const listed = g(ROOT, "ls-files", "-z", "--cached", "--others", "--exclude-standard", "--", ...READ).split("\0")
  for (const path of listed) {
    if (!path || !existsSync(join(ROOT, path))) continue
    mkdirSync(dirname(join(dir, path)), { recursive: true })
    copyFileSync(join(ROOT, path), join(dir, path))
  }
  change(dir)
  g(dir, "add", "-A")
  g(dir, "commit", "-qm", "ts")
  expect(g(dir, "ls-files", "ts/node_modules")).toBe("")
  return { git: new Git(dir), commit: g(dir, "rev-parse", "HEAD").trim() }
}

function edit(dir: string, path: string, f: (text: string) => string) {
  writeFileSync(join(dir, path), f(readFileSync(join(dir, path), "utf8")))
}

const checks = parseMergeChecks(CONFIG)
const bun = checks.filter((c) => c.run.startsWith("cd ts && "))

async function outcomes(change?: (dir: string) => void): Promise<Record<string, boolean>> {
  const { git, commit } = copyOfTs(change)
  const out = await Effect.runPromise(runChecks(git, commit, bun))
  return Object.fromEntries(out.map((o) => [o.run, o.passed]))
}

describe("this repository's root merge checks", () => {
  test("are the Cargo checks and the two Bun checks, each run on every item's merge", () => {
    expect(checks.map((c: MergeCheck) => c.run)).toEqual([...CARGO, LOCKFILE, TYPECHECK])
    // The installed atelier 0.10.0 reads only `run`: no name, cwd or paths.
    for (const c of checks) expect({ id: c.id, cwd: c.cwd, paths: c.paths }).toEqual({ id: c.run, cwd: "", paths: [] })
    const desk = selectChecks(checks, [{ path: "desk/src/App.tsx", utf8: true }])
    expect(desk.selected.map((c) => c.run)).toEqual(checks.map((c) => c.run))
    expect(desk.skipped).toEqual([])
  })

  test("pass on this checkout's ts/ with no node_modules", async () => {
    expect(await outcomes()).toEqual({ [LOCKFILE]: true, [TYPECHECK]: true })
  }, 120_000)

  test("refuse a manifest the lockfile does not match", async () => {
    const got = await outcomes((dir) => edit(dir, "ts/package.json", (t) => t.replace(/"typescript": "[^"]+"/, '"typescript": "7.0.1"')))
    expect(got).toEqual({ [LOCKFILE]: false, [TYPECHECK]: false })
  }, 120_000)

  test("refuse a tree with no lockfile", async () => {
    // A frozen install passes with no lockfile, so the typecheck does too.
    const got = await outcomes((dir) => rmSync(join(dir, "ts/bun.lock")))
    expect(got).toEqual({ [LOCKFILE]: false, [TYPECHECK]: true })
  }, 120_000)

  test("refuse a type error in the Desk's API types that ts/ reads", async () => {
    const got = await outcomes((dir) => edit(dir, "desk/src/api/Agent.ts", (t) => t.replace(/export type Agent\b/, "export type Agent2")))
    expect(got).toEqual({ [LOCKFILE]: true, [TYPECHECK]: false })
  }, 120_000)

  test("refuse a type error", async () => {
    const got = await outcomes((dir) => edit(dir, "ts/packages/delivery/src/push.ts", (t) => `${t}\nexport const wrong: number = "text"\n`))
    expect(got).toEqual({ [LOCKFILE]: true, [TYPECHECK]: false })
  }, 120_000)
})
