import { afterEach, expect, spyOn, test } from "bun:test"
import * as fs from "node:fs"
import { join } from "node:path"
import { createHash } from "node:crypto"
import {
  PrivateNotesReader, PrivateRoot, pinPrivateFile, PRIVATE_NOTES_LIMITS,
  type PrivateNoteSearch, type PrivateNotesAuthorize, type PrivateNotesResult,
} from "../src/private-notes.ts"

const temporary: string[] = []
afterEach(() => { for (const p of temporary.splice(0)) fs.rmSync(p, { recursive: true, force: true }) })
const allow: PrivateNotesAuthorize = () => true
const hash = (text: string | Buffer) => createHash("sha256").update(text).digest("hex")
function setup() {
  const base = fs.mkdtempSync("/tmp/atelier-private-notes-"); temporary.push(base)
  const root = join(base, "root"); fs.mkdirSync(root)
  const write = (path: string, text: string | Buffer) => {
    const full = join(root, path); fs.mkdirSync(full.slice(0, full.lastIndexOf("/")), { recursive: true }); fs.writeFileSync(full, text); return full
  }
  const key = write(".git/atelier-private-reader", "x".repeat(64)); fs.chmodSync(key, 0o600)
  return { base, root, write, key, reader: new PrivateNotesReader() }
}
function scan(result: PrivateNotesResult<PrivateNoteSearch>): PrivateNoteSearch {
  if ("error" in result) throw new Error(result.error)
  return result
}
const linux = process.platform === "linux" ? test : test.skip

linux("literal search prefers first real H1, then path, then body; duplicate titles stay distinct", async () => {
  const f = setup()
  const text = "\uFEFF---\r\n# Wrong\r\n---\r\n```md\r\n# Wrong again\r\n```\r\nneedle body first\r\n# Shared Needle ###\r\nUnicode CAFÉ 🚣\r\n"
  f.write("Ignored/Draft.MD", text); f.write("Other.md", "# Shared Needle\n")
  f.write("Fallback.md", "no heading\nbody needle\n")
  f.write(".gitignore", "Ignored/\n")
  f.write("path-needle.md", "# Other title\nneedle\n")
  const found = scan(await f.reader.search(f.root, "NEEDLE", allow))
  expect(found.incomplete).toBe(false)
  expect(found.hits.map((h) => [h.path, h.title, h.line])).toEqual([
    ["Fallback.md", "Fallback.md", 2], ["Ignored/Draft.MD", "Shared Needle", 8],
    ["Other.md", "Shared Needle", 1], ["path-needle.md", "Other title", 1],
  ])
  const hit = found.hits[1]!
  expect(hit.digest).toBe(hash(text))
  expect(await f.reader.open(f.root, hit.path, hit.digest, allow)).toEqual({ path: hit.path, text, digest: hash(text) })
  expect(scan(await f.reader.search(f.root, "café", allow)).hits[0]?.line).toBe(9)
  expect(scan(await f.reader.search(f.root, "ignored/dr", allow)).hits[0]?.line).toBe(1)
  f.write("New/Nested/Added.md", "newly saved unique phrase")
  expect(scan(await f.reader.search(f.root, "unique phrase", allow)).hits[0]?.path).toBe("New/Nested/Added.md")
})

linux("policy exclusions are complete and reveal no hidden names; open has the same eligibility", async () => {
  const f = setup()
  for (const path of [".secret.md", ".hidden/Secret.md", "node_modules/Secret.md", "vendor/Secret.md", "Nested/.git/config", "Nested/Secret.md", "Sub/work/.git", "Sub/work/Secret.md", "plain.txt"]) f.write(path, "needle")
  f.write("Visible.md", "needle")
  expect(await f.reader.search(f.root, "needle", allow)).toEqual({ hits: [{ path: "Visible.md", title: "Visible.md", excerpt: "needle", line: 1, digest: hash("needle") }], files: 1, bytes: 6, incomplete: false })
  for (const path of [".secret.md", "vendor/Secret.md", "Nested/Secret.md", "Sub/work/Secret.md", "plain.txt"]) expect(await f.reader.open(f.root, path, hash("needle"), allow)).toEqual({ error: "stale" })
})

