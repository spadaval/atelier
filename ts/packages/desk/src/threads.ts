// T3 Code's live threads, polled into memory so no page waits on T3 Code,
// and joined to the identities the records hold by comparing whole strings
// (crates/atelier-desk/src/threads.rs; docs/architecture/desk.md, Tying a
// thread to an item). The client here reads with a token that can change
// nothing; only a planning session asks for one that operates.
import type * as Api from "./api.ts"
import type { T3Config } from "./config.ts"
import { Client, READ, type T3Project, type T3Thread } from "./t3.ts"

/** How often the thread list is read. */
export const POLL_MS = 10_000
/** Every how many polls the recent threads, ended ones too, are read, for the models of threads no longer live. */
export const RECENT_EVERY = 6
/** How long a thread read one by one is kept: its title and status, and, read in full, its latest run and line. */
export const INFO_KEPT_MS = 60_000
export const FULL_KEPT_MS = 20_000
/** The most threads kept read one by one. */
export const INFO_HELD = 500

const UNCONFIGURED = "T3 Code is not configured: the Desk's configuration has no [t3] table."

interface Known {
  readonly provider: string
  readonly model: string
  readonly link: string | null
}

const message = (e: unknown) => (e instanceof Error ? e.message : String(e))

/** The threads served now, and what is known of T3 Code. */
export class Snapshot {
  constructor(
    readonly state: Api.T3State,
    readonly threads: readonly T3Thread[],
  ) {}

  find(identity: string): T3Thread | undefined {
    return this.threads.find((t) => t.threadId === identity)
  }

  /** Gives each agent its live thread, where its whole identity is one. */
  join(agents: Iterable<Api.Agent | null>) {
    for (const agent of agents) {
      if (!agent) continue
      const t = this.find(agent.identity)
      agent.thread = t ? { title: t.title, status: t.status, provider: t.providerInstanceId, model: t.model, link: t.link } : null
    }
  }

  /** Every live thread, each with what its identity holds among `holds`. */
  live(holds: readonly (readonly [string, Api.Hold])[]): Api.LiveThread[] {
    return this.threads.map((t) => ({
      id: t.threadId,
      title: t.title,
      status: t.status,
      provider: t.providerInstanceId,
      model: t.model,
      parent: t.parentThreadId,
      pull_requests: (t.pullRequests ?? []).map((pr) => ({ repository: pr.repository, number: pr.number, url: pr.url, state: pr.state })),
      link: t.link,
      updated_at: t.updatedAt,
      holds: holds.filter(([identity]) => identity === t.threadId).map(([, hold]) => ({ ...hold })),
    }))
  }
}

export class Threads {
  /** Null when the configuration has no `[t3]` table. */
  readonly client: Client | null
  /** The last list read, and when. */
  private list: { at: number; threads: T3Thread[] } | null = null
  /** Whether the last poll read it, and why not. */
  private reachable = false
  private error: string | null = null
  /** Each thread T3 Code has listed since the Desk started, live or not, by ID. */
  private readonly known = new Map<string, Known>()
  private polls = 0
  /** Threads read one by one (`/api/thread`), by whether read in full and identity: what T3 Code said, or null where it knew none, and when. */
  private readonly read = new Map<string, { at: number; info: Api.ThreadInfo | null }>()

  constructor(config: T3Config | null) {
    this.client = config ? new Client(config.command, config.url, READ) : null
  }

  configured(): boolean {
    return this.client !== null
  }

  /** Reads T3 Code's live threads once. A failure keeps the last list read and records why. */
  async poll(): Promise<void> {
    const client = this.client
    if (!client) return
    let listed: T3Thread[] | null = null
    let failed: string | null = null
    try {
      listed = await client.liveThreads()
    } catch (e) {
      failed = message(e)
    }
    if (this.polls++ % RECENT_EVERY === 0) {
      const recent = await client.recentThreads(100).catch(() => null)
      if (recent) this.learn(recent)
    }
    if (listed) {
      this.learn(listed)
      this.list = { at: Date.now(), threads: listed }
      this.reachable = true
      this.error = null
    } else {
      this.reachable = false
      this.error = failed
    }
  }

  private learn(threads: readonly T3Thread[]) {
    for (const t of threads) this.known.set(t.threadId, { provider: t.providerInstanceId, model: t.model, link: t.link })
  }

  /** Fills in what T3 Code has said of `side`'s thread: its provider, its link, and its model where the review records none. */
  describe(side: Api.Side | null) {
    if (!side) return
    const found = this.known.get(side.identity)
    if (!found) return
    side.provider = found.provider
    side.link = found.link
    if (side.model === null) side.model = found.model
  }

  snapshot(): Snapshot {
    if (!this.client) return new Snapshot({ reachable: false, age_seconds: null, error: UNCONFIGURED }, [])
    const age = this.list ? Math.floor((Date.now() - this.list.at) / 1000) : null
    const never = this.list === null && this.error === null ? "T3 Code has not been polled yet." : null
    return new Snapshot({ reachable: this.reachable, age_seconds: age, error: this.error ?? never }, this.list?.threads ?? [])
  }

  /** The thread `id` as T3 Code knows it, live or ended: from the last poll when live, else read from T3 Code and kept. Null where T3 Code knows none or cannot be read. */
  async info(id: string): Promise<Api.ThreadInfo | null> {
    const t = this.snapshot().find(id)
    if (t)
      return { id: t.threadId, title: t.title, status: t.status, updated_at: t.updatedAt, parent: t.parentThreadId, model: t.model, live: true, started_at: null, last_line: null, pending_requests: null }
    return this.readThread(id, false)
  }

