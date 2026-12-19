import { afterEach, expect, spyOn, test } from "bun:test"
import { existsSync, renameSync, symlinkSync } from "node:fs"
import { join } from "node:path"
import { LinkFixture, mission } from "../../../examples/project-links/fixture.ts"
import { LIBRARY_LIMITS, ProjectLibrary, markdownCitations, type LibraryScanResult } from "../src/library.ts"
import { parseProjectAddress } from "../src/project-links.ts"

const fixtures: LinkFixture[] = []
afterEach(() => { for (const f of fixtures.splice(0)) f.dispose() })
const doc = "atelier://kite/docs/Power%20plan.md"
const typed = "atelier://kite/@mission/kite-q123"
const missionPath = "atelier://kite/.atelier/missions/kite-q123/mission.md"
const setup = () => {
  const f = new LinkFixture(); fixtures.push(f)
  f.write(f.radio, "docs/Power plan.md", "# Radio\n\n## Dusk\nUse amber for the dusk call.\n[Measurement](../measurements/Cell%20test.md#result)\n\n## Dawn\nUse blue.\n")
  f.write(f.radio, "measurements/Cell test.md", "# Cell test\n\n## Result\nThe spare cell ran for 42 minutes.\n[Decision](../docs/Power%20plan.md#dusk)\n")
  f.write(f.radio, "Local.md", "[Decision](docs/Power%20plan.md)\n[Mission](.atelier/missions/kite-q123/mission.md)\n")
  f.write(f.notes, "Return.md", [
    "# Fictional return", "[Dusk](atelier://kite/docs/Power%20plan.md#dusk)",
    "[Whole](atelier://kite/docs/Power%20plan.md)", "[Dawn](atelier://kite/docs/Power%20plan.md#dawn)",
    "[Missing](atelier://kite/docs/Power%20plan.md#missing)", "[Ref][r]", "",
    "[Mission](atelier://kite/@mission/kite-q123)", "[Path](atelier://kite/.atelier/missions/kite-q123/mission.md)",
    "[Wrong sibling](docs/Power%20plan.md)", "`[Code](atelier://kite/docs/Power%20plan.md)`",
    "![Image](atelier://kite/docs/Power%20plan.md)", "```md", "[Fence](atelier://kite/docs/Power%20plan.md)", "```",
    "", "    [Indent](atelier://kite/docs/Power%20plan.md)", "<!-- [Comment](atelier://kite/docs/Power%20plan.md) -->", "", "[r]: atelier://kite/docs/Power%20plan.md#dusk", "",
  ].join("\n"))
  f.commit(); f.commit(f.notes)
  return { f, lib: new ProjectLibrary(f.sources) }
}
function hits(result: LibraryScanResult) {
  if (!result.ok) throw Error(result.message)
  return result.hits
}

test("an empty YAML header ends before the first citation and later rules", () => {
  for (const eol of ["\n", "\r\n"]) for (const close of ["---", "..."]) {
    const note = ["\uFEFF---", close, "[First](read.md)", "", "---", "[Last](end.md)"].join(eol)
    expect(markdownCitations(note)).toEqual([{ href: "read.md", line: 3 }, { href: "end.md", line: 6 }])
  }
  expect(markdownCitations('---\r\nlabel: "[Hidden](omit.md)"\r\n...\r\n[Read](read.md)')).toEqual([{ href: "read.md", line: 4 }])
})

test("a CRLF note keeps its original bytes but neither kind of excerpt includes a line ending", async () => {
  const { f, lib } = setup()
  const citation = `[Ledger entry](${doc}#dusk)`
  const text = ["---", "---", citation, "", "---", ""].join("\r\n")
  f.write(f.notes, "Ledger.md", text)
  const commit = f.commit(f.notes)
  const entry = { address: "atelier://notes/Ledger.md", project: "notes", path: "Ledger.md", commit, line: 3, excerpt: citation }
  expect(await lib.open(entry.address, commit)).toMatchObject({ ok: true, text })
  expect(hits(await lib.search("Ledger entry"))).toEqual([entry])
  expect(hits(await lib.backlinks(doc + "#dusk")).filter((hit) => hit.path === entry.path)).toEqual([entry])
})

