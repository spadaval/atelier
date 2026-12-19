// A Library call owns its grants and one immutable snapshot per project.
// Nothing in its answer survives a changed binding or branch.
import { fromMarkdown } from "mdast-util-from-markdown"
import { parseProjectAddress, projectDocument, type ProjectAddress, type ProjectLinkResult } from "./project-links.ts"
import { BAD_TEXT, decoder, failure, git, MAX_LINK_BYTES, MAX_PATH_BYTES, object, readBindings, readDocument, selectSource, type Bindings, type ProjectLinkFailure, type ProjectSource } from "./project-source.ts"

export const LIBRARY_LIMITS = {
  projects: 16, treeBytes: 2 * 1024 * 1024, fileBytes: MAX_LINK_BYTES,
  totalBytes: 16 * 1024 * 1024, files: 5000, queryBytes: 256,
  results: 200, excerpt: 300, pathBytes: MAX_PATH_BYTES,
} as const
export type LibraryLimits = { readonly [K in keyof typeof LIBRARY_LIMITS]: number }
export interface LibraryHit {
  readonly address: string
  readonly project: string
  readonly commit: string
  readonly path: string
  readonly line: number
  readonly excerpt: string
}
export interface LibraryCoverage {
  readonly project: string
  readonly commit?: string
  readonly files: number
  readonly bytes: number
  readonly incomplete: boolean
  readonly reasons: readonly string[]
}
export interface LibraryScan {
  readonly ok: true
  readonly hits: readonly LibraryHit[]
  readonly coverage: readonly LibraryCoverage[]
  readonly incomplete: boolean
}
export type LibraryScanResult = LibraryScan | ProjectLinkFailure
export type LibrarySourcesResult = { readonly ok: true; readonly keys: readonly string[]; readonly incomplete: boolean } | ProjectLinkFailure
export type LibrarySearchMode = "text" | "path" | "both"
const encoder = new TextEncoder()
const bytes = (s: string) => encoder.encode(s).length
const compare = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0
const encodePath = (path: string) => path.split("/").map((p) => encodeURIComponent(p).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)).join("/")
export const projectAddress = (project: string, path: string) => `atelier://${project}/${encodePath(path)}`
function address(raw: string, limits: LibraryLimits): ProjectAddress | undefined {
  if (typeof raw !== "string" || raw.length > limits.pathBytes * 3 + 256) return undefined
  const target = parseProjectAddress(raw)
  return target && bytes(target.path) <= limits.pathBytes ? target : undefined
}

/** Resolve relative hrefs without target reads. Only literal dot segments may
 * navigate parents, and neither absolute paths nor another scheme is allowed. */
export function relativeProjectAddress(source: ProjectAddress, href: string): string | undefined {
  if (typeof href !== "string" || href.length > MAX_PATH_BYTES * 3 + 256 || /[\s\\?:\x00-\x1f\x7f]/u.test(href) || href.startsWith("/")) return undefined
  const [path, heading, extra] = href.split("#")
  if (extra !== undefined || heading === "" || !href) return undefined
  const parts = path ? source.path.split("/").slice(0, -1) : source.path.split("/")
  try {
    if (path) for (const part of path.split("/")) {
      if (part === ".") continue
      if (part === "..") { if (!parts.length) return undefined; parts.pop(); continue }
      if (!/^(?:[A-Za-z0-9_.~@-]|%[0-9a-fA-F]{2})+$/.test(part)) return undefined
      const value = decodeURIComponent(part)
      if (!value || value === "." || value === ".." || /[/\\%\x00-\x1f\x7f]/.test(value)) return undefined
      parts.push(value)
    }
    const raw = projectAddress(source.project, parts.join("/")) + (heading === undefined ? "" : `#${heading}`)
    return address(raw, LIBRARY_LIMITS) ? raw : undefined
  } catch { return undefined }
}

interface Citation { href: string; line: number }
/** CommonMark link nodes supply use-site positions. Images, definitions,
 * HTML, code and leading YAML are not citations. */
