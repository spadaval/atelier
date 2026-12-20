import { createHash } from "node:crypto"
import * as fs from "node:fs"
import {
  PrivateRoot, privateBytes, privateComponent, privateUtf8, privateYield,
  samePrivateMetadata, type PrivateDirectory, type PrivateFileMetadata,
} from "./private-notes-fs.ts"
export { PrivateRoot, PrivateDirectory, PrivateFile, pinPrivateFile, privateNotesSupported, samePrivateIdentity, samePrivateMetadata, type PrivateFileMetadata } from "./private-notes-fs.ts"

export const PRIVATE_NOTES_LIMITS = {
  pathBytes: 1024, queryBytes: 256, depth: 20, entries: 12000, files: 5000,
  fileBytes: 1024 * 1024, totalBytes: 16 * 1024 * 1024, milliseconds: 5000,
  hits: 50, title: 160, excerpt: 320, searchResponseBytes: 256 * 1024, openResponseBytes: 7 * 1024 * 1024,
} as const
export type PrivateNotesLimits = { readonly [K in keyof typeof PRIVATE_NOTES_LIMITS]: number }
export interface PrivateNoteHit { readonly path: string; readonly title: string; readonly excerpt: string; readonly line: number; readonly digest: string }
export interface PrivateNoteSearch { readonly hits: readonly PrivateNoteHit[]; readonly files: number; readonly bytes: number; readonly incomplete: boolean }
export interface PrivateNoteOpen { readonly path: string; readonly text: string; readonly digest: string }
export type PrivateNotesError = "unavailable" | "invalid" | "stale" | "busy"
export type PrivateNotesResult<T> = T | { readonly error: PrivateNotesError }
/** Both phases receive the exact same live handle. The caller authenticates
 * external grant bytes, holds/rechecks that grant, and returns true to allow.
 * Exceptions deny. The after phase runs even on a denied before phase. */