test("search, guarded open and relative follow discover committed evidence and new folders", async () => {
  const { f, lib } = setup()
  expect(await lib.sources()).toEqual({ ok: true, keys: ["kite", "notes"], incomplete: false })
  const before = [f.snapshot(f.notes), f.snapshot(f.radio), f.mapping()]
  const result = await lib.search("amber")
  expect(result).toMatchObject({ ok: true, incomplete: false })
  const hit = hits(result)[0]!
  expect(hits(result)).toHaveLength(1)
  expect(hit).toMatchObject({ address: doc, project: "kite", path: "docs/Power plan.md", line: 4, excerpt: "Use amber for the dusk call." })
  expect(await lib.open(hit.address, hit.commit)).toMatchObject({ ok: true, commit: hit.commit })
  expect(await lib.follow(hit.address, hit.commit, "../measurements/Cell%20test.md#result")).toMatchObject({ ok: true, commit: hit.commit, path: "measurements/Cell test.md", line: 3, text: expect.stringContaining("42 minutes") })
  expect(hits(await lib.search("Power", "path"))[0]).toMatchObject({ line: 1, excerpt: "# Radio" })
  expect(hits(await lib.search("Amber"))).toHaveLength(0)
  expect([f.snapshot(f.notes), f.snapshot(f.radio), f.mapping()]).toEqual(before)
  f.write(f.radio, "new/deeper/Signal.md", "# amber beacon\n")
  f.commit()
  expect(hits(await lib.search("amber")).map((h) => h.path)).toEqual(["docs/Power plan.md", "new/deeper/Signal.md"])
  expect(await lib.open(hit.address, hit.commit)).toMatchObject({ ok: false, kind: "stale_revision" })
  expect(await lib.follow(hit.address, hit.commit, "../measurements/Cell%20test.md")).toMatchObject({ ok: false, kind: "stale_revision" })
})

test("whole-file and exact-heading backlinks count actual citation use lines across projects", async () => {
  const { lib } = setup()
  const whole = hits(await lib.backlinks(doc))
  expect(whole.map((h) => `${h.project}/${h.path}:${h.line}`)).toEqual([
    "kite/Local.md:1", "kite/measurements/Cell test.md:5", "notes/Return.md:2", "notes/Return.md:3", "notes/Return.md:4", "notes/Return.md:6",
  ])
  const exact = hits(await lib.backlinks(doc + "#dusk"))
  expect(exact.map((h) => `${h.project}/${h.path}:${h.line}`)).toEqual(["kite/measurements/Cell test.md:5", "notes/Return.md:2", "notes/Return.md:6"])
  expect(exact.at(-1)?.excerpt).toBe("[Ref][r]")
  expect(await lib.backlinks(doc + "#missing")).toMatchObject({ ok: false, kind: "heading_not_found" })
})

test("duplicate headings never become file matches; validated mission IDs and paths match both spellings", async () => {
  const { f, lib } = setup()
  const typedHits = hits(await lib.backlinks(typed))
  expect(typedHits.map((h) => `${h.project}/${h.path}:${h.line}`)).toEqual(["kite/Local.md:2", "notes/Return.md:8", "notes/Return.md:9"])
  expect(hits(await lib.backlinks(missionPath))).toEqual(typedHits)
  f.write(f.radio, "docs/Power plan.md", "# Radio\n## Dusk\n## Dusk\n## Dawn\n")
  f.write(f.radio, ".atelier/missions/kite-q123/mission.md", mission.replace("id: kite-q123", "id: kite-other"))
  f.commit()
  expect(await lib.backlinks(doc + "#dusk")).toMatchObject({ ok: false, kind: "ambiguous_heading" })
  expect(hits(await lib.backlinks(doc)).filter((h) => h.project === "notes").map((h) => h.line)).toEqual([3, 4])
  expect(await lib.backlinks(typed)).toMatchObject({ ok: false, kind: "invalid_document" })
  expect(hits(await lib.backlinks(missionPath)).map((h) => `${h.project}/${h.path}:${h.line}`)).toEqual(["kite/Local.md:2", "notes/Return.md:9"])
})

