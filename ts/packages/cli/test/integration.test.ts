// The clients atelier-next has to keep working with: the session hooks that
// run `status` and `check`, Pi's extension, which reads roles and the
// checkout's record from `status --json` and the checklist from the checkout's
// file, and handoff-guard, which
// every delegated task passes through. And the CLI's own lifecycle, end to
// end, with its exit codes.
import { afterAll, describe, expect, test } from "bun:test"
import { Effect } from "effect"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Fixture } from "../../core/test/fixture.ts"
import { run } from "../src/main.ts"

const fixtures: Fixture[] = []
afterAll(() => {
  for (const f of fixtures) f.dispose()
})

const main = join(import.meta.dir, "../src/main.ts")

// Pi's extension, as it is installed: loaded by path, so this package's
// stricter type check does not take over the extension's own.
const PI_LIB = join(import.meta.dir, "../../../../pi-extension/lib.ts")
type Standing = { source: string; caller: string | null; role: string | null; item: string | null; mission: string | null; ledMission: string | null }
const { groundTruth, guardEvent, ledMissionFromStatus, readVerdict, roleFromStatus, standingFromOrientation } = (await import(PI_LIB)) as {
  groundTruth(cwd: string, at: { item: string | null; mission: string | null }, led: string | null): string
  standingFromOrientation(stdout: string): Standing | null
  guardEvent(tool: string, input: unknown): string
  ledMissionFromStatus(status: string, thread: string | undefined): string | null
  readVerdict(stdout: string): { deny: boolean }
  roleFromStatus(status: string): string | null
}

/** Runs the CLI as a separate process, as a hook or another harness does. */
function proc(cwd: string, thread: string, ...args: string[]) {
  const started = performance.now()
  const p = Bun.spawnSync(["bun", main, ...args], { cwd, stdout: "pipe", stderr: "pipe", env: { ...process.env, T3CODE_THREAD_ID: thread } })
  return { code: p.exitCode, out: p.stdout.toString(), err: p.stderr.toString(), ms: performance.now() - started }
}

const cli = (dir: string, thread: string, ...args: string[]) => Effect.runPromise(run([...args, "--repo", dir], { T3CODE_THREAD_ID: thread }))

