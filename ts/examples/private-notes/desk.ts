// Repeatable HTTP isolation exercise. All files, grants and proofs are fake,
// created below one temporary directory and removed at the end.
import assert from "node:assert/strict"
import * as fs from "node:fs"
import { join } from "node:path"
import type { LibraryResponse, PrivateNotesRequest, PrivateNotesSearchResponse } from "../../packages/server/src/api.ts"
import { parseConfig } from "../../packages/server/src/config.ts"
import { Desk, serveDesk } from "../../packages/server/src/server.ts"
import { PrivateNotesFixture } from "./fixture.ts"

export async function privateDeskTrial() {
  const f = new PrivateNotesFixture()
  for (const root of f.roots) { f.write(root, "Control.md", "# Visible control\ncommitted control anchor\n[Self](Control.md)\n"); f.commit(root) }
  const d = new Desk(parseConfig({ caller: "fictional-reader", library_sources: f.sources, private_notes_file: f.grants, state: join(f.outside, "state"), fetch_seconds: 0 }, join(f.outside, "desk.toml")), {
    forge: { listPullRequests: async () => { throw Error("Unexpected forge access") }, checks: async () => { throw Error("Unexpected forge access") } }, builtFrom: "fictional-trial",
  })
  const server = serveDesk(d, { hostname: "127.0.0.1", port: 0 })
  const base = `http://127.0.0.1:${server.port}`
  let requests = 0, files = 0, bytes = 0
  const post = async (endpoint: string, input: unknown) => {
    requests++
    const r = await fetch(base + "/api/" + endpoint, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(input) })
    assert.equal(r.headers.get("cache-control"), "no-store")
    assert.equal(r.headers.get("access-control-allow-origin"), null)
    return { status: r.status, body: await r.json() as Record<string, unknown> }
  }
  const privateRead = (input: PrivateNotesRequest) => post("private-notes", input)
  const shared = async (input: unknown) => { const r = await post("library", input); assert.equal(r.status, 200); return r.body as unknown as LibraryResponse }
  const started = performance.now()
  try {
    const snapshots = f.roots.map((root) => f.tree(root))
    for (const [i, root] of f.roots.entries()) {
      // This stands in for an explicit read by a trusted workspace file
      // service. The Desk itself must never read these bytes.
      const keyText = fs.readFileSync(join(root, ".git/atelier-private-reader"), "utf8")
      assert(/^[a-f0-9]{64}\n?$/.test(keyText))
      const key = keyText.replace(/\n$/, "")
      const query = `${i ? "cobalt" : "amber"} fictional anchor`
      const found = await privateRead({ op: "search", root, key, query })
      assert.equal(found.status, 200)
      const result = found.body as unknown as PrivateNotesSearchResponse
      assert.equal(result.incomplete, false); assert.equal(result.hits.length, 1)
      files += result.files; bytes += result.bytes
      const hit = result.hits[0]!
      assert.equal(hit.title, "Same title"); assert.equal(hit.line, 2)
      const open = { op: "open", root, key, path: hit.path, digest: hit.digest } as const
      const opened = await privateRead(open)
      assert.equal(opened.status, 200); assert.equal(opened.body.text, `# Same title\n${query}\n`)
      assert.equal((await privateRead({ ...open, key: f.keys[1 - i]! })).status, 404)
      assert.equal((await privateRead({ ...open, root: f.roots[1 - i]! })).status, 404)
      assert.equal((await privateRead({ ...open, root: f.roots[1 - i]!, key: f.keys[1 - i]! })).status, 409)
      const entries = f.git(root, "ls-files", "--cached", "--others", "--exclude-standard", "--", "*.md").split("\n")
      assert(entries.includes("Control.md")); assert(!entries.includes(hit.path))
      // Search for both strings in a single pass. A broken search that
      // finds nothing cannot satisfy the committed positive control.
      assert.equal(f.git(root, "grep", "--untracked", "--exclude-standard", "-l", "-F",
        "-e", "committed control anchor", "-e", query, "--", "*.md"), "Control.md")
      const project = f.entries().find((entry) => entry.root === root)!.key
      const control = `atelier://${project}/Control.md`
      for (const input of [
        { operation: "sources" }, { operation: "search", query }, { operation: "search", query: "Ignored/Draft.md", mode: "path" },
        { operation: "backlinks", address: control },
        { operation: "open", address: `atelier://${project}/Ignored/Draft.md` },
        { operation: "follow", address: control, expectedCommit: f.git(root, "rev-parse", "HEAD"), href: "Ignored/Draft.md" },
      ]) {
        const answer = await shared(input), text = JSON.stringify(answer)
        for (const secret of [query, hit.digest, "Ignored/Draft.md", key, root, f.grants]) assert(!text.includes(secret))
        if ("hits" in answer) assert(answer.hits.every((h) => h.path !== hit.path))
      }
    }
    const visible = await shared({ operation: "search", query: "committed control anchor" })
    assert("hits" in visible && visible.hits.length === 2)
    assert.deepEqual(visible.hits.map((h) => h.address).sort(), ["atelier://kite/Control.md", "atelier://notes/Control.md"])
    for (const control of visible.hits) for (const operation of ["open", "follow"]) {
      const opened = await shared({ operation, address: control.address, expectedCommit: control.commit, ...(operation === "follow" ? { href: "Control.md" } : {}) })
      assert("text" in opened && opened.text.includes("committed control anchor"))
    }
    const repos = await (await fetch(base + "/api/repos")).json() as { repos: unknown[] }
    assert.deepEqual(repos.repos, [])
    assert.deepEqual(f.roots.map((root) => f.tree(root)), snapshots)
    f.write(f.radio, "New/Deeper/Added.md", "new folder phrase")
    const added = await privateRead({ op: "search", root: f.radio, key: f.keys[0], query: "new folder phrase" })
    assert.equal((added.body.hits as { path: string }[])[0]!.path, "New/Deeper/Added.md")
    f.bindPrivate([])
    assert.deepEqual(await privateRead({ op: "search", root: f.radio, key: f.keys[0], query: "amber" }), { status: 404, body: { error: "unavailable" } })
    const stillShared = await shared({ operation: "search", query: "committed control anchor" })
    assert("hits" in stillShared && stillShared.hits.length === 2)
    return { platform: `${process.platform}-${process.arch}`, requests, elapsedMs: Math.round(performance.now() - started), privateRoots: 2, privateHits: 2, files, bytes, incomplete: false, sharedControls: 2, publicRepos: 0, folderRegistrations: 0, unchanged: "Git index, refs, modes and saved bytes", revoked: true }
  } finally { server.stop(true); await d.close(); f.dispose() }
}

if (import.meta.main) console.log(JSON.stringify(await privateDeskTrial(), null, 2))
