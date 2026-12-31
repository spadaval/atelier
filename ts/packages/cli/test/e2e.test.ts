// The assembled workflow from creation to closure, through the compiled CLI
// against a controlled forge: `atelier` built with `bun build --compile`,
// with a `gh` on its PATH that answers over a local bare repository
// (`fake-gh.ts`). Each role is its own thread. A mission is planned, reviewed
// by two threads and merged; a lead takes it; an
// item is claimed in a race, built, sent back, fixed, approved and merged
// through the forge; the mission's Result is published and it closes. A
// standalone item lands too, and an interrupted publish, a lost claim race
// and a stale head each recover. Every refusal on the way leaves the forge's
// base where it was. Nothing calls GitHub.
import { afterAll, beforeAll, expect, test } from "bun:test"
import { Effect } from "effect"
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { GitHubForge } from "@atelier/core"
import { FORGE, Fixture } from "../../core/test/fixture.ts"
import { run } from "../src/main.ts"
import { type FakeState, loadState, restore, saveState } from "./fake-gh.ts"

const PLANNER = "planner-thread"
const PLAN_REVIEWER_1 = "plan-reviewer-1"
const PLAN_REVIEWER_2 = "plan-reviewer-2"
const HUMAN = "human"
const LEAD = "lead-thread"
const IMPL = "alpha-implementer"
const IMPL2 = "beta-implementer"
const REVIEWER = "item-reviewer"
const REVIEWER2 = "item-reviewer-2"

let tools = ""
let bin = ""
let gh = ""
const fixtures: Fixture[] = []

beforeAll(() => {
  tools = mkdtempSync(join(tmpdir(), "atelier-e2e-"))
  bin = join(tools, "atelier")
  const built = Bun.spawnSync(["bun", "build", "--compile", "--no-compile-autoload-dotenv", "--no-compile-autoload-bunfig", join(import.meta.dir, "../src/entry.ts"), "--outfile", bin], { stdout: "pipe", stderr: "pipe" })
  if (!built.success) throw new Error(`the CLI did not build: ${built.stderr.toString()}`)
  gh = join(tools, "gh")
  writeFileSync(gh, `#!/bin/sh\nexec "${process.execPath}" "${join(import.meta.dir, "fake-gh.ts")}" "$@"\n`)
  chmodSync(gh, 0o755)
})

afterAll(() => {
  for (const f of fixtures) f.dispose()
  rmSync(tools, { recursive: true, force: true })
})

const summary = "## Summary\n\nI read the change and ran its tests.\n"
const PLAN = `
## Why

The human asked for X on 2026-12-11.

## Outcome

X works.

## Success criteria

- X is tested.

## Scope

Only X.

## Authority

The lead decides the order.

## Result
`

interface World {
  f: Fixture
  state: string
}

/** A repository on a controlled forge, with the base named outside the branches; nothing else is set up. */
function world(): World {
  const f = new Fixture({ checks: [{ name: "not-broken", run: "test ! -e broken.txt" }], forge: FORGE })
  fixtures.push(f)
  const bare = `${f.dir}-origin.git`
  Bun.spawnSync(["git", "init", "-q", "--bare", "-b", "master", bare])
  f.git("remote", "add", "origin", "https://github.com/t/t.git")
  f.git("config", `url.${bare}.insteadOf`, "https://github.com/t/t.git")
  f.git("push", "-q", "origin", "master")
  f.git("fetch", "-q", "origin")
  const state = `${f.dir}-wt-gh.json`
  saveState(state, { bare, pulls: [], runs: [], calls: [], holdup: null, queued: false, signedOut: false, hangAfterMerge: false })
  return { f, state }
}

const envFor = (w: World, thread: string) => {
  const env: Record<string, string> = {}
  for (const [k, v] of Object.entries(process.env)) if (v !== undefined && k !== "ATELIER_SKIP") env[k] = v
  return { ...env, PATH: `${tools}:${process.env.PATH}`, FAKE_GH_STATE: w.state, T3CODE_THREAD_ID: thread }
}

