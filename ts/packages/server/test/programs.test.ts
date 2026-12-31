import { afterEach, expect, test } from "bun:test"
import { newProgram, openProject, programWorkflows } from "@atelier/workflows"
import { existsSync, mkdirSync, readFileSync, symlinkSync } from "node:fs"
import { basename, join } from "node:path"
import { Fixture } from "../../core/test/fixture.ts"
import { parseConfig } from "../src/config.ts"
import { Desk } from "../src/server.ts"
import { publishPrograms } from "./program-fixture.ts"

const fixtures: Fixture[] = []
function fixture() {
  const f = new Fixture()
  fixtures.push(f)
  return f
}
afterEach(() => {
  for (const f of fixtures.splice(0)) f.dispose()
})

function desk(program_repos: { path: string; branch?: string }[], repos: string[] = []) {
  return new Desk(parseConfig({
    caller: "human", repos, program_repos, fetch_seconds: 0,
    read_origins: ["t3code://app"],
  }, "/example/desk.toml"), {
    forge: { listPullRequests: async () => [], checks: async () => [] }, builtFrom: "test",
  })
}

const url = (f: Fixture) => "/api/programs?repo=" + encodeURIComponent(basename(f.dir))
const request = (path: string, method = "GET", host = "localhost") => new Request("http://localhost" + path, {
  method, headers: { host, origin: "t3code://app", "x-forwarded-for": "127.0.0.1", "x-forwarded-host": "localhost" },
})
const local = (d: Desk, path: string) => d.handle(request(path), "127.0.0.1")

test("only the accepting loopback listener admits discovery or selection, with no CORS grant", async () => {
  const f = fixture()
  const d = desk([{ path: f.dir }])
  for (const path of ["/api/programs", url(f)]) {
    for (const host of [undefined, "192.0.2.1", "0.0.0.0", "::", "localhost"]) {
      const r = await d.handle(request(path), host)
      expect(r.status).toBe(404)
      expect(await r.text()).not.toContain(basename(f.dir))
    }
    for (const host of ["127.0.0.1", "::1"]) {
      const r = await d.handle(request(path), host)
      expect(r.status).toBe(200)
      expect(r.headers.has("access-control-allow-origin")).toBe(false)
      expect(r.headers.get("cache-control")).toBe("no-store")
      expect((await d.handle(request(path, "GET", "evil.example"), host)).status).toBe(403)
      expect((await d.handle(request(path, "POST"), host)).status).toBe(405)
    }
  }
  for (const query of ["?repo=", "?repo=..", "?repo=a%2Fb", "?repo=a&repo=b", "?repo=a&at=HEAD", "?file=body.md"])
    expect((await local(d, "/api/programs" + query)).status).toBe(400)
  expect((await local(d, "/api/programs?repo=unknown")).status).toBe(404)
  expect((await d.handle(request("/api/%70rograms"), "192.0.2.1")).status).toBe(404)
})

test("only program_repos opts in, and only committed standard summaries leave the checkout", async () => {
  const f = fixture()
  f.write("atelier.ts", 'throw new Error("private project code ran")')
  f.write(".atelier/work/note/item.yaml", "type: note\ndata: private unrelated note\n")
  const commit = publishPrograms(f)
  const off = desk([], [f.dir])
  const repo = basename(f.dir)
  expect(await (await local(off, "/api/programs")).json()).toEqual({ repos: [] })
  expect(await (await local(off, url(f))).json()).toEqual({ repo, commit, enabled: false, incomplete: false, programs: [] })
  f.git("checkout", "-qb", "draft")
  f.write(".atelier/work/q-time/item.yaml", "private draft").commit()
  f.write(".atelier/work/p-search/item.yaml", "private uncommitted material")
  const d = desk([{ path: f.dir }], [f.dir])
  const before = f.git("status", "--porcelain")
  const r = await local(d, url(f))
  expect(r.status).toBe(200)
  expect(await r.json()).toEqual({
    repo, commit, enabled: true, incomplete: false,
    programs: [{
      id: "p-search", title: "Find a sample", status: "paused", direction: "Faster search", currentFocus: "Measure indexing",
      rationale: "Waiting on samples", outcome: null, missions: [{ repo: "org/catalog", id: "cat-m1" }],
      questions: [{ id: "q-time", title: "How long?", status: "open", outcome: null }],
      experiments: [{ id: "e-index", title: "Try indexing", status: "planned", hypothesis: "Fewer scans", questionId: "q-time", outcome: null }],
      decisions: [{ id: "d-test", title: "What to measure?", status: "decided", questionId: "q-time", experimentIds: ["e-index"], outcome: "Measure cold starts", supersededBy: null }],
    }],
  })
  expect(f.git("status", "--porcelain")).toBe(before)
})

