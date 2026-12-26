// T3 Code's threads, planning sessions and the tokens behind them, against a
// controlled stand-in for T3 Code (t3-stand-in.ts). Each refusal has a test
// that fails when its guard is removed (controls.ts), and every response and
// log line of every test here is checked for the token.
import { afterEach, beforeEach, describe, expect, spyOn, test } from "bun:test"
import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { basename, join } from "node:path"
import { Fixture } from "../../core/test/fixture.ts"
import { parseConfig } from "../src/config.ts"
import type { Forge } from "../src/forge.ts"
import { APP_HEADER, Desk } from "../src/server.ts"
import { Client, OPERATE, READ } from "../src/t3.ts"
import { SECRET, StandIn, thread } from "./t3-stand-in.ts"

/** A thread identity as T3 Code's delegated tasks write them, with `/`, `:` and `%`. */
const ODD = "thread:delegated-task:command%3Amcp%3Ad19d7450%3Adelegate-task%3A63c3/sub:1"
const forge: Forge = { listPullRequests: async () => [], checks: async () => [] }

const cleanup: (() => void)[] = []
/** Everything a test's Desk wrote to the console, and every response body it gave. */
let printed: string[] = []
let answered: string[] = []
let spies: { mockRestore(): void }[] = []
beforeEach(() => {
  printed = []
  answered = []
  spies = (["log", "error", "warn", "info", "debug"] as const).map((k) => spyOn(console, k).mockImplementation((...a: unknown[]) => void printed.push(a.map(String).join(" "))))
})
afterEach(() => {
  for (const s of spies) s.mockRestore()
  for (const c of cleanup.splice(0)) c()
  // The token is never logged or answered, in any test here.
  expect(printed.filter((l) => l.includes(SECRET))).toEqual([])
  expect(answered.filter((b) => b.includes(SECRET))).toEqual([])
})

function standIn(): StandIn {
  const t = new StandIn()
  cleanup.push(() => t.dispose())
  return t
}

function fixture(): Fixture {
  const f = new Fixture()
  cleanup.push(() => f.dispose())
  return f
}

function desk(dirs: string[], t3: StandIn | null, extra: Record<string, unknown> = {}): Desk {
  const state = mkdtempSync(join(tmpdir(), "desk-state-"))
  cleanup.push(() => rmSync(state, { recursive: true, force: true }))
  const config = parseConfig({ caller: "human", repos: dirs, fetch_seconds: 0, state, ...(t3 ? { t3: { command: t3.command, url: t3.url } } : {}), ...extra }, "/nowhere/desk.toml")
  const d = new Desk(config, { forge, builtFrom: "test" })
  cleanup.push(() => void d.threads.close())
  return d
}

async function get(d: Desk, path: string, init: RequestInit = {}): Promise<{ status: number; body: any }> {
  const headers = new Headers(init.headers)
  headers.set("host", "localhost:3780")
  const r = await d.handle(new Request(`http://localhost${path}`, { ...init, headers }))
  const text = await r.text()
  answered.push(text)
  let body: unknown = text
  try {
    body = JSON.parse(text)
  } catch {}
  return { status: r.status, body }
}

const post = (d: Desk, path: string, body: unknown, headers: Record<string, string> = { [APP_HEADER]: "1" }) =>
  get(d, path, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) })

const ticked = "## Goal\n\nDo it.\n\n## Ready for review\n\n- [x] It works.\n\n## Report\n\nIt works.\n"

/** A mission led by `lead`, with item t-a1 held by ODD and in review by `rev`, and t-b2 held by an identity T3 Code does not know. */
function project(lead = "lead-thread"): Fixture {
  const f = fixture()
  f.mission("t-m1", { lead, body: "## Why\n\nBecause.\n\n## Outcome\n\nDone.\n" })
    .item("t-a1", { mission: "t-m1" })
    .item("t-b2", { mission: "t-m1" })
    .commit("Plan t-m1")
  f.git("checkout", "-q", "-b", "t-a1")
  f.item("t-a1", { mission: "t-m1", status: "building", implementers: [ODD], body: ticked }).commit("Start t-a1")
  f.git("checkout", "-q", "master")
  f.git("checkout", "-q", "-b", "t-b2")
  f.item("t-b2", { mission: "t-m1", status: "building", implementers: ["ended-thread"] }).commit("Start t-b2")
  f.git("checkout", "-q", "master")
  return f
}

