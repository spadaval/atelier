// Portable addresses carry no authority. Every call rereads a reader-owned
// binding, then reads one bounded regular Git blob from its explicit branch.
import { unfencedLines } from "./markdown.ts"
import { parseMission } from "./records.ts"
import { failure, readBindings, selectSource, readDocument, type ProjectLinkFailure } from "./project-source.ts"
export { MAX_LINK_BYTES, type ProjectLinkFailure } from "./project-source.ts"

export interface ProjectAddress {
  readonly project: string
  readonly path: string
  readonly mission?: string
  readonly heading?: string
}

const KEY = /^[a-z0-9][a-z0-9-]{0,62}$/

/** Whether a link's destination is meant as an address of this kind, well formed or not. */
export const addressesProject = (destination: string): boolean => /^atelier:/i.test(destination)

/** Parse without URL normalization: dot segments and encoded separators fail. */
export function parseProjectAddress(address: string): ProjectAddress | undefined {
  if (/[\s\\\x00-\x1f\x7f]/u.test(address)) return undefined
  const match = /^atelier:\/\/([^/]+)\/([^?#]+)(?:#([^?#]+))?$/.exec(address)
  if (!match || !KEY.test(match[1]!)) return undefined
  try {
    const parts = match[2]!.split("/").map((part, i) => {
      // Only URI unreserved characters and percent-encoded UTF-8 in paths.
      if (!/^(?:[A-Za-z0-9_.~-]|%[0-9a-fA-F]{2})+$/.test(part) && !(i === 0 && part === "@mission")) throw Error()
      const value = decodeURIComponent(part)
      if (!value || value === "." || value === ".." || /[/\\%\x00-\x1f\x7f]/.test(value)) throw Error()
      return value
    })
    const project = match[1]!
    if (match[2]!.split("/")[0] === "@mission") {
      if (parts.length !== 2 || match[3] !== undefined || !/^[a-z0-9]+(?:-[a-z0-9]+)+$/.test(parts[1]!)) return undefined
      return { project, mission: parts[1]!, path: `.atelier/missions/${parts[1]}/mission.md` }
    }
    if (!parts.at(-1)!.endsWith(".md")) return undefined
    const heading = match[3] === undefined ? undefined : decodeURIComponent(match[3])
    if (heading !== undefined && (!/^[\p{L}\p{N}_-]+$/u.test(heading) || heading !== heading.toLowerCase())) return undefined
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

export type ProjectLinkResult = ProjectLinkHit | ProjectLinkFailure

/** What a fragment calls the heading `title`. */
export const headingKey = (title: string): string => title.toLowerCase().replace(/[^\p{L}\p{N}_\s-]/gu, "").trim().replace(/\s+/gu, "-")

/** The one-based lines of the headings of `text` under each key: a deliberately limited dialect, without renderer-specific suffixes. */
export function headingsOf(text: string): Map<string, number[]> {
  const matches = new Map<string, number[]>()
  const lines = text.replace(/^\uFEFF/, "").split("\n")
  let body = 0
  if (lines[0]?.trimEnd() === "---") {
    const end = lines.findIndex((line, i) => i > 0 && /^(---|\.\.\.)[ \t]*\r?$/.test(line))
    if (end === -1) return matches
    body = end + 1
  }
  const source = lines.slice(body).join("\n")
  let previous = 0
  let number = body + 1
  for (const { start, text: line } of unfencedLines(source)) {
    number += source.slice(previous, start).split("\n").length - 1
    previous = start
    const heading = /^ {0,3}#{1,6}(?:[ \t]+(.*))?$/.exec(line.replace(/\r$/, ""))
    if (!heading) continue
    const title = (heading[1] ?? "").trim().replace(/[ \t]+#+[ \t]*$/, "")
    const key = headingKey(title)
    matches.set(key, [...(matches.get(key) ?? []), number])
  }
  return matches
}

/** Open one committed document using the shared source checks. */
export async function resolveProjectLink(address: string, sourcesFile?: string): Promise<ProjectLinkResult> {
  const target = parseProjectAddress(address)
  if (!target) return failure("invalid_address")
  const bindings = await readBindings(sourcesFile)
  if ("ok" in bindings) return bindings
  const source = await selectSource(target.project, bindings)
  if ("ok" in source) return source
  const text = await readDocument(source, target.path)
  return typeof text === "string" ? projectDocument(target, source.commit, text) : text
}

/** Apply the same mission and heading rules to already pinned, bounded content. */
export function projectDocument(target: ProjectAddress, commit: string, text: string): ProjectLinkResult {
  if (target.mission) {
    try {
      if (parseMission(target.path, text).id !== target.mission) return failure("invalid_document")
    } catch { return failure("invalid_document") }
  }
  const lines = target.heading === undefined ? [] : (headingsOf(text).get(target.heading) ?? [])
  if (target.heading !== undefined && lines.length !== 1) return failure(lines.length ? "ambiguous_heading" : "heading_not_found")
  return { ok: true, kind: target.mission ? "mission" : "markdown", project: target.project, commit, path: target.path, ...(lines[0] === undefined ? {} : { line: lines[0] }), text }
}