export function markdownCitations(text: string): Citation[] {
  // Leave the opening newline for the closing marker on an empty header.
  const markdown = text.replace(/^\uFEFF?---[ \t]*(?=\r?\n)[\s\S]*?\n(?:---|\.\.\.)[ \t]*\r?(?:\n|$)/, (front) => front.replace(/[^\n]/g, " "))
  const tree = fromMarkdown(markdown)
  const definitions = new Map<string, string>()
  const links: Citation[] = []
  type Node = (typeof tree.children)[number] | typeof tree
  const walk = (visit: (node: Node) => void) => {
    const pending: Node[] = [tree]
    while (pending.length) {
      const node = pending.pop()!
      visit(node)
      if ("children" in node) for (let i = node.children.length - 1; i >= 0; i--) pending.push(node.children[i]! as Node)
    }
  }
  walk((node) => { if (node.type === "definition" && !definitions.has(node.identifier)) definitions.set(node.identifier, node.url) })
  walk((node) => {
    const href = node.type === "link" ? node.url : node.type === "linkReference" ? definitions.get(node.identifier) : undefined
    if (href !== undefined && node.position) links.push({ href, line: node.position.start.line })
  })
  return links
}

class Read {
  readonly snapshots = new Map<string, ProjectSource | ProjectLinkFailure>()
  constructor(readonly bindings: Bindings, readonly limits: LibraryLimits) {}
  async source(key: string) {
    const cached = this.snapshots.get(key)
    if (cached) return cached
    const value = await selectSource(key, this.bindings)
    this.snapshots.set(key, value)
    return value
  }
  keys() {
    return [...new Set(this.bindings.sources.flatMap((s) => object(s) && s.read === true && typeof s.key === "string" && /^[a-z0-9][a-z0-9-]{0,62}$/.test(s.key) ? [s.key] : []))].sort(compare)
  }
  async open(target: ProjectAddress, expectedCommit?: string): Promise<ProjectLinkResult> {
    if (!this.keys().includes(target.project)) return failure("denied")
    const source = await this.source(target.project)
    if ("ok" in source) return source
    if (expectedCommit !== undefined && expectedCommit !== source.commit) return failure("stale_revision")
    const text = await readDocument(source, target.path, this.limits.fileBytes)
    return typeof text === "string" ? projectDocument(target, source.commit, text) : text
  }
}
interface Document { project: string; commit: string; path: string; text: string }

/** Callers may lower limits, never raise them. The server owns sourcesFile;
 * no client request may supply it. */
