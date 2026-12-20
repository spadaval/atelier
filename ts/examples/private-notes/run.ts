// Fictional, disposable Linux exercise. `allow` stands in for a trusted caller;
// it is deliberately not a real grant, key authority, listener or client.
import * as fs from "node:fs"
import { join } from "node:path"
import { PrivateNotesReader, type PrivateNoteSearch, type PrivateNotesResult } from "../../packages/core/src/private-notes.ts"

const base = fs.mkdtempSync("/tmp/atelier-private-trial-")
const allow = () => true
function scan(value: PrivateNotesResult<PrivateNoteSearch>): PrivateNoteSearch {
  if ("error" in value) throw new Error(value.error)
  return value
}
function assert(ok: unknown, reason: string): asserts ok { if (!ok) throw new Error(reason) }
try {
  const roots = [join(base, "amber"), join(base, "cobalt")]
  function write(root: string, path: string, text: string) {
    const full = join(root, path)
    fs.mkdirSync(full.slice(0, full.lastIndexOf("/")), { recursive: true }); fs.writeFileSync(full, text)
  }
  for (const [index, root] of roots.entries()) {
    write(root, ".git/atelier-private-reader", "x".repeat(64)); fs.chmodSync(join(root, ".git/atelier-private-reader"), 0o600)
    write(root, ".gitignore", "Ignored/\n")
    write(root, "Ignored/Draft.md", `# Same title\n${index ? "cobalt" : "amber"} fictional anchor\n`)
    write(root, "vendor/Policy exclusion.md", "not searched")
  }
  const root = roots[0]!, reader = new PrivateNotesReader()
  const corpus = "# Fictional corpus\n".padEnd(5243, ".")
  for (let i = 0; i < 1200; i++) write(root, `Corpus/${String(i).padStart(4, "0")}.md`, corpus)
  let timerTicks = 0
  const timer = setInterval(() => timerTicks++, 1)
  const started = performance.now()
  let full: PrivateNoteSearch
  try { full = scan(await reader.search(root, "amber fictional", allow)) }
  finally { clearInterval(timer) }
  const elapsedMs = Math.round(performance.now() - started)
  assert(!full.incomplete && full.hits.length === 1, "complete scan must find exactly the ignored draft")
  const hit = full.hits[0]!, opened = await reader.open(root, hit.path, hit.digest, allow)
  assert(!("error" in opened) && opened.text.includes("amber fictional"), "exact guarded open")
  assert((await reader.open(roots[1]!, hit.path, hit.digest, allow) as { error: string }).error === "stale", "cross-root digest must refuse")
  write(root, "New/Nested/Added.md", "new fictional phrase")
  assert(scan(await reader.search(root, "new fictional", allow)).hits.length === 1, "new folder needs no registration")
  write(root, "Ignored/Draft.md", "# Same title\nchanged saved text\n")
  assert((await reader.open(root, hit.path, hit.digest, allow) as { error: string }).error === "stale", "changed saved text must refuse")
  const partial = scan(await new PrivateNotesReader({ files: 100 }).search(root, "amber", allow))
  assert(partial.incomplete && partial.files === 100, "file bound must report partial coverage")
  const wide = scan(await new PrivateNotesReader({ entries: 128 }).search(root, "fictional", allow))
  assert(wide.incomplete, "wide directory must be bounded")
  console.log(JSON.stringify({ platform: `${process.platform}-${process.arch}`, corpusFiles: 1200, corpusBytes: corpus.length * 1200,
    elapsedMs, files: full.files, bytes: full.bytes, hits: full.hits.length, incomplete: full.incomplete, timerTicks,
    bounded: { files: partial.files, bytes: partial.bytes, incomplete: partial.incomplete },
    wide: { files: wide.files, bytes: wide.bytes, incomplete: wide.incomplete }, setupRoots: 2, folderRegistrations: 0 }, null, 2))
} finally { fs.rmSync(base, { recursive: true, force: true }) }