test("only literal leading @mission is typed and fragments must be canonical slugs", async () => {
  const { f, lib } = setup()
  f.write(f.radio, "@mission/ordinary.md", "# Ordinary amber\n")
  f.write(f.radio, "nested/@mission/ordinary.md", "# Nested amber\n")
  f.commit()
  expect(parseProjectAddress("atelier://kite/%40mission/ordinary.md")).toEqual({ project: "kite", path: "@mission/ordinary.md" })
  for (const bad of [doc + "#Dusk", "atelier://kite/%40mission/kite-q123", "atelier://kite/nested/@mission/ordinary.md"]) expect(parseProjectAddress(bad)).toBeUndefined()
  const commit = f.git(f.radio, "rev-parse", "HEAD")
  expect(await lib.open("atelier://kite/%40mission/ordinary.md")).toMatchObject({ ok: true, kind: "markdown" })
  expect(await lib.follow(doc, commit, "../%40mission/ordinary.md")).toMatchObject({ ok: true, kind: "markdown", path: "@mission/ordinary.md" })
  expect(await lib.follow(doc, commit, "../nested/%40mission/ordinary.md")).toMatchObject({ ok: true })
})

test("follow accepts safe nesting, encoded names and fragments while rejecting escape and revision selectors", async () => {
  const { f, lib } = setup()
  const commit = f.git(f.radio, "rev-parse", "HEAD")
  for (const href of ["./Power%20plan.md#dusk", "#dusk", "../docs/Power%20plan.md#dusk"]) expect(await lib.follow(doc, commit, href)).toMatchObject({ ok: true, line: 3 })
  for (const href of ["../../escape.md", "%2e%2e/Local.md", "../%2e/Local.md", "../a%2fb.md", "../a%5cb.md", "../a%00.md", "../%ff.md", "../a%.md", "../%252e.md", "/Local.md", "//other/Local.md", "file:Local.md", "atelier://notes/Return.md", "../Local.md?ref=x", "#Dusk", "#", "", "../Local.md#x#y"]) expect(await lib.follow(doc, commit, href)).toMatchObject({ ok: false, kind: "invalid_address" })
  expect(await lib.follow(doc, undefined as never, "../Local.md")).toMatchObject({ ok: false, kind: "invalid_query" })
})

test("withdrawing only the citing project removes all names, coverage and hits and preserves the target", async () => {
  const { f, lib } = setup()
  expect(hits(await lib.backlinks(doc)).some((h) => h.project === "notes")).toBe(true)
  const unknown = await lib.open("atelier://unknown/Return.md")
  if (unknown.ok) throw Error("Unknown source was readable")
  for (const sources of [f.entries().filter((s) => s.key !== "notes"), f.entries().map((s) => s.key === "notes" ? { ...s, read: false } : s)]) {
    f.bind(sources)
    expect(await lib.sources()).toEqual({ ok: true, keys: ["kite"], incomplete: false })
    expect(await lib.open("atelier://notes/Return.md")).toEqual(unknown)
    expect(await lib.backlinks("atelier://notes/Return.md")).toEqual(unknown)
    expect(await lib.follow("atelier://notes/Return.md", f.git(f.notes, "rev-parse", "HEAD"), "Decision.md")).toEqual(unknown)
    expect(await lib.search("Fictional return")).toMatchObject({ ok: true, hits: [], coverage: [{ project: "kite" }] })
    const links = await lib.backlinks(doc)
    expect(links).toMatchObject({ ok: true, incomplete: false, coverage: [{ project: "kite" }] })
    expect(hits(links).every((h) => h.project === "kite")).toBe(true)
    expect(JSON.stringify(links)).not.toContain("Return.md")
    expect(hits(await lib.search("amber"))).toHaveLength(1)
  }
  f.bind(f.entries().filter((s) => s.key === "notes"))
  expect(await lib.backlinks(doc)).toEqual(unknown)
  expect(await lib.open(doc)).toEqual(unknown)
  expect(hits(await lib.search("Fictional return"))).toHaveLength(1)
})

