import { afterEach, expect, spyOn, test } from "bun:test"
import * as fs from "node:fs"
import { dirname, join } from "node:path"
import { PrivateNotesReader, PrivateRoot } from "@atelier/core"
import { hash, PrivateNotesFixture } from "../../../examples/private-notes/fixture.ts"
import { privateDeskTrial } from "../../../examples/private-notes/desk.ts"
import type { PrivateNotesSearchResponse } from "../src/api.ts"
import { parseConfig } from "../src/config.ts"
import { PRIVATE_NOTES_BODY_BYTES, PRIVATE_NOTES_GRANT_BYTES } from "../src/private-notes.ts"
import { Desk, serveDesk } from "../src/server.ts"

const linux = process.platform === "linux" ? test : test.skip
const cleanup: (() => void | Promise<void>)[] = []
afterEach(async () => { for (const c of cleanup.splice(0).reverse()) await c() })
function setup(extra: Record<string, unknown> = {}, hostname = "127.0.0.1") {
  const f = new PrivateNotesFixture(); cleanup.push(() => f.dispose())
  const config = parseConfig({ caller: "fictional-reader", private_notes_file: f.grants, state: join(f.outside, "state"), fetch_seconds: 0, ...extra }, join(f.outside, "desk.toml"))
  const d = new Desk(config, { forge: { listPullRequests: async () => { throw Error("Unexpected forge access") }, checks: async () => { throw Error("Unexpected forge access") } }, builtFrom: "test" })
  const server = serveDesk(d, { hostname, port: 0 })
  cleanup.push(async () => { server.stop(true); await d.close() })
  const base = `http://${hostname === "::1" ? "[::1]" : hostname}:${server.port}`
  const search = (i = 0, query = "fictional anchor") => ({ op: "search", root: f.roots[i]!, key: f.keys[i]!, query })
  async function call(input: unknown = search(), init: RequestInit = {}, suffix = "") {
    const r = await fetch(base + "/api/private-notes" + suffix, { method: "POST", body: JSON.stringify(input), ...init, headers: { "content-type": "application/json", ...init.headers } })
    expect(r.headers.get("cache-control")).toBe("no-store")
    for (const h of ["access-control-allow-origin", "access-control-allow-credentials", "location"]) expect(r.headers.get(h)).toBeNull()
    return r
  }
  return { f, d, base, call, search }
}
async function denied(r: Response) { expect(r.status).toBe(404); expect(await r.json()).toEqual({ error: "unavailable" }) }
async function scan(r: Response): Promise<PrivateNotesSearchResponse> { expect(r.status).toBe(200); return await r.json() as PrivateNotesSearchResponse }

linux("the repeatable HTTP exercise keeps every shared operation and ordinary Git search independent", async () => {
  expect(await privateDeskTrial()).toMatchObject({ privateRoots: 2, privateHits: 2, sharedControls: 2, publicRepos: 0, folderRegistrations: 0, revoked: true })
})