/** Runs the compiled CLI in `cwd` as `thread`. */
function cli(w: World, cwd: string, thread: string, ...args: string[]) {
  const p = Bun.spawnSync([bin, ...args, "--thread", thread], { cwd, stdout: "pipe", stderr: "pipe", env: envFor(w, thread) })
  return { code: p.exitCode, out: p.stdout.toString(), err: p.stderr.toString() }
}

/**
 * Runs the compiled CLI in the root checkout as `thread`, with a `git` first
 * on its PATH that stops at `update-ref`, the command that moves a branch,
 * until `release`. Everything the CLI does before that write is done by then.
 */
function heldAtRefWrite(w: World, thread: string, ...args: string[]) {
  const shim = mkdtempSync(join(tools, "held-"))
  const held = join(shim, "held")
  // The file is made on arrival and removed to let go, so removing `tools` lets go too.
  writeFileSync(join(shim, "git"), `#!/bin/sh\ncase " $* " in *" update-ref "*) : > "${held}"; while [ -e "${held}" ]; do sleep 0.05; done ;; esac\nexec "${Bun.which("git")}" "$@"\n`)
  chmodSync(join(shim, "git"), 0o755)
  const env = envFor(w, thread)
  const child = Bun.spawn([bin, ...args, "--thread", thread], { cwd: w.f.dir, stdout: "pipe", stderr: "pipe", env: { ...env, PATH: `${shim}:${env.PATH}` } })
  return {
    child,
    async reached() {
      while (!existsSync(held)) {
        if (child.exitCode !== null) throw new Error(`\`atelier ${args.join(" ")}\` exited ${child.exitCode} before it wrote a ref: ${await new Response(child.stdout).text()}${await new Response(child.stderr).text()}`)
        await Bun.sleep(20)
      }
    },
    release: () => rmSync(held),
  }
}

const json = (r: { out: string }) => JSON.parse(r.out)

/** Acts as CI: one finished run of ci.yml on `sha` of `branch`. */
function ci(w: World, branch: string, sha: string, conclusion: "success" | "failure") {
  const s = loadState(w.state)
  const fake = restore(s)
  fake.run(branch, sha, "completed", conclusion)
  saveState(w.state, { ...s, runs: fake.runs })
}

function setState(w: World, change: Partial<FakeState>) {
  saveState(w.state, { ...loadState(w.state), ...change })
}

const forgeTip = (w: World, ref = "master") => Bun.spawnSync(["git", "rev-parse", ref], { cwd: loadState(w.state).bare, stdout: "pipe" }).stdout.toString().trim()
const onForge = (w: World, path: string) => Bun.spawnSync(["git", "show", `master:${path}`], { cwd: loadState(w.state).bare, stdout: "pipe" }).stdout.toString()

function sh(cwd: string, ...args: string[]) {
  const p = Bun.spawnSync(["git", ...args], { cwd, stdout: "pipe", stderr: "pipe" })
  if (!p.success) throw new Error(`git ${args.join(" ")} in ${cwd}: ${p.stderr.toString()}`)
  return p.stdout.toString().trim()
}

/** `text` with its body after the front matter replaced by `body`. */
function withBodyText(text: string, body: string) {
  const end = text.indexOf("\n---\n", 4)
  return text.slice(0, end + 5) + "\n" + body
}

/** Writes `body` under the front matter of `path` in the checkout `wt`, as the file stands there. */
function writeBody(wt: string, path: string, body: string) {
  writeFileSync(join(wt, path), withBodyText(readFileSync(join(wt, path), "utf8"), body))
}

/** The review file of `round` the last `review` added on `branch`. */
function reviewFile(w: World, kind: "items" | "missions", id: string, branch: string, round: number) {
  return w.f.git("log", "-1", "--format=", "--name-only", "--diff-filter=A", branch, "--", `.atelier/${kind}/${id}/reviews/`).split("\n").find((p) => p.includes(`/reviews/${round}-`))!
}

/** A detached checkout, as a reviewer works blind in. */
function detached(w: World, at: string, name: string) {
  const wt = `${w.f.dir}-wt-${name}`
  w.f.git("worktree", "add", "-q", "--detach", wt, at)
  return wt
}

