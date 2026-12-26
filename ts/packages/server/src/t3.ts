// A client of T3 Code's MCP server, as the Rust service's
// (crates/atelier-desk/src/t3.rs; docs/architecture/desk.md, `GET
// /api/threads`). It gets a token from the configured `t3` command, holds it
// in memory only, and calls the server's tools over HTTP with it. A token is
// never logged, written, or put in a response or an error: it lives in a
// private field that printing and JSON leave out, and no message quotes what
// the command printed on success.

/** The scope that reads threads and can change nothing. */
export const READ = "orchestration:read"
/** The scope that may start a thread, asked for only to start one. */
export const OPERATE = "orchestration:operate"
/** The statuses of a thread that is still at work. */
export const LIVE = ["preparing", "queued", "starting", "running", "waiting"] as const
/** How long a token lasts unless the client is made with another. */
const TTL = "1h"
/** A token this many seconds from its expiry is replaced before use. */
const MARGIN = 120
const PROTOCOL = "2025-06-18"
/** How long one request to T3 Code, or one run of the `t3` command, may take. */
const LIMIT_MS = 20_000

export class T3Error extends Error {}

/** A bearer token and the T3 session it belongs to. */
class Token {
  readonly #secret: string
  constructor(
    secret: string,
    readonly session: string,
    /** Seconds since the Unix epoch. */
    readonly expiresAt: number,
  ) {
    this.#secret = secret
  }
  bearer(): string {
    return `Bearer ${this.#secret}`
  }
}

/** One thread as `t3_thread_list` gives it; fields the Desk does not show are dropped. */
export interface T3Thread {
  readonly threadId: string
  readonly title: string
  readonly status: string
  readonly providerInstanceId: string
  readonly model: string
  readonly parentThreadId: string | null
  readonly pullRequests: readonly T3PullRequest[] | null
  readonly link: string | null
  readonly updatedAt: string
}

export interface T3PullRequest {
  readonly repository: string
  readonly number: number
  readonly url: string
  readonly state: string | null
}

/** One project as `t3_project_list` gives it. */
export interface T3Project {
  readonly id: string
  readonly workspaceRoot: string
  readonly deletedAt: string | null
}

/** What `t3_thread_launch` gives for the thread it started. */
export interface Launched {
  readonly threadId: string
  readonly link: string | null
  readonly projectId: string
}

/** What one request got: the server's result and the MCP session it named, or a refusal after which a new token or session may be tried. */
type Posted = { readonly answer: unknown; readonly session: string | null } | { readonly refused: string }

// ------------------------------------------------------------ shapes

type Json = Record<string, unknown>
const isObject = (v: unknown): v is Json => typeof v === "object" && v !== null && !Array.isArray(v)
const isText = (v: unknown): v is string => typeof v === "string"
const textOrNull = (v: unknown): v is string | null | undefined => v === undefined || v === null || typeof v === "string"

class Shape extends Error {}
function need<T>(ok: boolean, value: T): T {
  if (!ok) throw new Shape()
  return value
}

function pullRequest(v: unknown): T3PullRequest {
  if (!isObject(v)) throw new Shape()
  const ok = isText(v.repository) && Number.isInteger(v.number) && (v.number as number) >= 0 && isText(v.url) && textOrNull(v.state)
  return need(ok, { repository: v.repository as string, number: v.number as number, url: v.url as string, state: (v.state as string | null | undefined) ?? null })
}

function thread(v: unknown): T3Thread {
  if (!isObject(v)) throw new Shape()
  const ok =
    isText(v.threadId) &&
    isText(v.title) &&
    isText(v.status) &&
    isText(v.providerInstanceId) &&
    isText(v.model) &&
    textOrNull(v.parentThreadId) &&
    textOrNull(v.link) &&
    isText(v.updatedAt) &&
    (v.pullRequests === undefined || v.pullRequests === null || Array.isArray(v.pullRequests))
  need(ok, null)
  return {
    threadId: v.threadId as string,
    title: v.title as string,
    status: v.status as string,
    providerInstanceId: v.providerInstanceId as string,
    model: v.model as string,
    parentThreadId: (v.parentThreadId as string | null | undefined) ?? null,
    pullRequests: Array.isArray(v.pullRequests) ? v.pullRequests.map(pullRequest) : null,
    link: (v.link as string | null | undefined) ?? null,
    updatedAt: v.updatedAt as string,
  }
}

function cursorOf(v: unknown): number | null {
  if (v === undefined || v === null) return null
  return need(Number.isInteger(v) && (v as number) >= 0, v as number)
}

function page<T>(v: unknown, key: string, each: (x: unknown) => T): { items: T[]; next: number | null } {
  if (!isObject(v) || !Array.isArray(v[key])) throw new Shape()
  return { items: (v[key] as unknown[]).map(each), next: cursorOf(v.nextCursor) }
}

function project(v: unknown): T3Project {
  if (!isObject(v)) throw new Shape()
  return need(isText(v.id) && isText(v.workspaceRoot) && textOrNull(v.deletedAt), {
    id: v.id as string,
    workspaceRoot: v.workspaceRoot as string,
    deletedAt: (v.deletedAt as string | null | undefined) ?? null,
  })
}