test("mid-scan revocation refuses the entire answer and the next read recomputes budgets", async () => {
  const { f } = setup()
  const lib = new ProjectLibrary(f.sources, { files: 1 })
  const original = Bun.spawn
  let revoked = false
  const spawn = spyOn(Bun, "spawn").mockImplementation(((args: string[], opts: unknown) => {
    if (args.includes("--batch") && !revoked) { revoked = true; f.bind(f.entries().filter((s) => s.key === "notes")) }
    return original(args, opts as never)
  }) as typeof Bun.spawn)
  try {
    expect(await lib.search("amber")).toEqual({ ok: false, kind: "sources_changed", message: "Project source bindings changed during the read. Discard the answer and read again." })
  } finally { spawn.mockRestore() }
  expect(await lib.search("amber")).toMatchObject({ ok: true, coverage: [{ project: "notes", files: 1 }] })
  expect(hits(await lib.search("Fictional return"))).toHaveLength(0) // deterministic first file is Decision.md
  const fresh = new ProjectLibrary(f.sources)
  expect(hits(await fresh.search("Fictional return"))).toHaveLength(1)
})

test("revocation during open/follow and a branch move during batch return no partial answer", async () => {
  for (const method of ["open", "follow", "backlinks", "search"] as const) {
    const { f, lib } = setup()
    const commit = f.git(f.radio, "rev-parse", "HEAD")
    const original = Bun.spawn
    let changed = false
    const spawn = spyOn(Bun, "spawn").mockImplementation(((args: string[], opts: unknown) => {
      if (args.includes("cat-file") && !changed) { changed = true; f.bind([]) }
      return original(args, opts as never)
    }) as typeof Bun.spawn)
    try {
      const result = method === "follow" ? await lib.follow(doc, commit, "../Local.md") : method === "open" ? await lib.open(doc) : method === "backlinks" ? await lib.backlinks(doc) : await lib.search("amber")
      expect(result).toMatchObject({ ok: false, kind: "sources_changed" })
      expect(result).not.toHaveProperty("hits")
      expect(result).not.toHaveProperty("text")
    } finally { spawn.mockRestore() }
  }
  const { f, lib } = setup()
  f.git(f.radio, "branch", "old", "HEAD~1")
  const original = Bun.spawn
  let changed = false
  const spawn = spyOn(Bun, "spawn").mockImplementation(((args: string[], opts: unknown) => {
    if (args.includes("--batch") && !changed) { changed = true; f.git(f.radio, "update-ref", "refs/heads/main", "old") }
    return original(args, opts as never)
  }) as typeof Bun.spawn)
  try { expect(await lib.search("amber")).toMatchObject({ ok: false, kind: "stale_revision" }) } finally { spawn.mockRestore() }
})

test("unavailable and ambiguous authorized keys do not hide usable projects", async () => {
  const { f, lib } = setup()
  f.bind([...f.entries(), f.entries()[0]!])
  expect(await lib.search("Fictional return")).toMatchObject({ ok: true, incomplete: true, coverage: [{ project: "kite", reasons: ["ambiguous_source"] }, { project: "notes", incomplete: false }] })
  expect(hits(await lib.search("Fictional return"))).toHaveLength(1)
  f.bind()
  renameSync(f.radio, join(f.dir, "offline"))
  expect(await lib.search("Fictional return")).toMatchObject({ ok: true, incomplete: true, coverage: [{ project: "kite", reasons: ["source_unavailable"] }, { project: "notes", incomplete: false }] })
  expect(hits(await lib.search("Fictional return"))).toHaveLength(1)
})