describe("the CLI's lifecycle", () => {
  test("start --new, submit, review and verdict through the commands, with exit codes for refusals", async () => {
    const f = new Fixture()
    fixtures.push(f)
    const started = JSON.parse((await cli(f.dir, "impl", "start", "--new", "Fix Y", "--json")).out)
    const id = started.id as string
    expect(started.written.branch).toBe(id)
    // Unfinished: refused with exit 1 and the conditions as JSON.
    const early = await cli(f.dir, "impl", "submit", id, "--json")
    expect(early.code).toBe(1)
    expect(JSON.parse(early.out).conditions.map((c: { kind: string; reason?: string }) => c.reason ?? c.kind)).toEqual(["no checklist", "no report"])
    const wt = f.dir + "-wt-cli"
    f.git("worktree", "add", "-q", wt, id)
    const path = `${wt}/.atelier/items/${id}/item.md`
    const text = await Bun.file(path).text()
    writeFileSync(path, text.replace(/\n## Goal[\s\S]*$/, "\n## Goal\n\nFix Y.\n\n## Ready for review\n\n- [x] Y is fixed.\n\n## Report\n\nFixed.\n"))
    const sub = proc(wt, "impl", "submit")
    expect([sub.code, sub.err]).toEqual([0, ""])
    expect(sub.out).toContain(`Task: In ${wt}, run atelier-next review ${id}`)
    // The author cannot review; another thread can.
    expect((await cli(f.dir, "impl", "review", id)).code).toBe(1)
    const rev = f.dir + "-wt-rev"
    f.git("worktree", "add", "-q", "--detach", rev, id)
    expect(proc(rev, "reviewer", "review", id).code).toBe(0)
    const file = f.git("log", "-1", "--format=", "--name-only", id).split("\n").find((p) => p.includes("/reviews/"))!
    const drafted = (await Bun.file(`${rev}/${file}`).text()).replace("<!-- What you checked and how, and what you could not check. -->", "I read the diff.")
    writeFileSync(`${rev}/${file}`, drafted)
    // The verdict names its record when the caller holds one review.
    const v = proc(rev, "reviewer", "verdict", "approve", "--model", "test-model")
    expect([v.code, v.err]).toEqual([0, ""])
    const gate = await cli(f.dir, "impl", "gate", id, "--json")
    expect([gate.code, JSON.parse(gate.out).ok]).toEqual([0, true])
    // A bad verdict word and a missing answer are usage errors, exit 2.
    expect(proc(rev, "reviewer", "verdict", "maybe", id).code).toBe(2)
    expect(proc(wt, "impl", "respond", "1-abcd.1").code).toBe(2)
  }, 30_000)
})

describe("session hooks", () => {
  test("status runs from a subdirectory within the hook's time, and check fails a bad record as the Stop hook needs", () => {
    const f = new Fixture()
    fixtures.push(f)
    f.item("t-a").commit()
    f.write("sub/x.txt", "x").commit()
    const s = proc(join(f.dir, "sub"), "someone", "status")
    expect(s.code).toBe(0)
    expect(s.out).toContain("t-a (open, medium, can start now)")
    // The hooks allow 30 seconds; this repository's status takes well under one.
    expect(s.ms).toBeLessThan(10_000)
    expect(proc(f.dir, "someone", "check").code).toBe(0)
    f.item("t-bad", { extra: "surprise: 1" }).commit()
    const c = proc(f.dir, "someone", "check")
    expect(c.code).toBe(1)
    expect(c.out).toContain("t-bad")
  })

  test("outside an Atelier repository, status fails with a reason and no stack", () => {
    const dir = mkdtempSync(join(tmpdir(), "not-atelier-"))
    try {
      Bun.spawnSync(["git", "init", "-q", dir])
      const s = proc(dir, "someone", "status")
      expect(s.code).toBe(1)
      expect(s.err.trim().split("\n").length).toBe(1)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

describe("Pi's extension", () => {
  test("reads the implementer, reviewer and lead from atelier-next's status, and the item from the checkout", async () => {
    const f = new Fixture()
    fixtures.push(f)
    f.mission("t-m", { lead: "lead" }).item("t-a", { mission: "t-m" }).item("t-r", { mission: "t-m" }).commit()
    f.onBranch("t-a", (x) => x.item("t-a", { mission: "t-m", status: "building", implementers: ["impl"], body: "## Goal\n\nDo A.\n\n## Ready for review\n\n- [ ] A works.\n" }))
    f.onBranch("t-r", (x) =>
      x.item("t-r", { mission: "t-m", status: "in_review", implementers: ["other"] }).review("t-r", "1-abcd", { round: 1, reviewer: "rev" }),
    )
    const status = async (thread: string) => (await cli(f.dir, thread, "status")).out
    expect(roleFromStatus(await status("impl"))).toBe("implementer")
    expect(roleFromStatus(await status("rev"))).toBe("reviewer")
    expect(roleFromStatus(await status("nobody"))).toBe(null)
    expect(ledMissionFromStatus(await status("lead"), "lead")).toBe("t-m")
    // A plan's reviewer reads as a reviewer, with its file and verdict command; its planner sees what the plan waits on.
    f.onBranch("t-p", (x) => x.mission("t-p", { planners: ["planner"] }).planReview("t-p", "1-wxyz", { round: 1, reviewer: "prev" }))
    const prev = await status("prev")
    expect(roleFromStatus(prev)).toBe("reviewer")
    expect(prev).toContain("Review file: .atelier/missions/t-p/reviews/1-wxyz.md")
    expect(prev).toContain("atelier-next verdict approve|changes t-p")
    expect(prev).not.toContain("You hold nothing.")
    const planner = await status("planner")
    expect(planner).toContain("You planned mission t-p")
    expect(planner).toContain("round 1 needs one more independent reviewer")
    // The same facts from status --json, as the extension reads them first.
    const standing = async (thread: string, dir = f.dir) => standingFromOrientation((await cli(dir, thread, "status", "--json")).out)!
    expect((await standing("impl")).role).toBe("implementer")
    expect((await standing("rev")).role).toBe("reviewer")
    expect((await standing("prev")).role).toBe("reviewer")
    expect((await standing("nobody")).role).toBe(null)
    expect([(await standing("lead")).ledMission, (await standing("lead")).caller]).toEqual(["t-m", "lead"])
    // The reminder reads the checklist under its current heading, for the record the checkout's branch belongs to.
    const wt = f.dir + "-wt-pi"
    f.git("worktree", "add", "-q", wt, "t-a")
    const at = await standing("impl", wt)
    expect([at.source, at.item]).toEqual(["orientation", "t-a"])
    const truth = groundTruth(wt, at, null)
    expect(truth).toContain("Do A.")
    expect(truth).toContain("- [ ] A works.")
  })

  test("finds the item of a prefixed branch, and a reviewer in its checkout reads as its reviewer though it implements another", async () => {
    const f = new Fixture('schema_version = 3\nslug = "t"\nbase_branch = "master"\nbranch_prefix = "x/"\n')
    fixtures.push(f)
    f.item("t-a").item("t-r").commit()
    f.onBranch("x/t-a", (x) => x.item("t-a", { status: "building", implementers: ["both"] }))
    f.onBranch("x/t-r", (x) => x.item("t-r", { status: "in_review", implementers: ["other"] }).review("t-r", "1-abcd", { round: 1, reviewer: "both" }))
    const wt = f.dir + "-wt-x"
    f.git("worktree", "add", "-q", wt, "x/t-r")
    const text = (await cli(wt, "both", "status")).out
    // The text names the implementer first, and the branch is not the item's directory: the fallback gets both wrong.
    expect(roleFromStatus(text)).toBe("implementer")
    const s = standingFromOrientation((await cli(wt, "both", "status", "--json")).out)!
    expect([s.role, s.item]).toEqual(["reviewer", "t-r"])
    expect(groundTruth(wt, s, null)).toContain("You hold item t-r")
  })
})

const guard = Bun.which("handoff-guard")

describe("handoff-guard", () => {
  test.skipIf(!guard)("passes the reviewer task submit prints, and denies a control message of fused words", () => {
    const ask = (task: string) => {
      const p = Bun.spawnSync([guard!, "hook"], { stdin: new TextEncoder().encode(guardEvent("mcp__t3-code__delegate_task", { task })), stdout: "pipe" })
      return readVerdict(p.stdout.toString())
    }
    expect(ask("In /tmp/atelier-fixture-abc, run atelier-next review t-ab12 and follow what it prints.")).toEqual({ deny: false })
    const fused = "pleasereviewthischangecarefully nowandtellmewhatyouthinkofit thenstopandwaitforthenextone"
    expect(ask(fused).deny).toBe(true)
  })
})