linux("real loopback search and exact open isolate two same-title ignored drafts and leave Git and files unchanged", async () => {
  const { f, call, search } = setup()
  const before = f.roots.map((r) => f.tree(r))
  const hits = []
  for (const i of [0, 1]) {
    const result = await scan(await call(search(i)))
    expect(result.incomplete).toBe(false); expect(result.hits).toHaveLength(1)
    const hit = result.hits[0]!; hits.push(hit)
    expect(hit).toMatchObject({ path: "Ignored/Draft.md", title: "Same title", line: 2 })
    expect(hit.digest).toBe(hash(fs.readFileSync(join(f.roots[i]!, hit.path))))
    const r = await call({ op: "open", root: f.roots[i], key: f.keys[i], path: hit.path, digest: hit.digest })
    expect(r.status).toBe(200); expect(await r.json()).toEqual({ path: hit.path, text: `# Same title\n${i ? "cobalt" : "amber"} fictional anchor\n`, digest: hit.digest })
    await denied(await call({ ...search(i), key: f.keys[1 - i] }))
    await denied(await call({ op: "open", root: f.roots[i], key: f.keys[1 - i], path: hit.path, digest: hit.digest }))
  }
  for (const i of [0, 1]) {
    const r = await call({ op: "open", root: f.roots[i], key: f.keys[i], path: hits[1 - i]!.path, digest: hits[1 - i]!.digest })
    expect(r.status).toBe(409); expect(await r.json()).toEqual({ error: "stale" })
  }
  expect(f.roots.map((r) => f.tree(r))).toEqual(before)
  f.write(f.radio, "New/Deeper/Added.md", "new folder phrase")
  expect((await scan(await call(search(0, "new folder phrase")))).hits[0]?.path).toBe("New/Deeper/Added.md")
  const hit = hits[0]!
  fs.renameSync(join(f.radio, hit.path), join(f.radio, "Ignored/Renamed.md"))
  expect((await call({ op: "open", root: f.radio, key: f.keys[0], path: hit.path, digest: hit.digest })).status).toBe(409)
  f.write(f.radio, hit.path, "changed saved text")
  expect((await call({ op: "open", root: f.radio, key: f.keys[0], path: hit.path, digest: hit.digest })).status).toBe(409)
})

linux("missing and crossed proof fail before any requested root pin or note read", async () => {
  const { f, call, search } = setup()
  const pin = spyOn(PrivateRoot, "pin")
  try {
    for (const input of [
      {}, { ...search(), key: undefined }, { ...search(), key: "" }, { ...search(), key: f.keys[1] },
      { ...search(), root: f.notes }, { ...search(), root: f.radio + "/" }, { ...search(), root: "/does-not-exist" },
      { ...search(), key: "AA".repeat(32) }, { ...search(), key: f.keys[0] + "\n" },
    ]) await denied(await call(input))
    expect(pin.mock.calls.every(([path]) => path === dirname(f.grants))).toBe(true)
  } finally { pin.mockRestore() }
})

linux("metadata checks never read the workspace proof and refuse unsafe grants, keys and roots", async () => {
  const { f, call } = setup()
  const read = fs.readSync
  const spy = spyOn(fs, "readSync").mockImplementation(((fd: number, ...args: unknown[]) => {
    expect(fs.readlinkSync(`/proc/self/fd/${fd}`).endsWith("/atelier-private-reader")).toBe(false)
    return (read as Function)(fd, ...args)
  }) as typeof fs.readSync)
  try { expect((await call()).status).toBe(200) } finally { spy.mockRestore() }
  for (const mode of [0o644, 0o660, 0o1600]) { fs.chmodSync(f.grants, mode); await denied(await call()) }
  fs.chmodSync(f.grants, 0o400); expect((await call()).status).toBe(200); fs.chmodSync(f.grants, 0o600)
  const key = join(f.radio, ".git/atelier-private-reader")
  for (const mode of [0o644, 0o400, 0o1600]) { fs.chmodSync(key, mode); await denied(await call()) }
  fs.chmodSync(key, 0o600)
  fs.unlinkSync(key); await denied(await call())
  fs.symlinkSync(join(f.notes, ".git/atelier-private-reader"), key); await denied(await call())
  fs.unlinkSync(key); fs.linkSync(join(f.notes, ".git/atelier-private-reader"), key); await denied(await call())
})

linux("the entire grant rejects duplicate fingerprints, overlapping roots, aliases, invalid schemas and unsafe files", async () => {
  const { f, call } = setup()
  const [a, b] = f.entriesPrivate()
  const alias = join(f.dir, "alias"); fs.symlinkSync(f.radio, alias)
  for (const grants of [
    [a, a], [a, { ...b, sha256: a!.sha256 }], [a, { ...b, root: f.radio + "/Ignored" }],
    [a, { ...b, root: alias }], [{ ...a, root: f.dir }], [{ ...a, root: "/" }],
    [a, { ...b, sha256: "AA".repeat(32) }], [a, { ...b, extra: true }], Array(65).fill(a), null,
  ]) { f.bindPrivate(grants); await denied(await call()) }
  for (const text of [
    '{"version":1,"version":1,"grants":[]}', '{"version":1,"grants":[],"\\u0067rants":[]}',
    JSON.stringify({ version: 2, grants: [a] }), JSON.stringify({ version: 1, grants: [a], extra: 1 }),
    " ".repeat(PRIVATE_NOTES_GRANT_BYTES + 1), "not json",
  ]) { fs.writeFileSync(f.grants, text); await denied(await call()) }
  f.bindPrivate(); fs.renameSync(f.grants, f.grants + ".old"); fs.symlinkSync(f.grants + ".old", f.grants); await denied(await call())
  fs.unlinkSync(f.grants); fs.linkSync(f.grants + ".old", f.grants); await denied(await call())
})

