// Contract tests: the Desk service over real Git repositories built from
// scratch, with a forge that answers from memory. Each refusal has a test
// that fails when its guard is removed.
import { afterEach, describe, expect, test } from "bun:test"
import { cpSync, mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { basename, join } from "node:path"
import { LOAD_SECONDS } from "@atelier/core"
import { Fixture } from "../../core/test/fixture.ts"
import { parseConfig } from "../src/config.ts"
import type { Forge } from "../src/forge.ts"
import { Desk } from "../src/server.ts"

const cleanup: (() => void)[] = []
afterEach(() => {
  for (const c of cleanup.splice(0)) c()
})

function fixture(): Fixture {
  const f = new Fixture()
  cleanup.push(() => f.dispose())
  return f
}

const forge: Forge = { listPullRequests: async () => [], checks: async () => [] }

function desk(dirs: string[], extra: Record<string, unknown> = {}): Desk {
  return new Desk(parseConfig({ caller: "human", repos: dirs, fetch_seconds: 0, ...extra }, "/nowhere/desk.toml"), { forge, builtFrom: "test" })
}

async function get(d: Desk, path: string, init: RequestInit & { host?: string } = {}): Promise<{ status: number; body: any; headers: Headers }> {
  const headers = new Headers(init.headers)
  if (!headers.has("host")) headers.set("host", init.host ?? "localhost:3780")
  const r = await d.handle(new Request(`http://localhost${path}`, { ...init, headers }))
  const text = await r.text()
  let body: unknown = text
  try {
    body = JSON.parse(text)
  } catch {}
  return { status: r.status, body, headers: r.headers }
}

const name = (f: Fixture) => basename(f.dir)
const ticked = "## Goal\n\nDo it.\n\n## Ready for review\n\n- [x] It works.\n\n## Report\n\nIt works.\n"

/** A repository with a mission of two items, one of them in review with a review asking for changes, and an item waiting on a human. */
function project(): Fixture {
  const f = fixture()
  f.mission("t-m1", { lead: "lead", body: "## Why\n\nBecause.\n\n## Plan\n\nTwo items.\n\n## Outcome\n\nDone.\n" })
    .item("t-a1", { mission: "t-m1" })
    .item("t-b2", { mission: "t-m1", blocked_by: ["t-a1"] })
    .item("t-h3", { labels: ["needs-human"], body: "## Goal\n\nAsk.\n\n## Decisions\n\n### Which colour?\n\nAnswer by human: Blue.\n\n## Ready for review\n\n- [ ] Asked.\n" })
    .commit("Plan t-m1")
  f.git("checkout", "-q", "-b", "t-a1")
  f.item("t-a1", { mission: "t-m1", status: "in_review", implementers: ["impl"], body: ticked }).commit("Submit t-a1")
  f.review("t-a1", "1-r1vw", { round: 1, reviewer: "rev", verdict: "changes", body: "## Summary\n\nNearly.\n\n## Finding 1: It breaks on empty input\n\nRecommendation: fix now\n\nAn empty list throws.\n" }).commit("Review t-a1")
  f.git("checkout", "-q", "master")
  return f
}

describe("reading", () => {
  test("the project view counts what waits, and names the caller and the build", async () => {
    const f = project()
    const { status, body } = await get(desk([f.dir]), "/api/repos")
    expect(status).toBe(200)
    expect(body.caller).toBe("human")
    expect(body.built_from).toBe("test")
    const [repo] = body.repos
    expect(repo).toMatchObject({ name: basename(f.dir), slug: "t", base: "master", base_tip: f.git("rev-parse", "master"), error: null, waiting: 1 })
  })

  test("a mission page lists its items, sections and stop commands", async () => {
    const f = project()
    const { status, body } = await get(desk([f.dir]), `/api/repos/${basename(f.dir)}/missions/t-m1`)
    expect(status).toBe(200)
    expect(body.mission).toMatchObject({ id: "t-m1", state: "open", lead: "lead" })
    // The mission's own sections in the Rust order; others, such as Plan, are not shown.
    expect(body.sections.map((s: { heading: string }) => s.heading)).toEqual(["Why", "Outcome"])
    expect(body.items.map((i: { id: string }) => i.id).sort()).toEqual(["t-a1", "t-b2"])
    expect(body.stop_commands.length).toBeGreaterThan(0)
  })

  test("an item read from its branch shows its review, findings and the blocker it holds", async () => {
    const f = project()
    const d = desk([f.dir])
    const { status, body } = await get(d, `/api/repos/${basename(f.dir)}/items/t-a1`)
    expect(status).toBe(200)
    expect(body.row).toMatchObject({ id: "t-a1", status: "in_review" })
    expect(body.read_from).not.toBe("base")
    expect(body.done_when).toEqual([{ ticked: true, text: "It works." }])
    expect(body.report).toContain("It works.")
    expect(body.reviews).toHaveLength(1)
    expect(body.reviews[0]).toMatchObject({ round: 1, verdict: "changes" })
    expect(body.reviews[0].findings).toHaveLength(1)
    expect(body.reviews[0].findings[0]).toMatchObject({ name: "1-r1vw.1", open: true })
    expect(JSON.stringify(body.reviews[0].findings[0])).toContain("It breaks on empty input")
    const b2 = (await get(d, `/api/repos/${basename(f.dir)}/items/t-b2`)).body
    expect(b2.row.startable).toBe(false)
    expect(b2.blocked_by).toEqual(["t-a1"])
  })

  test("an item waiting on a human is in the inbox, says why it cannot start, and shows its decision", async () => {
    const f = project()
    const d = desk([f.dir])
    const inbox = (await get(d, "/api/inbox")).body
    const items = inbox.repos[0].needs_human.flatMap((g: { items: { id: string }[] }) => g.items)
    expect(items.map((i: { id: string }) => i.id)).toEqual(["t-h3"])
    const page = (await get(d, `/api/repos/${basename(f.dir)}/items/t-h3`)).body
    expect(page.row.needs_human).toBe(true)
    expect(page.row.cannot_start.join(" ")).toContain("needs-human")
    expect(JSON.stringify(page.decisions)).toContain("Which colour?")
    expect(JSON.stringify(page.decisions)).toContain("Blue.")
  })

  test("a mission proposed on a branch is listed as proposed and read from its branch", async () => {
    const f = project()
    f.git("checkout", "-q", "-b", "t-p9")
    f.mission("t-p9", { status: "draft" }).item("t-q8", { mission: "t-p9" }).commit("Propose t-p9")
    f.git("checkout", "-q", "master")
    const d = desk([f.dir])
    const repos = (await get(d, "/api/repos")).body.repos
    expect(repos[0].proposed).toBe(1)
    const proposed = (await get(d, "/api/proposed")).body.repos[0]
    expect(JSON.stringify(proposed.plans)).toContain("t-p9")
    const page = (await get(d, `/api/repos/${basename(f.dir)}/missions/t-p9`)).body
    expect(page.mission).toMatchObject({ id: "t-p9", state: "proposed", branch: "t-p9" })
    expect(page.items.map((i: { id: string }) => i.id)).toEqual(["t-q8"])
  })

  test("a record that does not read is the repository's error and its page's, and the others still read", async () => {
    const f = project()
    f.write(".atelier/items/t-z0/item.md", "---\nnot: a record\n---\n").commit("Break t-z0")
    const d = desk([f.dir])
    const name = basename(f.dir)
    const repo = (await get(d, "/api/repos")).body.repos[0]
    expect(repo.error).toContain(".atelier/items/t-z0/item.md")
    expect((await get(d, "/api/inbox")).body.repos[0].error).toContain("t-z0")
    const bad = await get(d, `/api/repos/${name}/items/t-z0`)
    expect(bad.status).toBe(500)
    expect(bad.body.error).toContain(".atelier/items/t-z0/item.md")
    expect((await get(d, `/api/repos/${name}/items/t-a1`)).status).toBe(200)
  })

  test("a list of a repository's records is refused while one does not read, rather than shown short", async () => {
    const f = project()
    f.write(".atelier/items/t-z0/item.md", "---\nnot: a record\n---\n").commit("Break t-z0")
    const d = desk([f.dir])
    const name = basename(f.dir)
    for (const path of [`/api/repos/${name}/missions`, `/api/repos/${name}/missions?done=true`, `/api/launch?repo=${name}`, `/api/roadmap?repo=${name}`]) {
      const r = await get(d, path)
      expect(r.status, path).toBe(500)
      expect(r.body.error, path).toContain(".atelier/items/t-z0/item.md")
    }
  })

  test("a review whose body does not read is the repository's error and its item's, not a missing item", async () => {
    const f = project()
    f.item("t-r5").review("t-r5", "1-bad0", { round: 1, reviewer: "rev", verdict: "changes", body: "## Summary\n\nNo.\n\n## Finding 1: Broken\n\nRecommendation: typo\n" }).commit("Review t-r5 badly")
    const d = desk([f.dir])
    const name = basename(f.dir)
    expect((await get(d, "/api/repos")).body.repos[0].error).toContain("t-r5")
    const page = await get(d, `/api/repos/${name}/items/t-r5`)
    expect(page.status).toBe(500)
    expect(page.body.error).toContain("t-r5")
    expect((await get(d, `/api/repos/${name}/items/t-b2`)).status).toBe(200)
  })

  test("a branch that only adds an item to an unagreed plan is a change to that plan", async () => {
    const f = project()
    f.mission("t-d4", { status: "draft" }).commit("Draft t-d4")
    f.git("checkout", "-q", "-b", "t-e5")
    f.item("t-e5", { mission: "t-d4" }).commit("Add t-e5 to t-d4")
    f.git("checkout", "-q", "master")
    const d = desk([f.dir])
    const plans = (await get(d, "/api/proposed")).body.repos[0].plans
    const plan = plans.find((p: { mission: { id: string } }) => p.mission.id === "t-d4")
    expect(plan?.standing).toMatchObject({ branch: "t-e5" })
    const page = (await get(d, `/api/repos/${name(f)}/missions/t-d4`)).body
    expect(page.plan_changes.map((c: { branch: string }) => c.branch)).toEqual(["t-e5"])
  })

  test("a repository that does not open is reported in the list, beside one that does", async () => {
    const good = project()
    const broken = fixture()
    broken.write("atelier.ts", 'throw new Error("surprise")\n').commit("Break the project")
    const { status, body } = await get(desk([good.dir, broken.dir]), "/api/repos")
    expect(status).toBe(200)
    expect(body.repos[0].error).toBeNull()
    expect(body.repos[1].name).toBe(basename(broken.dir))
    expect(body.repos[1].error).toContain("surprise")
  })

  test("a repository whose atelier.ts hangs costs its own answers alone", async () => {
    const good = project()
    const hung = fixture()
    // Its own text, since a process remembers what a file gave by its content, whichever test loaded it.
    hung.write("atelier.ts", `for (;;) {} // ${crypto.randomUUID()}\n`).commit("Hang")
    const d = desk([hung.dir, good.dir])
    let ended = false
    const waiting = get(d, `/api/repos/${name(hung)}/missions`).finally(() => (ended = true))
    expect((await get(d, `/api/repos/${name(good)}/items/t-b2`)).status).toBe(200)
    expect(ended).toBe(false)
    const refused = await waiting
    expect(refused.status).toBe(500)
    expect(refused.body.error).toContain(`did not finish loading within ${LOAD_SECONDS} seconds`)
    // Remembered, so a list of every repository does not wait for it again.
    const started = performance.now()
    const { body } = await get(d, "/api/repos")
    expect(performance.now() - started).toBeLessThan((LOAD_SECONDS * 1000) / 2)
    expect(body.repos.map((r: { error: string | null }) => r.error)).toEqual([expect.stringContaining("did not finish loading"), null])
  }, (LOAD_SECONDS + 15) * 1000)

  test("taking trust back stops the answers read before, and giving it again brings them back", async () => {
    const f = project()
    const d = desk([f.dir])
    const at = `/api/repos/${name(f)}/items/t-b2`
    expect((await get(d, at)).status).toBe(200)
    f.git("config", "--unset", "atelier.trust")
    const refused = await get(d, at)
    expect([refused.status, refused.body.error]).toEqual([500, expect.stringContaining("run `atelier trust`")])
    expect((await get(d, "/api/repos")).body.repos[0].error).toContain("run `atelier trust`")
    f.git("config", "atelier.trust", "true")
    expect((await get(d, at)).status).toBe(200)
  })

  test("a checkout whose HEAD names a branch without atelier.ts is still listed, and one whose base has none is not", async () => {
    const root = mkdtempSync(join(tmpdir(), "desk-roots-"))
    cleanup.push(() => rmSync(root, { recursive: true, force: true }))
    const f = project()
    f.git("checkout", "-q", "-b", "older")
    f.remove("atelier.ts").commit("Before the project had one")
    cpSync(f.dir, join(root, "kept"), { recursive: true })
    f.git("branch", "-f", "master", "older")
    cpSync(f.dir, join(root, "none"), { recursive: true })
    const { body } = await get(desk([], { roots: [root] }), "/api/repos")
    expect(body.repos.map((r: { name: string; error: string | null }) => [r.name, r.error])).toEqual([["kept", null]])
  })

  test("a document is read from the base, and a path out of the repository is refused", async () => {
    const f = project()
    f.write("docs/guide.md", "# Guide\n").commit("Add a guide")
    const d = desk([f.dir])
    const name = basename(f.dir)
    const doc = await get(d, `/api/repos/${name}/doc?path=docs/guide.md`)
    expect(doc.status).toBe(200)
    expect(JSON.stringify(doc.body)).toContain("# Guide")
    for (const path of ["../outside.md", "docs/../../outside.md", "atelier.ts"]) {
      const r = await get(d, `/api/repos/${name}/doc?path=${encodeURIComponent(path)}`)
      expect(r.status).toBe(400)
    }
    expect((await get(d, `/api/repos/${name}/doc?path=docs/guide.md&at=HEAD`)).status).toBe(400)
  })
})

describe("moving refs", () => {
  test("a commit and a new branch between two requests are read with no restart, and an unchanged repository is not read again", async () => {
    const f = project()
    const d = desk([f.dir])
    const name = basename(f.dir)
    const first = (await get(d, `/api/repos/${name}/items/t-b2`)).body
    expect(first.row.priority).toBe("medium")
    const built = d.built
    await get(d, `/api/repos/${name}/items/t-b2`)
    expect(d.built).toBe(built)

    f.item("t-b2", { mission: "t-m1", blocked_by: ["t-a1"], priority: "high" }).commit("Raise t-b2")
    const second = (await get(d, `/api/repos/${name}/items/t-b2`)).body
    expect(second.row.priority).toBe("high")
    expect(second.commit).toBe(f.git("rev-parse", "master"))
    expect(d.built).toBe(built + 1)

    f.git("branch", "t-b2")
    f.git("checkout", "-q", "t-b2")
    f.item("t-b2", { mission: "t-m1", blocked_by: ["t-a1"], priority: "high", status: "building", implementers: ["impl"] }).commit("Start t-b2")
    f.git("checkout", "-q", "master")
    const third = (await get(d, `/api/repos/${name}/items/t-b2`)).body
    expect(third.row.status).toBe("building")
  })
})

describe("integration reads", () => {
  const origin = "t3code://app"
  const allow = "access-control-allow-origin"

  test("only a configured read origin receives API data and readable errors, without credentials", async () => {
    const f = project()
    expect((await get(desk([f.dir]), "/api/repos", { headers: { origin } })).headers.has(allow)).toBe(false)
    const web = "http://localhost:5173"
    const d = desk([f.dir], { read_origins: [origin, web] })
    for (const who of [origin, web, "t3code://app.example", "null", "http://localhost:5174", ""]) {
      const r = await get(d, "/api/repos", { headers: who ? { origin: who } : {} })
      expect(r.status).toBe(200)
      expect(r.headers.get(allow)).toBe(!who ? origin : who === origin || who === web ? who : null)
      expect(r.headers.get("vary")).toBe("Origin")
      expect(r.headers.has("access-control-allow-credentials")).toBe(false)
    }
    const browserOnly = desk([f.dir], { read_origins: [web] })
    expect((await get(browserOnly, "/api/repos")).headers.has(allow)).toBe(false)
    const r = await get(d, "/api/records/t-absent", { headers: { origin } })
    expect(r.status).toBe(404)
    expect(r.headers.get(allow)).toBe(origin)
    expect(r.body.error).toContain("t-absent")
    const wrongHost = await get(d, "/api/repos", { host: "evil.example", headers: { origin } })
    expect(wrongHost.status).toBe(403)
    expect(wrongHost.headers.has(allow)).toBe(false)
  })

  test("a listed checkout with spaces can be read by path or query", async () => {
    const parent = mkdtempSync(join(tmpdir(), "atelier-spaces-"))
    cleanup.push(() => rmSync(parent, { recursive: true, force: true }))
    const repo = "Example Project"
    const dir = join(parent, repo)
    cpSync(project().dir, dir, { recursive: true })
    const d = desk([dir], { read_origins: [origin] })
    const read = (path: string) => get(d, "/api/" + path, { headers: { origin } })
    expect((await read("repos")).body.repos[0].name).toBe(repo)
    const encoded = encodeURIComponent(repo)
    for (const path of [
      `repos/${encoded}/missions`, `repos/${encoded}/missions/t-m1`, `repos/${encoded}/items/t-a1`,
      `launch?repo=${encoded}`, "roadmap?repo=Example+Project", `history?repo=${encoded}&days=7`,
    ]) {
      const response = await read(path)
      expect(response.status, path).toBe(200)
      expect(response.headers.get(allow), path).toBe(origin)
    }
    for (const name of ["a%2Fb", "a%5Cb", "a%252Fb", "a%00b", "a%23b", "bad%"]) {
      expect((await read(`repos/${name}/missions`)).headers.has(allow), name).toBe(false)
      expect((await read(`launch?repo=${name}`)).headers.has(allow), name).toBe(false)
    }
    expect((await read("launch?repo=..")).headers.has(allow)).toBe(false)
  })

  test("only GETs with the integration's exact path and arguments share their responses", async () => {
    const f = project()
    const repo = name(f)
    const d = desk([f.dir], { read_origins: [origin] })
    const read = async (path: string, method = "GET") => (await get(d, path, { method, headers: { origin } })).headers.get(allow)
    for (const path of [
      "repos", "inbox", "sidebar", "motion", "records/t-a1", `repos/${repo}/missions`, `repos/${repo}/missions/t-m1`, `repos/${repo}/items/t-a1`,
      `launch?repo=${repo}`, `history?repo=${repo}&days=7`, `history?repo=${repo}&ids=t-a1,t-b2`, `checks?repo=${repo}&pr=1`, `roadmap?repo=${repo}`,
      "thread?id=t%3Ax%2Fy", "thread?id=t%3Ax%2Fy&full=1", "ties?thread=t%3Ax%2Fy",
    ]) expect(await read("/api/" + path), path).toBe(origin)
    for (const path of [
      "threads", "proposed", "repos?extra=1", "records/t-a1?x", "repos/a%2Fb/missions", `repos/${repo}/missions?done=true`,
      `repos/${repo}/missions/t-m1/history`, `repos/${repo}/doc?path=README.md`, "launch?repo=a&repo=b", "launch?repo=a%2Fb",
      "history?days=7&repo=a", "history?repo=a&days=1&ids=t-a1", "history?repo=a&days=12345", "history?repo=a&ids=t-a1,",
      "checks?repo=a&pr=oops", "roadmap", "thread?id=a&full=0", "thread?id=a&id=b", "ties?thread=", "ties?thread=" + "x".repeat(1025),
    ]) expect(await read("/api/" + path), path).toBeNull()
    for (const method of ["HEAD", "OPTIONS", "POST"]) expect(await read("/api/repos", method)).toBeNull()
  })
})

describe("refusals", () => {
  test("a host this Desk does not answer to is refused, outside the API and in it", async () => {
    const f = project()
    const d = desk([f.dir])
    expect((await get(d, "/api/repos", { host: "evil.example:3780" })).status).toBe(403)
    expect((await get(d, "/", { host: "evil.example" })).status).toBe(403)
    expect((await get(d, "/api/repos", { host: "127.0.0.1:3780" })).status).toBe(200)
  })

  test("a request value that is not an ID, a number or a served repository is refused before anything runs", async () => {
    const f = project()
    const d = desk([f.dir])
    const name = basename(f.dir)
    expect((await get(d, `/api/repos/${name}/items/--upload-pack=x`)).status).toBe(400)
    expect((await get(d, `/api/repos/${name}/missions/T-M1`)).status).toBe(400)
    expect((await get(d, "/api/records/nope")).status).toBe(400)
    expect((await get(d, `/api/checks?repo=${name}&pr=1;id`)).status).toBe(400)
    expect((await get(d, "/api/repos/elsewhere/missions")).status).toBe(404)
    expect((await get(d, `/api/repos/${name}/items/t-nope`)).status).toBe(404)
  })

  test("a repository name that leaves a root is not served, though the path it names is a repository", async () => {
    const f = project()
    const root = mkdtempSync(join(tmpdir(), "desk-root-"))
    cleanup.push(() => rmSync(root, { recursive: true, force: true }))
    const d = desk([], { roots: [root] })
    const r = await get(d, `/api/repos/..%2F${basename(f.dir)}/missions`)
    expect(r.status).toBe(404)
  })

  test("a known route answers only GET, and an unknown one is not found", async () => {
    const f = project()
    const d = desk([f.dir])
    const r = await get(d, "/api/repos", { method: "POST" })
    expect(r.status).toBe(405)
    expect(r.headers.get("allow")).toBe("GET,HEAD")
    expect((await get(d, "/api/nothing")).status).toBe(404)
  })

  test("T3 Code reads as unavailable rather than failing: unconfigured, or configured and not read yet", async () => {
    const f = project()
    const threads = await get(desk([f.dir]), "/api/threads")
    expect(threads.status).toBe(200)
    expect(threads.body).toMatchObject({ threads: [], t3: { reachable: false } })
    expect(threads.body.t3.error).toContain("no [t3] table")
    const configured = desk([f.dir], { t3: { command: "/nowhere/t3", url: "http://127.0.0.1:1" } })
    for (const path of ["/api/threads", "/api/inbox", `/api/repos/${basename(f.dir)}/items/t-a1`, `/api/repos/${basename(f.dir)}/missions/t-m1`]) {
      const r = await get(configured, path)
      expect(r.status).toBe(200)
      expect(r.body.t3).toMatchObject({ reachable: false })
      expect(r.body.t3.error).toBe("T3 Code has not been polled yet.")
    }
  })
})

describe("a path that is no route", () => {
  test("outside the API, and where the web app read its embedding origins, it answers as any unknown route does, after the Host check", async () => {
    const d = desk([project().dir], { read_origins: ["t3code://app"] })
    for (const path of ["/", "/embed", "/assets/x.js", "/x/repos", "/api/embed", "/api/nothing"]) {
      const r = await get(d, path)
      expect([path, r.status, r.body]).toEqual([path, 404, { error: "No such route." }])
      expect([path, (await get(d, path, { host: "evil.example" })).status]).toEqual([path, 403])
    }
  })

  test("the removed action and session routes answer as any unknown route does, with and without the header the web app sent", async () => {
    const f = project()
    const d = desk([f.dir], { read_origins: ["t3code://app"] })
    const sent = { "/api/action": { action: "stop", repo: name(f), id: "t-m1", reason: "Not now." }, "/api/sessions": { repo: name(f), mission: "t-m1" } }
    for (const [path, body] of Object.entries(sent))
      for (const header of [{}, { "x-atelier-desk": "1" }] as Record<string, string>[]) {
        const r = await get(d, path, { method: "POST", headers: { "content-type": "application/json", ...header }, body: JSON.stringify(body) })
        expect([path, r.status, r.body]).toEqual([path, 404, { error: "No such route." }])
      }
  })

  test("on a loopback listener the removed private-notes and library routes answer as any unknown route does, after the Host check", async () => {
    const d = desk([project().dir], { read_origins: ["t3code://app"] })
    const sent = { "/api/private-notes": { op: "search", root: "/r", key: "k", query: "amber" }, "/api/library": { operation: "search", query: "amber" } }
    for (const [path, body] of Object.entries(sent))
      for (const method of ["POST", "GET", "OPTIONS"]) {
        const ask = (host: string) => d.handle(new Request(`http://localhost${path}`, { method, headers: { host, "content-type": "application/json" }, body: method === "POST" ? JSON.stringify(body) : undefined }), "127.0.0.1")
        const r = await ask("localhost:3780")
        expect([path, method, r.status, await r.json()]).toEqual([path, method, 404, { error: "No such route." }])
        expect([path, method, (await ask("evil.example")).status]).toEqual([path, method, 403])
      }
  })
})

// The fields this service adds from core's model, which T3 Code's Atelier
// frontend reads instead of deriving its own
// (atelier-uzmq). The Rust service sends none of them.
describe("served model fields", () => {
  const plan = "## Why\n\nBecause.\n\n## Outcome\n\nDone.\n\n## Success criteria\n\nIt works.\n\n## Scope\n\nSmall.\n\n## Authority\n\nThe lead.\n"

  test("an item's row says whether it is started, waits on a human, what its next action lacks and the decisions owed", async () => {
    const f = project()
    const d = desk([f.dir])
    const name = basename(f.dir)
    const a1 = (await get(d, `/api/repos/${name}/items/t-a1`)).body.row
    expect(a1).toMatchObject({ started: true, waits_on_human: false, ended: null, decisions: [], proposal: null })
    const b2 = (await get(d, `/api/repos/${name}/items/t-b2`)).body.row
    expect(b2).toMatchObject({ started: false, waits_on_human: false, next: { action: "start" } })
    expect(b2.next.unmet).toEqual([expect.objectContaining({ kind: "blocked", resolver: "blocker", decision: false })])
    const h3 = (await get(d, `/api/repos/${name}/items/t-h3`)).body.row
    // A person's decision is open, so no action is recommended and the decision is the human's.
    expect(h3).toMatchObject({ waits_on_human: true, next: null })
    expect(h3.decisions).toEqual([expect.objectContaining({ by: "human", kind: "needs-human label" })])
  })

  test("a done item says how it ended: its own merge, or closed with no branch", async () => {
    const f = project()
    f.git("checkout", "-q", "t-a1")
    f.item("t-a1", { mission: "t-m1", status: "approved", implementers: ["impl"], body: ticked }).commit("Approve t-a1")
    f.git("checkout", "-q", "master")
    f.git("merge", "-q", "--no-ff", "-m", "Merge t-a1: Do it\n\nAtelier-Merge: t-a1", "t-a1")
    f.item("t-c4").commit("File t-c4")
    f.item("t-c4", { status: "done" }).commit("Close t-c4")
    const d = desk([f.dir])
    const name = basename(f.dir)
    const a1 = (await get(d, `/api/repos/${name}/items/t-a1`)).body.row
    expect(a1.status).toBe("done")
    expect(a1.ended).toMatchObject({ how: "merged", branch: "t-a1" })
    expect(a1.started).toBe(false)
    const c4 = (await get(d, `/api/repos/${name}/items/t-c4`)).body.row
    expect(c4.ended).toMatchObject({ how: "closed" })
  })

  test("an item proposed on a backlog branch carries that branch and why it cannot start", async () => {
    const f = project()
    f.onBranch("backlog/file-t-n5", (x) => x.item("t-n5", { mission: "t-m1" }))
    const d = desk([f.dir])
    const page = (await get(d, `/api/repos/${basename(f.dir)}/missions/t-m1`)).body
    const n5 = page.items.find((i: { id: string }) => i.id === "t-n5")
    expect(n5.proposal).toEqual({ branch: "backlog/file-t-n5", reason: "t-n5 is proposed on backlog/file-t-n5: it starts once that branch merges" })
    expect(n5.next.unmet.map((c: { kind: string }) => c.kind)).toEqual(["refused"])
  })

  test("a mission's row says whether its work has begun", async () => {
    const f = project()
    f.mission("t-m2", { lead: "lead" }).item("t-d6", { mission: "t-m2" }).commit("Plan t-m2")
    const missions = (await get(desk([f.dir]), `/api/repos/${basename(f.dir)}/missions`)).body.missions
    expect(missions.map((m: { id: string; begun: boolean }) => [m.id, m.begun])).toEqual([
      ["t-m1", true],
      ["t-m2", false],
    ])
  })

  test("a proposed plan's standing owes its reviews and nothing of the human, whatever an old Authorization section says", async () => {
    const f = project()
    f.git("checkout", "-q", "-b", "t-p9")
    f.mission("t-p9", { status: "draft", body: `${plan}\n## Authorization\n\n- Broken authorization\n` }).commit("Propose t-p9")
    f.git("checkout", "-q", "master")
    const owed = (await get(desk([f.dir]), "/api/proposed")).body.repos[0].plans[0].standing
    expect(owed.requirements.map((c: { resolver: string; reason: string }) => [c.resolver, c.reason])).toEqual([["reviewer", "too few plan reviews"]])
    expect([owed.ready, "go_ahead" in owed]).toEqual([false, false])
    f.git("checkout", "-q", "t-p9")
    f.planReview("t-p9", "1-aaaa", { round: 1, reviewer: "rev1", verdict: "approve" })
      .planReview("t-p9", "1-bbbb", { round: 1, reviewer: "rev2", verdict: "approve" })
      .commit("Review t-p9")
    f.git("checkout", "-q", "master")
    const page = (await get(desk([f.dir]), `/api/repos/${basename(f.dir)}/missions/t-p9`)).body
    expect(page.plan_changes[0]).toMatchObject({ counted: 2, ready: true, requirements: [] })
  })
})
