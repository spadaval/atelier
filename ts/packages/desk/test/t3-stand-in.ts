// A controlled stand-in for T3 Code: an MCP server on a loopback port and a
// `t3` command that issues and revokes tokens, both recording what they were
// asked. No test calls the real T3 Code. A token is `SECRET-<scope>-<n>`, so
// a test can look for `SECRET-` in every response and log line, and the
// server reads a token's scope from it, as T3 Code knows the scope it issued.
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

export const SECRET = "SECRET-"

const COMMAND = `#!/bin/sh
dir=$(dirname "$0")
if [ "$1 $2 $3" = "auth session issue" ]; then
  scope=""; prev=""
  for a in "$@"; do [ "$prev" = "--scope" ] && scope=$a; prev=$a; done
  n=$(( $(cat "$dir/count" 2>/dev/null || echo 0) + 1 )); echo $n > "$dir/count"
  echo "issue $scope sess-$n" >> "$dir/log"
  case "$(cat "$dir/mode" 2>/dev/null)" in
    fail) echo "no T3 Code server answers here" >&2; exit 1;;
    garbled) echo "token ${SECRET}garbled-$n, and no JSON"; exit 0;;
  esac
  printf 'Issued a session.\\n{"sessionId":"sess-%s","token":"${SECRET}%s-%s","expiresAt":"2099-01-01T00:00:00.000Z"}\\n' "$n" "$scope" "$n"
elif [ "$1 $2 $3" = "auth session revoke" ]; then
  echo "revoke $4" >> "$dir/log"
else
  echo "unknown command: $*" >&2; exit 2
fi
`

export interface StandInThread {
  threadId: string
  title: string
  status: string
  providerInstanceId: string
  model: string
  parentThreadId: string | null
  link: string | null
  updatedAt: string
  pullRequests?: { repository: string; number: number; url: string; state: string | null }[]
}

export interface Call {
  readonly method: string
  readonly tool: string | null
  readonly args: Record<string, unknown> | null
  /** The scope of the token it carried, read from the token. */
  readonly scope: string | null
  readonly token: string | null
}

export const thread = (threadId: string, status = "running", extra: Partial<StandInThread> = {}): StandInThread => ({
  threadId,
  title: `Thread ${threadId}`,
  status,
  providerInstanceId: "codex",
  model: "gpt-test",
  parentThreadId: null,
  link: `https://t3.example/threads/${encodeURIComponent(threadId)}`,
  updatedAt: "2026-12-12T10:00:00.000Z",
  ...extra,
})

export class StandIn {
  readonly dir = mkdtempSync(join(tmpdir(), "t3-stand-in-"))
  readonly command = join(this.dir, "t3")
  readonly calls: Call[] = []
  /** Every thread T3 Code has; the live ones are those with a live status. */
  threads: StandInThread[] = []
  /** Threads only `t3_thread_read` knows, by ID: ended ones. */
  reads = new Map<string, Record<string, unknown>>()
  projects: { id: string; workspaceRoot: string; deletedAt: string | null }[] = []
  launches: Record<string, unknown>[] = []
  /** How many next requests are refused with 401. */
  refuse = 0
  /** Answer every request with this status, or this body, instead. */
  status: number | null = null
  body: string | null = null
  /** A thread list page holds this many threads. */
  pageSize = 100
  /** What `t3_thread_launch` refuses with, as T3 Code refuses a tool. */
  launchRefusal: string | null = null
  /** While set, `t3_thread_launch` answers only once it settles. */
  launchGate: Promise<void> | null = null
  private sessions = new Set<string>()
  private server: ReturnType<typeof Bun.serve> | null

