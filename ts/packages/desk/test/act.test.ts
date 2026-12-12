// The human's actions from the Desk, tested through to the record the forge
// holds: a served repository with a bare remote as its forge, the Desk's
// clone in a temporary state directory, and delivery's forge writes, which
// push for real under a lease and close pull requests on a controlled forge
// (`FakeGitHub`, a `gh` transport over the bare remote, reached as
// https://github.com/t/t.git through `insteadOf`). Every refusal is
// checked to change nothing: the remote's refs, the served repository's refs
// and its checkout.
import { afterEach, describe, expect, test } from "bun:test"
import { HUMAN, type Session, claim, drop, openSession, parseDecisions, set } from "@atelier/core"
import { Effect } from "effect"
import { mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { basename, join } from "node:path"
import { Fixture, reviewText } from "../../core/test/fixture.ts"
import { rustCheck } from "../../core/test/harness.ts"
import { cloneDir } from "../src/act.ts"
import { parseConfig } from "../src/config.ts"
import { type Forge, type ForgeWrites, GitHubForge, forgeWrites } from "../src/forge.ts"
import { FakeGitHub } from "../../delivery/test/fake-forge.ts"
import { APP_HEADER, Desk } from "../src/server.ts"

// Every GitHub URL a Git command here might reach goes nowhere, unless a
// repository's own longer `insteadOf` sends it to its bare remote.
process.env.GIT_CONFIG_COUNT = "1"
process.env.GIT_CONFIG_KEY_0 = "url./nonexistent/github/.insteadOf"
process.env.GIT_CONFIG_VALUE_0 = "https://github.com/"

const cleanup: (() => void)[] = []
afterEach(() => {
  for (const c of cleanup.splice(0)) c()
})

function sh(dir: string, ...args: string[]): string {
  const p = Bun.spawnSync(["git", ...args], { cwd: dir, stdout: "pipe", stderr: "pipe" })
  if (!p.success) throw new Error(`git ${args.join(" ")}: ${p.stderr.toString()}`)
  return p.stdout.toString().trim()
}

function temp(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  cleanup.push(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}

const PLAN = "## Why\n\nBecause.\n\n## Outcome\n\nDone.\n\n## Success criteria\n\nIt works.\n\n## Scope\n\nSmall.\n\n## Authority\n\nThe lead.\n"

/** The controlled forge of each served repository, by its directory. */
const forges = new Map<string, FakeGitHub>()

/**
 * A served repository whose forge is a bare remote reached as GitHub's, with
 * an agreed mission t-m1 and a proposed plan t-p9 pushed to the forge and
 * fetched, and t-p9's pull request open there.
 */
function served(): { f: Fixture; bare: string; plan: string; gh: FakeGitHub } {
  const f = Fixture.withOrigin()
  cleanup.push(() => f.dispose())
  const gh = new FakeGitHub(f.dir + "-origin.git")
  f.git("remote", "set-url", "origin", gh.url)
  f.git("config", `url.${gh.bare}.insteadOf`, gh.url)
  forges.set(f.dir, gh)
  cleanup.push(() => forges.delete(f.dir))
  f.mission("t-m1", { lead: "lead", body: PLAN }).item("t-a1", { mission: "t-m1" }).commit("Plan t-m1")
  f.git("push", "-q", "origin", "master")
  const plan = f.onBranch("t-p9", (x) => {
    x.mission("t-p9", { body: PLAN }).item("t-q8", { mission: "t-p9" })
  })
  f.git("push", "-q", "origin", "t-p9")
  f.git("fetch", "-q", "origin")
  gh.open("t-p9")
  return { f, bare: gh.bare, plan, gh }
}

/** A second clone of the forge, as another person or thread has it. */
function elsewhere(bare: string): string {
  const dir = temp("desk-elsewhere-")
  sh(dir, "clone", "-q", bare, ".")
  sh(dir, "config", "user.name", "Other")
  sh(dir, "config", "user.email", "other@atelier.invalid")
  sh(dir, "config", "commit.gpgsign", "false")
  return dir
}

/** Delivery's forge writes on the controlled forge of the repository at `dir`. */
const writes = (dir: string): ForgeWrites => forgeWrites(new GitHubForge(forges.get(dir)?.transport ?? (async () => ({ code: 1, stdout: "", stderr: "no forge here" }))))

/** Each pull request on `gh`: its branch, state and comments. */
const pulls = (gh: FakeGitHub) => gh.pulls.map((p) => ({ head: p.head, state: p.state, comments: p.comments }))

function desk(dir: string, o: { caller?: string; writes?: ForgeWrites | null; beforeWrite?: (clone: string) => Promise<void> } = {}) {
  const state = temp("desk-state-")
  const forge: Forge = { listPullRequests: async () => [], checks: async () => [], ...(o.writes === null ? {} : { writes: o.writes ?? writes(dir) }) }
  const d = new Desk(parseConfig({ caller: o.caller ?? "human", repos: [dir], fetch_seconds: 0, state }, "/nowhere/desk.toml"), {
    forge,
    builtFrom: "test",
    ...(o.beforeWrite ? { beforeWrite: o.beforeWrite } : {}),
  })
  return { d, state }
}

async function post(d: Desk, body: unknown, headers: Record<string, string> = { [APP_HEADER]: "1", "content-type": "application/json" }, method = "POST") {
  const h = new Headers(headers)
  h.set("host", "localhost:3780")
  const r = await d.handle(new Request("http://localhost/api/action", { method, headers: h, ...(method === "POST" ? { body: typeof body === "string" ? body : JSON.stringify(body) } : {}) }))
  const text = await r.text()
  let parsed: any = text
  try {
    parsed = JSON.parse(text)
  } catch {}
  return { status: r.status, body: parsed }
}

async function page(d: Desk, repo: string, id: string): Promise<any> {
  const h = new Headers({ host: "localhost:3780" })
  const r = await d.handle(new Request(`http://localhost/api/repos/${repo}/missions/${id}`, { headers: h }))
  return r.json()
}

/** Everything a refused action must leave as it was: the forge's refs, the served repository's refs and its checkout. */
function snapshot(f: Fixture, bare: string): string {
  return [sh(bare, "for-each-ref"), f.git("for-each-ref"), f.git("rev-parse", "HEAD"), f.git("status", "--porcelain", "--untracked-files=all")].join("\n--\n")
}

const missionOn = (bare: string, branch: string, id: string) => sh(bare, "show", `${branch}:.atelier/missions/${id}/mission.md`)

describe("the stop", () => {
  test("a proposed plan is dropped on its branch in the Desk's clone, pushed and its pull request closed, and the served checkout is untouched", async () => {
    const { f, bare, plan, gh } = served()
    const { d, state } = desk(f.dir)
    const repo = basename(f.dir)
    expect((await page(d, repo, "t-p9")).can_stop).toBe(true)
    const before = { head: f.git("rev-parse", "HEAD"), heads: f.git("for-each-ref", "refs/heads"), status: f.git("status", "--porcelain", "--untracked-files=all") }

    // A clone made before the stop, where core's own drop runs for comparison.
    const other = elsewhere(bare)
    const r = await post(d, { action: "stop", repo, id: "t-p9", reason: "Not now." })
    expect(r.status).toBe(200)
    expect(r.body.result).toBe("done")
    expect(r.body.paths).toEqual([".atelier/missions/t-p9/mission.md"])
    expect(r.body.text).toContain("closed its pull request #1")
    const tip = sh(bare, "rev-parse", "t-p9")
    expect(r.body.commit).toBe(tip)
    expect(sh(bare, "rev-parse", "t-p9^")).toBe(plan)
    expect(sh(bare, "log", "-1", "--format=%s", "t-p9")).toBe("Drop t-p9")
    const pushed = missionOn(bare, "t-p9", "t-p9")
    expect(pushed).toContain("status: dropped")
    expect(pushed).toContain("## Result\n\nDropped: Not now.")
    expect(pulls(gh)).toEqual([{ head: "t-p9", state: "CLOSED", comments: ["Stopped from the Desk by human: Not now."] }])

    // The record is the one core's own drop writes from the same plan.
    sh(other, "checkout", "-q", "t-p9")
    expect(sh(other, "rev-parse", "HEAD")).toBe(plan)
    const done = await Effect.runPromise(openSession(other, HUMAN).pipe(Effect.flatMap((s) => drop(s, "t-p9", "Not now."))))
    expect(sh(other, "show", `${done.written!.commit}:.atelier/missions/t-p9/mission.md`)).toBe(pushed)

    // Written in the Desk's own clone, never in the served checkout.
    expect(sh(cloneDir(state, repo), "rev-parse", "refs/heads/t-p9")).toBe(tip)
    expect(f.git("rev-parse", "HEAD")).toBe(before.head)
    expect(f.git("for-each-ref", "refs/heads")).toBe(before.heads)
    expect(f.git("status", "--porcelain", "--untracked-files=all")).toBe(before.status)
    // The served repository fetched the push, so the page reads the stop.
    expect(f.git("rev-parse", "refs/remotes/origin/t-p9")).toBe(tip)
    expect((await page(d, repo, "t-p9")).mission.state).toMatch(/^(stopped|stop_pending)$/)
  })

  test("an agreed mission is dropped on a backlog branch that is pushed for delivery to land, and the base is left alone", async () => {
    const { f, bare, gh } = served()
    const { d } = desk(f.dir)
    const repo = basename(f.dir)
    const base = sh(bare, "rev-parse", "master")
    expect((await page(d, repo, "t-m1")).can_stop).toBe(true)

    const r = await post(d, { action: "stop", repo, id: "t-m1", reason: "Superseded." })
    expect(r.body.result).toBe("done")
    expect(sh(bare, "rev-parse", "master")).toBe(base)
    const pushed = missionOn(bare, "backlog/drop-t-m1", "t-m1")
    expect(pushed).toContain("status: dropped")
    expect(pushed).toContain("Dropped: Superseded.")
    expect(sh(bare, "rev-parse", "backlog/drop-t-m1^")).toBe(base)
    expect(pulls(gh)).toEqual([{ head: "t-p9", state: "OPEN", comments: [] }])
    const after = await page(d, repo, "t-m1")
    expect(after.mission.state).toBe("stop_pending")
    expect(after.stop_on).toBe("origin/backlog/drop-t-m1")
  })

  test("a plan that merged since the Desk last fetched is refused as agreed now, and nothing changes", async () => {
    const { f, bare } = served()
    // Another clone agrees the plan and merges it; the served repository has not fetched.
    const other = elsewhere(bare)
    sh(other, "checkout", "-q", "t-p9")
    const text = readFileSync(join(other, ".atelier/missions/t-p9/mission.md"), "utf8")
    expect(text).toContain("status: open")
    sh(other, "checkout", "-q", "master")
    sh(other, "merge", "-q", "--no-ff", "-m", "Merge t-p9", "origin/t-p9")
    sh(other, "push", "-q", "origin", "master")
    const { d } = desk(f.dir)
    const before = snapshot(f, bare)
    const r = await post(d, { action: "stop", repo: basename(f.dir), id: "t-p9", reason: "Too late?" })
    expect(r.body.result).toBe("refused")
    expect(r.body.text).toContain("merged since this Desk last fetched")
    expect(snapshot(f, bare)).toBe(before)
  })

  test("a go-ahead for a plan that merged since the Desk last fetched is refused, and nothing changes", async () => {
    const { f, bare, plan } = served()
    const other = elsewhere(bare)
    sh(other, "merge", "-q", "--no-ff", "-m", "Merge t-p9", "origin/t-p9")
    sh(other, "push", "-q", "origin", "master")
    const { d } = desk(f.dir)
    const before = snapshot(f, bare)
    const r = await post(d, { action: "authorize", repo: basename(f.dir), id: "t-p9", commit: plan, direction: "Yes." })
    expect(r.body.result).toBe("refused")
    expect(r.body.text).toContain("is no longer a proposed plan")
    expect(snapshot(f, bare)).toBe(before)
  })

  test("a branch that moved on the forge after the Desk's clone read it refuses the push, and the forge keeps the other commit", async () => {
    const { f, bare } = served()
    const other = elsewhere(bare)
    let moved = ""
    const { d } = desk(f.dir, {
      beforeWrite: async () => {
        sh(other, "checkout", "-q", "t-p9")
        sh(other, "commit", "-q", "--allow-empty", "-m", "Keep planning")
        sh(other, "push", "-q", "origin", "t-p9")
        moved = sh(other, "rev-parse", "HEAD")
      },
    })
    const r = await post(d, { action: "stop", repo: basename(f.dir), id: "t-p9", reason: "Stop it." })
    expect(r.status).toBe(500)
    expect(r.body.error).toContain("was not pushed, so nothing is published")
    expect(sh(bare, "rev-parse", "t-p9")).toBe(moved)
    expect(missionOn(bare, "t-p9", "t-p9")).not.toContain("status: dropped")
  })

  test("stopping the Desk waits for an action it accepted to publish, and refuses a new one", async () => {
    const { f, bare } = served()
    let reached = () => {}
    const atWrite = new Promise<void>((r) => (reached = r))
    let release = () => {}
    const held = new Promise<void>((r) => (release = r))
    const { d } = desk(f.dir, {
      beforeWrite: async () => {
        reached()
        await held
      },
    })
    const repo = basename(f.dir)
    const stopping = post(d, { action: "stop", repo, id: "t-p9", reason: "Not now." })
    await atWrite
    let closed = false
    const closing = d.close().then(() => void (closed = true))
    const before = snapshot(f, bare)
    const late = await post(d, { action: "stop", repo, id: "t-m1", reason: "Also." })
    expect(late.status).toBe(503)
    expect(snapshot(f, bare)).toBe(before)
    await Bun.sleep(50)
    expect(closed).toBe(false)
    release()
    await closing
    // The accepted action had pushed before stopping finished.
    expect(missionOn(bare, "t-p9", "t-p9")).toContain("status: dropped")
    expect((await stopping).body.result).toBe("done")
  })
})

describe("the go-ahead", () => {
  test("the human's go-ahead is recorded for the plan commit they read, under the configured caller with no relay, and the page shows what is still owed", async () => {
    const { f, bare, plan } = served()
    const { d } = desk(f.dir, { caller: "ada" })
    const repo = basename(f.dir)
    const shown = await page(d, repo, "t-p9")
    // One source: the plan's served standing (atelier-uzmq), with the commit it was read at.
    expect(shown.can_authorize).toBe(true)
    const own = (p: any) => p.plan_changes.find((s: { branch: string; amendment: boolean }) => s.branch === p.mission.branch && !s.amendment)
    expect(own(shown)).toMatchObject({ head: plan, go_ahead: { state: "missing", covering: null } })
    expect(own(shown).requirements.some((o: { resolver: string; decision: boolean }) => o.resolver === "human" && o.decision)).toBe(true)

    const r = await post(d, { action: "authorize", repo, id: "t-p9", commit: plan, direction: "Go ahead with it." })
    expect(r.body.result).toBe("done")
    expect(r.body.paths).toEqual([".atelier/missions/t-p9/mission.md"])
    expect(r.body.text).toContain("Still owed before it can merge")
    const pushed = missionOn(bare, "t-p9", "t-p9")
    const line = pushed.split("\n").find((l) => l.startsWith("- Go-ahead"))!
    expect(line).toMatch(new RegExp(`^- Go-ahead from ada for the plan at ${plan}, \\d{4}-\\d\\d-\\d\\dT[^ ]+: Go ahead with it\\.$`))
    expect(line).not.toContain("relayed by")

    const after = await page(d, repo, "t-p9")
    expect(own(after).head).toBe(r.body.commit)
    expect(own(after).go_ahead.state).toBe("covered")
    expect(own(after).go_ahead.covering).toMatchObject({ from: "ada", commit: plan, relayed_by: null, direction: "Go ahead with it." })
    expect(own(after).requirements.every((o: { resolver: string }) => o.resolver !== "human")).toBe(true)
    expect(own(after).requirements.length).toBeGreaterThan(0)
  })

  test("a go-ahead for a commit the plan has moved past is refused, and nothing changes", async () => {
    const { f, bare, plan } = served()
    const other = elsewhere(bare)
    sh(other, "checkout", "-q", "t-p9")
    sh(other, "commit", "-q", "--allow-empty", "-m", "Edit the plan")
    sh(other, "push", "-q", "origin", "t-p9")
    f.git("fetch", "-q", "origin")
    const { d } = desk(f.dir)
    const before = snapshot(f, bare)
    const r = await post(d, { action: "authorize", repo: basename(f.dir), id: "t-p9", commit: plan, direction: "Yes." })
    expect(r.body.result).toBe("refused")
    expect(r.body.text).toContain("moved since you read it")
    expect(snapshot(f, bare)).toBe(before)
  })

  test("a go-ahead by a caller whose review is only on the forge, not yet fetched, is refused for the plan as the forge has it", async () => {
    const { f, bare } = served()
    const other = elsewhere(bare)
    sh(other, "checkout", "-q", "t-p9")
    const review = join(other, ".atelier/missions/t-p9/reviews/1-adav.md")
    Bun.spawnSync(["mkdir", "-p", join(other, ".atelier/missions/t-p9/reviews")])
    await Bun.write(review, reviewText({ round: 1, reviewer: "ada", verdict: "approve" }))
    sh(other, "add", "-A")
    sh(other, "commit", "-q", "-m", "ada reviews t-p9")
    sh(other, "push", "-q", "origin", "t-p9")
    const current = sh(other, "rev-parse", "HEAD")
    const { d } = desk(f.dir, { caller: "ada" })
    const before = snapshot(f, bare)
    const r = await post(d, { action: "authorize", repo: basename(f.dir), id: "t-p9", commit: current, direction: "Yes." })
    expect(r.body.result).toBe("refused")
    expect(r.body.text).toContain("ada reviewed t-p9's plan")
    expect(snapshot(f, bare)).toBe(before)
    expect(missionOn(bare, "t-p9", "t-p9")).not.toContain("Go-ahead")
  })

  test("a go-ahead the forge moved past after the page was read, between the fetch and the write, is refused by the push", async () => {
    const { f, bare, plan } = served()
    const other = elsewhere(bare)
    const { d } = desk(f.dir, {
      beforeWrite: async () => {
        sh(other, "checkout", "-q", "t-p9")
        sh(other, "commit", "-q", "--allow-empty", "-m", "Edit the plan")
        sh(other, "push", "-q", "origin", "t-p9")
      },
    })
    const r = await post(d, { action: "authorize", repo: basename(f.dir), id: "t-p9", commit: plan, direction: "Yes." })
    expect(r.status).toBe(500)
    expect(missionOn(bare, "t-p9", "t-p9")).not.toContain("Go-ahead")
  })
})

describe("refusals change nothing", () => {
  const cases: [string, (plan: string, repo: string) => unknown, string, { caller?: string; writes?: null; setup?: (f: Fixture) => void }?][] = [
    ["an empty reason", (_, repo) => ({ action: "stop", repo, id: "t-p9", reason: "  " }), "A stop needs your reason, on one line"],
    ["a reason of two lines", (_, repo) => ({ action: "stop", repo, id: "t-p9", reason: "One.\nTwo." }), "A stop needs your reason, on one line"],
    ["an unknown mission", (_, repo) => ({ action: "stop", repo, id: "t-zz", reason: "Why." }), "No mission t-zz"],
    ["an item, not a mission", (_, repo) => ({ action: "stop", repo, id: "t-a1", reason: "Why." }), "No mission t-a1"],
    ["a mission stopped already", (_, repo) => ({ action: "stop", repo, id: "t-d0", reason: "Again." }), "stopped already", { setup: (f) => void f.mission("t-d0", { status: "dropped" }).commit("Drop t-d0") }],
    ["a done mission", (_, repo) => ({ action: "stop", repo, id: "t-e0", reason: "Late." }), "a finished mission is not stopped", { setup: (f) => void f.mission("t-e0", { status: "done" }).commit("Close t-e0") }],
    ["no forge writes", (_, repo) => ({ action: "stop", repo, id: "t-p9", reason: "Why." }), "no forge writes", { writes: null }],
    ["empty words", (plan, repo) => ({ action: "authorize", repo, id: "t-p9", commit: plan, direction: "" }), "A go-ahead needs your words, on one line"],
    ["words of two lines", (plan, repo) => ({ action: "authorize", repo, id: "t-p9", commit: plan, direction: "Yes.\nNo." }), "A go-ahead needs your words, on one line"],
    ["a commit that is not a full ID", (plan, repo) => ({ action: "authorize", repo, id: "t-p9", commit: plan.slice(0, 12), direction: "Yes." }), "not the full ID"],
    ["a go-ahead for an agreed mission", (plan, repo) => ({ action: "authorize", repo, id: "t-m1", commit: plan, direction: "Yes." }), "not a proposed plan"],
    ["a go-ahead with no forge writes", (plan, repo) => ({ action: "authorize", repo, id: "t-p9", commit: plan, direction: "Yes." }), "no forge writes", { writes: null }],
    ["a go-ahead for an unknown plan", (plan, repo) => ({ action: "authorize", repo, id: "t-zz", commit: plan, direction: "Yes." }), "No plan t-zz"],
    ["a caller who reviewed the plan", (plan, repo) => ({ action: "authorize", repo, id: "t-p9", commit: plan, direction: "Yes." }), "reviewed t-p9's plan", { caller: "rev" }],
  ]
  for (const [what, body, says, o = {}] of cases)
    test(`${what} is refused`, async () => {
      const { f, bare } = served()
      f.git("checkout", "-q", "t-p9")
      f.planReview("t-p9", "1-r1vw", { round: 1, reviewer: "rev", verdict: "approve" }).commit("Review t-p9")
      f.git("push", "-q", "origin", "t-p9")
      f.git("checkout", "-q", "master")
      o.setup?.(f)
      f.git("push", "-q", "origin", "master")
      f.git("fetch", "-q", "origin")
      const plan = f.git("rev-parse", "t-p9")
      const { d } = desk(f.dir, { ...(o.caller ? { caller: o.caller } : {}), ...(o.writes === null ? { writes: null } : {}) })
      const before = snapshot(f, bare)
      const r = await post(d, body(plan, basename(f.dir)))
      expect(r.status).toBe(200)
      expect(r.body.result).toBe("refused")
      expect(r.body.text).toContain(says)
      expect(snapshot(f, bare)).toBe(before)
    })

  test("core's refusal is passed through with its conditions: a plan the human reviewed gets no go-ahead from the human", async () => {
    const { f, bare } = served()
    f.git("checkout", "-q", "t-p9")
    f.planReview("t-p9", "1-h1vw", { round: 1, reviewer: HUMAN, verdict: "approve" }).commit("The human reviews t-p9")
    f.git("push", "-q", "origin", "t-p9")
    f.git("checkout", "-q", "master")
    f.git("fetch", "-q", "origin")
    const { d } = desk(f.dir, { caller: "ada" })
    const before = snapshot(f, bare)
    const r = await post(d, { action: "authorize", repo: basename(f.dir), id: "t-p9", commit: f.git("rev-parse", "t-p9"), direction: "Yes." })
    expect(r.body.result).toBe("refused")
    expect(r.body.conditions).toEqual([expect.objectContaining({ kind: "refused", reason: "self review", resolver: "human", decision: true })])
    expect(r.body.rules).toEqual([r.body.conditions[0].message])
    expect(snapshot(f, bare)).toBe(before)
  })

  test("a plan's branch the forge does not have, as last fetched, is refused", async () => {
    const { f, bare } = served()
    f.onBranch("t-n7", (x) => void x.mission("t-n7", { body: PLAN }))
    const { d } = desk(f.dir)
    const before = snapshot(f, bare)
    const r = await post(d, { action: "stop", repo: basename(f.dir), id: "t-n7", reason: "No." })
    expect(r.body.result).toBe("refused")
    expect(r.body.text).toContain("is not on origin as this Desk last fetched it")
    expect((await page(d, basename(f.dir), "t-n7")).can_stop).toBe(false)
    expect(snapshot(f, bare)).toBe(before)
  })

  test("a repository with no forge remote is refused", async () => {
    const f = new Fixture()
    cleanup.push(() => f.dispose())
    f.mission("t-m1", { lead: "lead", body: PLAN }).commit("Plan t-m1")
    const { d } = desk(f.dir)
    const heads = f.git("for-each-ref")
    const r = await post(d, { action: "stop", repo: basename(f.dir), id: "t-m1", reason: "No." })
    expect(r.body.result).toBe("refused")
    expect(r.body.text).toContain("names no forge remote")
    expect(f.git("for-each-ref")).toBe(heads)
  })

  test("without forge writes the page offers neither a stop nor a go-ahead", async () => {
    const { f } = served()
    const { d } = desk(f.dir, { writes: null })
    const shown = await page(d, basename(f.dir), "t-p9")
    expect(shown.can_stop).toBe(false)
    expect(shown.can_authorize).toBe(false)
    expect((await page(d, basename(f.dir), "t-m1")).can_stop).toBe(false)
  })
})

describe("only the app acts, with a well-formed request", () => {
  const stopOf = (repo: string) => ({ action: "stop", repo, id: "t-p9", reason: "Why." })

  test("a missing app header, a foreign Origin and the wrong method are refused before anything runs", async () => {
    const { f, bare } = served()
    const { d } = desk(f.dir)
    const repo = basename(f.dir)
    const before = snapshot(f, bare)
    expect((await post(d, stopOf(repo), { "content-type": "application/json" })).status).toBe(403)
    expect((await post(d, stopOf(repo), { [APP_HEADER]: "0", "content-type": "application/json" })).status).toBe(403)
    expect((await post(d, stopOf(repo), { [APP_HEADER]: "1", "content-type": "application/json", origin: "https://evil.example" })).status).toBe(403)
    expect((await post(d, stopOf(repo), { [APP_HEADER]: "1", "content-type": "application/json", origin: "null" })).status).toBe(403)
    expect((await post(d, stopOf(repo), { [APP_HEADER]: "1" }, "GET")).status).toBe(405)
    expect((await post(d, stopOf(repo), { [APP_HEADER]: "1", "content-type": "application/json" }, "PUT")).status).toBe(405)
    expect(snapshot(f, bare)).toBe(before)
    // The app's own Origin is answered.
    expect((await post(d, stopOf(repo), { [APP_HEADER]: "1", "content-type": "application/json", origin: "http://localhost:5173" })).body.result).toBe("done")
  })

  test("a body that is not an action, an ID that is not one and an unknown repository are refused", async () => {
    const { f, bare } = served()
    const { d } = desk(f.dir)
    const repo = basename(f.dir)
    const before = snapshot(f, bare)
    expect((await post(d, stopOf(repo), { [APP_HEADER]: "1", "content-type": "text/plain" })).status).toBe(415)
    expect((await post(d, "{not json", { [APP_HEADER]: "1", "content-type": "application/json" })).status).toBe(400)
    expect((await post(d, { ...stopOf(repo), caller: "human" })).status).toBe(422)
    expect((await post(d, { ...stopOf(repo), action: "merge" })).status).toBe(422)
    expect((await post(d, { action: "stop", repo, id: "t-p9" })).status).toBe(422)
    expect((await post(d, { action: "authorize", repo, id: "t-p9", commit: "x", direction: "Yes.", from: "human" })).status).toBe(422)
    expect((await post(d, { ...stopOf(repo), id: "--upload-pack=x" })).status).toBe(400)
    expect((await post(d, { ...stopOf(repo), repo: "elsewhere" })).status).toBe(404)
    expect((await post(d, { ...stopOf(repo), repo: `../${repo}` })).status).toBe(404)
    expect(snapshot(f, bare)).toBe(before)
  })
})

/** `served()` with item t-h1 waiting on the human, t-h2 done though still labelled, pushed and fetched. */
function servedQuestion() {
  const s = served()
  s.f.item("t-h1", { title: "Pick a name", labels: ["needs-human"] }).item("t-h2", { status: "done", labels: ["needs-human"] }).commit("Ask")
  s.f.git("push", "-q", "origin", "master")
  s.f.git("fetch", "-q", "origin")
  return s
}

async function itemPage(d: Desk, repo: string, id: string): Promise<any> {
  const r = await d.handle(new Request(`http://localhost/api/repos/${repo}/items/${id}`, { headers: new Headers({ host: "localhost:3780" }) }))
  return r.json()
}

const itemOn = (bare: string, branch: string, id: string) => sh(bare, "show", `${branch}:.atelier/items/${id}/item.md`)

describe("the answer", () => {
  test("the human's answer is a Decisions entry under the configured caller, with the label removed in the same commit, pushed on a backlog branch", async () => {
    const { f, bare } = servedQuestion()
    const { d, state } = desk(f.dir, { caller: "ada" })
    const repo = basename(f.dir)
    expect((await itemPage(d, repo, "t-h1")).can_answer).toBe(true)
    const base = sh(bare, "rev-parse", "master")
    const before = { head: f.git("rev-parse", "HEAD"), heads: f.git("for-each-ref", "refs/heads"), status: f.git("status", "--porcelain", "--untracked-files=all") }

    const r = await post(d, { action: "answer", repo, id: "t-h1", words: "Call it Loom." })
    expect(r.status).toBe(200)
    expect(r.body.result).toBe("done")
    expect(r.body.paths).toEqual([".atelier/items/t-h1/item.md"])
    expect(r.body.text).toContain("Pushed backlog/answer-t-h1 to origin.")
    const tip = sh(bare, "rev-parse", "backlog/answer-t-h1")
    expect(r.body.commit).toBe(tip)
    expect(sh(bare, "rev-parse", "backlog/answer-t-h1^")).toBe(base)
    expect(sh(bare, "rev-parse", "master")).toBe(base)
    const record = itemOn(bare, "backlog/answer-t-h1", "t-h1")
    expect(record).toContain("labels: []")
    expect(record).toMatch(/\n## Decisions\n\n### \d{4}-\d\d-\d\d: Pick a name\n\nAnswer by ada: Call it Loom\.$/)
    expect(record).not.toContain("Relayed by")

    // Written in the Desk's own clone, never in the served checkout.
    expect(sh(cloneDir(state, repo), "rev-parse", "refs/heads/backlog/answer-t-h1")).toBe(tip)
    expect(f.git("rev-parse", "HEAD")).toBe(before.head)
    expect(f.git("for-each-ref", "refs/heads")).toBe(before.heads)
    expect(f.git("status", "--porcelain", "--untracked-files=all")).toBe(before.status)

    // The base still asks until that branch lands; a second answer is refused by core, on the branch as the forge has it.
    const again = await post(d, { action: "answer", repo, id: "t-h1", words: "No, Weft." })
    expect(again.body.result).toBe("refused")
    expect(again.body.conditions).toEqual([expect.objectContaining({ kind: "refused", reason: "wrong status", message: "t-h1 is not labelled needs-human on backlog/answer-t-h1: its question is answered there already" })])
    expect(again.body.rules).toEqual([again.body.conditions[0].message])
    expect(sh(bare, "rev-parse", "backlog/answer-t-h1")).toBe(tip)
    // The branch as the forge has it reads in the Rust tool too, where ATELIER_BASELINE names one.
    await rustCheck(f, ["origin/backlog/answer-t-h1"])
  })

  test("a question raised on a started item's own branch is answered and pushed there, and the item stops waiting", async () => {
    const { f, bare } = servedQuestion()
    const runAs = async (caller: string, op: (s: Session) => Effect.Effect<unknown, unknown>) => Effect.runPromise(openSession(f.dir, caller).pipe(Effect.flatMap(op)))
    // Filed unlabelled on the base; the implementer claims it and raises the question on its branch.
    f.item("t-w1", { title: "Choose a store" }).commit("File t-w1")
    f.git("push", "-q", "origin", "master")
    await runAs("worker", (s) => claim(s, "t-w1"))
    f.git("checkout", "-q", "t-w1")
    await runAs("worker", (s) => set(s, "t-w1", { labels: ["needs-human"] }))
    f.git("push", "-q", "origin", "t-w1")
    f.git("checkout", "-q", "master")
    f.git("fetch", "-q", "origin")
    const repo = basename(f.dir)
    const { d } = desk(f.dir, { caller: "ada" })
    const shown = await itemPage(d, repo, "t-w1")
    expect([shown.row.status, shown.row.labels, shown.can_answer]).toEqual(["building", ["needs-human"], true])
    const was = sh(bare, "rev-parse", "t-w1")

    const r = await post(d, { action: "answer", repo, id: "t-w1", words: "Use Loom." })
    expect(r.body.result).toBe("done")
    expect(r.body.text).toContain("Pushed t-w1 to origin.")
    expect(sh(bare, "rev-parse", "t-w1^")).toBe(was)
    const record = itemOn(bare, "t-w1", "t-w1")
    expect(record).toContain("labels: []")
    expect(record).toContain("status: building")
    const body = record.slice(record.indexOf("\n---\n", 4) + 5)
    expect(parseDecisions(".atelier/items/t-w1/item.md", body).map((x) => x.answer)).toEqual([{ by: "ada", text: "Use Loom." }])
    await rustCheck(f, ["origin/t-w1"])
    // The served repository fetched the push: the item no longer waits, and the page offers no answer.
    const after = await itemPage(d, repo, "t-w1")
    expect([after.row.needs_human, after.can_answer]).toEqual([false, false])
  })

  test("an item claimed on the forge since the Desk last fetched is refused, changing nothing, and answered on its branch once fetched", async () => {
    const { f, bare } = servedQuestion()
    // Another clone claims t-h1 and pushes its branch; the served repository has not fetched it.
    const other = elsewhere(bare)
    await Effect.runPromise(openSession(other, "worker").pipe(Effect.flatMap((s) => claim(s, "t-h1"))))
    sh(other, "push", "-q", "origin", "t-h1")
    const claimed = sh(bare, "rev-parse", "t-h1")
    const repo = basename(f.dir)
    const { d } = desk(f.dir, { caller: "ada" })
    const shown = await itemPage(d, repo, "t-h1")
    expect([shown.row.status, shown.can_answer]).toEqual(["open", true])
    const before = snapshot(f, bare)
    const r = await post(d, { action: "answer", repo, id: "t-h1", words: "Call it Loom." })
    expect(r.body.result).toBe("refused")
    expect(r.body.text).toContain("t-h1 changed on origin since this Desk last fetched: its question is now answered on t-h1, not backlog/answer-t-h1")
    expect(r.body.next).toBe("Read the page again and repeat it.")
    expect(snapshot(f, bare)).toBe(before)

    // Once the served repository has fetched, the page reads it started and the answer goes on its branch.
    f.git("fetch", "-q", "origin")
    expect((await itemPage(d, repo, "t-h1")).row.status).toBe("building")
    const again = await post(d, { action: "answer", repo, id: "t-h1", words: "Call it Loom." })
    expect(again.body.result).toBe("done")
    expect(sh(bare, "rev-parse", "t-h1^")).toBe(claimed)
    expect(sh(bare, "for-each-ref", "--format=%(refname)", "refs/heads/backlog/")).toBe("")
    expect(itemOn(bare, "t-h1", "t-h1")).toContain("Answer by ada: Call it Loom.")
    const after = await itemPage(d, repo, "t-h1")
    expect([after.row.status, after.row.needs_human, after.can_answer]).toEqual(["building", false, false])
    await rustCheck(f, ["origin/t-h1"])
  })

  test("a started item's branch the forge lacks, as last fetched, is refused and not offered", async () => {
    const { f, bare } = servedQuestion()
    f.item("t-w2").commit("File t-w2")
    f.git("push", "-q", "origin", "master")
    await Effect.runPromise(openSession(f.dir, "worker").pipe(Effect.flatMap((s) => claim(s, "t-w2"))))
    f.git("checkout", "-q", "t-w2")
    await Effect.runPromise(openSession(f.dir, "worker").pipe(Effect.flatMap((s) => set(s, "t-w2", { labels: ["needs-human"] }))))
    f.git("checkout", "-q", "master")
    const repo = basename(f.dir)
    const { d } = desk(f.dir)
    expect((await itemPage(d, repo, "t-w2")).can_answer).toBe(false)
    const before = snapshot(f, bare)
    const r = await post(d, { action: "answer", repo, id: "t-w2", words: "Yes." })
    expect(r.body.result).toBe("refused")
    expect(r.body.text).toContain("t-w2's branch t-w2, where its question is, is not on origin")
    expect(snapshot(f, bare)).toBe(before)
  })

  test("an answer the forge's branch moved past between the fetch and the push is refused by the push, and the forge keeps the other commit", async () => {
    const { f, bare } = servedQuestion()
    const other = elsewhere(bare)
    let moved = ""
    const { d } = desk(f.dir, {
      beforeWrite: async () => {
        sh(other, "checkout", "-q", "-b", "backlog/answer-t-h1", "origin/master")
        sh(other, "commit", "-q", "--allow-empty", "-m", "Someone else's change")
        sh(other, "push", "-q", "origin", "backlog/answer-t-h1")
        moved = sh(other, "rev-parse", "HEAD")
      },
    })
    const r = await post(d, { action: "answer", repo: basename(f.dir), id: "t-h1", words: "Yes." })
    expect(r.status).toBe(500)
    expect(r.body.error).toContain("was not pushed, so nothing is published")
    expect(sh(bare, "rev-parse", "backlog/answer-t-h1")).toBe(moved)
  })

  const cases: [string, (repo: string) => unknown, string, { writes?: null }?][] = [
    ["empty words", (repo) => ({ action: "answer", repo, id: "t-h1", words: " " }), "An answer needs your words, on one line"],
    ["words of two lines", (repo) => ({ action: "answer", repo, id: "t-h1", words: "Yes.\nNo." }), "An answer needs your words, on one line"],
    ["an unknown item", (repo) => ({ action: "answer", repo, id: "t-zz", words: "Yes." }), "No item t-zz"],
    ["a mission, not an item", (repo) => ({ action: "answer", repo, id: "t-m1", words: "Yes." }), "No item t-m1"],
    ["an item not labelled needs-human", (repo) => ({ action: "answer", repo, id: "t-a1", words: "Yes." }), "t-a1 does not wait on you: it is open and not labelled needs-human"],
    ["a finished item", (repo) => ({ action: "answer", repo, id: "t-h2", words: "Yes." }), "t-h2 does not wait on you: it is done and finished"],
    ["no forge writes", (repo) => ({ action: "answer", repo, id: "t-h1", words: "Yes." }), "has no forge writes", { writes: null }],
  ]
  for (const [what, body, says, o = {}] of cases)
    test(`${what} is refused, changing nothing`, async () => {
      const { f, bare } = servedQuestion()
      const { d } = desk(f.dir, o.writes === null ? { writes: null } : {})
      const before = snapshot(f, bare)
      const r = await post(d, body(basename(f.dir)))
      expect(r.status).toBe(200)
      expect(r.body.result).toBe("refused")
      expect(r.body.text).toContain(says)
      expect(snapshot(f, bare)).toBe(before)
    })

  test("a repository with no forge remote is refused", async () => {
    const f = new Fixture()
    cleanup.push(() => f.dispose())
    f.item("t-h1", { labels: ["needs-human"] }).commit("Ask")
    const { d } = desk(f.dir)
    const heads = f.git("for-each-ref")
    const r = await post(d, { action: "answer", repo: basename(f.dir), id: "t-h1", words: "Yes." })
    expect(r.body.result).toBe("refused")
    expect(r.body.text).toContain("names no forge remote")
    expect(f.git("for-each-ref")).toBe(heads)
    expect((await itemPage(d, basename(f.dir), "t-h1")).can_answer).toBe(false)
  })

  test("the page offers the answer only for an item that waits on the human, where the Desk can publish", async () => {
    const { f } = servedQuestion()
    const repo = basename(f.dir)
    const { d } = desk(f.dir)
    expect((await itemPage(d, repo, "t-a1")).can_answer).toBe(false)
    expect((await itemPage(d, repo, "t-h2")).can_answer).toBe(false)
    const { d: unpublishing } = desk(f.dir, { writes: null })
    expect((await itemPage(unpublishing, repo, "t-h1")).can_answer).toBe(false)
  })

  test("only the app answers, with a well-formed request", async () => {
    const { f, bare } = servedQuestion()
    const { d } = desk(f.dir)
    const repo = basename(f.dir)
    const body = { action: "answer", repo, id: "t-h1", words: "Yes." }
    const before = snapshot(f, bare)
    expect((await post(d, body, { "content-type": "application/json" })).status).toBe(403)
    expect((await post(d, body, { [APP_HEADER]: "1", "content-type": "application/json", origin: "https://evil.example" })).status).toBe(403)
    expect((await post(d, body, { [APP_HEADER]: "1" }, "GET")).status).toBe(405)
    expect((await post(d, body, { [APP_HEADER]: "1", "content-type": "application/json" }, "PUT")).status).toBe(405)
    expect((await post(d, { ...body, from: "ada" })).status).toBe(422)
    expect((await post(d, { ...body, caller: "human" })).status).toBe(422)
    expect((await post(d, { action: "answer", repo, id: "t-h1" })).status).toBe(422)
    expect((await post(d, { ...body, id: "--upload-pack=x" })).status).toBe(400)
    expect((await post(d, { ...body, repo: "elsewhere" })).status).toBe(404)
    expect(snapshot(f, bare)).toBe(before)
    expect((await post(d, body, { [APP_HEADER]: "1", "content-type": "application/json", origin: "http://localhost:5173" })).body.result).toBe("done")
  })
})
