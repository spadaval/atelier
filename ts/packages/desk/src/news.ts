// Telling the human when a plan is proposed and when it merges
// (crates/atelier-desk/src/news.rs; docs/product/desk.md, Being told). After
// each round of fetches the Desk compares each repository's missions with
// what it saw last, keeps what changed as news, and runs the configured
// `[notify] command` for each piece. What it has seen is kept in
// `<state>/news.json`, in the Rust service's format, so a restart tells
// nothing twice and the first look at a repository tells nothing at all.
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs"
import { dirname } from "node:path"
import type * as Api from "./api.ts"

/** How many pieces of news are kept. */
const KEPT = 50

/** One mission as the Desk observes it. */
export interface Seen {
  readonly id: string
  readonly title: string
  /** Open on a branch that has not merged. */
  readonly proposed: boolean
  /** The base holds it. */
  readonly agreed: boolean
}

interface Known {
  proposed: string[]
  agreed: string[]
}

interface State {
  /** By repository name. A Map, since a name such as `constructor` or `__proto__` is a key an object already has. */
  seen: Map<string, Known>
  events: Api.NewsEvent[]
}

const sorted = (ids: Iterable<string>) => [...new Set(ids)].sort()
const same = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((x, i) => x === b[i])

/** `state` as news.json holds it, or an empty state where it does not read. */
function loaded(path: string | null): State {
  if (!path) return { seen: new Map(), events: [] }
  try {
    const raw = JSON.parse(readFileSync(path, "utf8")) as { seen?: Record<string, Partial<Known>>; events?: unknown }
    const seen = new Map<string, Known>()
    // JSON.parse makes every key, `__proto__` too, an own property, which Object.entries lists.
    for (const [repo, k] of Object.entries(raw.seen ?? {})) seen.set(repo, { proposed: sorted(k.proposed ?? []), agreed: sorted(k.agreed ?? []) })
    return { seen, events: Array.isArray(raw.events) ? (raw.events as Api.NewsEvent[]) : [] }
  } catch {
    return { seen: new Map(), events: [] }
  }
}

/** A path segment with every byte but the unreserved ones percent-encoded, as the Rust service writes a link. */
function segment(s: string): string {
  let out = ""
  for (const b of new TextEncoder().encode(s)) {
    const c = String.fromCharCode(b)
    out += /[A-Za-z0-9\-_.~]/.test(c) ? c : `%${b.toString(16).toUpperCase().padStart(2, "0")}`
  }
  return out
}

/** The title and the line of text the human is sent for `event`. */
export function words(event: Api.NewsEvent): [string, string] {
  if (event.kind === "proposed")
    return [
      `Plan proposed: ${event.title}`,
      `Mission ${event.mission} in ${event.repo} is proposed and under plan review. It merges once two reviewers have given a verdict and its planner has answered their findings; stop it from its page if it should not.`,
    ]
  return [`Plan merged: ${event.title}`, `Mission ${event.mission} in ${event.repo} has merged: its plan is agreed and its items can start. You can still stop it from its page.`]
}

export class News {
  private readonly state: State

  constructor(
    /** Where what it has seen is kept; null keeps it in memory only. */
    private readonly path: string | null,
    /** The Desk's address, for links; without one a link is a path. */
    private readonly url: string | null,
    private readonly command: readonly string[] | null,
  ) {
    this.state = loaded(path)
  }

  /** The address of mission `id`'s page in `repo`. */
  link(repo: string, id: string): string {
    const path = `/r/${segment(repo)}/mission/${segment(id)}`
    return this.url === null ? path : `${this.url.replace(/\/+$/, "")}${path}`
  }

  /**
   * Compares `missions`, all of `repo`'s, with what was seen of it last,
   * keeps and sends the news, and gives it. The first look at a repository
   * only remembers.
   */
  async observe(repo: string, missions: readonly Seen[]): Promise<Api.NewsEvent[]> {
    const now: Known = { proposed: sorted(missions.filter((m) => m.proposed).map((m) => m.id)), agreed: sorted(missions.filter((m) => m.agreed).map((m) => m.id)) }
    const was = this.state.seen.get(repo)
    const events = was ? this.compare(repo, was, missions) : []
    const changed = !was || !same(was.proposed, now.proposed) || !same(was.agreed, now.agreed)
    this.state.seen.set(repo, now)
    this.state.events = [...[...events].reverse(), ...this.state.events].slice(0, KEPT)
    if (changed) this.save()
    for (const event of events) await this.send(event)
    return events
  }

  /** The news in `missions` since `was`. */
  private compare(repo: string, was: Known, missions: readonly Seen[]): Api.NewsEvent[] {
    const at = new Date().toISOString()
    const events: Api.NewsEvent[] = []
    for (const m of missions) {
      let kind: Api.NewsKind
      if (m.proposed && !was.proposed.includes(m.id) && !was.agreed.includes(m.id)) kind = "proposed"
      // A plan reaches the base only by merging, so a mission agreed now and
      // not before merged, whether or not a look saw it proposed.
      else if (m.agreed && !was.agreed.includes(m.id)) kind = "merged"
      else continue
      events.push({ repo, mission: m.id, title: m.title, kind, at, link: this.link(repo, m.id) })
    }
    return events
  }

  /** The news kept, newest first. */
  recent(): Api.NewsEvent[] {
    return this.state.events.map((e) => ({ ...e }))
  }

  private save() {
    if (!this.path) return
    try {
      mkdirSync(dirname(this.path), { recursive: true })
      const partial = this.path.replace(/\.json$/, "") + ".json.partial"
      // Object.fromEntries makes each name an own property, `__proto__` included, so the file keeps the Rust shape.
      writeFileSync(partial, JSON.stringify({ seen: Object.fromEntries(this.state.seen), events: this.state.events }, null, 2))
      renameSync(partial, this.path)
    } catch (e) {
      console.error(`atelier-desk-next: cannot keep what it has told of in ${this.path}: ${e instanceof Error ? e.message : String(e)}`)
    }
  }

  /** Runs the `[notify] command` with the event's title, a line of text and its link. A failure is logged; the news stays in the inbox. */
  private async send(event: Api.NewsEvent) {
    if (!this.command?.length) return
    const [title, text] = words(event)
    const [program] = this.command
    try {
      const child = Bun.spawn([...this.command, title, text, event.link], { stdin: "ignore", stdout: "ignore", stderr: "pipe" })
      const [stderr, code] = await Promise.all([new Response(child.stderr).text(), child.exited])
      if (code !== 0) console.error(`atelier-desk-next: the notify command failed for ${event.repo} ${event.mission}: ${stderr.trim()}`)
    } catch (e) {
      console.error(`atelier-desk-next: cannot run the notify command ${program}: ${e instanceof Error ? e.message : String(e)}`)
    }
  }
}