linux("symlinks, hardlinks, special files, invalid names and invalid UTF-8 are omissions", async () => {
  const f = setup()
  f.write("Safe.md", "needle")
  const outside = join(f.base, "Outside.md"); fs.writeFileSync(outside, "secret needle")
  fs.symlinkSync(outside, join(f.root, "Link.md"))
  fs.symlinkSync(f.base, join(f.root, "Escape"))
  fs.linkSync(outside, join(f.root, "Hard.md"))
  f.write("Bad.md", Buffer.from([0xff])); f.write("bad\nname.md", "needle")
  fs.writeFileSync(Buffer.concat([Buffer.from(f.root + "/"), Buffer.from([0xff]), Buffer.from(".md")]), "needle")
  const fifo = Bun.spawnSync(["mkfifo", join(f.root, "Pipe.md")]); expect(fifo.exitCode).toBe(0)
  const result = scan(await f.reader.search(f.root, "needle", allow))
  expect(result.incomplete).toBe(true); expect(result.hits.map((h) => h.path)).toEqual(["Safe.md"])
  for (const path of ["Link.md", "Escape/Outside.md", "Hard.md", "Pipe.md", "Bad.md"]) expect(await f.reader.open(f.root, path, hash("needle"), allow)).toEqual({ error: "stale" })
})

linux("invalid input follows authentication and post-denial overrides every domain error", async () => {
  const f = setup()
  let held: PrivateRoot | undefined
  const phases: string[] = []
  const handles: PrivateRoot[] = []
  const auth: PrivateNotesAuthorize = (root, phase) => { phases.push(phase); handles.push(root); held = root; root.verify(); return phase === "before" }
  expect(await f.reader.search(f.root, "\n", auth)).toEqual({ error: "unavailable" })
  expect(phases).toEqual(["before", "after"])
  expect(handles[0]).toBe(handles[1])
  expect(() => held!.verify()).toThrow()
  for (const path of ["/etc/passwd", "../Note.md", "a/../Note.md", "a//b.md", "a\\b.md", "./Note.md", "bad\n.md", "", "a/".repeat(20) + "b.md"]) {
    expect(await f.reader.open(f.root, path, hash(""), allow)).toEqual({ error: "invalid" })
    expect(await f.reader.open(f.root, path, hash(""), auth)).toEqual({ error: "unavailable" })
  }
  for (const query of ["", "  ", "x\ny", "x\ry", "x".repeat(257), "x\u2028y", "\ud800"]) expect(await f.reader.search(f.root, query, allow)).toEqual({ error: "invalid" })
  expect(await f.reader.open(f.root, "Absent.md", hash(""), auth)).toEqual({ error: "unavailable" })
})

linux("unsafe roots and linked worktrees fail closed", async () => {
  const f = setup(); fs.symlinkSync(f.root, join(f.base, "alias"))
  for (const root of ["/", f.root + "/", f.root + "/../root", join(f.base, "alias"), "relative", "\ud800", f.root + "\n"]) expect(await f.reader.search(root, "x", allow)).toEqual({ error: "unavailable" })
  fs.rmSync(join(f.root, ".git"), { recursive: true }); f.write(".git", "gitdir: somewhere")
  expect(await f.reader.search(f.root, "x", allow)).toEqual({ error: "unavailable" })
})

linux("key metadata is inspected without reading the key, and every metadata change denies", async () => {
  const f = setup(); f.write("Note.md", "needle")
  const original = fs.readSync
  const read = spyOn(fs, "readSync").mockImplementation(((fd: number, ...args: unknown[]) => {
    expect(fs.readlinkSync(`/proc/self/fd/${fd}`)).not.toBe(f.key)
    return (original as Function)(fd, ...args)
  }) as typeof fs.readSync)
  try { expect(scan(await f.reader.search(f.root, "needle", allow)).hits.length).toBe(1) } finally { read.mockRestore() }
  for (const mode of [0o644, 0o400, 0o1600]) { fs.chmodSync(f.key, mode); expect(await f.reader.search(f.root, "needle", allow)).toEqual({ error: "unavailable" }) }
  fs.chmodSync(f.key, 0o600)
  expect(await f.reader.open(f.root, "Absent.md", hash(""), (root, phase) => { if (phase === "after") fs.unlinkSync(f.key); return true })).toEqual({ error: "unavailable" })
})

