import { afterEach, expect, spyOn, test } from "bun:test"
import { renameSync, symlinkSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { ProjectLibrary } from "@atelier/core"
import { LinkFixture } from "../../../examples/project-links/fixture.ts"
import { deskTrial } from "../../../examples/library/desk.ts"
import { parseConfig } from "../src/config.ts"
import { LIBRARY_BODY_BYTES } from "../src/library.ts"
import { Desk, serveDesk } from "../src/server.ts"

const cleanup: (() => void | Promise<void>)[] = []
afterEach(async () => { for (const c of cleanup.splice(0).reverse()) await c() })
const doc = "atelier://kite/docs/Power%20plan.md"
function setup(extra: Record<string, unknown> = {}, hostname = "127.0.0.1") {
  const f = new LinkFixture()
  cleanup.push(() => f.dispose())
  const config = parseConfig({ caller: "fictional-reader", library_sources: f.sources, state: join(f.outside, "state"), fetch_seconds: 0, ...extra }, join(f.outside, "desk.toml"))
  const d = new Desk(config, { forge: { listPullRequests: async () => [], checks: async () => [] }, builtFrom: "test" })
  const server = serveDesk(d, { hostname, port: 0 })
  cleanup.push(async () => { server.stop(true); await d.close() })
  const base = `http://${hostname === "::1" ? "[::1]" : "127.0.0.1"}:${server.port}`
  async function call(body: unknown = { operation: "sources" }, init: RequestInit = {}, suffix = "") {
    const r = await fetch(base + "/api/library" + suffix, {
      method: "POST", body: JSON.stringify(body), ...init,
      headers: { "content-type": "application/json", ...init.headers },
    })
    expect(r.headers.get("cache-control")).toBe("no-store")
    return r
  }
  return { f, d, base, call }
}

test("real loopback HTTP discovery, evidence, new folders, stale reads and project revocation", async () => {
  expect(await deskTrial()).toMatchObject({ searchHits: 2, wholeBacklinks: 4, headingBacklinks: 2, publicRepos: 0, revocation: "delete, read:false, reverse grants: passed" })
}, 30000)

test("only an opt-in grants a route; public repos, roots, programs, trust and read origins grant nothing", async () => {
  const { f, d, base } = setup({ library_sources: undefined, roots: ["/fictional/public"], program_repos: [{ path: "/fictional/programs", branch: "main" }], read_origins: ["t3code://app"] })
  // A project config's trust grant is never a Library grant.
  f.write(f.radio, ".atelier/config.toml", 'schema_version = 3\nslug = "kite"\nbase_branch = "main"\n\n[trust]\nread = ["fictional-reader"]\n')
  f.commit()
  const publicDesk = new Desk({ ...d.config, repos: [f.radio] }, d.options)
  for (const reader of [d, publicDesk]) {
    const r = await reader.handle(new Request(base + "/api/library", { method: "POST", headers: { host: "127.0.0.1", origin: "t3code://app", "content-type": "application/json" }, body: '{"operation":"sources"}' }), "127.0.0.1")
    expect(r.status).toBe(404)
    expect(r.headers.get("cache-control")).toBe("no-store")
    expect(r.headers.get("access-control-allow-origin")).toBeNull()
  }
})

test("actual socket identity and configured loopback Host are both required on v4 and v6", async () => {
  for (const hostname of ["127.0.0.1", "::1"]) {
    const { call, d, base } = setup({ hosts: ["localhost", "127.0.0.1", "[::1]", "desk.example"] }, hostname)
    for (const host of ["localhost", "127.0.0.1", "[::1]"]) expect((await call(undefined, { headers: { host } })).status).toBe(200)
    for (const host of ["desk.example", "localhost.evil", "127.0.0.2", "[::ffff:127.0.0.1]", "localhost:0", "localhost:99999", "localhost,evil", "localhost:bad", "localhost."])
      expect((await call(undefined, { headers: { host } })).status, host).toBe(403)
    const synthetic = new Request(base + "/api/library", { method: "POST", headers: { host: "localhost", "content-type": "application/json" }, body: '{"operation":"sources"}' })
    expect((await d.handle(synthetic)).status).toBe(404)
  }
  const restricted = setup({ hosts: ["localhost"] })
  expect((await restricted.call()).status).toBe(403)
  expect((await restricted.call(undefined, { headers: { host: "localhost" } })).status).toBe(200)
  const network = setup({}, "0.0.0.0")
  expect((await network.call(undefined, { headers: { host: "127.0.0.1", origin: network.base } })).status).toBe(404)
})

test("absent Origin, exact same origin, explicit cross origins and bounded preflights", async () => {
  const allowed = ["t3code://app", "t3code-dev://app", "https://library.example"]
  const { call, base } = setup({ library_origins: allowed, read_origins: ["https://public.example"] })
  const local = await call()
  expect(local.status).toBe(200)
  expect(local.headers.get("access-control-allow-origin")).toBeNull()
  for (const origin of [base, ...allowed]) {
    const r = await call(undefined, { headers: { origin } })
    expect(r.status).toBe(200)
    expect(r.headers.get("access-control-allow-origin")).toBe(origin)
    expect(r.headers.get("access-control-allow-credentials")).toBeNull()
    const preflight = await call(undefined, { method: "OPTIONS", body: undefined, headers: { origin, "access-control-request-method": "POST", "access-control-request-headers": "Content-Type" } })
    expect(preflight.status).toBe(204)
    expect(preflight.headers.get("access-control-allow-origin")).toBe(origin)
    expect(preflight.headers.get("access-control-allow-methods")).toBe("POST")
    expect(preflight.headers.get("access-control-allow-headers")).toBe("Content-Type")
    expect(await preflight.text()).toBe("")
  }
  for (const origin of ["null", "https://public.example", "http://localhost", base.replace("http:", "https:"), base + "/", "t3code://app.evil", "t3code-dev://other"]) {
    for (const method of ["POST", "OPTIONS"]) {
      const r = await call(undefined, { method, headers: { origin, "access-control-request-method": "POST" } })
      expect(r.status, origin).toBe(403)
      expect(r.headers.get("access-control-allow-origin")).toBeNull()
    }
  }
  const invalidPreflights: Record<string, string>[] = [
    { "access-control-request-method": "POST" }, { origin: allowed[0]! },
    { origin: allowed[0]!, "access-control-request-method": "GET" },
    { origin: allowed[0]!, "access-control-request-method": "POST", "access-control-request-headers": "Content-Type,X-Atelier-Desk" },
  ]
  for (const headers of invalidPreflights) expect((await call(undefined, { method: "OPTIONS", headers })).status).toBe(403)
})

test("all forwarded headers are refused before CORS, regardless of their values", async () => {
  const { call, base } = setup({ library_origins: ["t3code://app"] })
  for (const header of ["Forwarded", "X-Forwarded-For", "X-Forwarded-Host", "X-Forwarded-Proto", "X-Forwarded-Port", "X-Forwarded-Prefix", "X-Forwarded-Anything"]) {
    for (const value of ["", "127.0.0.1", "evil.invalid"]) {
      const r = await call(undefined, { headers: { [header]: value, origin: base } })
      expect(r.status, header).toBe(403)
      expect(r.headers.get("access-control-allow-origin")).toBeNull()
    }
  }
})

test("a request URL cannot override the accepted Host's authority or origin", async () => {
  const { d } = setup()
  for (const url of ["http://evil.example/api/library", "http://localhost:9999/api/library", "file:///api/library"]) {
    const r = await d.handle(new Request(url, { method: "POST", headers: { host: "localhost", origin: new URL(url).origin, "content-type": "application/json" }, body: '{"operation":"sources"}' }), "127.0.0.1")
    expect(r.status).toBe(403)
    expect(r.headers.get("cache-control")).toBe("no-store")
    expect(r.headers.get("access-control-allow-origin")).toBeNull()
  }
})

test("methods, URL selectors, media types and malformed bodies fail without leaking input", async () => {
  const { call } = setup()
  for (const method of ["GET", "HEAD", "PUT", "DELETE", "PATCH"]) {
    const r = await call(undefined, { method, body: undefined })
    expect(r.status).toBe(405)
    expect(r.headers.get("allow")).toBe("POST,OPTIONS")
  }
  for (const suffix of ["?query=amber", "?root=/fictional/private", "?", "?ref=main", "?expectedCommit=abc"])
    expect((await call(undefined, {}, suffix)).status, suffix).toBe(400)
  for (const type of ["", "text/plain", "application/jsonp", "application/json; charset=latin1"])
    expect((await call(undefined, { headers: { "content-type": type } })).status).toBe(415)
  for (const body of ["", "{", '{"secret-path":', new Uint8Array([0xff, 0xfe])]) {
    const r = await call(undefined, { body })
    expect(r.status).toBe(400)
    expect(await r.json()).toEqual({ error: "The body is not UTF-8 JSON." })
  }
  for (const input of [null, [], "sources", {}, { operation: "toString" }, { operation: "sources", root: "/secret" }, { operation: "sources", sourcesFile: "/secret" },
    { operation: "open", address: doc, branch: "main" }, { operation: "open", address: doc, revision: "HEAD" },
    { operation: "open", address: doc, expectedCommit: null }, { operation: "follow", address: doc, href: "Sibling.md" },
    { operation: "follow", address: doc, expectedCommit: "a".repeat(40), href: 12 }, { operation: "search", query: "amber", mode: "regex" },
    { operation: "backlinks", address: doc, expectedCommit: "a".repeat(40) }]) {
    const r = await call(input)
    expect(r.status, JSON.stringify(input)).toBe(422)
    expect(await r.json()).toEqual({ error: "Invalid Library request." })
  }
  expect((await call({ operation: "sources" }, { headers: { "content-type": "application/json; charset=utf-8" } })).status).toBe(200)
})

test("body bounds cover declared lengths and chunked streams using byte counts", async () => {
  const { call } = setup()
  expect((await call(undefined, { body: " ".repeat(LIBRARY_BODY_BYTES + 1) })).status).toBe(413)
  const stream = new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode("é".repeat(LIBRARY_BODY_BYTES / 2))); c.enqueue(new Uint8Array([10])); c.close() } })
  const r = await call(undefined, { body: stream })
  expect(r.status).toBe(413)
  expect(await r.json()).toEqual({ error: "Library request body is too large." })
  expect((await call(undefined, { body: '{"operation":"sources"}' + " ".repeat(LIBRARY_BODY_BYTES - 23) })).status).toBe(200)
})

