// Reproducible local HTTP trial. Only LinkFixture's fictional projects are read.
import assert from "node:assert/strict"
import { existsSync } from "node:fs"
import { join } from "node:path"
import type { LibraryRequest, LibraryResponse, LibraryScanResponse, LibraryDocumentResponse } from "../../packages/server/src/api.ts"
import { parseConfig } from "../../packages/server/src/config.ts"
import { Desk, serveDesk } from "../../packages/server/src/server.ts"
import { LinkFixture } from "../project-links/fixture.ts"

const decision = "atelier://kite/docs/Power%20plan.md"
const note = "atelier://notes/Return.md"
const unknown = "atelier://unknown/Return.md"
const scan = (r: LibraryResponse): Extract<LibraryScanResponse, { ok: true }> => {
  assert("hits" in r && r.ok, JSON.stringify(r)); return r
}
const document = (r: LibraryResponse): Extract<LibraryDocumentResponse, { ok: true }> => {
  assert("text" in r && r.ok, JSON.stringify(r)); return r
}

export async function deskTrial() {
  const f = new LinkFixture()
  f.write(f.radio, "docs/Power plan.md", "# Radio\n\n## Dusk\nUse amber for the dusk call.\n[Measurement](../measurements/Cell%20test.md#result)\n\n## Dawn\nUse blue.\n")
  f.write(f.radio, "measurements/Cell test.md", "# Cell test\n\n## Result\nThe spare cell ran for 42 minutes.\n[Decision](../docs/Power%20plan.md#dusk)\n")
  f.write(f.notes, "Return.md", "# Fictional return\nCiting amber from the field.\n[Dusk](atelier://kite/docs/Power%20plan.md#dusk)\n[Whole](atelier://kite/docs/Power%20plan.md)\n[Dawn](atelier://kite/docs/Power%20plan.md#dawn)\n")
  f.commit(); const noteCommit = f.commit(f.notes)
  const d = new Desk(parseConfig({ caller: "fictional-reader", library_sources: f.sources, state: join(f.outside, "state"), fetch_seconds: 0 }, join(f.outside, "desk.toml")), {
    forge: { listPullRequests: async () => { throw Error("Unexpected forge call") }, checks: async () => { throw Error("Unexpected forge call") } }, builtFrom: "fictional-trial",
  })
  const server = serveDesk(d, { hostname: "127.0.0.1", port: 0 })
  const base = `http://127.0.0.1:${server.port}`
  let requests = 0
  const post = async (body: LibraryRequest): Promise<LibraryResponse> => {
    const r = await fetch(base + "/api/library", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })
    requests++
    assert.equal(r.status, 200)
    assert.equal(r.headers.get("cache-control"), "no-store")
    assert.equal(r.headers.get("access-control-allow-origin"), null)
    return await r.json() as LibraryResponse
  }
  const started = performance.now()
  try {
    const snapshots = [f.snapshot(f.radio), f.snapshot(f.notes), f.mapping()]
    assert.deepEqual(await post({ operation: "sources" }), { ok: true, keys: ["kite", "notes"], incomplete: false })
    const found = scan(await post({ operation: "search", query: "amber" }))
    assert.equal(found.hits.length, 2)
    const hit = found.hits.find((h) => h.project === "kite")!
    assert.equal(hit.address, decision)
    assert.equal(document(await post({ operation: "open", address: hit.address, expectedCommit: hit.commit })).commit, hit.commit)
    const evidence = document(await post({ operation: "follow", address: hit.address, expectedCommit: hit.commit, href: "../measurements/Cell%20test.md#result" }))
    assert.equal(evidence.line, 3)
    assert(evidence.text.includes("42 minutes"))
    const whole = scan(await post({ operation: "backlinks", address: decision }))
    assert.deepEqual(whole.hits.map((h) => `${h.project}/${h.path}:${h.line}`), ["kite/measurements/Cell test.md:5", "notes/Return.md:3", "notes/Return.md:4", "notes/Return.md:5"])
    const heading = scan(await post({ operation: "backlinks", address: decision + "#dusk" }))
    assert.deepEqual(heading.hits.map((h) => `${h.project}/${h.path}:${h.line}`), ["kite/measurements/Cell test.md:5", "notes/Return.md:3"])
    assert.deepEqual([f.snapshot(f.radio), f.snapshot(f.notes), f.mapping()], snapshots)
    f.write(f.radio, "new/deeper/Beacon.md", "# amber beacon\n"); f.commit()
    assert.equal(scan(await post({ operation: "search", query: "amber" })).hits.length, 3)
    for (const request of [
      { operation: "open", address: hit.address, expectedCommit: hit.commit },
      { operation: "follow", address: hit.address, expectedCommit: hit.commit, href: "../measurements/Cell%20test.md#result" },
    ] satisfies LibraryRequest[]) assert.equal((await post(request) as { kind: string }).kind, "stale_revision")
    const denied = await post({ operation: "open", address: unknown })
    // Both deleting a grant and setting read:false take effect at the next call.
    for (const sources of [f.entries().filter((s) => s.key !== "notes"), f.entries().map((s) => s.key === "notes" ? { ...s, read: false } : s)]) {
      f.bind(sources)
      const answers: LibraryResponse[] = []
      for (const input of [
        { operation: "sources" }, { operation: "search", query: "amber" }, { operation: "search", query: "Fictional return" },
        { operation: "search", query: "Return.md", mode: "path" }, { operation: "backlinks", address: decision },
        { operation: "backlinks", address: decision + "#dusk" },
      ] satisfies LibraryRequest[]) answers.push(await post(input))
      assert.deepEqual(answers[0], { ok: true, keys: ["kite"], incomplete: false })
      assert.equal(scan(answers[1]!).hits.length, 2)
      assert.equal(scan(answers[2]!).hits.length, 0)
      assert.equal(scan(answers[3]!).hits.length, 0)
      for (const answer of answers.slice(1)) {
        assert.deepEqual(scan(answer).coverage.map((c) => c.project), ["kite"])
        assert(scan(answer).hits.every((h) => h.project === "kite"))
      }
      for (const address of [note, unknown]) {
        assert.deepEqual(await post({ operation: "open", address }), denied)
        assert.deepEqual(await post({ operation: "follow", address, expectedCommit: noteCommit, href: "Decision.md" }), denied)
        assert.deepEqual(await post({ operation: "backlinks", address }), denied)
      }
      for (const text of ["notes", "Return.md", "Fictional return", "Citing amber", noteCommit]) assert(!JSON.stringify(answers).includes(text))
      const current = scan(await post({ operation: "search", query: "amber" })).hits[0]!
      assert(document(await post({ operation: "open", address: current.address, expectedCommit: current.commit })).text.includes("amber"))
      assert(document(await post({ operation: "follow", address: current.address, expectedCommit: current.commit, href: "../measurements/Cell%20test.md#result" })).text.includes("42 minutes"))
    }
    f.bind(f.entries().filter((s) => s.key === "notes"))
    assert.deepEqual(await post({ operation: "sources" }), { ok: true, keys: ["notes"], incomplete: false })
    for (const address of [decision, "atelier://unknown/docs/Power%20plan.md"]) {
      assert.deepEqual(await post({ operation: "open", address }), denied)
      assert.deepEqual(await post({ operation: "follow", address, expectedCommit: hit.commit, href: "../measurements/Cell%20test.md" }), denied)
      assert.deepEqual(await post({ operation: "backlinks", address }), denied)
    }
    assert.equal(scan(await post({ operation: "search", query: "Fictional return" })).hits.length, 1)
    assert(document(await post({ operation: "open", address: note, expectedCommit: noteCommit })).text.includes("Fictional return"))
    assert(document(await post({ operation: "follow", address: note, expectedCommit: noteCommit, href: "Decision.md" })).text.includes("north gate"))
    for (const root of [f.radio, f.notes]) assert.equal(existsSync(join(root, "EXECUTED")), false)
    const repos = await (await fetch(base + "/api/repos")).json() as { repos: unknown[] }
    assert.deepEqual(repos.repos, [])
    return { requests, elapsedMs: Math.round(performance.now() - started), searchHits: found.hits.length, wholeBacklinks: whole.hits.length, headingBacklinks: heading.hits.length, revocation: "delete, read:false, reverse grants: passed", publicRepos: repos.repos.length }
  } finally { server.stop(true); await d.close(); f.dispose() }
}

if (import.meta.main) console.log(JSON.stringify(await deskTrial(), null, 2))