linux("root and ancestor replacement or rename cannot substitute a different workspace", async () => {
  for (const ancestor of [false, true]) {
    const f = setup(); f.write("Note.md", "needle")
    const result = await f.reader.search(f.root, "needle", (held, phase) => {
      if (phase === "after") {
        const path = ancestor ? f.base : f.root
        fs.renameSync(path, path + "-moved"); temporary.push(path + "-moved")
        fs.mkdirSync(path)
        if (ancestor) fs.mkdirSync(f.root)
      }
      return true
    })
    expect(result).toEqual({ error: "unavailable" })
  }
})

linux("changed, deleted, renamed or replaced hits never open different bytes", async () => {
  for (const mutation of ["save", "delete", "rename", "replace"] as const) {
    const f = setup(); const p = f.write("Dir/Note.md", "needle original")
    const hit = scan(await f.reader.search(f.root, "needle", allow)).hits[0]!
    if (mutation === "save") fs.writeFileSync(p, "needle changed!")
    if (mutation === "delete") fs.unlinkSync(p)
    if (mutation === "rename") fs.renameSync(p, p + ".moved")
    if (mutation === "replace") { fs.renameSync(join(f.root, "Dir"), join(f.root, "Moved")); f.write("Dir/Note.md", "needle substituted") }
    expect(await f.reader.open(f.root, hit.path, hit.digest, allow)).toEqual({ error: "stale" })
  }
})

linux("directory and file mutations during post-check drop scan hits and refuse open", async () => {
  for (const op of ["search", "open"] as const) for (const mutation of ["save", "delete", "rename", "replace"] as const) {
    const f = setup(); const p = f.write("Dir/Note.md", "needle original")
    const auth: PrivateNotesAuthorize = (_, phase) => {
      if (phase === "after") {
        if (mutation === "save") fs.writeFileSync(p, "needle changed!")
        if (mutation === "delete") fs.unlinkSync(p)
        if (mutation === "rename") fs.renameSync(p, p + ".moved")
        if (mutation === "replace") { fs.renameSync(join(f.root, "Dir"), join(f.root, "Moved")); f.write("Dir/Note.md", "needle substituted") }
      }
      return true
    }
    if (op === "search") { const result = scan(await f.reader.search(f.root, "needle", auth)); expect(result.hits).toEqual([]); expect(result.incomplete).toBe(true) }
    else expect(await f.reader.open(f.root, "Dir/Note.md", hash("needle original"), auth)).toEqual({ error: "stale" })
  }
})

linux("in-place saves during chunked reads are detected on search and open", async () => {
  for (const op of ["search", "open"] as const) {
    const f = setup(); const text = "needle".padEnd(150000, "."); const p = f.write("Note.md", text)
    const original = fs.readSync; let changed = false
    const spy = spyOn(fs, "readSync").mockImplementation(((fd: number, ...args: unknown[]) => {
      const result = (original as Function)(fd, ...args)
      if (!changed && fs.readlinkSync(`/proc/self/fd/${fd}`) === p) { changed = true; fs.writeFileSync(p, text.replace("needle", "edited")) }
      return result
    }) as typeof fs.readSync)
    try {
      if (op === "search") { const r = scan(await f.reader.search(f.root, "needle", allow)); expect(r.incomplete).toBe(true); expect(r.hits).toEqual([]) }
      else expect(await f.reader.open(f.root, "Note.md", hash(text), allow)).toEqual({ error: "stale" })
      expect(changed).toBe(true)
    } finally { spy.mockRestore() }
  }
})

linux("external file primitive keeps ancestors and bytes pinned through revocation", async () => {
  const f = setup(); const path = join(f.base, "operator.json"); fs.writeFileSync(path, '{"fictional":true}')
  const pinned = pinPrivateFile(path)
  try {
    expect((await pinned.file.read(32768)).toString()).toBe('{"fictional":true}')
    fs.renameSync(path, path + ".old"); fs.writeFileSync(path, "different")
    expect(() => pinned.verify()).toThrow()
    await expect(pinned.file.read(32768)).rejects.toThrow()
  } finally { pinned.close() }
  const changed = await f.reader.search(f.root, "\n", async (_, phase) => {
    if (phase === "before") return true
    return false
  })
  expect(changed).toEqual({ error: "unavailable" })
})