  constructor() {
    writeFileSync(this.command, COMMAND)
    chmodSync(this.command, 0o755)
    this.server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: (r) => this.answer(r) })
  }

  get url(): string {
    return `http://127.0.0.1:${this.server?.port ?? 1}/mcp`
  }

  /** `fail`, `garbled` or null: how the `t3` command answers `issue`. */
  mode(m: "fail" | "garbled" | null) {
    writeFileSync(join(this.dir, "mode"), m ?? "")
  }

  /** What the `t3` command was asked, one line each: `issue <scope> <session>` and `revoke <session>`. */
  log(): string[] {
    try {
      return readFileSync(join(this.dir, "log"), "utf8").trim().split("\n").filter(Boolean)
    } catch {
      return []
    }
  }

  /** Forgets every MCP session, as a restarted T3 Code does. */
  forgetSessions() {
    this.sessions.clear()
  }

  stop() {
    this.server?.stop(true)
    this.server = null
  }

  dispose() {
    this.stop()
    rmSync(this.dir, { recursive: true, force: true })
  }

  tools(name: string): Call[] {
    return this.calls.filter((c) => c.tool === name)
  }

  private revoked(token: string): boolean {
    const n = token.split("-").at(-1)
    return this.log().includes(`revoke sess-${n}`)
  }

  private async answer(request: Request): Promise<Response> {
    const auth = request.headers.get("authorization") ?? ""
    const token = auth.startsWith("Bearer ") ? auth.slice(7) : null
    const scope = token?.startsWith(SECRET) ? token.slice(SECRET.length).replace(/-\d+$/, "") : null
    const message = (await request.json()) as { id?: number; method: string; params?: { name?: string; arguments?: Record<string, unknown> } }
    this.calls.push({ method: message.method, tool: message.params?.name ?? null, args: message.params?.arguments ?? null, scope, token })
    if (this.status !== null) return new Response(this.body ?? "", { status: this.status })
    if (this.body !== null) return new Response(this.body, { status: 200 })
    if (this.refuse > 0) {
      this.refuse--
      return new Response("unauthorized", { status: 401 })
    }
    if (!token || !scope || this.revoked(token)) return new Response("unauthorized", { status: 401 })
    const reply = (result: unknown, headers: Record<string, string> = {}) =>
      new Response(JSON.stringify({ jsonrpc: "2.0", id: message.id, result }), { headers: { "content-type": "application/json", ...headers } })
    if (message.method === "initialize") {
      const session = `mcp-${this.sessions.size + 1}-${Math.random().toString(36).slice(2)}`
      this.sessions.add(session)
      return reply({ protocolVersion: "2025-06-18", capabilities: {}, serverInfo: { name: "stand-in" } }, { "mcp-session-id": session })
    }
    if (message.method === "notifications/initialized") return new Response(null, { status: 202 })
    if (!this.sessions.has(request.headers.get("mcp-session-id") ?? "")) return new Response("no such session", { status: 404 })
    if (message.method !== "tools/call") return new Response(JSON.stringify({ jsonrpc: "2.0", id: message.id, error: { code: -32601, message: "no such method" } }))
    const args = message.params?.arguments ?? {}
    const tool = (structured: unknown) => reply({ content: [{ type: "text", text: JSON.stringify(structured) }], structuredContent: structured })
    const refuse = (text: string) => reply({ isError: true, content: [{ type: "text", text }] })
    switch (message.params?.name) {
      case "t3_thread_list": {
        const statuses = args.statuses as string[] | undefined
        const all = statuses ? this.threads.filter((t) => statuses.includes(t.status)) : this.threads
        const from = typeof args.cursor === "number" ? args.cursor : 0
        const size = Math.min(this.pageSize, Number(args.limit ?? 100))
        const end = from + size
        return tool({ threads: all.slice(from, end), nextCursor: end < all.length ? end : null })
      }
      case "t3_thread_read": {
        const id = String(args.threadId)
        const live = this.threads.find((t) => t.threadId === id)
        const found = this.reads.get(id) ?? (live ? { thread: { ...live, createdAt: "2026-12-12T09:00:00.000Z" } } : undefined)
        return found ? tool(found) : refuse(`thread_not_found: ${id}`)
      }
      case "t3_project_list":
        return tool({ projects: this.projects, nextCursor: null })
      case "t3_thread_launch": {
        if (scope !== "orchestration:operate") return refuse("capability_denied: the token's scope cannot launch a thread")
        if (this.launchRefusal) return refuse(this.launchRefusal)
        if (this.launchGate) await this.launchGate
        this.launches.push(args)
        return tool({ threadId: `launched-${this.launches.length}`, link: "https://t3.example/threads/launched", projectId: args.projectId })
      }
      default:
        return refuse(`unknown tool ${message.params?.name}`)
    }
  }
}
