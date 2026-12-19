import { afterEach, expect, spyOn, test } from "bun:test"
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { MAX_LINK_BYTES, parseProjectAddress, resolveProjectLink } from "../src/project-links.ts"
import { LinkFixture, decision, mission } from "../../../examples/project-links/fixture.ts"

const fixtures: LinkFixture[] = []
afterEach(() => { for (const f of fixtures.splice(0)) f.dispose() })
const fixture = () => { const f = new LinkFixture(); fixtures.push(f); return f }
const doc = "atelier://kite/docs/Power%20plan.md"
const typed = "atelier://kite/@mission/kite-q123"
const open = (f: LinkFixture, address = doc) => resolveProjectLink(address, f.sources)

test("strict grammar never normalizes escaping or malformed addresses into valid paths", () => {
  expect(parseProjectAddress(doc + "#dusk")).toEqual({ project: "kite", path: "docs/Power plan.md", heading: "dusk" })
  expect(parseProjectAddress(typed)).toEqual({ project: "kite", mission: "kite-q123", path: ".atelier/missions/kite-q123/mission.md" })
  for (const bad of [
    "https://kite/a.md", "atelier://Kite/a.md", "atelier://user@kite/a.md", "atelier://kite:123/a.md",
    "atelier://kite//a.md", "atelier://kite/a/../b.md", "atelier://kite/./b.md", "atelier://kite/%2e%2e/a.md",
    "atelier://kite/a%2fb.md", "atelier://kite/a%5cb.md", "atelier://kite/a\\b.md", "atelier://kite/a%00.md",
    "atelier://kite/%252e%252e/a.md", "atelier://kite/%ff.md", "atelier://kite/a%.md", "atelier://kite/a.md?branch=other",
    "atelier://kite/a.md#", "atelier://kite/a.md#dusk#x", "atelier://kite/a.md#%00", "atelier://kite/a.md#../a",
    "atelier://kite/a.txt", "atelier://kite\n/a.md", "atelier://kite/a.md#dusk\n", "atelier://kite/@mission/kite-q123#why", "atelier://kite/@mission/../a.md",
    "atelier://kite/@mission/kite-q123/other.md", "atelier://kite/docs/raw space.md", "atelier://kite/a.md\n",
  ]) expect(parseProjectAddress(bad)).toBeUndefined()
})

test("returns the whole committed file, exact revision and unique heading line without writing", async () => {
  const f = fixture()
  const before = [f.snapshot(f.notes), f.snapshot(f.radio), f.mapping()]
  const hit = await open(f, doc + "#dusk")
  expect(hit).toEqual({ ok: true, kind: "markdown", project: "kite", path: "docs/Power plan.md", commit: f.git(f.radio, "rev-parse", "main"), text: decision, line: 7 })
  expect(await open(f)).toMatchObject({ ok: true, kind: "markdown", text: decision })
  expect(await open(f)).not.toHaveProperty("line")
  expect(await open(f, typed)).toMatchObject({ ok: true, kind: "mission", text: mission, commit: f.git(f.radio, "rev-parse", "main") })
  expect([f.snapshot(f.notes), f.snapshot(f.radio), f.mapping()]).toEqual(before)
})

test("heading subset ignores front matter, fenced blocks and indented code; refuses missing and duplicate slugs", async () => {
  const f = fixture()
  const text = '\uFEFF---\n# Dusk\ntitle: Fake\n---\n```md\n# Dusk\n````\n~~~\n# Dusk\n~~~\n    # Dusk\n   ## Dusk! ##\n\n# Café Radio\n'
  f.write(f.radio, "headings.md", text)
  f.commit()
  expect(await open(f, "atelier://kite/headings.md#dusk")).toMatchObject({ ok: true, text, line: 12 })
  expect(await open(f, "atelier://kite/headings.md#caf%C3%A9-radio")).toMatchObject({ ok: true, line: 14 })
  expect(await open(f, doc + "#missing")).toMatchObject({ ok: false, kind: "heading_not_found" })
  f.write(f.radio, "headings.md", text + "# Dusk\n")
  f.commit()
  expect(await open(f, "atelier://kite/headings.md#dusk")).toMatchObject({ ok: false, kind: "ambiguous_heading" })
})

test("heading line numbers survive CRLF; Setext and HTML headings are unsupported", async () => {
  const f = fixture()
  f.write(f.radio, "headings.md", "---\r\ntitle: Fake\r\n---\r\n~~~md\r\n## Dusk\r\n~~~\r\nDusk\r\n====\r\n<h1>Dusk</h1>\r\n\t# Dusk\r\n## Dusk\r\n")
  f.commit()
  expect(await open(f, "atelier://kite/headings.md#dusk")).toMatchObject({ ok: true, line: 11 })
})