describe("threads", () => {
  test("live threads are joined whole to the identities records hold, on every route that shows them", async () => {
    const t3 = standIn()
    t3.threads = [thread(ODD, "waiting", { pullRequests: [{ repository: "o/r", number: 7, url: "https://forge/7", state: "OPEN" }] }), thread("lead-thread", "running"), thread(`${ODD}/child`, "running", { parentThreadId: ODD }), thread("done-thread", "completed")]
    t3.reads.set("ended-thread", { thread: { title: "An ended thread", status: "completed", updatedAt: "2026-12-11T00:00:00Z", parentThreadId: null, model: "m-old" } })
    const f = project()
    const name = basename(f.dir)
    const d = desk([f.dir], t3)
    await d.threads.poll()

    const threads = (await get(d, "/api/threads")).body
    expect(threads.t3).toEqual({ reachable: true, age_seconds: 0, error: null })
    // The completed thread is not live; the child's identity starts with ODD and holds nothing.
    expect(threads.threads.map((t: { id: string }) => t.id)).toEqual([ODD, "lead-thread", `${ODD}/child`])
    const odd = threads.threads[0]
    expect(odd).toMatchObject({ title: `Thread ${ODD}`, status: "waiting", provider: "codex", model: "gpt-test", parent: null, pull_requests: [{ repository: "o/r", number: 7, url: "https://forge/7", state: "OPEN" }] })
    expect(odd.holds).toEqual([{ repo: name, kind: "item", id: "t-a1", role: "implementer" }])
    expect(threads.threads[2].holds).toEqual([])
    expect(threads.threads[2].parent).toBe(ODD)
    // Every poll's list asked for live, unsettled threads in every project, with the read token.
    const list = t3.tools("t3_thread_list").find((c) => c.args?.statuses)!
    expect(list.args).toMatchObject({ allProjects: true, includeSubagents: true, settled: false, limit: 100 })
    expect(new Set(t3.calls.map((c) => c.scope))).toEqual(new Set([READ]))

    const ties = (await get(d, `/api/ties?thread=${encodeURIComponent(ODD)}`)).body
    expect(ties).toMatchObject({ thread: ODD, ties: [{ repo: name, kind: "item", id: "t-a1", role: "implementer", current: true }] })

    const item = (await get(d, `/api/repos/${name}/items/t-a1`)).body
    expect(item.t3.reachable).toBe(true)
    expect(item.threads).toEqual([{ identity: ODD, role: "implementer", item: null, thread: { title: `Thread ${ODD}`, status: "waiting", provider: "codex", model: "gpt-test", link: `https://t3.example/threads/${encodeURIComponent(ODD)}` } }])
    const mission = (await get(d, `/api/repos/${name}/missions/t-m1`)).body
    const marks = Object.fromEntries(mission.threads.map((a: { identity: string; thread: { status: string } | null }) => [a.identity, a.thread?.status ?? null]))
    expect(marks).toEqual({ "lead-thread": "running", planner: null, [ODD]: "waiting", "ended-thread": null })

    const inbox = (await get(d, "/api/inbox")).body
    expect(inbox.repos[0].threads.map((t: { id: string }) => t.id)).toEqual([ODD])
    const motion = (await get(d, "/api/motion")).body
    const a1 = motion.repos[0].items.find((i: { id: string }) => i.id === "t-a1")
    expect(a1.holder.thread.status).toBe("waiting")
    expect(motion.repos[0].missions[0].lead.thread.status).toBe("running")
    expect(motion.t3.reachable).toBe(true)

    const sidebar = (await get(d, "/api/sidebar")).body
    // No item waits on the human; the one waiting thread on the mission counts.
    expect(sidebar.repos[0].missions[0].waiting).toBe(1)

    const launch = (await get(d, `/api/launch?repo=${name}`)).body
    expect(launch.threads_waiting).toEqual([{ identity: ODD, title: `Thread ${ODD}` }])
    expect(launch.waiting).toBe(1)
    // The live holder comes first; the ended one's title is read from T3 Code by its whole identity.
    expect(launch.in_motion.map((i: { id: string; live: boolean; holder: { title: string | null } }) => [i.id, i.live, i.holder.title])).toEqual([
      ["t-a1", true, `Thread ${ODD}`],
      ["t-b2", false, "An ended thread"],
    ])
  })

  test("a thread is read one by one by its whole identity, live from the poll and ended from T3 Code, and kept", async () => {
    const t3 = standIn()
    t3.threads = [thread(ODD, "running")]
    t3.reads.set(`${ODD}/ended`, {
      thread: { title: "Ended", status: "completed", updatedAt: "u", createdAt: "c", parentThreadId: ODD, model: "m", pendingRequestCount: 2 },
      recentRuns: [{ startedAt: "2026-12-12T08:00:00Z" }],
      items: [
        { type: "assistant_message", text: "\nFirst line of the answer\nsecond" },
        { type: "tool_call", text: '{"toolName": "mcp__t3__Bash", "command": "bun test\\nmore"' },
        { type: "reasoning", text: "thinking" },
      ],
    })
    const f = project()
    const d = desk([f.dir], t3)
    await d.threads.poll()
    const live = await get(d, `/api/thread?id=${encodeURIComponent(ODD)}`)
    expect(live.body).toMatchObject({ id: ODD, live: true, model: "gpt-test", pending_requests: null })
    expect(t3.tools("t3_thread_read")).toHaveLength(0)

    const ended = await get(d, `/api/thread?id=${encodeURIComponent(`${ODD}/ended`)}&full=1`)
    expect(ended.status).toBe(200)
    expect(ended.body).toEqual({ id: `${ODD}/ended`, title: "Ended", status: "completed", updated_at: "u", parent: ODD, model: "m", live: false, started_at: "2026-12-12T08:00:00Z", last_line: "Bash: bun test more", pending_requests: 2 })
    const read = t3.tools("t3_thread_read")
    expect(read).toHaveLength(1)
    expect(read[0]!.args).toMatchObject({ threadId: `${ODD}/ended`, view: "activity", limit: 4 })
    await get(d, `/api/thread?id=${encodeURIComponent(`${ODD}/ended`)}&full=1`)
    expect(t3.tools("t3_thread_read")).toHaveLength(1)

    const unknown = await get(d, `/api/thread?id=${encodeURIComponent("no:such/thread%")}`)
    expect(unknown.status).toBe(404)
    await get(d, `/api/thread?id=${encodeURIComponent("no:such/thread%")}`)
    // A thread T3 Code does not know is asked for once, not on every request.
    expect(t3.tools("t3_thread_read").filter((c) => c.args?.threadId === "no:such/thread%")).toHaveLength(1)
  })

  test("the list is followed page by page, and ended threads still give the models of a review's sides", async () => {
    const t3 = standIn()
    t3.pageSize = 2
    t3.threads = [1, 2, 3, 4, 5].map((n) => thread(`t-${n}`))
    const f = project()
    const d = desk([f.dir], t3)
    await d.threads.poll()
    expect((await get(d, "/api/threads")).body.threads).toHaveLength(5)
    const side = { identity: "t-3", model: null, provider: null, link: null }
    d.threads.describe(side)
    expect(side).toMatchObject({ model: "gpt-test", provider: "codex" })
  })

  test("an unreachable T3 Code is reported, and the last list read is served with its age", async () => {
    const t3 = standIn()
    t3.threads = [thread(ODD, "waiting")]
    const f = project()
    const d = desk([f.dir], t3)
    expect((await get(d, "/api/threads")).body.t3).toEqual({ reachable: false, age_seconds: null, error: "T3 Code has not been polled yet." })
    await d.threads.poll()
    t3.stop()
    await d.threads.poll()
    const after = (await get(d, "/api/threads")).body
    expect(after.t3.reachable).toBe(false)
    expect(after.t3.error).toContain("cannot reach T3 Code's MCP server")
    expect(after.t3.age_seconds).toBe(0)
    expect(after.threads.map((t: { id: string }) => t.id)).toEqual([ODD])
    expect((await get(d, `/api/thread?id=${encodeURIComponent("other")}`)).status).toBe(404)
  })

  test("a refused token is revoked and replaced once; refused again, the poll fails and says why", async () => {
    const t3 = standIn()
    t3.threads = [thread("a")]
    const f = project()
    const d = desk([f.dir], t3)
    t3.refuse = 1
    await d.threads.poll()
    expect((await get(d, "/api/threads")).body.t3.reachable).toBe(true)
    expect(t3.log().slice(0, 3)).toEqual([`issue ${READ} sess-1`, "revoke sess-1", `issue ${READ} sess-2`])
    t3.refuse = 2
    await d.threads.poll()
    const t = (await get(d, "/api/threads")).body.t3
    expect(t.reachable).toBe(false)
    expect(t.error).toBe("T3 Code refused the Desk's token (401)")
  })

  test("an MCP session T3 Code no longer knows is opened again", async () => {
    const t3 = standIn()
    t3.threads = [thread("a")]
    const d = desk([project().dir], t3)
    await d.threads.poll()
    t3.forgetSessions()
    await d.threads.poll()
    expect((await get(d, "/api/threads")).body.t3).toMatchObject({ reachable: true, error: null })
    expect(t3.calls.filter((c) => c.method === "initialize")).toHaveLength(2)
    // The session was reopened with the same token.
    expect(t3.log().filter((l) => l.startsWith("issue"))).toHaveLength(1)
  })

  test("T3 Code answering badly is an error that names what went wrong, never the token", async () => {
    const t3 = standIn()
    const d = desk([project().dir], t3)
    const error = async () => {
      await d.threads.poll()
      return (await get(d, "/api/threads")).body.t3.error as string
    }
    t3.status = 500
    expect(await error()).toBe("T3 Code's MCP server answered initialize with 500")
    t3.status = null
    t3.body = "<html>not json</html>"
    expect(await error()).toBe("T3 Code's MCP server answered with no JSON")
    t3.body = null
    t3.threads = [{ threadId: 5, status: "running" } as never]
    expect(await error()).toBe("t3_thread_list answered in a shape the Desk does not read")
    t3.threads = []
    t3.mode("garbled")
    // A new token is needed after a refusal.
    t3.refuse = 2
    expect(await error()).toContain("auth session issue printed no token as JSON")
    t3.mode("fail")
    expect(await error()).toContain("auth session issue failed: no T3 Code server answers here")
  })

  test("stopping revokes the token held, and nothing is issued after", async () => {
    const t3 = standIn()
    t3.threads = [thread("a")]
    const d = desk([project().dir], t3)
    await d.threads.poll()
    await d.threads.close()
    expect(t3.log()).toEqual([`issue ${READ} sess-1`, "revoke sess-1"])
    await d.threads.poll()
    expect((await get(d, "/api/threads")).body.t3.error).toBe("the Desk is stopping")
    expect(t3.log()).toHaveLength(2)
  })
})

