// Run: bun examples/project-links/run.ts. Every CLI process starts outside Git.
import assert from "node:assert/strict"
import { existsSync, readFileSync, renameSync } from "node:fs"
import { join } from "node:path"
import { LinkFixture, type LinkSource, decision, mission } from "./fixture.ts"

const entry = join(import.meta.dir, "../../packages/cli/src/main.ts")
const f = new LinkFixture()
const doc = "atelier://kite/docs/Power%20plan.md"
const typed = "atelier://kite/@mission/kite-q123"
function cli(...args: string[]) {
  const r = Bun.spawnSync([process.execPath, entry, ...args], { cwd: f.outside, stdout: "pipe", stderr: "pipe" })
  return { code: r.exitCode, out: r.stdout.toString(), err: r.stderr.toString() }
}
function open(address: string) {
  const r = cli("open", address, "--sources", f.sources, "--json")
  assert.equal(r.err, "")
  const result = JSON.parse(r.out)
  assert.equal(r.code, result.ok ? 0 : 1)
  return result
}
function unchanged(root: string, expected: ReturnType<LinkFixture["snapshot"]>, mapping: string) {
  assert.deepEqual(f.snapshot(root), expected)
  assert.equal(f.mapping(), mapping)
}

try {
  const notes = f.snapshot(f.notes)
  const radio = f.snapshot(f.radio)
  let mapping = f.mapping()
  const before = cli("show", doc, "--repo", f.radio)
  assert.notEqual(before.code, 0)
  assert.match(before.err, /atelier trust/)
  const beforeMission = cli("show", typed, "--repo", f.radio)
  assert.notEqual(beforeMission.code, 0)
  assert.match(beforeMission.err, /atelier trust/)
  console.log("Before: show refuses both full addresses, even with the right --repo, since it reads only a project this clone trusts.")

  // An ordinary reader can follow the same-folder destination independently.
  assert.match(readFileSync(join(f.notes, "Return.md"), "utf8"), /\[Sibling\]\(Decision.md\)/)
  assert.equal(readFileSync(join(f.notes, "Decision.md"), "utf8"), f.git(f.notes, "show", "main:Decision.md") + "\n")
  console.log("Control: the same-folder Decision.md link opens in an ordinary file reader.")

  for (const address of [doc, doc + "#dusk", typed]) {
    const hit = open(address)
    assert.equal(hit.ok, true)
    assert.equal(hit.commit, radio.head)
    assert.equal(hit.text, address === typed ? mission : decision)
    assert.equal(hit.text, f.git(f.radio, "show", `${hit.commit}:${hit.path}`) + "\n")
    assert.equal(hit.line, address.endsWith("#dusk") ? 7 : undefined)
    unchanged(f.radio, radio, mapping)
    unchanged(f.notes, notes, mapping)
  }
  const text = cli("open", doc + "#dusk", "--sources", f.sources)
  assert.equal(text.code, 0)
  assert.match(text.out, /docs\/Power plan.md:7/)
  console.log(`After: Markdown, heading (line 7) and mission match Git commit ${radio.head} and complete source.`)

  f.write(f.radio, "new-folder/Field.md", "# Field\n\nA fictional new folder.\n")
  f.commit()
  let current = f.snapshot(f.radio)
  const field = open("atelier://kite/new-folder/Field.md")
  assert.equal(field.text, "# Field\n\nA fictional new folder.\n")
  assert.equal(field.commit, current.head)
  assert.equal(field.text, f.git(f.radio, "show", `${field.commit}:${field.path}`) + "\n")
  unchanged(f.radio, current, mapping)
  console.log("New folder: read succeeds with zero mapping edits.")

  const moved = join(f.dir, "moved-project")
  renameSync(f.radio, moved)
  assert.equal(open(doc).kind, "source_unavailable")
  assert.equal(f.mapping(), mapping)
  f.bind(f.entries().map((s) => s.key === "kite" ? { ...s, root: moved } : s))
  mapping = f.mapping()
  assert.equal(open(doc).text, decision)
  unchanged(moved, current, mapping)
  console.log("Move: unavailable until one local root edit; the same-basename notes checkout never substitutes.")

  const entries: LinkSource[] = JSON.parse(mapping).sources
  f.bind([...entries, entries[0]!])
  const duplicateMapping = f.mapping()
  assert.equal(open(doc).kind, "ambiguous_source")
  assert.equal(open("atelier://notes/Decision.md").ok, true)
  unchanged(moved, current, duplicateMapping)
  f.bind(entries)
  mapping = f.mapping()
  console.log("Duplicate: kite is blocked; the unrelated notes key still resolves.")

  f.git(moved, "mv", "docs/Power plan.md", "docs/Cell plan.md")
  f.commit(moved)
  current = f.snapshot(moved)
  assert.equal(open(doc).kind, "not_found")
  const repaired = doc.replace("Power", "Cell")
  assert.equal(open(repaired + "#dusk").text, decision)
  unchanged(moved, current, mapping)
  // Repair the one incoming Markdown destination, and nothing at the target.
  const note = join(f.notes, "Return.md")
  f.write(f.notes, "Return.md", readFileSync(note, "utf8").replace("Power%20plan", "Cell%20plan"))
  const repairedNotes = f.snapshot(f.notes)
  console.log("Rename: old path is absent; repair costs one incoming destination edit (N incoming links cost N edits), zero mapping edits.")

  const denied = open("atelier://unknown/docs/Cell%20plan.md")
  f.bind(entries.map((s) => s.key === "kite" ? { ...s, read: false } : s))
  mapping = f.mapping()
  assert.deepEqual(open(repaired), denied)
  unchanged(moved, current, mapping)
  // Restore solely for the explicit disconnection check.
  f.bind(entries)
  mapping = f.mapping()
  const offline = join(f.dir, "offline-project")
  renameSync(moved, offline)
  assert.equal(open(repaired).kind, "source_unavailable")
  unchanged(offline, current, mapping)
  assert.equal(existsSync(join(offline, "EXECUTED")), false)
  unchanged(f.notes, repairedNotes, mapping)
  console.log("Revoke: identical to unknown-key denial. Disconnect: source_unavailable. Reads leave both Git trees and mapping bytes unchanged.")
} finally {
  f.dispose()
}