test("mission records must be valid and agree with their directory", async () => {
  const f = fixture()
  const path = ".atelier/missions/kite-q123/mission.md"
  for (const text of ["# Just a title\n", mission.replace("id: kite-q123", "id: other-q123"), mission.replace("schema_version: 3", "schema_version: 999"), mission.replace("schema: atelier.mission", "schema: atelier.item"), mission.replace("labels: []", "labels: []\nextra: unexpected")]) {
    f.write(f.radio, path, text)
    f.commit()
    expect(await open(f, typed)).toMatchObject({ ok: false, kind: "invalid_document" })
  }
  expect(await open(f, typed + "#why")).toMatchObject({ ok: false, kind: "invalid_address" })
})

test("only the bound branch answers, even when another branch with the mission is checked out", async () => {
  const f = fixture()
  f.git(f.radio, "switch", "-qc", "proposal")
  f.write(f.radio, ".atelier/missions/kite-new/mission.md", mission.replaceAll("kite-q123", "kite-new"))
  f.write(f.radio, "docs/Power plan.md", "# Proposed version\n")
  f.commit()
  expect(await open(f, "atelier://kite/@mission/kite-new")).toMatchObject({ ok: false, kind: "not_found" })
  expect(await open(f)).toMatchObject({ ok: true, text: decision, commit: f.git(f.radio, "rev-parse", "main") })
})

test("moves need a root edit, duplicate keys block only their key, and disconnected sources never fall back", async () => {
  const f = fixture()
  const moved = join(f.dir, "moved")
  renameSync(f.radio, moved)
  const before = f.mapping()
  expect(await open(f)).toMatchObject({ ok: false, kind: "source_unavailable" })
  expect(f.mapping()).toBe(before)
  const entries = f.entries().map((s) => s.key === "kite" ? { ...s, root: moved } : s)
  f.bind(entries)
  expect(await open(f)).toMatchObject({ ok: true, text: decision })
  f.bind([...entries, entries[0]!])
  expect(await open(f)).toMatchObject({ ok: false, kind: "ambiguous_source" })
  expect(await open(f, "atelier://notes/Decision.md")).toMatchObject({ ok: true, text: "# Return\n\nMeet at the fictional north gate.\n" })
  f.bind(entries)
  renameSync(moved, join(f.dir, "offline"))
  const result = await open(f)
  expect(result).toEqual({ ok: false, kind: "source_unavailable", message: "The authorized project source is unavailable." })
})

test("verifies checkout roots, rejects symlink roots and never resolves a missing nested checkout through its parent", async () => {
  const f = fixture()
  const nested = join(f.radio, "nested")
  mkdirSync(nested)
  for (const root of [nested, join(nested, "missing")]) {
    f.bind([{ ...f.entries()[0]!, root }])
    expect(await open(f)).toMatchObject({ ok: false, kind: "source_unavailable" })
  }
  f.git(nested, "init", "-q", "-b", "main")
  rmSync(join(nested, ".git"), { recursive: true })
  f.bind([{ ...f.entries()[0]!, root: nested }])
  expect(await open(f)).toMatchObject({ ok: false, kind: "source_unavailable" })
  const alias = join(f.dir, "alias")
  symlinkSync(f.radio, alias)
  f.bind([{ ...f.entries()[0]!, root: alias }])
  expect(await open(f)).toMatchObject({ ok: false, kind: "invalid_source" })
})

test("the reader mapping cannot come from within the selected source repository", async () => {
  const f = fixture()
  const internal = join(f.radio, "bindings.json")
  writeFileSync(internal, f.mapping())
  expect(await resolveProjectLink(doc, internal)).toMatchObject({ ok: false, kind: "invalid_source" })
  const otherSource = join(f.notes, "bindings.json")
  writeFileSync(otherSource, f.mapping())
  expect(await resolveProjectLink(doc, otherSource)).toMatchObject({ ok: false, kind: "invalid_source" })
})

test("a linked worktree is a checkout root even though its .git marker is a file", async () => {
  const f = fixture()
  const linked = join(f.dir, "linked")
  f.git(f.radio, "worktree", "add", "--detach", linked, "main")
  f.bind([{ ...f.entries()[0]!, root: linked }])
  expect(await open(f)).toMatchObject({ ok: true, text: decision })
})

test("local branch spelling cannot select a revision expression, remote ref or a second repository", async () => {
  const f = fixture()
  for (const branch of ["main~1", "main:docs/Power plan.md", "../main", "main\nmain", "main^{commit}", "refs/remotes/origin/main", "-bad"]) {
    f.bind([{ ...f.entries()[0]!, branch }])
    expect((await open(f)).ok).toBe(false)
  }
})