describe("planning sessions", () => {
  /** A project in T3 Code whose workspace root names the repository through a link, as a canonical path compares it. */
  function rooted(t3: StandIn, f: Fixture) {
    const link = join(t3.dir, "linked-checkout")
    symlinkSync(f.dir, link)
    t3.projects = [
      { id: "p-gone", workspaceRoot: f.dir, deletedAt: "2026-01-01T00:00:00Z" },
      { id: "p-other", workspaceRoot: t3.dir, deletedAt: null },
      { id: "p-repo", workspaceRoot: link, deletedAt: null },
    ]
  }

  test("a session starts a thread in the repository's project with a token issued for it alone, then revoked", async () => {
    const t3 = standIn()
    const f = project()
    rooted(t3, f)
    const d = desk([f.dir], t3)
    const r = await post(d, "/api/sessions", { repo: basename(f.dir), mission: "t-m1" })
    expect(r.status).toBe(200)
    expect(r.body).toEqual({ result: "started", thread_id: "launched-1", link: "https://t3.example/threads/launched", project_id: "p-repo" })
    expect(t3.launches).toHaveLength(1)
    expect(t3.launches[0]).toMatchObject({ projectId: "p-repo", title: `Plan t-m1: Mission t-m1`, message: expect.stringContaining(`mission t-m1 in this repository (${basename(f.dir)})`) })
    // The project was found with the read token; the operating token was issued after, used only to launch, and revoked.
    expect(t3.tools("t3_project_list").map((c) => c.scope)).toEqual([READ])
    expect(t3.tools("t3_thread_launch").map((c) => c.scope)).toEqual([OPERATE])
    expect(t3.log()).toEqual([`issue ${READ} sess-1`, `issue ${OPERATE} sess-2`, "revoke sess-2"])
  })

  test("a launch T3 Code refuses is refused, and its token revoked all the same", async () => {
    const t3 = standIn()
    const f = project()
    rooted(t3, f)
    t3.launchRefusal = "project_busy"
    const d = desk([f.dir], t3, { t3: { command: t3.command, url: t3.url, session_message: "Plan {mission} of {repo}." } })
    const r = await post(d, "/api/sessions", { repo: basename(f.dir), mission: "t-m1" })
    expect(r.body.result).toBe("refused")
    expect(r.body.text).toContain("Starting the thread failed: T3 Code refused t3_thread_launch: project_busy")
    expect(r.body.text).toContain(`"Plan t-m1: Mission t-m1"`)
    expect(t3.tools("t3_thread_launch")[0]!.args).toMatchObject({ message: `Plan t-m1 of ${basename(f.dir)}.` })
    expect(t3.log()).toEqual([`issue ${READ} sess-1`, `issue ${OPERATE} sess-2`, "revoke sess-2"])
  })

  test("with no project rooted at the repository, nothing starts and no operating token is issued", async () => {
    const t3 = standIn()
    const f = project()
    t3.projects = [{ id: "p-other", workspaceRoot: t3.dir, deletedAt: null }]
    const d = desk([f.dir], t3)
    const r = await post(d, "/api/sessions", { repo: basename(f.dir), mission: "t-m1" })
    expect(r.body).toEqual({ result: "refused", text: expect.stringContaining(`No T3 Code project has ${f.dir} as its workspace root`) })
    expect(t3.log()).toEqual([`issue ${READ} sess-1`])
    expect(t3.tools("t3_thread_launch")).toHaveLength(0)
  })

  test("T3 Code unreachable or not configured refuses the session before any token may operate", async () => {
    const t3 = standIn()
    const f = project()
    rooted(t3, f)
    t3.stop()
    const r = await post(desk([f.dir], t3), "/api/sessions", { repo: basename(f.dir), mission: "t-m1" })
    expect(r.body.result).toBe("refused")
    expect(r.body.text).toContain("T3 Code cannot be reached, so nothing was started: cannot reach T3 Code's MCP server")
    expect(t3.log()).toEqual([`issue ${READ} sess-1`])
    const none = await post(desk([f.dir], null), "/api/sessions", { repo: basename(f.dir), mission: "t-m1" })
    expect(none.body).toEqual({ result: "refused", text: "T3 Code is not configured: the Desk's configuration has no [t3] table. Nothing was started." })
  })

  test("a session is refused without the app's header, from a foreign Origin, for a missing mission or a bad request, with no call to T3 Code", async () => {
    const t3 = standIn()
    const f = project()
    rooted(t3, f)
    const d = desk([f.dir], t3)
    const body = { repo: basename(f.dir), mission: "t-m1" }
    expect((await post(d, "/api/sessions", body, {})).status).toBe(403)
    expect((await post(d, "/api/sessions", body, { [APP_HEADER]: "1", origin: "https://evil.example" })).status).toBe(403)
    expect((await get(d, "/api/sessions", { headers: { [APP_HEADER]: "1" } })).status).toBe(405)
    expect((await post(d, "/api/sessions", { repo: basename(f.dir), mission: "t-zz9" })).status).toBe(404)
    expect((await post(d, "/api/sessions", { repo: basename(f.dir), mission: "--x" })).status).toBe(400)
    expect((await post(d, "/api/sessions", { repo: "elsewhere", mission: "t-m1" })).status).toBe(404)
    expect((await post(d, "/api/sessions", { mission: "t-m1" })).status).toBe(422)
    expect(t3.calls).toHaveLength(0)
    expect(t3.log()).toEqual([])
    expect((await post(d, "/api/sessions", body, { [APP_HEADER]: "1", origin: "http://localhost:5173" })).body.result).toBe("started")
  })

  test("the token that reads cannot launch: T3 Code refuses it", async () => {
    const t3 = standIn()
    t3.projects = [{ id: "p", workspaceRoot: t3.dir, deletedAt: null }]
    const reader = new Client(t3.command, t3.url, READ)
    cleanup.push(() => void reader.close())
    await expect(reader.launch("p", "t", "m", "r")).rejects.toThrow("capability_denied")
  })
})