linux("one scan or open globally, no queue, with proof and post-check before busy", async () => {
  const f = setup(); f.write("Note.md", "needle".padEnd(500000, "."))
  const first = f.reader.search(f.root, "needle", allow)
  await Promise.resolve()
  const calls: string[] = []
  expect(await new PrivateNotesReader().open(f.root, "Note.md", hash(""), (_, phase) => { calls.push(phase); return true })).toEqual({ error: "busy" })
  expect(calls).toEqual(["before", "after"])
  expect(await f.reader.search(f.root, "needle", (_, phase) => phase === "after")).toEqual({ error: "unavailable" })
  expect(await f.reader.search(f.root, "needle", (_, phase) => phase === "before")).toEqual({ error: "unavailable" })
  expect(scan(await first).hits.length).toBe(1)
  expect(scan(await f.reader.search(f.root, "needle", allow)).hits.length).toBe(1)
})

linux("the first eligible file over the remaining scan budget stops sorted traversal", async () => {
  const f = setup()
  f.write("00.md", "a".repeat(11)) // individually oversized, so skip it
  for (let i = 1; i < 5; i++) f.write(`0${i}.md`, "needle 123")
  f.write("99.md", "end")
  const reader = new PrivateNotesReader({ totalBytes: 25, fileBytes: 10 })
  const result = scan(await reader.search(f.root, "needle", allow))
  expect(result.hits.map((h) => h.path)).toEqual(["01.md", "02.md"])
  expect(result.bytes).toBe(20)
  expect(result.files).toBe(2)
  expect(result.incomplete).toBe(true)
})

linux("a lowered path byte limit also bounds the workspace root before pinning", async () => {
  const f = setup()
  f.write("A.md", "needle")
  const reader = new PrivateNotesReader({ pathBytes: Buffer.byteLength(f.root) - 1 })
  let calls = 0
  const authorize = () => { calls++; return true }
  expect(await reader.search(f.root, "needle", authorize)).toEqual({ error: "unavailable" })
  expect(await reader.open(f.root, "A.md", "a".repeat(64), authorize)).toEqual({ error: "unavailable" })
  expect(calls).toBe(0)
})

linux("bounds keep useful partial hits, count bytes, and bound wide directory memory", async () => {
  const f = setup()
  for (let i = 0; i < 6; i++) f.write(`${i}.md`, `needle ${i}`)
  for (const limits of [{ files: 2 }, { hits: 2 }, { totalBytes: 16 }]) {
    const result = scan(await new PrivateNotesReader(limits).search(f.root, "needle", allow))
    expect(result.hits.map((h) => h.path)).toEqual(["0.md", "1.md"])
    expect(result.files).toBe(2); expect(result.bytes).toBe(16); expect(result.incomplete).toBe(true)
  }
  const wide = scan(await new PrivateNotesReader({ entries: 3 }).search(f.root, "needle", allow))
  expect(wide).toEqual({ hits: [], files: 0, bytes: 0, incomplete: true })
  const tiny = scan(await new PrivateNotesReader({ fileBytes: 4 }).search(f.root, "needle", allow))
  expect(tiny).toEqual({ hits: [], files: 0, bytes: 0, incomplete: true })
  const response = scan(await new PrivateNotesReader({ searchResponseBytes: 240 }).search(f.root, "needle", allow))
  expect(response.incomplete).toBe(true); expect(Buffer.byteLength(JSON.stringify(response))).toBeLessThanOrEqual(240)
  const shortOpen = new PrivateNotesReader({ openResponseBytes: 50 })
  expect(await shortOpen.open(f.root, "0.md", hash("needle 0"), allow)).toEqual({ error: "stale" })
  expect(() => new PrivateNotesReader({ files: PRIVATE_NOTES_LIMITS.files + 1 })).toThrow()
})