linux("a physical root alias or wrong owner disables the complete grant", async () => {
  const { f, call } = setup()
  const a = fs.statSync(f.radio, { bigint: true }), original = fs.fstatSync
  for (const mutation of ["alias", "grant-inside", "grant-owner", "key-owner"] as const) {
    const spy = spyOn(fs, "fstatSync").mockImplementation(((fd: number, ...args: unknown[]) => {
      const s = (original as Function)(fd, ...args)
      const path = fs.readlinkSync(`/proc/self/fd/${fd}`)
      if (mutation === "alias" && path === f.notes) return { ...s, dev: a.dev, ino: a.ino }
      if (mutation === "grant-inside" && path === f.outside) return { ...s, dev: a.dev, ino: a.ino }
      if ((mutation === "grant-owner" && path === f.grants) || (mutation === "key-owner" && path === join(f.radio, ".git/atelier-private-reader"))) return { ...s, uid: s.uid + 1n }
      return s
    }) as typeof fs.fstatSync)
    try { await denied(await call()) } finally { spy.mockRestore() }
  }
})

linux("rotation withdraws old proofs; changing only a key file leaves the old fingerprint authoritative", async () => {
  const { f, call, search } = setup()
  const next = "33".repeat(32), key = join(f.radio, ".git/atelier-private-reader")
  fs.renameSync(key, key + ".old"); fs.writeFileSync(key, next, { mode: 0o600 })
  expect((await call()).status).toBe(200)
  await denied(await call({ ...search(), key: next }))
  f.bindPrivate([]); await denied(await call())
  f.bindPrivate(f.entriesPrivate().map((g, i) => i ? g : { ...g, sha256: hash(Buffer.from(next, "hex")) }))
  await denied(await call())
  expect((await call({ ...search(), key: next })).status).toBe(200)
})

linux("public listings and logs never contain private requests, proofs, hits or file bytes", async () => {
  const { f, base, call, search } = setup()
  const logs = [spyOn(console, "log"), spyOn(console, "error"), spyOn(console, "warn"), spyOn(console, "info"), spyOn(console, "debug")]
  try {
    await scan(await call()); await denied(await call({ ...search(), key: f.keys[1] }))
    for (const path of ["/api/repos", "/api/programs", "/api/inbox", "/api/sidebar", "/api/motion"]) {
      const r = await fetch(base + path), text = await r.text()
      expect(r.status).toBe(200)
      for (const secret of [f.radio, f.notes, f.grants, f.keys[0], f.keys[1], "Ignored/Draft.md", "fictional anchor", "Same title"]) expect(text).not.toContain(secret)
    }
    expect(logs.flatMap((s) => s.mock.calls)).toEqual([])
  } finally { for (const spy of logs) spy.mockRestore() }
})