test("standalone workflow checkouts need no v3 config and stay off other routes", async () => {
  const f = fixture()
  f.git("rm", "-q", "atelier.ts")
  const commit = f.commit()
  const d = desk([{ path: f.dir, branch: "master" }])
  const repo = basename(f.dir)
  expect(await (await local(d, "/api/programs")).json()).toEqual({ repos: [repo] })
  expect(await (await local(d, url(f))).json()).toEqual({ repo, commit, enabled: true, incomplete: false, programs: [] })
  expect(existsSync(join(f.dir, ".atelier/work"))).toBe(false)
  const next = publishPrograms(f)
  f.git("checkout", "-qb", "other")
  f.write(".atelier/work/p-search/item.yaml", "invalid").commit()
  expect(await (await local(d, url(f))).json()).toMatchObject({ commit: next, programs: [{ id: "p-search" }] })
  const publicIndex = await d.handle(request("/api/repos"), "192.0.2.1")
  expect(publicIndex.status).toBe(200)
  expect(await publicIndex.text()).not.toContain(repo)
  expect((await local(d, "/api/roadmap?repo=" + repo)).status).toBe(404)
})

test("reading programs runs none of the repository's atelier.ts, trusted or not", async () => {
  const f = fixture()
  const ran = join(f.dir, "ran")
  f.write("atelier.ts", `await Bun.write(${JSON.stringify(ran)}, "")\n${f.config}`)
  const commit = publishPrograms(f)
  const d = desk([{ path: f.dir }])
  for (const trust of ["true", "false"]) {
    f.git("config", "atelier.trust", trust)
    expect(await (await local(d, url(f))).json()).toMatchObject({ commit, programs: [{ id: "p-search" }] })
  }
  expect(existsSync(ran)).toBe(false)
})

test("broken links, invalid states and unsafe files cannot expose private material or hide other programs", async () => {
  const f = fixture()
  publishPrograms(f)
  const store = openProject({ root: f.dir, workflows: programWorkflows, actor: "test" })
  store.create("program", { id: "p-next", data: newProgram("Next", { currentFocus: "See /private/a b", rationale: "C:\\private", missions: [{ repo: "/private/repo", id: "cat-m1" }] }) })
  const read = (id: string) => readFileSync(join(f.dir, ".atelier/work", id, "item.yaml"), "utf8")
  f.write(".atelier/work/q-time/item.yaml", read("q-time").replace("status: open", "status: answered"))
  f.write(".atelier/work/orphan/item.yaml", read("p-search"))
  f.write(".atelier/work/broken/item.yaml", "schema: [private")
  f.write(".atelier/work/alias/item.yaml", "type: &a program\ndata: *a\n")
  f.write(".atelier/work/big/item.yaml", "private".repeat(20000))
  f.write(".atelier/work/no-record/body.md", "private")
  mkdirSync(join(f.dir, ".atelier/work/link"))
  symlinkSync("../p-search/item.yaml", join(f.dir, ".atelier/work/link/item.yaml"))
  f.commit()
  const r = await local(desk([{ path: f.dir }]), url(f))
  expect(r.status).toBe(200)
  const body = await r.json()
  expect(JSON.stringify(body)).not.toContain("private")
  expect(body).toMatchObject({ incomplete: true, programs: [
    { id: "p-next", currentFocus: "[path omitted]", rationale: "[path omitted]", missions: [] },
    { id: "p-search", questions: [], experiments: [], decisions: [] },
  ] })
})

test("discovery needs no Git read and failures disclose neither paths nor Git errors", async () => {
  const f = fixture()
  const d = desk([{ path: f.dir, branch: "absent" }, { path: join(f.dir, ".atelier"), branch: "master" }])
  expect(await (await local(d, "/api/programs")).json()).toEqual({ repos: [basename(f.dir), ".atelier"] })
  for (const path of [url(f), "/api/programs?repo=.atelier"]) {
    const r = await local(d, path)
    expect(r.status).toBe(500)
    expect(await r.json()).toEqual({ error: "Cannot read the project's published programs." })
  }
})

test("a missing or oversized record alone makes an otherwise empty project incomplete", async () => {
  const f = fixture()
  const d = desk([{ path: f.dir }])
  f.write(".atelier/work/p-empty/body.md", "private notes").commit()
  expect(await (await local(d, url(f))).json()).toMatchObject({ incomplete: true, programs: [] })
  f.write(".atelier/work/p-empty/item.yaml", "type: ignored\n#" + "x".repeat(128 * 1024)).commit()
  expect(await (await local(d, url(f))).json()).toMatchObject({ incomplete: true, programs: [] })
  f.write(".atelier/work/p-empty/item.yaml", "type: ignored\n").commit()
  expect(await (await local(d, url(f))).json()).toMatchObject({ incomplete: false, programs: [] })
})

test("a blank workflow type cannot identify an unrelated record", async () => {
  const f = fixture()
  const d = desk([{ path: f.dir }])
  publishPrograms(f)
  f.write(".atelier/work/unidentified/item.yaml", 'type: "   "\n').commit()
  const r = await local(d, url(f))
  expect(await r.json()).toMatchObject({ incomplete: true, programs: [{ id: "p-search" }] })
})