export type PrivateNotesAuthorize = (root: PrivateRoot, phase: "before" | "after") => boolean | Promise<boolean>
let occupied = false
const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex")
const encoded = (value: unknown) => privateBytes(JSON.stringify(value))
const excluded = (name: string) => name.startsWith(".") || name === "node_modules" || name === "vendor"
const markdown = (name: string) => /\.[mM][dD]$/.test(name)
function components(path: string, limits: PrivateNotesLimits): string[] | undefined {
  if (typeof path !== "string" || privateBytes(path) > limits.pathBytes) return
  const parts = path.split("/")
  return parts.length <= limits.depth && parts.every(privateComponent) ? parts : undefined
}
function queryValid(query: string, limits: PrivateNotesLimits): boolean {
  return typeof query === "string" && !!query.trim() && privateBytes(query) <= limits.queryBytes && !/[\p{Cc}\p{Cs}\u2028\u2029]/u.test(query)
}
const clip = (text: string, count: number, query?: string) => {
  const scalars = Array.from(text)
  if (scalars.length <= count) return text
  const index = query ? text.toLowerCase().indexOf(query) : -1
  let at = 0, lowerOffset = 0
  if (index >= 0) for (; at < scalars.length && lowerOffset < index; at++) lowerOffset += scalars[at]!.toLowerCase().length
  const start = Math.max(0, Math.min(scalars.length - count, at - Math.floor(count / 3)))
  return scalars.slice(start, start + count).join("")
}
function hitFor(path: string, text: string, digest: string, query: string, limits: PrivateNotesLimits): PrivateNoteHit | undefined {
  const lines = text.replace(/^\uFEFF/, "").split(/\r\n|\n|\r/)
  let frontmatter = /^---[ \t]*$/.test(lines[0] ?? ""), fence = "", length = 0
  let title: { value: string; index: number } | undefined
  for (let i = frontmatter ? 1 : 0; i < lines.length; i++) {
    const line = lines[i]!
    if (frontmatter) { if (/^(?:---|\.\.\.)[ \t]*$/.test(line)) frontmatter = false; continue }
    const marker = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line)
    if (fence) {
      if (marker && marker[1]![0] === fence && marker[1]!.length >= length && !marker[2]!.trim()) fence = ""
      continue
    }
    if (marker && !(marker[1]![0] === "`" && marker[2]!.includes("`"))) { fence = marker[1]![0]!; length = marker[1]!.length; continue }
    const heading = /^ {0,3}#(?:[ \t]+(.*)|[ \t]*)$/.exec(line)
    if (heading) { title = { value: (heading[1] ?? "").replace(/[ \t]+#+[ \t]*$/, "").trim(), index: i }; break }
  }
  let index: number
  if (title?.value.toLowerCase().includes(query)) index = title.index
  else if (path.toLowerCase().includes(query)) index = 0
  else index = lines.findIndex((line) => line.toLowerCase().includes(query))
  if (index < 0) return
  return { path, title: clip(title?.value || path.split("/").at(-1)!, limits.title), excerpt: clip(lines[index] ?? "", limits.excerpt, query), line: index + 1, digest }
}
interface Selection { path: string; file: PrivateFileMetadata; directories: PrivateFileMetadata[] }
function inspectSelection(root: PrivateRoot, selection: Selection, limits: PrivateNotesLimits): void {
  const parts = components(selection.path, limits)!
  const held: PrivateDirectory[] = []
  let dir = root.directory
  try {
    for (const [i, part] of parts.slice(0, -1).entries()) {
      dir = dir.child(part); held.push(dir)
      if (dir.hasGit() || !samePrivateMetadata(selection.directories[i]!, dir.current())) throw new Error("stale")
    }
    const file = dir.file(parts.at(-1)!)
    try { file.verify(); if (!samePrivateMetadata(selection.file, file.metadata)) throw new Error("stale") }
    finally { file.close() }
  } finally { for (const dir of held.reverse()) dir.close() }
}
interface Pending<T> { value: PrivateNotesResult<T>; finish(): void }
const refusal = (error: PrivateNotesError): Pending<never> => ({ value: { error }, finish() {} })

/** Opt-in reader for an already authorized canonical Linux root. No grant
 * parsing, key reads, Git, configuration execution, persistence or network. */
export class PrivateNotesReader {
  readonly limits: PrivateNotesLimits
  constructor(limits: Partial<PrivateNotesLimits> = {}) {
    this.limits = Object.fromEntries(Object.entries(PRIVATE_NOTES_LIMITS).map(([key, max]) => {
      const value = limits[key as keyof PrivateNotesLimits] ?? max
      if (!Number.isSafeInteger(value) || value <= 0 || value > max) throw new Error(`invalid private reader limit: ${key}`)
      if ((key === "searchResponseBytes" && value < 128) || (key === "openResponseBytes" && value < 32)) throw new Error(`private reader response limit too small: ${key}`)
      return [key, value]
    })) as unknown as PrivateNotesLimits
  }
  search(root: string, query: string, authorize: PrivateNotesAuthorize): Promise<PrivateNotesResult<PrivateNoteSearch>> {
    return this.run<PrivateNoteSearch>(root, authorize, async (held) => queryValid(query, this.limits) ? this.scan(held, query.toLowerCase()) : refusal("invalid"))
  }
  open(root: string, path: string, digest: string, authorize: PrivateNotesAuthorize): Promise<PrivateNotesResult<PrivateNoteOpen>> {
    return this.run<PrivateNoteOpen>(root, authorize, async (held) => {
      const parts = components(path, this.limits)
      if (!parts || typeof digest !== "string" || !/^[a-f0-9]{64}$/.test(digest)) return refusal("invalid")
      if (parts.some(excluded) || !markdown(parts.at(-1)!)) return refusal("stale")
      const dirs: PrivateDirectory[] = []
      let dir = held.directory
      const rootBefore = dir.current()
      try {
        for (const part of parts.slice(0, -1)) { dir = dir.child(part); dirs.push(dir); if (dir.hasGit()) return refusal("stale") }
        const file = dir.file(parts.at(-1)!)
        try {
          const bytes = await file.read(this.limits.fileBytes)
          const current = sha256(bytes)
          if (current !== digest) return refusal("stale")
          const value = { path, text: privateUtf8(bytes), digest: current }
          if (encoded(value) > this.limits.openResponseBytes) return refusal("stale")
          const selection = { path, file: file.metadata, directories: dirs.map((d) => d.metadata) }
          return { value, finish: () => {
            if (!samePrivateMetadata(rootBefore, held.directory.current())) throw new Error("stale")
            inspectSelection(held, selection, this.limits)
          } }
        } finally { file.close() }
      } catch { return refusal("stale") }
      finally { for (const d of dirs.reverse()) d.close() }
    })
  }
  private async run<T>(path: string, authorize: PrivateNotesAuthorize, operation: (root: PrivateRoot) => Promise<Pending<T>>): Promise<PrivateNotesResult<T>> {
    let root: PrivateRoot
    if (typeof path !== "string" || path === "/" || privateBytes(path) > this.limits.pathBytes) return { error: "unavailable" }
    try { root = PrivateRoot.pin(path) }
    catch { return { error: "unavailable" } }
    let acquired = false
    try {
      let allowed = false, key: PrivateFileMetadata | undefined
      try { allowed = await authorize(root, "before") === true; root.verify(); if (allowed) key = root.keyMetadata() } catch { allowed = false }
      let pending: Pending<T> = refusal("unavailable")
      if (allowed && key) {
        if (occupied) pending = refusal("busy")
        else {
          occupied = true; acquired = true
          try { pending = await operation(root) } catch { pending = refusal("stale") }
        }
      }
      try {
        const after = await authorize(root, "after")
        root.verify()
        if (!allowed || after !== true || !key || !samePrivateMetadata(key, root.keyMetadata())) return { error: "unavailable" }
      } catch { return { error: "unavailable" } }
      try { pending.finish() } catch { return { error: "stale" } }
      return pending.value
    } finally { try { root.close() } finally { if (acquired) occupied = false } }
  }
  private async scan(root: PrivateRoot, query: string): Promise<Pending<PrivateNoteSearch>> {
    const limits = this.limits, started = performance.now()
    const value: { hits: PrivateNoteHit[]; files: number; bytes: number; incomplete: boolean } = { hits: [], files: 0, bytes: 0, incomplete: false }
    let entries = 0, attempted = 0, steps = 0, stopped = false
    const selections = new Map<PrivateNoteHit, Selection>()
    const rootBefore = root.directory.current()
    const stop = () => { value.incomplete = true; stopped = true }
    const check = () => { if (performance.now() - started >= limits.milliseconds) stop(); if (stopped) throw new Error("scan limit") }
    const checkpoint = async () => { await privateYield(); check() }
    const walk = async (dir: PrivateDirectory, prefix: string, parents: PrivateFileMetadata[]) => {
      const hitStart = value.hits.length, filesStart = value.files, before = dir.current()
      let excludedRepo = false
      try {
        dir.verify()
        if (prefix && dir.hasGit()) { excludedRepo = true; return }
        const stream = dir.names(), names: Buffer[] = []
        let complete = false
        try {
          for (;;) {
            check()
            const entry = stream.readSync() as unknown as Buffer | fs.Dirent<Buffer> | null
            if (!entry) { complete = true; break }
            if (entries >= limits.entries) { stop(); break }
            entries++
            const name = Buffer.isBuffer(entry) ? entry : entry.name
            names.push(name)
            if (++steps % 32 === 0) await checkpoint()
          }
        } finally { stream.closeSync() }
        names.sort(Buffer.compare)
        // A truncated listing has no deterministic sorted prefix. Omit it.
        if (!complete) return
        for (const raw of names) {
          if (stopped) break
          check()
          if (++steps % 32 === 0) await checkpoint()
          let name: string
          try { name = privateUtf8(raw); if (!privateComponent(name)) throw new Error("name") }
          catch { value.incomplete = true; continue }
          if (excluded(name)) continue
          const path = prefix ? `${prefix}/${name}` : name
          try {
            const stat = dir.stat(name)
            if (stat.isSymbolicLink() || (!stat.isDirectory() && !stat.isFile()) || (stat.isFile() && stat.nlink !== 1n)) { value.incomplete = true; continue }
            if (!stat.isDirectory() && !markdown(name)) continue
            if (!components(path, limits)) { value.incomplete = true; continue }
            if (stat.isDirectory()) {
              const child = dir.child(name)
              try { await walk(child, path, [...parents, child.metadata]) } finally { child.close() }
            } else {
              if (attempted >= limits.files || value.bytes >= limits.totalBytes) { stop(); break }
              attempted++
              const file = dir.file(name)
              try {
                // An individually oversized file is an omission. Exhausting
                // the shared budget ends the scan at this point in sort order.
                if (file.metadata.size > BigInt(limits.fileBytes)) { value.incomplete = true; continue }
                if (file.metadata.size > BigInt(limits.totalBytes - value.bytes)) { stop(); break }
                const bytes = await file.read(limits.fileBytes, checkpoint, (n) => { value.bytes += n })
                const text = privateUtf8(bytes)
                const hit = hitFor(path, text, sha256(bytes), query, limits)
                value.files++
                if (hit) {
                  value.hits.push(hit); selections.set(hit, { path, file: file.metadata, directories: parents })
                  if (encoded(value) > limits.searchResponseBytes) { value.hits.pop(); stop(); break }
                  if (value.hits.length >= limits.hits) { stop(); break }
                }
              } finally { file.close() }
            }
          } catch { value.incomplete = true }
          if (stopped) break
        }
      } catch {
        value.incomplete = true
      } finally {
        if (!excludedRepo) try {
          dir.verify()
          if (!samePrivateMetadata(before, dir.current()) || (prefix && dir.hasGit())) throw new Error("directory changed")
        } catch {
          value.incomplete = true
          value.hits.splice(hitStart); value.files = filesStart
        }
      }
    }
    await walk(root.directory, "", [])
    return { value, finish: () => {
      if (!samePrivateMetadata(rootBefore, root.directory.current())) { value.hits = []; value.files = 0; value.incomplete = true; return }
      value.hits = value.hits.filter((hit) => {
        try { inspectSelection(root, selections.get(hit)!, limits); return true }
        catch { value.incomplete = true; return false }
      })
      while (encoded(value) > limits.searchResponseBytes && value.hits.length) { value.hits.pop(); value.incomplete = true }
    } }
  }
}