describe("stopping", () => {
  test("stopping waits for every session request already accepted, one launching and one still arriving, and refuses new ones, so every operating token is revoked first", async () => {
    const t3 = standIn()
    const f = project()
    t3.projects = [{ id: "p-repo", workspaceRoot: f.dir, deletedAt: null }]
    let release = () => {}
    t3.launchGate = new Promise((r) => (release = r))
    const d = desk([f.dir], t3)
    const body = JSON.stringify({ repo: basename(f.dir), mission: "t-m1" })
    const headers = { host: "localhost:3780", [APP_HEADER]: "1", "content-type": "application/json" }
    // A reaches its launch and waits there.
    const a = d.handle(new Request("http://localhost/api/sessions", { method: "POST", headers, body }))
    for (let i = 0; i < 100 && !t3.log().includes(`issue ${OPERATE} sess-2`); i++) await Bun.sleep(20)
    expect(t3.log()).toContain(`issue ${OPERATE} sess-2`)
    // B is accepted, and its body has not arrived yet.
    let send = (_: string) => {}
    const stream = new ReadableStream<Uint8Array>({ start: (c) => void (send = (text) => (c.enqueue(new TextEncoder().encode(text)), c.close())) })
    const b = d.handle(new Request("http://localhost/api/sessions", { method: "POST", headers, body: stream, duplex: "half" } as RequestInit))
    await Bun.sleep(50)
    let closed = false
    const closing = d.close().then(() => void (closed = true))
    const late = await post(d, "/api/sessions", { repo: basename(f.dir), mission: "t-m1" })
    expect(late.status).toBe(503)
    send(body)
    for (let i = 0; i < 100 && !t3.log().includes(`issue ${OPERATE} sess-3`); i++) await Bun.sleep(20)
    expect(t3.log()).toContain(`issue ${OPERATE} sess-3`)
    expect(closed).toBe(false)
    release()
    await closing
    // Every operating token issued was revoked before stopping finished.
    const log = t3.log()
    const issued = log.filter((l) => l.startsWith(`issue ${OPERATE}`)).map((l) => l.split(" ")[2])
    expect(issued).toEqual(["sess-2", "sess-3"])
    for (const sess of [...issued, "sess-1"]) expect(log).toContain(`revoke ${sess}`)
    for (const r of [await a, await b]) answered.push(await r.text())
  })
})