linux("depth, path and Unicode preview bounds do not split scalars", async () => {
  const f = setup(); f.write("A/B/C.md", "needle")
  let r = scan(await new PrivateNotesReader({ depth: 2 }).search(f.root, "needle", allow))
  expect(r.incomplete).toBe(true); expect(r.hits).toEqual([])
  f.write("Emoji.md", "# " + "🚣".repeat(200) + "\n" + "🚣".repeat(500) + "needle" + "🚣".repeat(500))
  r = scan(await f.reader.search(f.root, "needle", allow))
  const hit = r.hits.find((h) => h.path === "Emoji.md")!
  expect(Array.from(hit.title)).toHaveLength(160); expect(Array.from(hit.excerpt)).toHaveLength(320)
  expect(hit.excerpt).toContain("needle"); expect(hit.excerpt).not.toContain("\ufffd")
})

linux("scan yields to timers and time exhaustion preserves earlier hits", async () => {
  const f = setup()
  f.write("0.md", "needle")
  for (let i = 0; i < 100; i++) f.write(`Z/${String(i).padStart(3, "0")}.md`, "unrelated".repeat(1000))
  let ticks = 0
  const timer = setInterval(() => ticks++, 1)
  try {
    expect(scan(await f.reader.search(f.root, "needle", allow)).incomplete).toBe(false)
    expect(ticks).toBeGreaterThan(0)
  } finally { clearInterval(timer) }
  // Advance the budget clock at a known read rather than relying on host
  // scheduling to complete the first hit before a wall-clock deadline.
  let clock = 0
  const now = spyOn(performance, "now").mockImplementation(() => clock)
  const original = fs.readSync
  const read = spyOn(fs, "readSync").mockImplementation(((fd: number, ...args: unknown[]) => {
    const n = (original as Function)(fd, ...args)
    if (fs.readlinkSync(`/proc/self/fd/${fd}`) === join(f.root, "Z/000.md")) clock = 100
    return n
  }) as typeof fs.readSync)
  try {
    const result = scan(await new PrivateNotesReader({ milliseconds: 30 }).search(f.root, "needle", allow))
    expect(result.incomplete).toBe(true); expect(result.hits[0]?.path).toBe("0.md")
  } finally { read.mockRestore(); now.mockRestore() }
})

linux("read-only operations leave working bytes, synthetic Git state and descriptors unchanged", async () => {
  const f = setup(); f.write("Note.md", "needle")
  for (const path of [".git/HEAD", ".git/index", ".git/refs/heads/main", ".git/config", ".git/hooks/post-checkout"]) f.write(path, "never execute or write this")
  const snapshot = (dir: string): unknown => fs.readdirSync(dir).sort().map((name) => {
    const path = join(dir, name), s = fs.lstatSync(path)
    return [name, s.mode, s.mtimeMs, s.isDirectory() ? snapshot(path) : fs.readFileSync(path).toString("hex")]
  })
  const before = snapshot(f.root), descriptors = fs.readdirSync("/proc/self/fd").length
  for (let i = 0; i < 5; i++) {
    await f.reader.search(f.root, "needle", allow)
    await f.reader.open(f.root, "Note.md", hash("needle"), allow)
    await f.reader.search(f.root, "", () => { throw Error("denied") })
  }
  expect(snapshot(f.root)).toEqual(before)
  expect(fs.readdirSync("/proc/self/fd").length).toBe(descriptors)
})

linux("mount IDs accept a mounted root and reject same-device child mounts and replacements", async () => {
  const f = setup(); f.write("Dir/Note.md", "needle"); f.write("Safe.md", "needle")
  const original = fs.readSync
  let childMount = false, changedRoot = false
  const spy = spyOn(fs, "readSync").mockImplementation(((fd: number, buffer: Buffer, ...args: unknown[]) => {
    const n = (original as Function)(fd, buffer, ...args)
    const path = fs.readlinkSync(`/proc/self/fd/${fd}`)
    const match = /\/fdinfo\/(\d+)$/.exec(path)
    if (!match) return n
    const target = fs.readlinkSync(`/proc/self/fd/${match[1]}`)
    if (target !== f.root && !target.startsWith(f.root + "/")) return n
    let id = "999999"
    if (childMount && target.startsWith(f.root + "/Dir")) id = "999998"
    if (changedRoot && target === f.root) id = "999997"
    const content = buffer.subarray(0, n).toString().replace(/^mnt_id:\s*\d+$/m, `mnt_id:\t${id}`)
    buffer.fill(0); buffer.write(content); return Buffer.byteLength(content)
  }) as typeof fs.readSync)
  try {
    expect(scan(await f.reader.search(f.root, "needle", allow)).incomplete).toBe(false)
    childMount = true
    const result = scan(await f.reader.search(f.root, "needle", allow))
    expect(result.incomplete).toBe(true); expect(result.hits.map((h) => h.path)).toEqual(["Safe.md"])
    expect(await f.reader.open(f.root, "Dir/Note.md", hash("needle"), allow)).toEqual({ error: "stale" })
    childMount = false
    expect(await f.reader.search(f.root, "needle", (_, phase) => { if (phase === "after") changedRoot = true; return true })).toEqual({ error: "unavailable" })
  } finally { spy.mockRestore() }
})