  /** The thread `id` read from T3 Code with the start of its latest run and its latest output in one line. */
  infoFull(id: string): Promise<Api.ThreadInfo | null> {
    return this.readThread(id, true)
  }

  /** `t3_thread_read` of `id`, from the cache while it is fresh. A read that fails is kept as null as long, so a thread T3 Code does not know is not asked for on every request. */
  private async readThread(id: string, full: boolean): Promise<Api.ThreadInfo | null> {
    const key = `${full ? 1 : 0}\0${id}`
    const kept = (f: boolean) => (f ? FULL_KEPT_MS : INFO_KEPT_MS)
    const cached = this.read.get(key)
    if (cached && Date.now() - cached.at < kept(full)) return cached.info
    if (!this.client) return null
    // Without a position T3 Code gives a client with no thread of its own a thread's first items; before the end gives its last.
    const args = full ? { threadId: id, limit: 4, maxCharsPerItem: 400, view: "activity", beforePosition: 2 ** 31 - 1 } : { threadId: id, limit: 1, maxCharsPerItem: 1 }
    const answer = await this.client.call("t3_thread_read", args).catch(() => null)
    const live = this.snapshot().find(id) !== undefined
    const info = answer === null ? null : threadInfo(id, answer, live, full)
    for (const [k, v] of this.read) if (Date.now() - v.at >= kept(k.startsWith("1"))) this.read.delete(k)
    if (this.read.size < INFO_HELD) this.read.set(key, { at: Date.now(), info })
    return info
  }

  /** T3 Code's projects, read with the token that only reads. */
  projects(): Promise<T3Project[]> {
    if (!this.client) return Promise.reject(new Error("T3 Code is not configured: the Desk's configuration has no [t3] table"))
    return this.client.projects()
  }

  /** Revokes the token held. */
  async close(): Promise<void> {
    await this.client?.close()
  }
}

/** Polls `threads` every `POLL_MS`, from now until stopped. */
export function keepPolling(threads: Threads): () => void {
  if (!threads.configured()) return () => undefined
  let stopped = false
  let timer: ReturnType<typeof setTimeout> | undefined
  const loop = async () => {
    if (stopped) return
    await threads.poll()
    if (!stopped) timer = setTimeout(loop, POLL_MS)
  }
  void loop()
  return () => {
    stopped = true
    if (timer) clearTimeout(timer)
  }
}

type Json = Record<string, unknown>
const isObject = (v: unknown): v is Json => typeof v === "object" && v !== null && !Array.isArray(v)
const textOf = (o: Json, key: string): string | null => (typeof o[key] === "string" ? (o[key] as string) : null)

/** A thread as `t3_thread_read` gives it; with `full`, the start of its latest run and its newest output, an assistant message or a tool call, in one line. */
export function threadInfo(id: string, read: unknown, live: boolean, full: boolean): Api.ThreadInfo | null {
  if (!isObject(read) || !isObject(read.thread)) return null
  const t = read.thread
  const title = textOf(t, "title")
  if (title === null) return null
  let started: string | null = null
  let lastLine: string | null = null
  if (full) {
    const runs = Array.isArray(read.recentRuns) ? read.recentRuns : []
    started = runs.map((r) => (isObject(r) ? textOf(r, "startedAt") : null)).find((x) => x !== null) ?? textOf(t, "createdAt")
    const items = Array.isArray(read.items) ? read.items : []
    const newest = [...items].reverse().find((i) => {
      const kind = isObject(i) ? (textOf(i, "type") ?? "") : ""
      return kind === "assistant_message" || kind.includes("tool") || kind.includes("command")
    })
    lastLine = isObject(newest) ? oneLine(newest) : null
  }
  const pending = t.pendingRequestCount
  return {
    id,
    title,
    status: textOf(t, "status") ?? "",
    updated_at: textOf(t, "updatedAt") ?? "",
    parent: textOf(t, "parentThreadId"),
    model: textOf(t, "model"),
    live,
    started_at: started,
    last_line: lastLine,
    pending_requests: Number.isInteger(pending) && (pending as number) >= 0 ? Math.min(pending as number, 2 ** 32 - 1) : 0,
  }
}

/** A thread item as one line: a tool call as its tool and first argument, a message as its first line. The item's text may be cut short, so a tool call's JSON is read with string matching, not parsed. */
export function oneLine(item: Json): string | null {
  const text = textOf(item, "text")
  if (text === null) return null
  const kind = textOf(item, "type") ?? ""
  const field = (name: string): string | null => {
    const key = `"${name}": "`
    const at = text.indexOf(key)
    if (at === -1) return null
    const rest = text.slice(at + key.length)
    const end = rest.indexOf('"')
    return (end === -1 ? rest : rest.slice(0, end)).replaceAll("\\n", " ")
  }
  let line: string
  if (kind.includes("tool")) {
    const named = field("toolName") ?? kind
    const tool = named.split("__").at(-1) ?? named
    const arg = ["description", "command", "file_path", "pattern", "query", "prompt", "url"].map(field).find((x) => x !== null)
    line = arg != null ? `${tool}: ${arg}` : tool
  } else {
    const first = text.split("\n").find((l) => l.trim() !== "")
    if (first === undefined) return null
    line = first.trim()
  }
  return [...line].slice(0, 160).join("")
}
