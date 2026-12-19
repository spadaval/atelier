// Portable addresses carry no authority. Every call rereads a reader-owned
// binding, then reads one bounded regular Git blob from its explicit branch.
import { lstat, readFile, realpath } from "node:fs/promises"
import { isAbsolute, relative, resolve, sep } from "node:path"
import { unfencedLines } from "./markdown.ts"
import { parseMission } from "./records.ts"

export const MAX_LINK_BYTES = 1024 * 1024

export interface ProjectAddress {
  readonly project: string
  readonly path: string
  readonly mission?: string
  readonly heading?: string
}

const KEY = /^[a-z0-9][a-z0-9-]{0,62}$/
const BAD_TEXT = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/
const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true })

/** Parse without URL normalization: dot segments and encoded separators fail. */
export function parseProjectAddress(address: string): ProjectAddress | undefined {
  if (/[\s\\\x00-\x1f\x7f]/u.test(address)) return undefined
  const match = /^atelier:\/\/([^/]+)\/([^?#]+)(?:#([^?#]+))?$/.exec(address)
  if (!match || !KEY.test(match[1]!)) return undefined
  try {
    const parts = match[2]!.split("/").map((part) => {
      // Only URI unreserved characters and percent-encoded UTF-8 in paths.
      if (!/^(?:[A-Za-z0-9_.~-]|%[0-9a-fA-F]{2})+$/.test(part) && part !== "@mission") throw Error()
      const value = decodeURIComponent(part)
      if (!value || value === "." || value === ".." || /[/\\%\x00-\x1f\x7f]/.test(value)) throw Error()
      return value
    })
    const project = match[1]!
    if (parts[0] === "@mission") {
      if (parts.length !== 2 || match[3] !== undefined || !/^[a-z0-9]+(?:-[a-z0-9]+)+$/.test(parts[1]!)) return undefined
      return { project, mission: parts[1]!, path: `.atelier/missions/${parts[1]}/mission.md` }
    }
    if (!parts.at(-1)!.endsWith(".md")) return undefined
    const heading = match[3] === undefined ? undefined : decodeURIComponent(match[3])
    if (heading !== undefined && !/^[\p{L}\p{N}_-]+$/u.test(heading)) return undefined
    return { project, path: parts.join("/"), ...(heading === undefined ? {} : { heading }) }
  } catch {
    return undefined
  }
}

export interface ProjectLinkHit {
  readonly ok: true
  readonly kind: "markdown" | "mission"
  readonly project: string
  readonly commit: string
  readonly path: string
  /** One-based line in the whole source, only when a heading was requested. */
  readonly line?: number
  readonly text: string
}

const MESSAGES = {
  invalid_address: "Invalid project address.",
  denied: "Project document access is not granted.",
  invalid_sources: "Cannot read project source bindings.",
  ambiguous_source: "More than one source is bound to this project key.",
  source_unavailable: "The authorized project source is unavailable.",
  invalid_source: "The authorized source must be a checkout root with an external binding file and a local branch.",
  not_found: "The destination is absent from the authorized revision.",
  invalid_document: "The destination is not a valid bounded UTF-8 Markdown document or matching mission record.",
  heading_not_found: "The heading is absent from the document.",
  ambiguous_heading: "More than one heading matches the fragment.",
} as const
type FailureKind = keyof typeof MESSAGES
export interface ProjectLinkFailure {
  readonly ok: false
  readonly kind: FailureKind
  readonly message: string
}
export type ProjectLinkResult = ProjectLinkHit | ProjectLinkFailure
const failure = (kind: FailureKind): ProjectLinkFailure => ({ ok: false, kind, message: MESSAGES[kind] })

function object(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value)
}

/** A deliberately limited heading dialect, without renderer-specific suffixes. */
function headingLines(text: string, slug: string): number[] {
  const lines = text.replace(/^\uFEFF/, "").split("\n")
  let body = 0
  if (lines[0]?.trimEnd() === "---") {
    const end = lines.findIndex((line, i) => i > 0 && /^(---|\.\.\.)[ \t]*\r?$/.test(line))
    if (end === -1) return []
    body = end + 1
  }
  const source = lines.slice(body).join("\n")
  const matches: number[] = []
  let previous = 0
  let number = body + 1
  for (const { start, text: line } of unfencedLines(source)) {
    number += source.slice(previous, start).split("\n").length - 1
    previous = start
    const heading = /^ {0,3}#{1,6}(?:[ \t]+(.*))?$/.exec(line.replace(/\r$/, ""))
    if (!heading) continue
    const title = (heading[1] ?? "").trim().replace(/[ \t]+#+[ \t]*$/, "")
    const key = title.toLowerCase().replace(/[^\p{L}\p{N}_\s-]/gu, "").trim().replace(/\s+/gu, "-")
    if (key === slug) matches.push(number)
  }
  return matches
}

/** Read with Git's ambient repository overrides removed. No hooks, textconv,
 * replacement objects, optional locks or network retrieval participate. */
async function git(root: string, args: readonly string[]): Promise<Uint8Array> {
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith("GIT_")))
  const proc = Bun.spawn(["git", "--no-pager", "-c", "core.fsmonitor=false", "-C", root, ...args], {
    env: { ...env, GIT_OPTIONAL_LOCKS: "0", GIT_NO_LAZY_FETCH: "1", GIT_NO_REPLACE_OBJECTS: "1", GIT_LITERAL_PATHSPECS: "1", LC_ALL: "C" },
    stdin: "ignore", stdout: "pipe", stderr: "ignore",
  })
  const [bytes, code] = await Promise.all([new Response(proc.stdout).bytes(), proc.exited])
  if (code !== 0) throw Error("Git read failed")
  return bytes
}