function launched(v: unknown): Launched {
  if (!isObject(v)) throw new Shape()
  return need(isText(v.threadId) && textOrNull(v.link) && isText(v.projectId), {
    threadId: v.threadId as string,
    link: (v.link as string | null | undefined) ?? null,
    projectId: v.projectId as string,
  })
}

/** `read(value)`, or an error that names `tool` and not the value. */
function shaped<T>(tool: string, value: unknown, read: (v: unknown) => T): T {
  try {
    return read(value)
  } catch (e) {
    if (e instanceof Shape) throw new T3Error(`${tool} answered in a shape the Desk does not read`)
    throw e
  }
}

// ------------------------------------------------------------ the client

/** Runs `argv` with no shell and no input, for at most `LIMIT_MS`. */
async function run(argv: string[]): Promise<{ code: number | null; stdout: string; stderr: string }> {
  const child = Bun.spawn(argv, { stdin: "ignore", stdout: "pipe", stderr: "pipe" })
  const timer = setTimeout(() => child.kill(), LIMIT_MS)
  try {
    const [stdout, stderr, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited])
    return { code: child.signalCode ? null : code, stdout, stderr }
  } finally {
    clearTimeout(timer)
  }
}

export class Client {
  private token: Token | null = null
  /** The MCP session `initialize` opened with the current token. */
  private session: string | null = null
  private nextId = 0
  /** Set by `close`, after which no token is issued. */
  private closed = false
  /** The calls run one at a time, as the Rust client's mutex runs them, so two never issue tokens at once. */
  private queue: Promise<unknown> = Promise.resolve()

  /** A client that runs `command` for tokens of `scope` lasting `ttl` and calls the MCP server at `url`. Nothing runs until the first call. */
  constructor(
    readonly command: string,
    readonly url: string,
    readonly scope: string,
    readonly ttl: string = TTL,
  ) {}

  private exclusive<T>(f: () => Promise<T>): Promise<T> {
    const turn = this.queue.then(f, f)
    this.queue = turn.catch(() => undefined)
    return turn
  }

  /** Every project T3 Code has that is not deleted. */
  async projects(): Promise<T3Project[]> {
    const projects: T3Project[] = []
    let cursor = 0
    for (;;) {
      const got = shaped("t3_project_list", await this.call("t3_project_list", { cursor, limit: 100 }), (v) => page(v, "projects", project))
      projects.push(...got.items.filter((p) => p.deletedAt === null))
      if (got.next === null || !got.items.length) return projects
      cursor = got.next
    }
  }

  /** Starts a thread titled `title` in project `projectId` with `message` as its first message. `request` names this launch, so a retry of it starts no second thread. */
  async launch(projectId: string, title: string, message: string, request: string): Promise<Launched> {
    const answer = await this.call("t3_thread_launch", { projectId, title, message, clientRequestId: request })
    return shaped("t3_thread_launch", answer, launched)
  }

  /** T3 Code's live threads that have not been settled, in every project and with subagents, newest first. */
  async liveThreads(): Promise<T3Thread[]> {
    const threads: T3Thread[] = []
    let cursor: number | null = null
    for (;;) {
      const args: Json = { allProjects: true, includeSubagents: true, settled: false, statuses: [...LIVE], limit: 100 }
      if (cursor !== null) args.cursor = cursor
      const got = shaped("t3_thread_list", await this.call("t3_thread_list", args), (v) => page(v, "threads", thread))
      threads.push(...got.items)
      if (got.next === null || !got.items.length) return threads
      cursor = got.next
    }
  }

  /** T3 Code's last `limit` threads of any status, settled or not, in every project and with subagents: one page. */
  async recentThreads(limit: number): Promise<T3Thread[]> {
    const answer = await this.call("t3_thread_list", { allProjects: true, includeSubagents: true, limit })
    return shaped("t3_thread_list", answer, (v) => page(v, "threads", thread)).items
  }

  /**
   * Calls the MCP tool `tool` and gives its structured result. A token that
   * is refused, or an MCP session the server no longer knows, is replaced and
   * the call made once more.
   */
  call(tool: string, args: Json): Promise<unknown> {
    return this.exclusive(async () => {
      const params = { name: tool, arguments: args }
      let posted = await this.attempt(params)
      if ("refused" in posted) posted = await this.attempt(params)
      if ("refused" in posted) throw new T3Error(posted.refused)
      const result = posted.answer
      if (!isObject(result)) throw new T3Error(`${tool} gave no result`)
      const first = Array.isArray(result.content) && isObject(result.content[0]) && isText(result.content[0].text) ? result.content[0].text : ""
      if (result.isError === true) throw new T3Error(`T3 Code refused ${tool}: ${first}`)
      if (result.structuredContent !== undefined) return result.structuredContent
      try {
        return JSON.parse(first) as unknown
      } catch {
        throw new T3Error(`${tool} gave no JSON result`)
      }
    })
  }