test("after success, revocation equals an unknown key despite origin, execution trust and Desk summary opt-in", async () => {
  const f = fixture()
  expect((await open(f)).ok).toBe(true)
  f.git(f.radio, "remote", "add", "origin", "https://example.invalid/fiction/kite.git")
  f.git(f.radio, "config", "atelier.trust", "true")
  // A Desk config is data only; it has no document grant semantics.
  writeFileSync(join(f.outside, "desk.toml"), `caller = "fixture"\n[[program_repos]]\npath = ${JSON.stringify(f.radio)}\nbranch = "main"\n`)
  const unknown = await open(f, "atelier://unknown/docs/Power%20plan.md")
  for (const sources of [f.entries().map((s) => ({ ...s, read: false })), f.entries().filter((s) => s.key !== "kite")]) {
    f.bind(sources)
    const before = [f.mapping(), f.snapshot(f.radio)]
    expect(await open(f)).toEqual(unknown)
    expect(await open(f, typed)).toEqual(unknown)
    expect(await resolveProjectLink(doc)).toEqual(unknown)
    expect([f.mapping(), f.snapshot(f.radio)]).toEqual(before)
  }
})

test("bad mapping files fail without raw errors or target information", async () => {
  const f = fixture()
  for (const text of ["{", "null", '{"version":2,"sources":[]}', '{"version":1,"sources":[],"extra":"secret"}']) {
    writeFileSync(f.sources, text)
    expect(await open(f)).toEqual({ ok: false, kind: "invalid_sources", message: "Cannot read project source bindings." })
  }
})

test("rejects symlink blobs, invalid UTF-8, binary content and oversize blobs before content read", async () => {
  const f = fixture()
  symlinkSync("docs/Power plan.md", join(f.radio, "alias.md"))
  symlinkSync("docs", join(f.radio, "alias-dir"))
  f.write(f.radio, "bad.md", new Uint8Array([0xff, 0xfe, 0x23]))
  f.write(f.radio, "binary.md", new Uint8Array([0x23, 0x20, 0x00, 0x41]))
  f.write(f.radio, "big.md", new Uint8Array(MAX_LINK_BYTES + 1).fill(0x61))
  f.write(f.radio, "limit.md", new Uint8Array(MAX_LINK_BYTES).fill(0x61))
  f.commit()
  for (const file of ["alias.md", "bad.md", "binary.md"]) expect(await open(f, `atelier://kite/${file}`)).toMatchObject({ ok: false, kind: "invalid_document" })
  expect((await open(f, "atelier://kite/alias-dir/Power%20plan.md")).ok).toBe(false)
  const spawn = spyOn(Bun, "spawn")
  try {
    expect(await open(f, "atelier://kite/big.md")).toMatchObject({ ok: false, kind: "invalid_document" })
    expect(spawn.mock.calls.some(([args]) => Array.isArray(args) && args.includes("cat-file"))).toBe(false)
  } finally { spawn.mockRestore() }
  const limit = await open(f, "atelier://kite/limit.md")
  expect(limit.ok && limit.text.length).toBe(MAX_LINK_BYTES)
})

test("working-tree edits, executables and ambient Git repository overrides cannot alter committed reads", async () => {
  const f = fixture()
  f.write(f.radio, "docs/Power plan.md", "# Dirty working-tree version\n")
  f.write(f.radio, ".atelier/missions/kite-q123/mission.md", "# Invalid dirty mission\n")
  const before = f.snapshot(f.radio)
  const old = { GIT_DIR: process.env.GIT_DIR, GIT_WORK_TREE: process.env.GIT_WORK_TREE, ATELIER_TRUST_EXTENSIONS: process.env.ATELIER_TRUST_EXTENSIONS }
  try {
    process.env.GIT_DIR = join(f.notes, ".git")
    process.env.GIT_WORK_TREE = f.notes
    process.env.ATELIER_TRUST_EXTENSIONS = "1"
    expect(await open(f)).toMatchObject({ ok: true, text: decision })
    expect(await open(f, typed)).toMatchObject({ ok: true, text: mission })
  } finally {
    for (const [key, value] of Object.entries(old)) value === undefined ? delete process.env[key] : process.env[key] = value
  }
  expect(existsSync(join(f.radio, "EXECUTED"))).toBe(false)
  expect(f.snapshot(f.radio)).toEqual(before)
  expect(readFileSync(join(f.radio, "docs/Power plan.md"), "utf8")).toBe("# Dirty working-tree version\n")
})