const gitText = async (root: string, args: readonly string[]) => decoder.decode(await git(root, args))

/** No cached grants and no implicit file search. `sourcesFile` is supplied by
 * the reader, never by a link or a target's configuration. No target errors,
 * paths or metadata are returned on failure, including after revocation. */
export async function resolveProjectLink(address: string, sourcesFile?: string): Promise<ProjectLinkResult> {
  const target = parseProjectAddress(address)
  if (!target) return failure("invalid_address")
  if (!sourcesFile) return failure("denied")
  let bindings: unknown
  try {
    const stat = await lstat(sourcesFile)
    if (!stat.isFile() || stat.size > MAX_LINK_BYTES) return failure("invalid_sources")
    bindings = JSON.parse(decoder.decode(await readFile(sourcesFile)))
  } catch {
    return failure("invalid_sources")
  }
  if (!object(bindings) || bindings.version !== 1 || !Array.isArray(bindings.sources) || Object.keys(bindings).some((k) => k !== "version" && k !== "sources")) return failure("invalid_sources")
  const choices = bindings.sources.filter((s) => object(s) && s.key === target.project)
  if (!choices.length) return failure("denied")
  if (choices.length !== 1) return failure("ambiguous_source")
  const source = choices[0] as Record<string, unknown>
  if (source.read !== true) return failure("denied")
  if (Object.keys(source).some((k) => !["key", "root", "branch", "read"].includes(k)) || typeof source.root !== "string" || !isAbsolute(source.root) || typeof source.branch !== "string") return failure("invalid_source")
  const root = resolve(source.root)
  let commit: string
  try {
    // A vanished nested repository must never become a read of its parent.
    if (!(await lstat(root)).isDirectory() || await realpath(root) !== root) return failure("invalid_source")
    if ((await lstat(resolve(root, ".git"))).isSymbolicLink()) return failure("invalid_source")
    const top = (await gitText(root, ["rev-parse", "--show-toplevel"])).trimEnd()
    if (await realpath(top) !== root) return failure("invalid_source")
    const mapping = await realpath(sourcesFile)
    for (const binding of bindings.sources) {
      if (!object(binding) || typeof binding.root !== "string" || !isAbsolute(binding.root)) continue
      const location = relative(resolve(binding.root), mapping)
      if (location !== ".." && !location.startsWith(".." + sep) && !isAbsolute(location)) return failure("invalid_source")
    }
    await git(root, ["check-ref-format", `refs/heads/${source.branch}`])
    commit = (await gitText(root, ["rev-parse", "--verify", "--end-of-options", `refs/heads/${source.branch}^{commit}`])).trim()
    if (!/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(commit)) return failure("source_unavailable")
  } catch {
    return failure("source_unavailable")
  }
  let text: string
  try {
    const listing = await gitText(root, ["ls-tree", "-lz", "--full-tree", commit, "--", target.path])
    const row = listing.split("\0").find((r) => r.slice(r.indexOf("\t") + 1) === target.path)
    if (!row) return failure("not_found")
    const [mode, kind, oid, size] = row.slice(0, row.indexOf("\t")).split(/ +/)
    const bytes = Number(size)
    if ((mode !== "100644" && mode !== "100755") || kind !== "blob" || !oid || !Number.isSafeInteger(bytes) || bytes < 0 || bytes > MAX_LINK_BYTES) return failure("invalid_document")
    // The size check precedes the sole blob-content read. The oid is immutable.
    const content = await git(root, ["cat-file", "blob", oid])
    if (content.byteLength !== bytes) return failure("invalid_document")
    text = decoder.decode(content)
    if (BAD_TEXT.test(text)) return failure("invalid_document")
  } catch {
    return failure("invalid_document")
  }
  if (target.mission) {
    try {
      if (parseMission(target.path, text).id !== target.mission) return failure("invalid_document")
    } catch {
      return failure("invalid_document")
    }
  }
  const lines = target.heading === undefined ? [] : headingLines(text, target.heading)
  if (target.heading !== undefined && lines.length !== 1) return failure(lines.length ? "ambiguous_heading" : "heading_not_found")
  return { ok: true, kind: target.mission ? "mission" : "markdown", project: target.project, commit, path: target.path, ...(lines[0] === undefined ? {} : { line: lines[0] }), text }
}