/** Opens a review of `id` as `who` in a fresh detached checkout of `branch`, writes `body` under its front matter, and gives `verdict`. */
function reviewAs(w: World, who: string, kind: "items" | "missions", id: string, branch: string, round: number, body: string, verdict: string) {
  const wt = detached(w, branch, `${who}-${id}-${round}`)
  const opened = cli(w, wt, who, "review", id)
  expect([opened.code, opened.err]).toEqual([0, ""])
  const r = reviewFile(w, kind, id, branch, round)
  writeFileSync(join(wt, r), withBodyText(w.f.git("show", `${branch}:${r}`) + "\n", body))
  const v = cli(w, wt, who, "verdict", verdict, id)
  expect([v.code, v.out]).toEqual([0, expect.any(String)])
  return r
}

const findingOf = (reviewPath: string) => reviewPath.replace(/^.*\/reviews\//, "").replace(/\.md$/, "") + ".1"

test("from setup and a proposed mission to its close, through the compiled CLI and a controlled forge, with each refusal and recovery", async () => {
  const w = world()
  const { f } = w
  const root = f.dir
  const base0 = forgeTip(w)

  // ---- Planning: a proposed mission with one item, on the mission's branch.
  const planned = cli(w, root, PLANNER, "plan", "Ship X", "--json")
  expect(planned.code).toBe(0)
  const M = json(planned).id as string
  const A = json(cli(w, root, PLANNER, "new", "Build A", "--in", M, "--branch", M, "--json")).id as string
  const B = json(cli(w, root, PLANNER, "new", "Build B", "--in", M, "--branch", M, "--json")).id as string
  const wtP = `${root}-wt-plan`
  f.git("worktree", "add", "-q", wtP, M)
  const mpath = `.atelier/missions/${M}/mission.md`
  writeBody(wtP, mpath, PLAN)
  writeBody(wtP, `.atelier/items/${A}/item.md`, "## Goal\n\nBuild A.\n\n## Ready for review\n\n- [ ] A works.\n\n## Scope\n\nA only.\n")
  writeBody(wtP, `.atelier/items/${B}/item.md`, "## Goal\n\nBuild B.\n\n## Ready for review\n\n- [ ] B works.\n\n## Scope\n\nB only.\n")
  sh(wtP, "commit", "-qam", "Write the plan")

  // A planner never reviews its own plan.
  const own = cli(w, detached(w, M, "self-plan"), PLANNER, "review", M)
  expect([own.code, own.out]).toEqual([1, expect.stringContaining("refused")])

  // Two independent plan reviews: one asks for a change, one approves.
  const r1 = reviewAs(w, PLAN_REVIEWER_1, "missions", M, M, 1, summary + "\n## Finding 1: Scope leaves out Y\nRecommendation: fix now\n\nSay why Y is left out.\n", "changes")
  reviewAs(w, PLAN_REVIEWER_2, "missions", M, M, 1, summary, "approve")

  // Each condition names who settles it: the finding is the planner's.
  const standing = json(cli(w, root, LEAD, "gate", M, "--json"))
  expect(standing.conditions.map((c: { reason?: string; resolver: string; decision: boolean }) => [c.reason, c.resolver, c.decision])).toEqual([
    ["plan finding unanswered", "planner", false],
  ])

  // The plan's merge is refused: the finding is unanswered.
  const early = cli(w, root, PLANNER, "merge", M, "--json")
  expect(early.code).toBe(1)
  const earlyReasons = json(early).conditions.map((c: { reason?: string; kind: string }) => c.reason ?? c.kind)
  expect(earlyReasons).toEqual(expect.arrayContaining(["plan finding unanswered"]))
  expect(forgeTip(w)).toBe(base0)

  // The planner fixes the plan and answers the finding, and the plan merges through the forge with no human step.
  sh(wtP, "pull", "-q", "--ff-only", ".", M)
  writeBody(wtP, mpath, PLAN.replace("Only X.", "Only X. Y waits for a later mission."))
  sh(wtP, "commit", "-qam", "Say why Y waits")
  expect(cli(w, wtP, PLANNER, "respond", findingOf(r1), "--fixed", "--on", M).code).toBe(0)
  const planMerged = cli(w, root, PLANNER, "merge", M)
  expect([planMerged.code, planMerged.out]).toEqual([0, expect.stringContaining("The forge merged pull request")])
  expect(onForge(w, mpath)).toContain("Y waits for a later mission")

  // ---- The lead takes the mission, in one command.
  const led = cli(w, root, LEAD, "publish", "lead", M)
  expect([led.code, led.out]).toEqual([0, expect.stringContaining("The forge merged pull request")])
  expect(onForge(w, mpath)).toMatch(new RegExp(`lead: "?${LEAD}"?\n`))
  expect(f.git("worktree", "list")).not.toContain("atelier-publish-")

  // ---- Contention: two threads start A at once; one wins, the other is refused and keeps nothing.
  // Both must have read A as open before either makes its branch: a `start`
  // that reads A after that is a take-over, which is allowed. So one is held
  // at the write that makes the branch, the last step that can refuse it,
  // while the other starts A.
  const env = (t: string) => envFor(w, t)
  const [winner, loser] = [IMPL, IMPL2]
  const late = heldAtRefWrite(w, loser, "start", A)
  await late.reached()
  const won = cli(w, root, winner, "start", A)
  expect([won.code, won.out]).toEqual([0, expect.stringContaining(`Started ${A} on branch ${A}`)])
  const refs = f.git("for-each-ref")
  late.release()
  const [lostCode, lost] = await Promise.all([late.child.exited, new Response(late.child.stdout).text()])
  expect([lostCode, lost]).toEqual([1, expect.stringContaining(`${A}'s branch ${A} was made by another thread first`)])
  expect(f.git("for-each-ref")).toBe(refs)
  expect(f.git("show", `${A}:.atelier/items/${A}/item.md`)).toContain(winner)
  expect(f.git("show", `${A}:.atelier/items/${A}/item.md`)).not.toContain(loser)

  // ---- Implementation, round 1.
  const wtI = `${root}-wt-impl`
  f.git("worktree", "add", "-q", wtI, A)
  const ipath = `.atelier/items/${A}/item.md`
  writeFileSync(join(wtI, "a.txt"), "A\n")
  writeFileSync(join(wtI, "broken.txt"), "left over\n")
  writeBody(wtI, ipath, "## Goal\n\nBuild A.\n\n## Ready for review\n\n- [x] A works.\n\n## Scope\n\nA only.\n\n## Report\n\nA works: a.txt exists.\n")
  sh(wtI, "add", "-A")
  sh(wtI, "commit", "-qm", "Build A")
  const sent = cli(w, wtI, winner, "submit")
  expect([sent.code, sent.out]).toEqual([0, expect.stringContaining("Its pull request is #")])
  // The implementer cannot review its own item.
  const selfReview = cli(w, detached(w, A, "self-item"), winner, "review", A)
  expect([selfReview.code, selfReview.out]).toEqual([1, expect.stringContaining("refused")])
  const rA1 = reviewAs(w, REVIEWER, "items", A, A, 1, summary + "\n## Finding 1: a.txt has no test\nRecommendation: fix now\n\nTest it.\n", "changes")

  // An unanswered finding holds the next submit, and the item cannot merge.
  sh(wtI, "pull", "-q", "--ff-only", ".", A)
  const unanswered = cli(w, wtI, winner, "submit", "--json")
  expect([unanswered.code, JSON.stringify(json(unanswered).conditions)]).toEqual([1, expect.stringContaining("no response")])
  const before = forgeTip(w)
  const notApproved = cli(w, root, winner, "merge", A)
  expect(notApproved.code).toBe(1)
  expect(forgeTip(w)).toBe(before)
  // The implementer is told the item came back with changes requested.
  expect(cli(w, wtI, winner, "status").out).toContain("changes requested")

  // The fix, its answer, and round 2.
  writeFileSync(join(wtI, "a.test"), "A has a test\n")
  sh(wtI, "add", "-A")
  sh(wtI, "commit", "-qm", "Test A")
  expect(cli(w, wtI, winner, "respond", findingOf(rA1), "--fixed").code).toBe(0)
  expect(cli(w, wtI, winner, "submit").code).toBe(0)
  reviewAs(w, REVIEWER2, "items", A, A, 2, summary + `\n## Finding 1: a.txt has no test\nRecommendation: fix now\nWas: ${findingOf(rA1)}\nNow: fixed\n`, "approve")

  // ---- Integration: CI on the head passes, but the base's merge check fails on the merged tree.
  const base1 = forgeTip(w)
  ci(w, A, f.git("rev-parse", A), "success")
  const failedCheck = cli(w, root, winner, "merge", A)
  expect([failedCheck.code, failedCheck.out]).toEqual([1, expect.stringContaining("merge check `not-broken` (test ! -e broken.txt) failed")])
  expect(forgeTip(w)).toBe(base1)

  // The fix is code after approval, which needs no new review but fresh CI: the earlier run is stale for it.
  sh(wtI, "pull", "-q", "--ff-only", ".", A)
  sh(wtI, "rm", "-q", "broken.txt")
  sh(wtI, "commit", "-qm", "Remove the leftover")
  const fixed = f.git("rev-parse", A)
  // Run in process, so the wait for CI is short; the same `gh` answers.
  // The `gh` it spawns reads the forge's state from this process's environment.
  process.env.FAKE_GH_STATE = w.state
  const inProcess = await Effect.runPromise(run(["merge", A, "--repo", root, "--thread", winner], { ...envFor(w, winner) }, { forge: new GitHubForge(gh), ciWait: 300, ciPoll: 100 })).finally(() => delete process.env.FAKE_GH_STATE)
  expect([inProcess.code, inProcess.out]).toEqual([3, expect.stringContaining(`no run on ${fixed.slice(0, 12)}`)])
  expect(forgeTip(w)).toBe(base1)

  // A stale head: another clone pushed to the forge's copy of A meanwhile, so the merge refuses to force over it.
  const other = `${root}-wt-other-clone`
  Bun.spawnSync(["git", "clone", "-q", loadState(w.state).bare, other])
  sh(other, "-c", "user.name=O", "-c", "user.email=o@atelier.invalid", "checkout", "-q", A)
  writeFileSync(join(other, "a.txt"), "A, said better\n")
  sh(other, "-c", "user.name=O", "-c", "user.email=o@atelier.invalid", "commit", "-qam", "Word A better")
  sh(other, "push", "-q", "origin", A)
  ci(w, A, fixed, "success")
  const stale = cli(w, root, winner, "merge", A)
  expect([stale.code, stale.out]).toEqual([1, expect.stringContaining("could not be pushed")])
  expect(forgeTip(w)).toBe(base1)

  // The implementer brings it in; CI passes on that head, and the item lands through the forge.
  sh(wtI, "pull", "-q", "--no-edit", "--no-rebase", "origin", A)
  const head = f.git("rev-parse", A)
  ci(w, A, head, "success")
  const landed = cli(w, root, winner, "merge", A)
  expect([landed.code, landed.out]).toEqual([0, expect.stringContaining("The forge merged pull request")])
  expect(onForge(w, "a.txt")).toBe("A, said better\n")
  expect(onForge(w, "a.test")).toBe("A has a test\n")
  expect(sh(loadState(w.state).bare, "log", "-1", "--format=%B", "master")).toContain(`Atelier-Merge: ${A}`)
  expect(json(cli(w, root, LEAD, "show", A, "--json")).item.status).toBe("done")

  // ---- Interruption: a publish killed after the forge merged, before it heard back, is only cleaned up on resume.
  setState(w, { hangAfterMerge: true })
  const killed = Bun.spawn([bin, "publish", "drop", B, "--reason", "A covers it", "--thread", LEAD], { cwd: root, stdout: "pipe", stderr: "pipe", env: env(LEAD) })
  for (let i = 0; i < 300 && !loadState(w.state).hungPid; i++) await Bun.sleep(100)
  const hung = loadState(w.state).hungPid
  expect(hung).toBeNumber()
  killed.kill("SIGKILL")
  await killed.exited
  process.kill(hung!, "SIGKILL")
  setState(w, { hangAfterMerge: false, hungPid: undefined })
  expect(onForge(w, `.atelier/items/${B}/item.md`)).toContain("status: dropped")
  const left = f.git("branch", "--list", "backlog/publish-drop-*", "--format=%(refname:short)")
  expect(left).toMatch(/^backlog\/publish-drop-[0-9a-f]+$/)
  const merges = () => loadState(w.state).calls.filter((c) => c[0] === "pr" && c[1] === "merge").length
  expect(f.git("worktree", "list")).toContain("atelier-publish-drop-")
  const mergesBefore = merges()
  const resumed = cli(w, root, LEAD, "publish", "--resume", left)
  expect([resumed.code, resumed.out]).toEqual([0, expect.stringContaining("has already merged")])
  expect(merges()).toBe(mergesBefore)
  expect(f.git("worktree", "list")).not.toContain("atelier-publish-")
  expect(f.git("branch", "--list", "backlog/publish-*")).toBe("")

  // ---- The mission's Result, written on a backlog branch and published; the mission closes.
  const wtR = `${root}-wt-result`
  f.git("worktree", "add", "-q", "-b", "backlog/result-x", wtR, "origin/master")
  const closing = cli(w, wtR, LEAD, "close", M, "--branch", "backlog/result-x")
  expect([closing.code, closing.out]).toEqual([1, expect.stringContaining("Result")])
  writeFileSync(join(wtR, mpath), readFileSync(join(wtR, mpath), "utf8").replace("## Result\n", "## Result\n\nX works: A landed through the forge and B was covered by it.\n"))
  sh(wtR, "commit", "-qam", "Write the Result")
  expect(cli(w, wtR, LEAD, "close", M, "--branch", "backlog/result-x").code).toBe(0)
  const published = cli(w, wtR, LEAD, "publish")
  expect([published.code, published.out]).toEqual([0, expect.stringContaining("The forge merged pull request")])
  expect(onForge(w, mpath)).toContain("status: done")
  expect(onForge(w, mpath)).toContain("A landed through the forge")

  // ---- A standalone item, outside any mission.
  const started = cli(w, root, IMPL2, "start", "--new", "Fix the typo", "--json")
  expect(started.code).toBe(0)
  const S = json(started).id as string
  const wtS = `${root}-wt-standalone`
  f.git("worktree", "add", "-q", wtS, S)
  writeFileSync(join(wtS, "typo.txt"), "fixed\n")
  writeBody(wtS, `.atelier/items/${S}/item.md`, "## Goal\n\nFix the typo.\n\n## Ready for review\n\n- [x] The typo is fixed.\n\n## Scope\n\ntypo.txt.\n\n## Report\n\nFixed.\n")
  sh(wtS, "add", "-A")
  sh(wtS, "commit", "-qm", "Fix the typo")
  expect(cli(w, wtS, IMPL2, "submit").code).toBe(0)
  reviewAs(w, REVIEWER, "items", S, S, 1, summary, "approve")
  ci(w, S, f.git("rev-parse", S), "success")
  const standalone = cli(w, root, IMPL2, "merge", S)
  expect([standalone.code, standalone.out]).toEqual([0, expect.stringContaining("The forge merged pull request")])
  expect(onForge(w, "typo.txt")).toBe("fixed\n")

  // ---- The end: every record reads, the mission is done, nothing is left open, and the clone matches the forge.
  expect(cli(w, root, LEAD, "check").code).toBe(0)
  const done = json(cli(w, root, LEAD, "show", M, "--json"))
  expect([done.mission.mission.status, done.mission.items.map((i: { id: string; status: string }) => [i.id, i.status]).sort()]).toEqual(["done", [[A, "done"], [B, "dropped"]].sort()])
  expect(f.git("rev-parse", "master")).toBe(forgeTip(w))
  expect(loadState(w.state).pulls.every((p) => p.state !== "OPEN")).toBe(true)
  expect(existsSync(join(f.git("rev-parse", "--path-format=absolute", "--git-common-dir"), "atelier-publish-"))).toBe(false)
}, 180_000)
