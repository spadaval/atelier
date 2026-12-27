// The installed Rust tool's command forms that AGENTS.md, the session hooks
// and the retired Agent Factory skill named: each works here, means the same
// thing under this build's own form, or is refused with what to run
// instead (ts/README.md, "The Rust tool's command forms").
import { afterAll, expect, test } from "bun:test"
import { Effect } from "effect"
import { chmodSync, copyFileSync, existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { VERSION } from "@atelier/core"
import { Fixture } from "../../core/test/fixture.ts"
import { documents } from "@atelier/workflow"
import { COMMANDS, UsageError, run } from "../src/main.ts"

const f = new Fixture()
afterAll(() => f.dispose())
f.mission("t-m")
  .item("t-a", { mission: "t-m", labels: ["garden"] })
  .item("t-b", { blocked_by: ["t-a"] })
  .item("t-h", { labels: ["needs-human"] })
  .commit()
f.onBranch("t-c", (x) => x.item("t-c", { status: "building", implementers: ["me"] }))

const cli = (...args: string[]) => Effect.runPromise(Effect.result(run([...args, "--repo", f.dir], { T3CODE_THREAD_ID: "me" })))
const ok = async (...args: string[]) => {
  const r = await cli(...args)
  if (r._tag === "Failure") throw r.failure
  return r.success
}
const refused = async (...args: string[]) => {
  const r = await cli(...args)
  if (r._tag === "Success") throw new Error(`\`${args.join(" ")}\` was not refused: ${r.success.out}`)
  expect(r.failure).toBeInstanceOf(UsageError)
  return (r.failure as Error).message
}
const ids = (out: string) => JSON.parse(out).items.map((e: { id: string }) => e.id).sort()

test("-V, --version and help print what the Rust tool's do", async () => {
  expect(VERSION).toMatch(/^\d+\.\d+\.\d+/)
  for (const flag of ["-V", "--version"]) expect(await ok(flag)).toEqual({ out: `atelier ${VERSION}`, code: 0 })
  expect((await ok("help")).out).toContain("start --backlog <SLUG>")
})

test("list narrows by the Rust tool's flags", async () => {
  expect(ids((await ok("list", "--json")).out)).toEqual(["t-a", "t-b", "t-c", "t-h"])
  expect(ids((await ok("list", "--json", "--startable")).out)).toEqual(["t-a"])
  expect(ids((await ok("list", "--json", "--blocked")).out)).toEqual(["t-b"])
  expect(ids((await ok("list", "--json", "--needs-human")).out)).toEqual(["t-h"])
  expect(ids((await ok("list", "--json", "--mission", "t-m")).out)).toEqual(["t-a"])
  expect(ids((await ok("list", "--json", "--label", "garden")).out)).toEqual(["t-a"])
  expect(ids((await ok("list", "--json", "--mine")).out)).toEqual(["t-c"])
  expect(ids((await ok("list", "--json", "--proposed")).out)).toEqual([])
  expect((await ok("list", "--deferred")).out).toBe("No deferred finding is unsettled.")
  expect((await ok("list", "--disputed", "--mission", "t-m")).out).toBe("Nothing is disputed.")
  expect(await refused("list", "--deferred", "--disputed")).toContain("not both")
})

test("start --mission is plan: a new mission on its own branch", async () => {
  const r = await ok("start", "--mission", "A new plan", "--json")
  const d = JSON.parse(r.out)
  expect([r.code, d.action, d.written.branch]).toEqual([0, "plan", d.id])
  expect(f.git("show", `${d.id}:.atelier/missions/${d.id}/mission.md`)).toContain("title: A new plan")
  expect(await refused("start", "t-a", "--mission", "Two things")).toContain("start --backlog")
})

test("start --backlog makes the branch at the base's tip, and refuses one that exists", async () => {
  const tip = f.git("rev-parse", "master")
  const r = await ok("start", "--backlog", "garden-2026-12-12")
  expect(r.code).toBe(0)
  expect(r.out).toContain("Nothing was pushed")
  expect(f.git("rev-parse", "backlog/garden-2026-12-12")).toBe(tip)
  const again = await ok("start", "--backlog", "garden-2026-12-12")
  expect([again.code, again.out]).toEqual([1, expect.stringContaining("pick another slug")])
  expect((await ok("start", "--backlog", "Not A Slug")).code).toBe(1)
  // An item filed there commits itself, where the Rust tool printed the commit to run.
  f.git("switch", "-q", "backlog/garden-2026-12-12")
  try {
    const filed = await ok("new", "Garden proposals")
    expect(filed.out).toContain("on backlog/garden-2026-12-12")
    expect(f.git("rev-list", "--count", `${tip}..backlog/garden-2026-12-12`)).toBe("1")
    expect(JSON.parse((await ok("list", "--json", "--proposed")).out).items.map((e: { title: string; source: string }) => [e.title, e.source])).toEqual([["Garden proposals", "backlog/garden-2026-12-12"]])
  } finally {
    f.git("switch", "-q", "master")
  }
})

test("new --mission is refused with plan, as the Rust tool refused it", async () => {
  expect(await refused("new", "A mission", "--mission")).toContain('atelier plan "<title>"')
  expect(await refused("new", "A mission", "--mission=x")).toContain('atelier plan "<title>"')
})

test("log --all prints oldest first; --summary, --since and --until are refused with what to run", async () => {
  const newest = JSON.parse((await ok("log", "--json")).out)
  const all = JSON.parse((await ok("log", "--json", "--all")).out)
  expect(all).toEqual([...newest].reverse())
  for (const form of [["--summary"], ["--since", "2026-01-01"], ["--until", "2026-01-01"]]) {
    const m = await refused("log", ...form)
    expect(m).toContain(`atelier log ${form[0]}\` is a form of the installed Rust tool`)
    expect(m).toContain("atelier log [<ID>]")
  }
})

test("merge --trivial is refused with review or the override", async () => {
  const m = await refused("merge", "--trivial", "a typo")
  expect(m).toContain("atelier submit")
  expect(m).toContain("ATELIER_SKIP")
})

test("authorize is refused with how a plan merges now, and an unknown command is named", async () => {
  for (const form of [["t-m"], ["t-m", "--direction", "go ahead"]]) {
    const m = await refused("authorize", ...form)
    expect(m).toContain("a plan needs nobody's sign-off")
    expect(m).not.toContain("Reading (writes nothing)")
  }
  const unknown = await refused("aprove", "t-m")
  expect(unknown).toContain("`aprove` is not an atelier command")
  expect(unknown).toContain("atelier --help")
})

test("respond --mission names the plan review's mission, as --on does", async () => {
  // Both reach the same refusal: no such finding, in the mission named.
  const viaOn = await ok("respond", "1-zzzz.1", "--declined", "no", "--on", "t-m", "--json")
  const viaMission = await ok("respond", "1-zzzz.1", "--declined", "no", "--mission", "t-m", "--json")
  expect(viaMission).toEqual(viaOn)
})

test("check --hook names the hooks setup installs", async () => {
  expect(await refused("check", "--hook", "post-merge")).toContain("pre-commit, pre-push or post-checkout")
  expect(await ok("check", "--hook", "post-checkout", "0", "0", "1")).toEqual({ out: "", code: 0 })
  expect(await ok("check", "--hook", "pre-commit")).toEqual({ out: "", code: 0 })
})

test("submit on a mission's or a backlog branch is refused with what shares it", async () => {
  const d = JSON.parse((await ok("start", "--mission", "A plan to share", "--json")).out)
  const backlog = "backlog/to-publish"
  expect((await ok("start", "--backlog", "to-publish")).code).toBe(0)
  try {
    f.git("switch", "-q", d.id)
    for (const form of [[], [d.id]]) {
      const m = await refused("submit", ...form)
      expect(m).toContain(`${d.id} is a mission`)
      expect(m).toContain(`atelier review ${d.id}`)
    }
    f.git("switch", "-q", backlog)
    expect(await refused("submit")).toContain("atelier publish")
  } finally {
    f.git("switch", "-q", "master")
  }
  // An item's own submit is unchanged: it names the item it wants.
  expect((await ok("submit", "--json")).code).toBe(1)
})

test("check --hook runs a kept hook as Git does: a native executable or a script with no #! line, and refuses when it fails", async () => {
  const hooks = f.git("rev-parse", "--path-format=absolute", "--git-path", "hooks")
  const local = join(hooks, "pre-commit.local")
  // A native executable, which has no `#!` line, exiting with `code`.
  const tools = mkdtempSync(join(tmpdir(), "atelier-native-hook-"))
  const native = (code: number) => {
    const out = join(tools, `exit-${code}`)
    if (!existsSync(out)) {
      writeFileSync(`${out}.ts`, `process.exit(${code})\n`)
      const b = Bun.spawnSync([process.execPath, "build", "--compile", `${out}.ts`, "--outfile", out], { stdout: "pipe", stderr: "pipe" })
      if (!b.success) throw new Error(b.stderr.toString())
    }
    return out
  }
  const cases: [string, () => void, number][] = [
    ["native, passing", () => copyFileSync(native(0), local), 0],
    ["native, failing", () => copyFileSync(native(2), local), 1],
    ["no #!, passing", () => writeFileSync(local, "exit 0\n"), 0],
    ["no #!, failing", () => writeFileSync(local, "exit 3\n"), 1],
    ["#!, failing", () => writeFileSync(local, "#!/bin/sh\nexit 4\n"), 1],
  ]
  try {
    for (const [what, make, code] of cases) {
      rmSync(local, { force: true })
      make()
      chmodSync(local, 0o755)
      const r = await ok("check", "--hook", "pre-commit")
      expect([what, r.code]).toEqual([what, code])
      if (code) expect(r.out).toContain("pre-commit.local, refused")
    }
  } finally {
    rmSync(local, { force: true })
    rmSync(tools, { recursive: true, force: true })
  }
}, 60_000)

test("every command the latest workflow's own guidance names is one this build has", () => {
  const own = documents("latest").filter((d) => d.file.startsWith("ts/packages/workflow/guidance/latest/"))
  expect(own.map((d) => `${d.kind}/${d.name}`)).toContain("procedure/implementation")
  expect(own.map((d) => `${d.kind}/${d.name}`)).toContain("procedure/review")
  const named = new Set(own.flatMap((d) => [...d.text.matchAll(/`atelier\s+([a-z][a-z-]*)/g)].map((m) => m[1]!)))
  expect([...named].filter((c) => !COMMANDS.includes(c))).toEqual([])
  expect(named.has("patterns")).toBe(true)
})