describe("the service", () => {
  test("run as a process, it polls T3 Code, logs no token, and revokes its token when stopped", async () => {
    const t3 = standIn()
    t3.threads = [thread(ODD, "waiting")]
    const f = project()
    const dir = mkdtempSync(join(tmpdir(), "desk-process-"))
    cleanup.push(() => rmSync(dir, { recursive: true, force: true }))
    const config = join(dir, "desk.toml")
    writeFileSync(config, `caller = "human"\nrepos = [${JSON.stringify(f.dir)}]\nfetch_seconds = 0\nstate = ${JSON.stringify(join(dir, "state"))}\ndata = ${JSON.stringify(join(dir, "data"))}\nlisten = ["127.0.0.1:0"]\n\n[t3]\ncommand = ${JSON.stringify(t3.command)}\nurl = ${JSON.stringify(t3.url)}\n`)
    const child = Bun.spawn(["bun", join(import.meta.dir, "../src/main.ts"), "--config", config], { env: { ...process.env, XDG_CACHE_HOME: join(dir, "cache") }, stdout: "pipe", stderr: "pipe" })
    const reader = child.stderr.getReader()
    let err = ""
    while (!/serving on (\S+)\n/.test(err)) {
      const { value, done } = await reader.read()
      if (done) break
      err += new TextDecoder().decode(value)
    }
    const url = /serving on (\S+)\n/.exec(err)![1]!
    type Listed = { t3: { reachable: boolean }; threads: { id: string }[] }
    let threads: Listed = { t3: { reachable: false }, threads: [] }
    for (let i = 0; i < 50 && !threads.t3.reachable; i++) {
      threads = (await (await fetch(`${url}/api/threads`)).json()) as Listed
      if (!threads.t3.reachable) await Bun.sleep(100)
    }
    answered.push(JSON.stringify(threads))
    expect(threads.threads.map((t) => t.id)).toEqual([ODD])
    child.kill("SIGTERM")
    await child.exited
    for (;;) {
      const { value, done } = await reader.read()
      if (done) break
      err += new TextDecoder().decode(value)
    }
    printed.push(err, await new Response(child.stdout).text())
    expect(t3.log()).toEqual([`issue ${READ} sess-1`, "revoke sess-1"])
  })

  test("stopped while a planning session is starting, it revokes that session's operating token before it exits", async () => {
    const t3 = standIn()
    const f = project()
    t3.projects = [{ id: "p-repo", workspaceRoot: f.dir, deletedAt: null }]
    let release = () => {}
    t3.launchGate = new Promise((r) => (release = r))
    const dir = mkdtempSync(join(tmpdir(), "desk-process-"))
    cleanup.push(() => rmSync(dir, { recursive: true, force: true }))
    const config = join(dir, "desk.toml")
    writeFileSync(config, `caller = "human"\nrepos = [${JSON.stringify(f.dir)}]\nfetch_seconds = 0\nstate = ${JSON.stringify(join(dir, "state"))}\ndata = ${JSON.stringify(join(dir, "data"))}\nlisten = ["127.0.0.1:0"]\n\n[t3]\ncommand = ${JSON.stringify(t3.command)}\nurl = ${JSON.stringify(t3.url)}\n`)
    const child = Bun.spawn(["bun", join(import.meta.dir, "../src/main.ts"), "--config", config], { env: { ...process.env, XDG_CACHE_HOME: join(dir, "cache") }, stdout: "pipe", stderr: "pipe" })
    cleanup.push(() => child.kill("SIGKILL"))
    const reader = child.stderr.getReader()
    let err = ""
    while (!/serving on (\S+)\n/.test(err)) {
      const { value, done } = await reader.read()
      if (done) break
      err += new TextDecoder().decode(value)
    }
    const url = /serving on (\S+)\n/.exec(err)![1]!
    const session = fetch(`${url}/api/sessions`, { method: "POST", headers: { [APP_HEADER]: "1", "content-type": "application/json" }, body: JSON.stringify({ repo: basename(f.dir), mission: "t-m1" }) }).catch(() => null)
    for (let i = 0; i < 100 && !t3.log().includes(`issue ${OPERATE} sess-2`); i++) await Bun.sleep(50)
    expect(t3.log()).toContain(`issue ${OPERATE} sess-2`)
    child.kill("SIGTERM")
    // The launch answers after the signal; the service must still be there to revoke its token.
    await Bun.sleep(300)
    release()
    await child.exited
    await session
    for (;;) {
      const { value, done } = await reader.read()
      if (done) break
      err += new TextDecoder().decode(value)
    }
    printed.push(err)
    expect(t3.log()).toContain("revoke sess-2")
    expect(t3.log()).toContain("revoke sess-1")
  })
})