linux("revocation wins over successful, invalid and stale results; all held descriptors release", async () => {
  for (const operation of ["search", "invalid", "absent", "open"] as const) for (const mutation of ["unlink-grant", "replace-grant", "edit-grant", "unlink-key", "replace-key", "rename-root"] as const) {
    const { f, call, search } = setup()
    await scan(await call()) // Establish the HTTP connection before counting descriptors.
    const before = fs.readdirSync("/proc/self/fd").length
    const key = join(f.radio, ".git/atelier-private-reader")
    const original = PrivateRoot.prototype.keyMetadata
    let changed = false
    const spy = spyOn(PrivateRoot.prototype, "keyMetadata").mockImplementation(function(this: PrivateRoot) {
      const meta = original.call(this)
      if (!changed) {
        changed = true
        if (mutation === "unlink-grant") fs.unlinkSync(f.grants)
        if (mutation === "replace-grant") { fs.renameSync(f.grants, f.grants + ".old"); f.bindPrivate() }
        if (mutation === "edit-grant") f.bindPrivate([])
        if (mutation === "unlink-key") fs.unlinkSync(key)
        if (mutation === "replace-key") { fs.renameSync(key, key + ".old"); fs.writeFileSync(key, f.keys[0], { mode: 0o600 }) }
        if (mutation === "rename-root") fs.renameSync(f.radio, f.radio + "-moved")
      }
      return meta
    })
    try {
      const input = operation === "search" ? search() : operation === "invalid" ? search(0, "\n") :
        { op: "open", root: f.radio, key: f.keys[0], path: operation === "open" ? "Ignored/Draft.md" : "Absent.md", digest: hash("# Same title\namber fictional anchor\n") }
      await denied(await call(input)); expect(changed).toBe(true)
    } finally { spy.mockRestore() }
    expect(fs.readdirSync("/proc/self/fd").length).toBe(before)
  }
})

linux("one active operation refuses a proved contender without queueing and denies a revoked busy response", async () => {
  const { f, call, search } = setup()
  let release!: () => void, arrived!: () => void
  const gate = new Promise<void>((r) => { release = r }), atGate = new Promise<void>((r) => { arrived = r })
  const original = PrivateNotesReader.prototype.search
  let first = true
  const spy = spyOn(PrivateNotesReader.prototype, "search").mockImplementation(function(this: PrivateNotesReader, root, query, authorize) {
    if (!first) return original.call(this, root, query, authorize)
    first = false
    return original.call(this, root, query, async (held, phase) => {
      if (phase === "after") { arrived(); await gate }
      return authorize(held, phase)
    })
  })
  try {
    const pending = call(); await atGate
    const busy = await call(search(1)); expect(busy.status).toBe(503); expect(await busy.json()).toEqual({ error: "busy" })
    // The contender is authorized first; withdrawal during its metadata check
    // must override the busy outcome while the first still holds the slot.
    const keyMeta = PrivateRoot.prototype.keyMetadata
    const revoke = spyOn(PrivateRoot.prototype, "keyMetadata").mockImplementation(function(this: PrivateRoot) { const m = keyMeta.call(this); fs.unlinkSync(f.grants); return m })
    try { await denied(await call(search(1))) } finally { revoke.mockRestore() }
    release(); await denied(await pending)
  } finally { release(); spy.mockRestore() }
  f.bindPrivate(); expect((await call()).status).toBe(200)
})

linux("actual v4/v6 loopback and approved Host required; Origin, forwarding, URLs and unsupported methods reveal nothing", async () => {
  for (const hostname of ["127.0.0.1", "::1"]) {
    const { call, search, d, base } = setup({ library_origins: ["t3code://app"], read_origins: ["t3code://app"], hosts: ["127.0.0.1", "[::1]", "localhost", "desk.example"] }, hostname)
    expect((await call()).status).toBe(200)
    for (const origin of ["", "null", "t3code://app", base]) await denied(await call(undefined, { headers: { origin } }))
    for (const h of ["Forwarded", "X-Forwarded-For", "X-Forwarded-Host", "X-Forwarded-Anything"]) await denied(await call(undefined, { headers: { [h]: "" } }))
    for (const host of ["desk.example", "localhost.evil", "127.0.0.2", "localhost:0", "localhost:99999", "localhost:bad"]) await denied(await call(undefined, { headers: { host } }))
    for (const userinfo of ["name@", ":password@", "name:password@"]) {
      const target = base.replace("://", `://${userinfo}`) + "/api/private-notes"
      await denied(await d.handle(new Request(target, { method: "POST", headers: { host: new URL(base).host, "content-type": "application/json" }, body: JSON.stringify(search()) }), hostname))
    }
    for (const suffix of ["?", "?root=x", "?key=x", "?op=search"]) await denied(await call(undefined, {}, suffix))
    for (const method of ["GET", "HEAD", "OPTIONS", "PUT"]) { const r = await call(undefined, { method, body: method === "GET" || method === "HEAD" ? undefined : "{}" }); expect(r.status).toBe(404) }
    for (const bound of [undefined, "0.0.0.0", "::", "192.0.2.1"]) {
      const r = await d.handle(new Request(base + "/api/private-notes", { method: "POST", headers: { host: new URL(base).host, "content-type": "application/json" }, body: JSON.stringify(search()) }), bound)
      await denied(r)
    }
    await denied(await d.handle(new Request("http://evil.invalid/api/private-notes", { method: "POST", headers: { host: "127.0.0.1", "content-type": "application/json" }, body: JSON.stringify(search()) }), hostname))
  }
})

