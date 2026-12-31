// The install command, as a person runs it: `bun scripts/install.ts --prefix
// <dir>` builds `atelier` and `atelier-server` from this checkout into a
// temporary prefix outside the source tree. The installed `atelier` then runs
// `setup`, `status` and `check` in a disposable repository, from a directory
// outside the tree, with a PATH where that prefix alone provides `atelier`, so
// the Git hooks `setup` writes run it too.
import { afterAll, beforeAll, expect, test } from "bun:test"
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join, relative } from "node:path"
import { VERSION } from "@atelier/core"
import { Fixture } from "../../core/test/fixture.ts"

const ts = join(import.meta.dir, "../../..")
const source = realpathSync(join(ts, ".."))
let prefix = ""
let f: Fixture
let env: Record<string, string> = {}

const outside = (path: string) => relative(source, realpathSync(path)).startsWith("..")

beforeAll(() => {
  prefix = mkdtempSync(join(tmpdir(), "atelier-install-"))
  expect(outside(prefix)).toBe(true)
  const r = Bun.spawnSync([process.execPath, join(ts, "scripts/install.ts"), "--prefix", prefix], { cwd: ts, stdout: "pipe", stderr: "pipe" })
  if (r.exitCode !== 0) throw new Error(`the install failed: ${r.stderr.toString()}${r.stdout.toString()}`)
  f = Fixture.withOrigin()
  expect(outside(f.dir)).toBe(true)
  // The prefix, then Git's own directory and the shell's: no other `atelier`.
  const git = Bun.which("git")!
  env = { PATH: [join(prefix, "bin"), dirname(git), "/usr/bin", "/bin"].join(":"), HOME: prefix, T3CODE_THREAD_ID: "installer", LC_ALL: "C" }
}, 180_000)

afterAll(() => {
  f?.dispose()
  if (prefix) rmSync(prefix, { recursive: true, force: true })
})

const sh = (command: string[], cwd = f.dir) => {
  const r = Bun.spawnSync(command, { cwd, env, stdout: "pipe", stderr: "pipe" })
  return { code: r.exitCode, out: r.stdout.toString(), err: r.stderr.toString() }
}

test("the install command puts both executables, and nothing else, in the prefix's bin", () => {
  expect(Bun.spawnSync(["ls", "-A", prefix], { stdout: "pipe" }).stdout.toString().trim().split("\n")).toEqual(["bin"])
  expect(Bun.spawnSync(["ls", "-A", join(prefix, "bin")], { stdout: "pipe" }).stdout.toString().trim().split("\n")).toEqual(["atelier", "atelier-server"])
  for (const name of ["atelier", "atelier-server"]) expect(statSync(join(prefix, "bin", name)).mode & 0o111).toBe(0o111)
  expect(sh(["sh", "-c", "command -v atelier"]).out.trim()).toBe(join(prefix, "bin", "atelier"))
  expect(sh(["atelier", "--version"]).out.trim()).toBe(`atelier ${VERSION}`)
  expect(sh(["atelier", "-V"]).out.trim()).toBe(`atelier ${VERSION}`)
  expect(sh(["atelier-server", "--version"]).out.trim()).toBe(`atelier-server ${VERSION}`)
  // Without a prefix it installs nothing.
  const bare = Bun.spawnSync([process.execPath, join(ts, "scripts/install.ts")], { cwd: ts, stdout: "pipe", stderr: "pipe" })
  expect([bare.exitCode, bare.stderr.toString()]).toEqual([2, expect.stringContaining("--prefix")])
})

test("the installed atelier sets up, reads and checks a disposable repository, and its hooks run it", () => {
  const setup = sh(["atelier", "setup"])
  expect(setup.code).toBe(0)
  const hooks = join(f.dir, ".git", "hooks")
  for (const name of ["pre-commit", "pre-push", "post-checkout"]) expect(readFileSync(join(hooks, name), "utf8")).toBe(`#!/bin/sh\nexec atelier check --hook ${name} "$@"\n`)
  expect(sh(["atelier", "setup", "claude"]).code).toBe(0)
  expect(readFileSync(join(f.dir, ".claude", "settings.json"), "utf8")).toContain("atelier status")

  const status = sh(["atelier", "status"])
  expect([status.code, status.out]).toEqual([0, expect.stringContaining("You are installer.")])
  const check = sh(["atelier", "check"])
  expect([check.code, check.out]).toEqual([0, expect.stringContaining("Every record reads.")])

  // A commit and a branch switch go through the hooks, which run the installed atelier.
  expect(sh(["atelier", "start", "--backlog", "first"]).code).toBe(0)
  expect(sh(["git", "switch", "-q", "backlog/first"]).code).toBe(0)
  writeFileSync(join(f.dir, "note.txt"), "a note\n")
  sh(["git", "add", "note.txt"])
  const committed = sh(["git", "commit", "-q", "-m", "A note"])
  expect([committed.code, committed.err]).toEqual([0, ""])
  // An atelier.ts that does not load is refused by the pre-commit hook.
  const project = readFileSync(join(f.dir, "atelier.ts"), "utf8")
  writeFileSync(join(f.dir, "atelier.ts"), 'throw new Error("broken for the installed hook")\n')
  sh(["git", "add", "atelier.ts"])
  const broken = sh(["git", "commit", "-q", "-m", "A broken project"])
  expect(broken.code).not.toBe(0)
  expect(broken.out + broken.err).toContain("it does not load: broken for the installed hook")
  writeFileSync(join(f.dir, "atelier.ts"), project)
  sh(["git", "add", "atelier.ts"])
  // A clone's own hook, kept by setup, runs after Atelier's rule.
  writeFileSync(join(hooks, "pre-commit.local"), "#!/bin/sh\necho kept-hook-ran >&2\nexit 1\n", { mode: 0o755 })
  const local = sh(["git", "commit", "-q", "--allow-empty", "-m", "Refused by the kept hook"])
  expect([local.code !== 0, local.err]).toEqual([true, expect.stringContaining("kept-hook-ran")])
  rmSync(join(hooks, "pre-commit.local"))
  // The branch pushes; the base does not move by a push.
  expect(sh(["git", "push", "-q", "origin", "backlog/first"]).code).toBe(0)
  expect(sh(["git", "switch", "-q", "master"]).code).toBe(0)
  sh(["git", "merge", "-q", "--ff-only", "backlog/first"])
  const pushed = sh(["git", "push", "-q", "origin", "master"])
  expect(pushed.code).not.toBe(0)
  expect(pushed.out + pushed.err).toContain("only `atelier merge` moves")
  expect(existsSync(join(f.dir, "note.txt"))).toBe(true)
}, 60_000)