export class ProjectLibrary {
  readonly limits: LibraryLimits
  constructor(readonly sourcesFile?: string, limits: Partial<LibraryLimits> = {}) {
    this.limits = Object.fromEntries(Object.entries(LIBRARY_LIMITS).map(([key, max]) => {
      const value = limits[key as keyof LibraryLimits] ?? max
      if (!Number.isSafeInteger(value) || value < 1 || value > max) throw Error(`Invalid Library limit: ${key}`)
      return [key, value]
    })) as unknown as LibraryLimits
  }
  private async read<T>(operation: (read: Read) => Promise<T>): Promise<T | ProjectLinkFailure> {
    const bindings = await readBindings(this.sourcesFile)
    if ("ok" in bindings) return bindings
    const read = new Read(bindings, this.limits)
    let result: T | ProjectLinkFailure
    try { result = await operation(read) } catch { result = failure("source_unavailable") }
    const changed = async () => {
      const current = await readBindings(this.sourcesFile)
      return "ok" in current || current.raw !== bindings.raw || current.mapping !== bindings.mapping
    }
    if (await changed()) return failure("sources_changed")
    for (const [key, source] of read.snapshots) {
      if ("ok" in source) continue
      const current = await selectSource(key, bindings)
      if ("ok" in current || current.root !== source.root || current.commit !== source.commit) return failure("stale_revision")
    }
    if (await changed()) return failure("sources_changed")
    return result
  }
  sources(): Promise<LibrarySourcesResult> {
    return this.read(async (read) => {
      const keys = read.keys()
      return { ok: true as const, keys: keys.slice(0, this.limits.projects), incomplete: keys.length > this.limits.projects }
    })
  }
  open(raw: string, expectedCommit?: string): Promise<ProjectLinkResult> {
    const target = address(raw, this.limits)
    if (!target) return Promise.resolve(failure("invalid_address"))
    if (expectedCommit !== undefined && (typeof expectedCommit !== "string" || !/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(expectedCommit))) return Promise.resolve(failure("invalid_query"))
    return this.read((read) => read.open(target, expectedCommit))
  }
  follow(raw: string, expectedCommit: string, href: string): Promise<ProjectLinkResult> {
    const target = address(raw, this.limits)
    if (!target) return Promise.resolve(failure("invalid_address"))
    if (typeof expectedCommit !== "string" || !/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(expectedCommit)) return Promise.resolve(failure("invalid_query"))
    return this.read(async (read) => {
      const source = await read.open(target, expectedCommit)
      if (!source.ok) return source
      const destination = relativeProjectAddress(target, href)
      const parsed = destination && address(destination, this.limits)
      return parsed ? read.open(parsed, expectedCommit) : failure("invalid_address")
    })
  }
  search(query: string, mode: LibrarySearchMode = "both"): Promise<LibraryScanResult> {
    if (typeof query !== "string" || !query || bytes(query) > this.limits.queryBytes || BAD_TEXT.test(query) || /[\r\n]/.test(query) || !["text", "path", "both"].includes(mode)) return Promise.resolve(failure("invalid_query"))
    return this.read(async (read) => {
      const scan = await this.scan(read)
      const hits: LibraryHit[] = []
      for (const doc of scan.documents) {
        const lines = doc.text.split(/\r?\n/)
        let matched = false
        if (mode !== "path") for (let i = 0; i < lines.length; i++) {
          const at = lines[i]!.indexOf(query)
          if (at < 0) continue
          matched = true
          this.hit(hits, doc, i + 1, lines[i]!, at)
          if (hits.length > this.limits.results) break
        }
        if (!matched && mode !== "text" && doc.path.includes(query)) this.hit(hits, doc, 1, lines[0] ?? "")
        if (hits.length > this.limits.results) break
      }
      return this.result(scan.coverage, hits, scan.omittedProjects)
    })
  }
  backlinks(raw: string): Promise<LibraryScanResult> {
    const target = address(raw, this.limits)
    if (!target) return Promise.resolve(failure("invalid_address"))
    return this.read(async (read) => {
      const opened = await read.open(target)
      if (!opened.ok) return opened
      const scan = await this.scan(read)
      const hits: LibraryHit[] = []
      for (const doc of scan.documents) {
        const lines = doc.text.split(/\r?\n/)
        const matched = new Set<number>()
        for (const citation of markdownCitations(doc.text)) {
          const portable = citation.href.startsWith("atelier://") ? citation.href : relativeProjectAddress({ project: doc.project, path: doc.path }, citation.href)
          const link = portable && address(portable, this.limits)
          if (!link || link.project !== target.project || link.path !== target.path) continue
          if (target.heading !== undefined && link.heading !== target.heading) continue
          if (!projectDocument(link, opened.commit, opened.text).ok || matched.has(citation.line)) continue
          matched.add(citation.line)
          this.hit(hits, doc, citation.line, lines[citation.line - 1] ?? "")
          if (hits.length > this.limits.results) break
        }
        if (hits.length > this.limits.results) break
      }
      return this.result(scan.coverage, hits, scan.omittedProjects)
    })
  }
  private hit(hits: LibraryHit[], doc: Document, line: number, text: string, at = 0) {
    const start = Math.max(0, at - Math.floor(this.limits.excerpt / 3))
    hits.push({ address: projectAddress(doc.project, doc.path), project: doc.project, commit: doc.commit, path: doc.path, line, excerpt: text.slice(start, start + this.limits.excerpt) })
  }
  private result(coverage: LibraryCoverage[], hits: LibraryHit[], omittedProjects: boolean): LibraryScan {
    return { ok: true, hits: hits.slice(0, this.limits.results), coverage, incomplete: omittedProjects || hits.length > this.limits.results || coverage.some((c) => c.incomplete) }
  }
  private async scan(read: Read) {
    const documents: Document[] = []
    const coverage: LibraryCoverage[] = []
    let totalBytes = 0, totalFiles = 0
    const keys = read.keys()
    for (let index = 0; index < Math.min(keys.length, this.limits.projects); index++) {
      const project = keys[index]!
      const reasons = new Set<string>()
      let files = 0, used = 0
      const source = await read.source(project)
      if ("ok" in source) { coverage.push({ project, files, bytes: used, incomplete: true, reasons: [source.kind] }); continue }
      try {
        const tree = await git(source.root, ["ls-tree", "-rlz", "--full-tree", source.commit], this.limits.treeBytes)
        const rows: { oid: string; path: string; size: number }[] = []
        for (const raw of splitTree(tree)) {
          let row: string
          try { row = decoder.decode(raw) } catch { reasons.add("invalid_path"); continue }
          const tab = row.indexOf("\t")
          const path = row.slice(tab + 1)
          const [mode, kind, oid, size] = row.slice(0, tab).split(/ +/)
          if (kind === "commit") { reasons.add("submodule"); continue }
          if (!path.endsWith(".md")) continue
          if (!address(projectAddress(project, path), this.limits)) { reasons.add("path"); continue }
          if (mode !== "100644" && mode !== "100755") { reasons.add("mode"); continue }
          const length = Number(size)
          if (kind !== "blob" || !oid || !/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(oid) || !Number.isSafeInteger(length) || length < 0 || length > this.limits.fileBytes) { reasons.add("file_bytes"); continue }
          if (totalFiles >= this.limits.files) { reasons.add("files"); continue }
          if (totalBytes + length > this.limits.totalBytes) { reasons.add("total_bytes"); continue }
          totalFiles++; totalBytes += length
          files++; used += length
          rows.push({ oid, path, size: length })
        }
        if (rows.length) {
          const data = await git(source.root, ["cat-file", "--batch"], used + rows.length * 100, rows.map((r) => r.oid + "\n").join(""))
          let offset = 0
          for (const row of rows) {
            const end = data.indexOf(10, offset)
            if (end < offset || decoder.decode(data.subarray(offset, end)) !== `${row.oid} blob ${row.size}` || data[end + 1 + row.size] !== 10) throw Error("Invalid Git batch")
            const content = data.subarray(end + 1, end + 1 + row.size)
            offset = end + 2 + row.size
            try {
              const text = decoder.decode(content)
              if (BAD_TEXT.test(text)) { reasons.add("invalid_text"); continue }
              documents.push({ project, commit: source.commit, path: row.path, text })
            } catch { reasons.add("invalid_text") }
          }
          if (offset !== data.length) throw Error("Invalid Git batch")
        }
      } catch { reasons.add("git_read_or_tree_limit") }
      coverage.push({ project, commit: source.commit, files, bytes: used, incomplete: reasons.size > 0, reasons: [...reasons].sort(compare) })
    }
    documents.sort((a, b) => compare(a.project, b.project) || compare(a.path, b.path))
    return { documents, coverage, omittedProjects: keys.length > this.limits.projects }
  }
}
function splitTree(data: Uint8Array): Uint8Array[] {
  const out: Uint8Array[] = []
  let start = 0
  for (let i = 0; i < data.length; i++) if (data[i] === 0) { out.push(data.subarray(start, i)); start = i + 1 }
  if (start !== data.length) throw Error("Incomplete Git tree")
  return out
}