  /** Revokes the token held, if any. Every later call fails. */
  close(): Promise<void> {
    this.closed = true
    return this.exclusive(async () => {
      this.session = null
      const token = this.token
      this.token = null
      if (token) await this.revoke(token)
    })
  }

  /** One `tools/call`, with a token and an MCP session. */
  private async attempt(params: Json): Promise<Posted> {
    await this.freshToken()
    if (this.session === null) {
      const initialize = { protocolVersion: PROTOCOL, capabilities: {}, clientInfo: { name: "atelier-server", version: "next" } }
      const opened = await this.post("initialize", initialize, null)
      if ("refused" in opened) return opened
      if (opened.session === null) throw new T3Error("T3 Code's MCP server opened no session")
      const note = await this.send({ jsonrpc: "2.0", method: "notifications/initialized" }, opened.session)
      await note.body?.cancel()
      this.session = opened.session
    }
    return this.post("tools/call", params, this.session)
  }

  /** Posts one JSON-RPC request. A JSON-RPC error is an error; a refused token or session is dropped and given as refused. */
  private async post(method: string, params: unknown, session: string | null): Promise<Posted> {
    const id = ++this.nextId
    const response = await this.send({ jsonrpc: "2.0", id, method, params }, session)
    const status = response.status
    const named = response.headers.get("mcp-session-id")
    const body = await response.text().catch(() => "")
    if (status === 401 || status === 403) {
      const token = this.token
      this.token = null
      this.session = null
      if (token) await this.revoke(token)
      return { refused: `T3 Code refused the Desk's token (${status})` }
    }
    if (session !== null && (status === 400 || status === 404)) {
      this.session = null
      return { refused: `T3 Code's MCP server no longer knows the session (${status})` }
    }
    if (status < 200 || status >= 300) throw new T3Error(`T3 Code's MCP server answered ${method} with ${status}`)
    let message: unknown
    try {
      message = JSON.parse(body)
    } catch {
      throw new T3Error("T3 Code's MCP server answered with no JSON")
    }
    if (!isObject(message)) throw new T3Error("T3 Code's MCP server answered with no JSON object")
    if (message.error !== undefined) {
      const reason = isObject(message.error) && isText(message.error.message) ? message.error.message : "no reason given"
      throw new T3Error(`T3 Code's MCP server refused ${method}: ${reason}`)
    }
    return { answer: message.result, session: named }
  }

  private async send(body: unknown, session: string | null): Promise<Response> {
    if (!this.token) throw new T3Error("no token is held")
    const headers: Record<string, string> = {
      authorization: this.token.bearer(),
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      "mcp-protocol-version": PROTOCOL,
    }
    if (session !== null) headers["mcp-session-id"] = session
    try {
      return await fetch(this.url, { method: "POST", headers, body: JSON.stringify(body), signal: AbortSignal.timeout(LIMIT_MS), redirect: "manual" })
    } catch (e) {
      // The cause is named by its code or kind, never by the request, which holds the token.
      const why = (e as { code?: string; name?: string })?.code ?? (e as { name?: string })?.name ?? "error"
      throw new T3Error(`cannot reach T3 Code's MCP server at ${this.url} (${why})`)
    }
  }

  /** Holds a token that is not near its expiry, issuing a new one and revoking the old one when needed. */
  private async freshToken(): Promise<void> {
    if (this.closed) throw new T3Error("the Desk is stopping")
    const now = Math.floor(Date.now() / 1000)
    if (this.token && this.token.expiresAt - MARGIN > now) return
    const old = this.token
    this.token = null
    this.session = null
    if (old) await this.revoke(old)
    this.token = await this.issue()
  }

  private async issue(): Promise<Token> {
    const argv = [this.command, "auth", "session", "issue", "--subject", "mcp-client", "--scope", this.scope, "--ttl", this.ttl, "--label", "atelier-server", "--json"]
    let ran: Awaited<ReturnType<typeof run>>
    try {
      ran = await run(argv)
    } catch {
      throw new T3Error(`cannot run ${this.command}`)
    }
    if (ran.code !== 0) throw new T3Error(`${this.command} auth session issue failed: ${ran.code === null ? `it took longer than ${LIMIT_MS / 1000} seconds` : ran.stderr.trim()}`)
    // Its output holds the token, so it is never quoted in an error.
    const start = ran.stdout.indexOf("{")
    let issued: unknown
    try {
      issued = JSON.parse(start === -1 ? "" : ran.stdout.slice(start))
    } catch {
      issued = null
    }
    if (!isObject(issued) || !isText(issued.sessionId) || !isText(issued.token) || !isText(issued.expiresAt))
      throw new T3Error(`${this.command} auth session issue printed no token as JSON`)
    const expires = Date.parse(issued.expiresAt)
    if (Number.isNaN(expires)) throw new T3Error("the token's expiry is not a time")
    return new Token(issued.token, issued.sessionId, Math.floor(expires / 1000))
  }

  /** Revokes `token`'s session. A failure is not reported: the token expires on its own. */
  private async revoke(token: Token): Promise<void> {
    await run([this.command, "auth", "session", "revoke", token.session]).catch(() => undefined)
  }
}