test("the HTTP adapter preserves core's sanitized address, query and source failures", async () => {
  const { f, call } = setup()
  const lib = new ProjectLibrary(f.sources)
  const commit = f.git(f.radio, "rev-parse", "HEAD")
  async function same(input: unknown, expected: unknown) {
    const r = await call(input)
    expect(r.status).toBe(200)
    const value = await r.json()
    expect(value).toEqual(expected)
    expect(JSON.stringify(value)).not.toContain(f.dir)
  }
  for (const address of ["atelier://kite/../Return.md", "atelier://kite/%2e%2e/Return.md", "atelier://kite/a%2fb.md", "atelier://kite/a%5cb.md", "atelier://kite/%ff.md", "atelier://kite/%252e.md", doc + "?ref=main", doc + "#Dusk", "atelier://unknown/Return.md", doc + "#absent", "atelier://kite/absent.md"])
    await same({ operation: "open", address }, await lib.open(address))
  for (const href of ["../../escape.md", "%2e%2e/Return.md", "/Return.md", "//other/Return.md", "file:Return.md", "atelier://notes/Return.md", "../Return.md?ref=main", "#Dusk", ""])
    await same({ operation: "follow", address: doc, expectedCommit: commit, href }, await lib.follow(doc, commit, href))
  for (const query of ["", "é".repeat(129), "\0", "a\nb"]) await same({ operation: "search", query }, await lib.search(query))
  for (const expectedCommit of ["HEAD", "main", "a".repeat(40)]) await same({ operation: "open", address: doc, expectedCommit }, await lib.open(doc, expectedCommit))
  symlinkSync("docs/Power plan.md", join(f.radio, "alias.md"))
  f.write(f.radio, "docs/Duplicate.md", "## Dusk\n## Dusk\n"); f.commit()
  for (const address of ["atelier://kite/alias.md", "atelier://kite/docs/Duplicate.md#dusk"])
    await same({ operation: "open", address }, await lib.open(address))
  f.bind([...f.entries(), f.entries()[0]!])
  await same({ operation: "open", address: doc }, await lib.open(doc))
  const incomplete = await (await call({ operation: "search", query: "north gate" })).json()
  expect(incomplete).toMatchObject({ ok: true, incomplete: true, coverage: [{ project: "kite", reasons: ["ambiguous_source"] }, { project: "notes", incomplete: false }] })
  expect(incomplete.hits).toHaveLength(1)
  f.bind(); renameSync(f.radio, join(f.dir, "offline"))
  await same({ operation: "open", address: doc }, await lib.open(doc))
  writeFileSync(f.sources, "invalid private binding content")
  await same({ operation: "sources" }, await lib.sources())
})

test("a mid-read grant change returns no partial HTTP answer; unexpected errors are sanitized", async () => {
  const { f, call } = setup()
  const spawn = Bun.spawn
  let revoked = false
  const intercept = spyOn(Bun, "spawn").mockImplementation(((args: string[], opts: unknown) => {
    if (args.includes("--batch") && !revoked) { revoked = true; f.bind([]) }
    return spawn(args, opts as never)
  }) as typeof Bun.spawn)
  try {
    const r = await call({ operation: "search", query: "Radio" })
    expect(await r.json()).toEqual({ ok: false, kind: "sources_changed", message: "Project source bindings changed during the read. Discard the answer and read again." })
  } finally { intercept.mockRestore() }
  expect(await (await call()).json()).toEqual({ ok: true, keys: [], incomplete: false })
  const fail = spyOn(ProjectLibrary.prototype, "sources").mockRejectedValue(Error("private /fictional/source/path"))
  try {
    const r = await call()
    expect(r.status).toBe(500)
    expect(await r.json()).toEqual({ error: "Cannot read the Library." })
  } finally { fail.mockRestore() }
})
