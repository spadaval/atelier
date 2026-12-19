// Reproducible, isolated exercise. No live source bindings or services.
import assert from "node:assert/strict"
import { ProjectLibrary, LIBRARY_LIMITS, type LibraryScanResult } from "../../packages/core/src/library.ts"
import { LinkFixture } from "../project-links/fixture.ts"

const f = new LinkFixture()
function scan(result: LibraryScanResult) { assert(result.ok, JSON.stringify(result)); return result }
// Counting subprocesses adds no implementation hooks to the reader.
const original = Bun.spawn
async function measure<T>(operation: () => Promise<T>) {
  let processes = 0
  Bun.spawn = ((...args: Parameters<typeof Bun.spawn>) => { processes++; return original(...args) }) as typeof Bun.spawn
  const start = performance.now()
  try { const result = await operation(); return { result, ms: +(performance.now() - start).toFixed(2), processes } }
  finally { Bun.spawn = original }
}
try {
  f.write(f.radio, "docs/Power plan.md", "# Radio decision\n\n## Dusk\nUse amber for the dusk call.\n[Measurement](../measurements/Cell%20test.md#result)\n")
  f.write(f.radio, "measurements/Cell test.md", "# Cell test\n\n## Result\nThe spare cell ran for 42 minutes.\n[Decision](../docs/Power%20plan.md#dusk)\n")
  f.write(f.notes, "Return.md", "# Return note\n[Decision](atelier://kite/docs/Power%20plan.md#dusk)\n")
  // 1,200 distinct Markdown documents, each 5,243 ASCII bytes: > 6 MiB.
  const count = 1200, fileBytes = 5243
  for (let i = 0; i < count; i++) {
    const prefix = `# Fictional log ${i}\n\nOrdinary radio observations.\n`
    f.write(f.radio, `logs/${String(i).padStart(4, "0")}.md`, prefix + "x".repeat(fileBytes - prefix.length - 1) + "\n")
  }
  f.commit(); f.commit(f.notes)
  const before = [f.snapshot(f.radio), f.snapshot(f.notes), f.mapping()]
  const lib = new ProjectLibrary(f.sources)
  const search = await measure(() => lib.search("amber"))
  const answer = scan(search.result)
  assert.equal(answer.incomplete, false)
  assert.equal(answer.hits.length, 1)
  const hit = answer.hits[0]!
  assert.equal(hit.path, "docs/Power plan.md"); assert.equal(hit.line, 4)
  const opened = await lib.open(hit.address, hit.commit)
  assert(opened.ok); assert.equal(opened.commit, hit.commit)
  const followed = await lib.follow(hit.address, hit.commit, "../measurements/Cell%20test.md#result")
  assert(followed.ok); assert.match(followed.text, /42 minutes/); assert.equal(followed.commit, hit.commit)
  const backlinks = await measure(() => lib.backlinks(hit.address + "#dusk"))
  const incoming = scan(backlinks.result)
  assert.equal(incoming.incomplete, false)
  assert.deepEqual(incoming.hits.map((h) => `${h.project}/${h.path}:${h.line}`), ["kite/measurements/Cell test.md:5", "notes/Return.md:2"])
  assert.deepEqual([f.snapshot(f.radio), f.snapshot(f.notes), f.mapping()], before)
  console.log(JSON.stringify({ setup: { projects: 2, bindingEntries: 2, folderRegistrations: 0, corpusFiles: count, corpusBytes: count * fileBytes }, limits: LIBRARY_LIMITS, search: { hits: answer.hits.length, expected: 1, ...timing(search), coverage: answer.coverage }, backlinks: { hits: incoming.hits.length, expected: 2, ...timing(backlinks), coverage: incoming.coverage } }, null, 2))
  f.write(f.radio, "new/folder/Beacon.md", "# amber beacon\n")
  f.commit()
  assert.equal(scan(await lib.search("amber")).hits.length, 2)
  assert.deepEqual(await lib.open(hit.address, hit.commit), { ok: false, kind: "stale_revision", message: "The authorized branch no longer names the expected commit." })
  console.log("New folder: 2/2 expected hits, zero binding edits; old commit guard refused.")
  f.bind(f.entries().filter((s) => s.key !== "notes"))
  const after = scan(await lib.backlinks(hit.address))
  assert.equal(after.hits.length, 1)
  assert(after.coverage.every((c) => c.project === "kite"))
  assert.equal(JSON.stringify(after).includes("Return.md"), false)
  assert.deepEqual(await lib.open("atelier://notes/Return.md"), await lib.open("atelier://unknown/Return.md"))
  console.log("Revoke: only kite remains, 1/1 expected backlink; withdrawn and unknown keys deny equally.")
  const limited = scan(await new ProjectLibrary(f.sources, { files: 100 }).search("amber"))
  assert(limited.incomplete)
  console.log("Limit: 100-file scan reports incomplete coverage.")
} finally { f.dispose() }
function timing<T>(value: { result: T; ms: number; processes: number }) { return { ms: value.ms, gitProcesses: value.processes } }