linux("missing mount information fails closed and releases descriptors", async () => {
  const f = setup(), before = fs.readdirSync("/proc/self/fd").length
  const original = fs.readSync
  const spy = spyOn(fs, "readSync").mockImplementation(((fd: number, buffer: Buffer, ...args: unknown[]) => {
    const n = (original as Function)(fd, buffer, ...args)
    if (fs.readlinkSync(`/proc/self/fd/${fd}`).includes("/fdinfo/")) { buffer.fill(0); return 0 }
    return n
  }) as typeof fs.readSync)
  try { expect(await f.reader.search(f.root, "needle", allow)).toEqual({ error: "unavailable" }) }
  finally { spy.mockRestore() }
  expect(fs.readdirSync("/proc/self/fd").length).toBe(before)
})

linux("directory replacement, rename and file deletion during reads are detected", async () => {
  for (const mutation of ["replace", "rename", "delete"] as const) for (const op of ["search", "open"] as const) {
    const f = setup(); const text = "needle".padEnd(150000, "."), p = f.write("Dir/Note.md", text)
    const original = fs.readSync; let changed = false
    const spy = spyOn(fs, "readSync").mockImplementation(((fd: number, ...args: unknown[]) => {
      const n = (original as Function)(fd, ...args)
      if (!changed && fs.readlinkSync(`/proc/self/fd/${fd}`) === p) {
        changed = true
        if (mutation === "delete") fs.unlinkSync(p)
        else { fs.renameSync(join(f.root, "Dir"), join(f.root, "Moved")); if (mutation === "replace") f.write("Dir/Note.md", "unrelated bytes") }
      }
      return n
    }) as typeof fs.readSync)
    try {
      if (op === "search") { const r = scan(await f.reader.search(f.root, "needle", allow)); expect(r.hits).toEqual([]); expect(r.incomplete).toBe(true) }
      else expect(await f.reader.open(f.root, "Dir/Note.md", hash(text), allow)).toEqual({ error: "stale" })
      expect(changed).toBe(true)
    } finally { spy.mockRestore() }
  }
})

linux("two same-title roots remain distinct and denied callbacks never read notes", async () => {
  const a = setup(), b = setup()
  a.write("Draft.md", "# Same title\namber"); b.write("Draft.md", "# Same title\ncobalt")
  const hit = scan(await a.reader.search(a.root, "amber", allow)).hits[0]!
  expect(scan(await a.reader.search(b.root, "amber", allow)).hits).toEqual([])
  expect(await b.reader.open(b.root, hit.path, hit.digest, allow)).toEqual({ error: "stale" })
  const original = fs.readSync
  const spy = spyOn(fs, "readSync").mockImplementation(((fd: number, ...args: unknown[]) => {
    expect(fs.readlinkSync(`/proc/self/fd/${fd}`).endsWith(".md")).toBe(false)
    return (original as Function)(fd, ...args)
  }) as typeof fs.readSync)
  try { expect(await a.reader.search(a.root, "amber", () => false)).toEqual({ error: "unavailable" }) }
  finally { spy.mockRestore() }
})

linux("non-Linux invocation refuses without callbacks or native imports", async () => {
  const f = setup(), descriptor = Object.getOwnPropertyDescriptor(process, "platform")!
  let calls = 0
  try {
    Object.defineProperty(process, "platform", { value: "darwin", configurable: true })
    expect(await f.reader.search(f.root, "needle", () => { calls++; return true })).toEqual({ error: "unavailable" })
    expect(calls).toBe(0)
  } finally { Object.defineProperty(process, "platform", descriptor) }
})