test("bounded scans ignore symlinks, submodules, bad text and dirty trees, with no code or ambient Git authority", async () => {
  const { f, lib } = setup()
  symlinkSync("docs/Power plan.md", join(f.radio, "alias.md"))
  f.write(f.radio, "bad.md", new Uint8Array([0xff, 0xfe]))
  f.write(f.radio, "binary.md", "# amber\0")
  f.write(f.radio, "big.md", "a".repeat(LIBRARY_LIMITS.fileBytes + 1))
  f.commit()
  f.git(f.radio, "update-index", "--add", "--cacheinfo", `160000,${f.git(f.radio, "rev-parse", "HEAD")},module`)
  f.git(f.radio, "-c", "commit.gpgsign=false", "commit", "-qm", "Fictional submodule")
  f.write(f.radio, "docs/Power plan.md", "# Dirty changed amber\n")
  f.write(f.radio, "dirty.md", "amber\n")
  const original = { GIT_DIR: process.env.GIT_DIR, GIT_WORK_TREE: process.env.GIT_WORK_TREE, GIT_CONFIG_COUNT: process.env.GIT_CONFIG_COUNT }
  try {
    process.env.GIT_DIR = join(f.notes, ".git"); process.env.GIT_WORK_TREE = f.notes; process.env.GIT_CONFIG_COUNT = "999"
    const result = await lib.search("amber")
    expect(result).toMatchObject({ ok: true, incomplete: true, coverage: [{ reasons: ["file_bytes", "invalid_text", "mode", "submodule"] }, { incomplete: false }] })
    expect(hits(result).map((h) => h.path)).toEqual(["docs/Power plan.md"])
    expect(await lib.open("atelier://kite/alias.md")).toMatchObject({ ok: false, kind: "invalid_document" })
  } finally { for (const [key, value] of Object.entries(original)) value === undefined ? delete process.env[key] : process.env[key] = value }
  expect(existsSync(join(f.radio, "EXECUTED"))).toBe(false)
})

test("each scan and input budget is enforced and results/excerpts are deterministic", async () => {
  const { f, lib } = setup()
  for (const query of ["", "x".repeat(257), "é".repeat(129), "\0", "a\nb"]) expect(await lib.search(query)).toMatchObject({ ok: false, kind: "invalid_query" })
  expect(await lib.search("amber", "regex" as never)).toMatchObject({ ok: false, kind: "invalid_query" })
  expect(await lib.open("atelier://kite/" + "a".repeat(4097) + ".md")).toMatchObject({ ok: false, kind: "invalid_address" })
  expect(await new ProjectLibrary(f.sources, { treeBytes: 20 }).search("amber")).toMatchObject({ ok: true, incomplete: true, hits: [] })
  for (const limits of [{ files: 1 }, { totalBytes: 10 }, { fileBytes: 10 }, { pathBytes: 5 }, { projects: 1 }]) expect(await new ProjectLibrary(f.sources, limits).search("amber")).toMatchObject({ ok: true, incomplete: true })
  const limited = new ProjectLibrary(f.sources, { results: 1, excerpt: 10 })
  const result = await limited.search("Decision")
  expect(result).toMatchObject({ ok: true, incomplete: true })
  expect(hits(result)).toHaveLength(1)
  expect(hits(result)[0]!.excerpt.length).toBeLessThanOrEqual(10)
  expect(await limited.search("Decision")).toEqual(result)
  expect(() => new ProjectLibrary(f.sources, { files: 5001 })).toThrow()
})

test("CommonMark reference forms and inline links retain use lines and exclude YAML/code/images", () => {
  expect(markdownCitations('---\nlabel: "[No](bad.md)"\n---\n[One][ref]\n[Two][]\n[Short]\n[inline](nested/a%20b.md "title")\n\n[ref]: ../a.md\n[two]: ../b.md\n[short]: ../c.md\n\n`[No](bad.md)`\n![No](bad.md)\n~~~md\n[No](bad.md)\n~~~\n\n    [No](bad.md)\n')).toEqual([
    { href: "../a.md", line: 4 }, { href: "../b.md", line: 5 }, { href: "../c.md", line: 6 }, { href: "nested/a%20b.md", line: 7 },
  ])
})


test("the reproducible 1,200-file exercise proves expected hits, evidence, new folders and revocation", () => {
  const r = Bun.spawnSync([process.execPath, join(import.meta.dir, "../../../examples/library/run.ts")], { stdout: "pipe", stderr: "pipe" })
  expect(r.stderr.toString()).toBe("")
  expect(r.exitCode).toBe(0)
  expect(r.stdout.toString()).toContain('"corpusBytes": 6291600')
  for (const label of ["New folder: 2/2", "Revoke:", "Limit:"]) expect(r.stdout.toString()).toContain(label)
}, 30000)
