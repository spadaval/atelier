// The records' steps read from commit subjects, for mission control's
// progress log, the project home's week and the stage ages a host shows, as
// the Rust service reads them (crates/atelier-desk/src/history.rs). It is
// approximate: a step committed under another subject is missed, and one a
// subject merely looks like is counted.
import type { EventKind, HistoryEvent } from "./api.ts"
import { bounded } from "./forge.ts"

export const COMMITS = 20_000
const LIMIT = 15_000

/** The words of `text` that look like record IDs: a lower-case slug, a hyphen, four lower-case letters or digits. */
export function idsIn(text: string): string[] {
  return text.split(/[^A-Za-z0-9-]+/).filter((word) => {
    const at = word.lastIndexOf("-")
    if (at <= 0) return false
    const head = word.slice(0, at)
    const tail = word.slice(at + 1)
    return /^[a-z]/.test(head) && /^[a-z0-9]{4}$/.test(tail)
  })
}

type Step = [EventKind, string, number | null, string | null]

/** The steps a commit subject records. */
export function parseSubject(subject: string): Step[] {
  const first = (rest: string) => idsIn(rest)[0]
  const round = (rest: string): [number, string] | undefined => {
    const at = rest.indexOf(", round ")
    if (at === -1) return undefined
    const after = rest.slice(at + 8)
    const colon = after.indexOf(":")
    if (colon === -1) return undefined
    const n = after.slice(0, colon).trim()
    return /^\d+$/.test(n) ? [Number(n), after.slice(colon + 1).trim()] : undefined
  }
  const one = (kind: EventKind, id: string): Step[] => [[kind, id, null, null]]
  const strip = (prefix: string) => (subject.startsWith(prefix) ? subject.slice(prefix.length) : undefined)
  let rest: string | undefined
  if ((rest = strip("Review the plan of ")) !== undefined) {
    const id = first(rest)
    const r = round(rest)
    return id && r ? [["plan_review", id, r[0], r[1]]] : []
  }
  if ((rest = strip("Review ")) !== undefined) {
    const id = first(rest)
    const r = round(rest)
    return id && r ? [["review", id, r[0], r[1]]] : []
  }
  if ((rest = strip("Start ")) !== undefined) {
    const id = first(rest)
    return id && rest.trim() === id ? one("started", id) : []
  }
  if ((rest = strip("Submit ")) !== undefined) {
    const id = first(rest)
    return id ? one("submitted", id) : []
  }
  if ((rest = strip("Merge ")) !== undefined) {
    if (rest.startsWith("branch ") || rest.startsWith("master into")) return []
    const head = (rest.split(":")[0] ?? rest).replace(/( into master)+$/, "").trim()
    const id = first(head)
    return id && (head === id || head.endsWith(`/${id}`)) ? one("merged", id) : []
  }
  if ((rest = strip("Plan mission ")) !== undefined) {
    const id = first(rest)
    return id ? one("planned", id) : []
  }
  if ((rest = strip("Ready ")) !== undefined) return idsIn(rest).map((id) => ["readied", id, null, null] as Step)
  if ((rest = strip("Close ")) !== undefined) {
    const id = first(rest)
    return id ? one("closed", id) : []
  }
  if ((rest = strip("Drop ")) !== undefined) {
    const id = first(rest)
    return id && rest.trim() === id ? one("dropped", id) : []
  }
  if ((rest = strip("Lead ")) !== undefined) {
    const id = first(rest)
    return id ? one("led", id) : []
  }
  return []
}

/** The steps in `git log --format=%H%x09%cI%x09%s` output, newest first, a step on two branches shown once. */
export function events(log: string): HistoryEvent[] {
  const found: HistoryEvent[] = []
  for (const line of log.split("\n")) {
    const parts = line.split("\t")
    if (parts.length < 3) continue
    const [commit, at] = parts as [string, string]
    const subject = parts.slice(2).join("\t")
    for (const [kind, id, round, verdict] of parseSubject(subject))
      found.push({ commit, at, kind, id, record: null, title: null, round, verdict, subject })
  }
  const seen = new Set<string>()
  const unique = found.filter((e) => {
    const key = JSON.stringify([e.kind, e.id, e.round, e.subject, e.at])
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
  const time = (at: string) => {
    const t = Date.parse(at)
    return Number.isNaN(t) ? -Infinity : t
  }
  // Stable, so equal times keep the log's order.
  return unique.map((e, i) => ({ e, i })).sort((a, b) => time(b.e.at) - time(a.e.at) || a.i - b.i).map((x) => x.e)
}

/** The steps on `dir`'s local branches and `remote`'s, from the newest commits. */
export async function readHistory(dir: string, remote: string | null): Promise<HistoryEvent[]> {
  const args = ["git", "-C", dir, "log", "--branches", `--max-count=${COMMITS}`, "--format=%H%x09%cI%x09%s"]
  if (remote) args.push(`--remotes=${remote}`)
  return events(await bounded(args, dir, LIMIT))
}

/** Seconds from the RFC 3339 time `at` to `now`, never negative; null where `at` does not read. */
export function secondsSince(at: string, now: number): number | null {
  const t = Date.parse(at)
  return Number.isNaN(t) ? null : Math.max(0, Math.floor((now - t) / 1000))
}

export function within(at: string, days: number, now: number): boolean {
  const s = secondsSince(at, now)
  return s !== null && s <= days * 86_400
}