linux("strict bounded UTF-8 JSON and exact fields; input and domain errors use the fixed envelope", async () => {
  const { call, search } = setup()
  for (const text of ["{", "null", "[]", '{"op":"search","op":"open"}', "\uFEFF{}", " ".repeat(PRIVATE_NOTES_BODY_BYTES + 1)]) {
    const r = await call(undefined, { body: text }); expect(r.status).toBe(400); expect(await r.json()).toEqual({ error: "invalid" })
  }
  const badUtf8 = await call(undefined, { body: new Uint8Array([0xff]) }); expect(badUtf8.status).toBe(400)
  for (const contentType of ["text/plain", "application/json;charset=latin1", ""]) expect((await call(undefined, { headers: { "content-type": contentType } })).status).toBe(400)
  for (const input of [{ ...search(), extra: true }, { ...search(), op: "sources" }, search(0, ""), search(0, "x\ny"), search(0, "x".repeat(257)), { ...search(), query: 12 }]) {
    const r = await call(input); expect(r.status).toBe(400); expect(await r.json()).toEqual({ error: "invalid" })
  }
  const request = search()
  for (const path of ["../Draft.md", "/Ignored/Draft.md", "a//b.md", "a\\b.md", "x".repeat(1025)]) expect((await call({ op: "open", root: request.root, key: request.key, path, digest: "a".repeat(64) })).status).toBe(400)
  const chunks = new ReadableStream<Uint8Array>({ start(c) { c.enqueue(new TextEncoder().encode(" ".repeat(4096))); c.enqueue(new TextEncoder().encode(" ".repeat(4097))); c.close() } })
  expect((await call(undefined, { body: chunks })).status).toBe(400)
})

test("no configuration grants nothing; unsupported platforms keep ordinary routes working", async () => {
  const { f, d, search, base } = setup()
  const disabled = new Desk({ ...d.config, privateNotesFile: null }, d.options)
  await denied(await disabled.handle(new Request(base + "/api/private-notes", { method: "POST" }), "127.0.0.1"))
  const descriptor = Object.getOwnPropertyDescriptor(process, "platform")!
  try {
    Object.defineProperty(process, "platform", { value: "darwin", configurable: true })
    await denied(await d.handle(new Request(base + "/api/private-notes", { method: "POST", headers: { host: new URL(base).host, "content-type": "application/json" }, body: JSON.stringify(search()) }), "127.0.0.1"))
    await denied(await d.handle(new Request(base + "/api/private-notes", { method: "POST", headers: { host: new URL(base).host, "content-type": "text/plain" }, body: "{" }), "127.0.0.1"))
    const repos = await d.handle(new Request(base + "/api/repos", { headers: { host: new URL(base).host } }), "127.0.0.1")
    expect(repos.status).toBe(200); expect((await repos.json() as { repos: unknown[] }).repos).toEqual([])
  } finally { Object.defineProperty(process, "platform", descriptor) }
  expect(fs.existsSync(f.grants)).toBe(true)
})
