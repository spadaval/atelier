// The Desk's HTTP service on the shared model: the reading routes, the Host
// and app checks, the cache, and the built app's files, as the Rust service
// serves them (crates/atelier-desk/src/server.rs). It acts as the configured
// caller, never as a value from a request, and puts no value from a request
// on a command line: a repository is looked up among those served, an ID is
// checked, a pull request is a number, a document path stays in the
// repository.
import { openSession } from "@atelier/core"
import { Effect } from "effect"
import { existsSync, statSync } from "node:fs"
import { join, normalize, sep } from "node:path"
import { type ActionAnswer, type ActionBody, type Acting, Malformed, answer as answerItem, answerBranch, parseAction, stop } from "./act.ts"
import type * as Api from "./api.ts"
import { type CardsAccess, cards, isCardsPath } from "./cards-api.ts"
import { type Config, repositories, repository } from "./config.ts"
import { Fetches, originIdentity, remoteOf } from "./fetch.ts"
import { checksState, type Forge } from "./forge.ts"
import { readHistory, secondsSince, within } from "./history.ts"
import { News } from "./news.ts"
import { library } from "./library.ts"
import { privateNotes } from "./private-notes.ts"
import { programs } from "./programs.ts"
import * as read from "./read.ts"
import { startSession } from "./sessions.ts"
import { Threads } from "./threads.ts"

/** The header the Desk's app sends with an action or a session, with the value `1`. */
export const APP_HEADER = "x-atelier-desk"
const CHECKS_KEPT = 60_000
const CHECKS_HELD = 200
const LAUNCH_DAYS = 60
const IDENTITY_LENGTH = 512

class Failure extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message)
  }
}
const bad = (m: string) => new Failure(400, m)
const missing = (m: string) => new Failure(404, m)

/** `<slug>-<suffix>`, as Rust's `validate_id` reads an ID. */
export function checkId(id: string) {
  const at = id.lastIndexOf("-")
  const ok = at > 0 && /^[a-z0-9]+(-[a-z0-9]+)*$/.test(id.slice(0, at)) && /^[a-z0-9]+$/.test(id.slice(at + 1))
  if (!ok) throw bad(`\`${id}\` is not an ID, <slug>-<random-base36>`)
}

/** `path` from the repository's root with `.` and `..` resolved; null when it leaves the root or names no `.md` file. */
export function normalized(path: string): string | null {
  const parts: string[] = []
  for (const part of path.split("/")) {
    if (part === "" || part === ".") continue
    if (part === "..") {
      if (!parts.length) return null
      parts.pop()
    } else parts.push(part)
  }
  const joined = parts.join("/")
  return joined.endsWith(".md") ? joined : null
}

/** A Host header's name without its port. */
export function hostName(host: string): string {
  if (host.startsWith("[")) {
    const end = host.indexOf("]")
    return end === -1 ? host : host.slice(0, end + 1)
  }
  const at = host.lastIndexOf(":")
  return at === -1 ? host : host.slice(0, at)
}

/** The host name of an Origin such as `http://localhost:5173`; null for one with no scheme, such as `null`. */
export function originHost(origin: string): string | null {
  const at = origin.indexOf("://")
  if (at === -1) return null
  const authority = origin.slice(at + 3).split("/")[0] ?? ""
  return authority ? hostName(authority) : null
}

// One decoded checkout basename, whether it came from a path segment or a query.
function integrationRepo(name: string): boolean {
  return !!name && name !== "." && name !== ".." && !/[/\\?#%\x00-\x1f\x7f]/.test(name)
}

/** Only the GETs previously available through the T3 extension's read gate.
 * Check the same decoded arguments as route(), including order and repeats.
 * A new Desk route or query does not become cross-origin by default. */
function integrationRead(url: URL): boolean {
  const [first, second, extra] = url.searchParams
  if (extra) return false
  if (!first) {
    if (url.search) return false
    if (/^\/api\/(repos|inbox|sidebar|motion|records\/[a-z0-9-]+)$/.test(url.pathname)) return true
    const match = /^\/api\/repos\/([^/]+)\/(missions|(items|missions)\/[a-z0-9-]+)$/.exec(url.pathname)
    if (!match) return false
    try {
      return integrationRepo(decodeURIComponent(match[1]!))
    } catch {
      return false
    }
  }
  const [key, value] = first
  if (url.pathname === "/api/thread" || url.pathname === "/api/ties") {
    if (!value || value.length > 1024) return false
    if (url.pathname === "/api/ties") return key === "thread" && !second
    return key === "id" && (!second || (second[0] === "full" && second[1] === "1"))
  }
  if (key !== "repo" || !integrationRepo(value)) return false
  if (!second) return url.pathname === "/api/launch" || url.pathname === "/api/roadmap"
  const [field, argument] = second
  if (url.pathname === "/api/checks") return field === "pr" && /^\d{1,9}$/.test(argument)
  if (url.pathname !== "/api/history") return false
  return (field === "days" && /^\d{1,4}$/.test(argument)) || (field === "ids" && /^[a-z0-9-]+(,[a-z0-9-]+)*$/.test(argument))
}

interface Kept {
  readonly key: string
  readonly value: unknown
}

export interface DeskOptions {
  readonly forge: Forge
  readonly builtFrom: string
  /** For tests: runs in an action after the Desk's clone is ready and before core writes there. */
  readonly beforeWrite?: (clone: string) => Promise<void>
}

export class Desk {
  readonly fetches: Fetches
  /** T3 Code's live threads, as last polled. */
  readonly threads: Threads
  /** Plans proposed and merged, as the Desk saw them. */
  readonly news: News
  /** What the follow-up card routes need, set once the server has opened it. */
  cards: CardsAccess = { store: null, token: null }
  /** How many responses were built rather than taken from the cache. */
  built = 0
  private readonly cache = new Map<string, Kept>()
  /** Each repository's session while its commits are unchanged, so its routes share one read. */
  private readonly opened = new Map<string, { key: string; repo: read.Repo }>()
  /** Each repository's remote and whether its forge is GitHub's, as last read. */
  private readonly remotes = new Map<string, { remote: string | null; github: boolean }>()
  private readonly checks = new Map<string, { at: number; value: Api.ChecksResponse }>()
  /**
   * Action and session requests not yet answered, from the moment each
   * arrives: a session may still issue and revoke an operating token, and an
   * action may be between its commit in the Desk's clone and its push.
   */
  private readonly inFlight = new Set<Promise<Response>>()
  /** Set by `close`, after which no action or session request is accepted. */
  private closing = false
  /** The action running now, so actions run one at a time. */
  private acted: Promise<unknown> = Promise.resolve()

  constructor(
    readonly config: Config,
    readonly options: DeskOptions,
  ) {
    this.fetches = new Fetches(config.fetchSeconds, options.forge)
    this.threads = new Threads(config.t3)
    this.news = new News(join(config.state, "news.json"), config.url, config.notify?.command ?? null)
  }

  answersTo(name: string): boolean {
    return this.config.hosts.some((h) => h.toLowerCase() === name.toLowerCase())
  }

  served(name: string): string {
    const dir = repository(this.config, name)
    if (!dir) throw missing(`No repository ${name} is served.`)
    return dir
  }

  /**
   * The directory of repository `name` for a route that lists its records:
   * refused with the records that do not read, since core leaves them out
   * and the list would be short with no word of why.
   */
  async whole(name: string): Promise<string> {
    const dir = this.served(name)
    const unread = await this.read(name, dir, "problems", async (r) => read.problems(r))
    if (unread) throw new Failure(500, unread)
    return dir
  }

  /**
   * What a response read from `dir` depends on: the checkout and its HEAD,
   * and the tip of every local and remote-tracking branch, so a commit or a
   * fetch builds it again with no restart.
   */
  private async commits(dir: string): Promise<string> {
    const git = (args: string[]) => {
      const r = Bun.spawnSync(["git", "-C", dir, ...args], { stdout: "pipe", stderr: "pipe", env: { ...process.env, GIT_OPTIONAL_LOCKS: "0" } })
      if (r.exitCode !== 0) throw new Failure(500, `git ${args[0]} failed in ${dir}: ${r.stderr.toString().trim()}`)
      return r.stdout.toString()
    }
    const head = Bun.spawnSync(["git", "-C", dir, "rev-parse", "--verify", "--quiet", "HEAD"], { stdout: "pipe" }).stdout.toString().trim()
    return [dir, head, git(["for-each-ref", "--format=%(refname) %(objectname)", "refs/heads", "refs/remotes"])].join("\n")
  }

  /** Opens the repository `name` at `dir` for the configured caller, through core. */
  private async open(name: string, dir: string): Promise<read.Repo> {
    const message = (e: unknown) => (e as { message?: string })?.message ?? String(e)
    const s = await Effect.runPromise(openSession(dir, this.config.caller)).catch((e: unknown) => {
      throw new Failure(500, message(e))
    })
    const remote = await remoteOf(dir, s.view.config.forgeRemote)
    const github = await this.github(dir, s.view.baseTip)
    this.remotes.set(name, { remote, github })
    return { s, name, remote }
  }

  /** Whether the base's configuration names a GitHub forge. */
  private async github(dir: string, tip: string): Promise<boolean> {
    const r = Bun.spawnSync(["git", "-C", dir, "show", `${tip}:.atelier/config.toml`], { stdout: "pipe", stderr: "ignore" })
    if (r.exitCode !== 0) return false
    try {
      const c = Bun.TOML.parse(r.stdout.toString()) as { forge?: { provider?: string } }
      return c.forge?.provider === "github"
    } catch {
      return false
    }
  }

  /** The response for `route` of `name`, from the cache while its commits are unchanged, else built. */
  async read<T>(name: string, dir: string, route: string, build: (r: read.Repo) => Promise<T>): Promise<T> {
    const key = await this.commits(dir)
    const slot = `${name}\0${route}`
    const kept = this.cache.get(slot)
    if (kept && kept.key === key) return structuredClone(kept.value) as T
    const opened = this.opened.get(name)
    const r = opened && opened.key === key ? opened.repo : await this.open(name, dir)
    this.opened.set(name, { key, repo: r })
    this.built++
    const value = await build(r)
    this.cache.set(slot, { key, value })
    return structuredClone(value)
  }

  /** What each identity holds in the records of repository `name`; nothing where it does not read, which `/api/repos` says. */
  private async repoHolds(name: string, dir: string): Promise<[string, Api.Hold][]> {
    return this.read(name, dir, "holds", async (r) => read.holds(r)).catch(() => [])
  }

  /** What each identity holds in the records of every repository served. */
  private async holds(): Promise<[string, Api.Hold][]> {
    const out: [string, Api.Hold][] = []
    for (const { name, dir, error } of repositories(this.config)) if (!error) out.push(...(await this.repoHolds(name, dir)))
    return out
  }

  remote(name: string) {
    return this.remotes.get(name) ?? { remote: null, github: false }
  }

  async fetched(name: string, dir: string): Promise<Api.FetchMark> {
    return this.fetches.mark(name, dir, this.remote(name).remote)
  }

  /** The branch `shown` has on the remote, and the ref it names here. */
  private branchRef(name: string, shown: string): { branch: string; ref: string } {
    const remote = this.remote(name).remote
    if (remote && shown.startsWith(`${remote}/`)) return { branch: shown.slice(remote.length + 1), ref: `refs/remotes/${shown}` }
    return { branch: shown, ref: `refs/heads/${shown}` }
  }

  pullRequest(name: string, shown: string): Api.PrMark | null {
    return this.fetches.pullRequest(name, this.branchRef(name, shown).branch)
  }

  settle(name: string, dir: string, row: Api.MissionRow) {
    if (row.branch === null) return
    const { branch, ref } = this.branchRef(name, row.branch)
    const tip = Bun.spawnSync(["git", "-C", dir, "rev-parse", "--verify", "--quiet", "--end-of-options", ref], { stdout: "pipe" }).stdout.toString().trim() || null
    read.settleState(row, this.fetches.prState(name, branch, tip))
  }

  /** Fetches every repository served once, then looks for news. */
  async fetchAll() {
    for (const { name, dir, error } of repositories(this.config)) {
      if (error) continue
      if (!this.remotes.has(name)) await this.read(name, dir, "remote", async () => null).catch(() => null)
      const { remote, github } = this.remote(name)
      if (this.config.fetchSeconds > 0) await this.fetches.fetch(name, dir, remote, github)
      // A repository with a record that does not read is not looked at: a mission missing from one look would be news when it reads again.
      const seen = await this.whole(name)
        .then(() => this.read(name, dir, "plans", async (r) => read.plans(r)))
        .catch(() => null)
      if (seen) await this.news.observe(name, seen)
    }
  }

  /** One response per repository served, each from `build` or with the error that kept it from being read. */
  async every<T>(route: string, build: (r: read.Repo) => Promise<T>, failed: (name: string, error: string) => T, each?: (name: string, dir: string, one: T) => Promise<void>): Promise<T[]> {
    const out: T[] = []
    for (const { name, dir, error } of repositories(this.config)) {
      let one: T
      if (error) one = failed(name, error)
      else {
        try {
          await this.whole(name)
          one = await this.read(name, dir, route, build)
          if (each) await each(name, dir, one)
        } catch (e) {
          one = failed(name, e instanceof Error ? e.message : String(e))
        }
      }
      out.push(one)
    }
    return out
  }

  async indexes(): Promise<read.Index[]> {
    const out: read.Index[] = []
    for (const { name, dir, error } of repositories(this.config)) {
      if (error) continue
      const i = await this.read(name, dir, "index", async (r) => read.index(r)).catch(() => null)
      if (i) out.push(i)
    }
    return out
  }

  async history(name: string, dir: string): Promise<Api.HistoryEvent[]> {
    return this.read(name, dir, "history", (r) => readHistory(r.s.view.root, r.remote))
  }

  async branchTimes(name: string, dir: string): Promise<Record<string, string>> {
    return this.read(name, dir, "branch-times", async (r) => {
      const out = Bun.spawnSync(["git", "-C", r.s.view.root, "for-each-ref", "--format=%(refname:short)%09%(committerdate:iso-strict)", "refs/heads", "refs/remotes"], { stdout: "pipe" })
      const times: Record<string, string> = {}
      for (const line of out.stdout.toString().split("\n")) {
        const [n, at] = line.split("\t")
        if (n && at) times[n] = at
      }
      return times
    })
  }

  // ------------------------------------------------------------ routes

  async handle(request: Request, boundHost?: string): Promise<Response> {
    const url = URL.parse(request.url)
    if (url?.pathname === "/api/private-notes" || /^https?:\/\/[^/]+\/api\/private-notes(?:[?#]|$)/.test(request.url)) return privateNotes(request, this.config, boundHost)
    // Bun includes Host in request.url, even an invalid port. Let Library's
    // Host gate refuse it with the same sanitized, no-store response.
    if (url?.pathname === "/api/library" || /^https?:\/\/[^/]+\/api\/library(?:[?#]|$)/.test(request.url)) return library(request, this.config, boundHost)
    if (!url) return json(400, { error: "Invalid request URL." })
    const host = request.headers.get("host")
    if (host === null || !this.answersTo(hostName(host))) return json(403, { error: "This Desk does not answer to that host name." })
    const path = url.pathname
    if (path !== "/api" && !path.startsWith("/api/")) return this.appFile(path)
    // Only the listener closure supplies boundHost. Host, Origin and proxy
    // headers cannot opt a network request into these private local reads.
    if (path === "/api/programs") {
      if (boundHost !== "127.0.0.1" && boundHost !== "::1") return json(404, { error: "No such route." })
      return this.programs(request, url)
    }
    // On any other listener a card path goes on to be an unknown route, whatever token it carries.
    if (isCardsPath(path) && (boundHost === "127.0.0.1" || boundHost === "::1")) return cards(request, url, this.cards)
    if (path === "/api/action" || path === "/api/sessions") return this.acting(request, path)
    const headers: Record<string, string> = {}
    if (request.method === "GET" && this.config.readOrigins.length && integrationRead(url)) {
      headers.vary = "Origin"
      // Nightly's RemoteRequestHeaders strips Origin on main-window fetches.
      // Chromium still compares the response against the renderer's exact origin.
      const origin = request.headers.get("origin") ?? "t3code://app"
      if (this.config.readOrigins.includes(origin)) headers["access-control-allow-origin"] = origin
    }
    try {
      if (request.method !== "GET" && request.method !== "HEAD") {
        if (this.route(path, url, true)) return json(405, { error: "Method Not Allowed." }, { allow: "GET,HEAD" })
        return json(404, { error: "No such route." })
      }
      const handler = this.route(path, url, false)
      if (!handler) return json(404, { error: "No such route." }, headers)
      return json(200, await handler(), headers)
    } catch (e) {
      if (e instanceof Failure) return json(e.status, { error: e.message }, headers)
      return json(500, { error: e instanceof Error ? e.message : String(e) }, headers)
    }
  }

  /**
   * `POST /api/action` and `POST /api/sessions`: only from the Desk's own
   * app (its header, and an Origin, when there is one, this Desk answers
   * to). An action is a stop or an answer (act.ts), a session a planning
   * thread in T3 Code. Each is tracked from arrival, so `close` waits for it.
   */
  private async acting(request: Request, path: string): Promise<Response> {
    const marked = request.headers.get(APP_HEADER) === "1"
    const origin = request.headers.get("origin")
    const originOk = origin === null || ((h) => h !== null && this.answersTo(h))(originHost(origin))
    if (!marked || !originOk)
      return json(403, { error: `Only the Desk's own app may act: a request needs the header ${APP_HEADER}: 1, and an Origin, when it has one, that this Desk answers to.` })
    if (request.method !== "POST") return json(405, { error: "Method Not Allowed." }, { allow: "POST" })
    // Tracked before its first await, so `close` waits for every request it accepted.
    if (this.closing) return json(503, { error: "The Desk is stopping: nothing was done." })
    const answered = path === "/api/action" ? this.action(request) : this.answerSession(request)
    this.inFlight.add(answered)
    try {
      return await answered
    } finally {
      this.inFlight.delete(answered)
    }
  }

  /**
   * `POST /api/action`: a stop or an answer (act.ts), run one at a time.
   * A body that is not JSON is 400 (415 when not sent as JSON), one that is
   * not an action's shape 422, an ID that is not an ID 400 and an unknown
   * repository 404; a refusal is 200 with `result: "refused"`.
   */
  private async action(request: Request): Promise<Response> {
    if (!/^application\/json\s*(;|$)/i.test(request.headers.get("content-type") ?? "")) return json(415, { error: "An action is sent as application/json." })
    let body: unknown
    try {
      body = JSON.parse(await request.text())
    } catch {
      return json(400, { error: "The body is not JSON." })
    }
    let a: ActionBody
    try {
      a = parseAction(body)
    } catch (e) {
      if (e instanceof Malformed) return json(422, { error: e.message })
      throw e
    }
    try {
      checkId(a.id)
      const dir = this.served(a.repo)
      const run = this.acted.then(() => this.act(a, dir))
      this.acted = run.catch(() => null)
      return json(200, await run)
    } catch (e) {
      if (e instanceof Failure) return json(e.status, { error: e.message })
      return json(500, { error: e instanceof Error ? e.message : String(e) })
    }
  }

  private async answerSession(request: Request): Promise<Response> {
    try {
      return json(200, await this.session(await request.json().catch(() => null)))
    } catch (e) {
      if (e instanceof Failure) return json(e.status, { error: e.message })
      return json(500, { error: e instanceof Error ? e.message : String(e) })
    }
  }

  private async act(a: ActionBody, dir: string): Promise<ActionAnswer> {
    const r = await this.open(a.repo, dir)
    const at: Acting = {
      served: dir,
      name: a.repo,
      state: this.config.state,
      caller: this.config.caller,
      remote: r.s.view.config.forgeRemote,
      writes: this.options.forge.writes ?? null,
      session: r.s,
      ...(this.options.beforeWrite ? { beforeWrite: this.options.beforeWrite } : {}),
    }
    const answer = a.action === "stop" ? await stop(at, a.id, a.reason) : await answerItem(at, a.id, a.words)
    if (answer.result === "done" && at.remote) {
      // The served repository sees the push at once, so the page reads it.
      const { github } = this.remote(a.repo)
      await this.fetches.fetch(a.repo, dir, at.remote, github).catch(() => null)
    }
    return answer
  }

  /** Whether this Desk can publish an action in repository `name` on branch `branch` of its forge remote: the forge's writes, and the branch as last fetched. */
  private canPublish(dir: string, forge: string | null, branch: string | null): boolean {
    if (!this.options.forge.writes || !forge) return false
    if (branch === null) return true
    return Bun.spawnSync(["git", "-C", dir, "rev-parse", "--verify", "--quiet", "--end-of-options", `refs/remotes/${forge}/${branch}`], { stdout: "ignore", stderr: "ignore" }).exitCode === 0
  }

  /** `POST /api/sessions`: a planning session for a mission, as a new T3 Code thread in the repository's T3 project. */
  private async session(body: unknown): Promise<Api.SessionResponse> {
    const b = body as Partial<Api.SessionRequest> | null
    if (typeof b?.repo !== "string" || typeof b.mission !== "string") throw new Failure(422, "A session request is {repo, mission}, both strings.")
    checkId(b.mission)
    const page = await this.mission(b.repo, b.mission)
    return startSession(this.config.t3, this.threads, this.served(b.repo), b.repo, b.mission, page.mission.title)
  }

  /**
   * Stops acting: it refuses new action and session requests, waits until
   * every one already accepted has answered (an action has pushed or failed,
   * a session has revoked its own operating token in a `finally`), then
   * revokes T3 Code's read token. Each request is bounded by its Git and
   * client time limits, so this ends.
   */
  async close(): Promise<void> {
    this.closing = true
    while (this.inFlight.size) await Promise.allSettled([...this.inFlight])
    await this.threads.close()
  }

  private route(path: string, url: URL, probe: boolean): (() => Promise<unknown>) | null {
    const q = (k: string) => url.searchParams.get(k)
    const seg = path.split("/").slice(1).map((s) => {
      try {
        return decodeURIComponent(s)
      } catch {
        return s
      }
    })
    // ["api", ...]
    const [, a, b, c, d, e2] = seg
    const n = seg.length
    const handler = (f: () => Promise<unknown>) => (probe ? async () => null : f)
    if (n === 2 && a === "repos") return handler(() => this.repos())
    if (n === 2 && a === "embed") return handler(async () => ({ origins: [...this.config.embedOrigins] }) satisfies Api.EmbedResponse)
    if (n === 4 && a === "repos" && c === "missions") return handler(() => this.missions(b!, q("done") === "true"))
    if (n === 5 && a === "repos" && c === "missions") return handler(() => this.mission(b!, d!))
    if (n === 6 && a === "repos" && c === "missions" && e2 === "history") return handler(() => this.missionHistory(b!, d!))
    if (n === 4 && a === "repos" && c === "doc") return handler(() => this.doc(b!, q("path"), q("at")))
    if (n === 5 && a === "repos" && c === "items") return handler(() => this.item(b!, d!))
    if (n === 2 && a === "inbox") return handler(() => this.inbox())
    if (n === 3 && a === "records") return handler(() => this.record(b!))
    if (n === 2 && a === "ties") return handler(() => this.ties(q("thread")))
    if (n === 2 && a === "threads") return handler(() => this.liveThreads())
    if (n === 2 && a === "thread") return handler(() => this.thread(q("id"), q("full") !== null))
    if (n === 2 && a === "sidebar") return handler(() => this.sidebar())
    if (n === 2 && a === "launch") return handler(() => this.launch(required(q("repo"), "repo")))
    if (n === 2 && a === "history") return handler(() => this.historyRoute(required(q("repo"), "repo"), q("days"), q("ids")))
    if (n === 2 && a === "checks") return handler(() => this.checksRoute(required(q("repo"), "repo"), required(q("pr"), "pr")))
    if (n === 2 && a === "roadmap") return handler(() => this.roadmap(required(q("repo"), "repo")))
    if (n === 2 && a === "proposed") return handler(() => this.proposed())
    if (n === 2 && a === "motion") return handler(() => this.motion())
    if (n === 2 && a === "disputed") return handler(() => this.disputed())
    return null
  }

  private async programs(request: Request, url: URL): Promise<Response> {
    const headers = { "cache-control": "no-store" }
    if (request.method !== "GET" && request.method !== "HEAD")
      return json(405, { error: "Method Not Allowed." }, { ...headers, allow: "GET,HEAD" })
    const sources = this.config.programRepos
    if (!url.search) return json(200, { repos: sources.map((s) => s.name) } satisfies Api.ProgramReposResponse, headers)
    const name = url.searchParams.get("repo")
    if (url.searchParams.size !== 1 || !name || !integrationRepo(name))
      return json(400, { error: "Expected one repository name." }, headers)
    const source = sources.find((s) => s.name === name)
    const dir = source?.dir ?? repository(this.config, name)
    if (!dir) return json(404, { error: "No such repository." }, headers)
    try {
      return json(200, await programs(name, dir, source, this.config.caller), headers)
    } catch {
      // Git and YAML diagnostics can contain private paths and record text.
      return json(500, { error: "Cannot read the project's published programs." }, headers)
    }
  }

  private async repos(): Promise<Api.ReposResponse> {
    const repos = await this.every<Api.RepoSummary>(
      "summary",
      (r) => read.summary(r),
      (name, error) => ({ name, path: repository(this.config, name) ?? repositories(this.config).find((x) => x.name === name)?.dir ?? "", identity: null, base: null, base_tip: null, in_progress: 0, proposed: 0, waiting: 0, error, fetched: read.NO_FETCH }),
      async (name, dir, one) => {
        one.fetched = await this.fetched(name, dir)
        one.identity = await originIdentity(dir)
      },
    )
    return { repos, built_from: this.options.builtFrom, caller: this.config.caller }
  }

  private async missions(name: string, done: boolean): Promise<Api.MissionsResponse> {
    const dir = await this.whole(name)
    const page = await this.read(name, dir, `missions?done=${done}`, (r) => read.missions(r, done))
    for (const row of page.missions) this.settle(name, dir, row)
    page.missions = page.missions.filter((row) => (row.state === "done" || row.state === "stopped") === done)
    page.fetched = await this.fetched(name, dir)
    return page
  }

  private async mission(name: string, id: string): Promise<Api.MissionPage> {
    checkId(id)
    const dir = this.served(name)
    const page = await this.read(name, dir, `mission ${id}`, async (r) => ({
      page: (await read.missionPage(r, id)) ?? null,
      own: r.s.view.config.branchPrefix + id,
      unread: read.problems(r, id),
      forge: r.s.view.config.forgeRemote,
    }))
    if (page.unread) throw new Failure(500, page.unread)
    if (!page.page) throw missing(`No mission ${id} is on the base or on a branch.`)
    const p = page.page
    // A merged branch is deleted, and its pull request is still the forge's, under the name the convention gives it.
    const branch = p.mission.branch ?? (p.mission.state !== "proposed" ? page.own : null)
    p.pull_request = branch ? this.pullRequest(name, branch) : null
    this.settle(name, dir, p.mission)
    // A proposed plan is stopped on its branch as the forge has it, an agreed mission on a backlog branch.
    const state = p.mission.state
    p.can_stop = (state === "proposed" && this.canPublish(dir, page.forge, page.own)) || (state === "open" && this.canPublish(dir, page.forge, null))
    const snapshot = this.threads.snapshot()
    snapshot.join(p.threads)
    p.t3 = snapshot.state
    p.fetched = await this.fetched(name, dir)
    return p
  }

  private async missionHistory(name: string, id: string): Promise<Api.MissionHistoryResponse> {
    checkId(id)
    const dir = this.served(name)
    const page = await this.read(name, dir, `mission-history ${id}`, async (r) => (await read.missionHistory(r, id)) ?? null)
    if (!page) throw missing(`No mission ${id} is on the base or on a branch.`)
    page.fetched = await this.fetched(name, dir)
    return page
  }

  private async doc(name: string, rawPath: string | null, at: string | null): Promise<Api.DocResponse> {
    const path = normalized(rawPath ?? "")
    if (!path) throw bad(`\`${rawPath ?? ""}\` is not a Markdown file's path in the repository`)
    if (at !== null && !/^[0-9a-fA-F]{40}$/.test(at)) throw bad(`\`${at}\` is not a commit's full ID`)
    const dir = this.served(name)
    const found = await this.read(name, dir, `doc ${path} ${at ?? "base"}`, async (r) => (await read.doc(r, path, at)) ?? null)
    if (!found) throw missing(`No file ${path} is in that commit.`)
    return found
  }

  private async item(name: string, id: string): Promise<Api.ItemPage> {
    checkId(id)
    const dir = this.served(name)
    const found = await this.read(name, dir, `item ${id}`, async (r) => {
      const entry = r.s.work.item(id)
      return { page: (await read.itemPage(r, id)) ?? null, own: r.s.view.config.branchPrefix + id, unread: read.problems(r, id), forge: r.s.view.config.forgeRemote, answerOn: entry ? answerBranch(r.s.view.config, entry) : null }
    })
    if (found.unread) throw new Failure(500, found.unread)
    if (!found.page) throw missing(`No item ${id} is on the base or on a branch.`)
    const p = found.page
    const snapshot = this.threads.snapshot()
    snapshot.join(p.threads)
    p.t3 = snapshot.state
    p.fetched = await this.fetched(name, dir)
    const ended = p.row.status === "done" || p.row.status === "dropped"
    const branch = p.row.branch?.name ?? (ended ? found.own : null)
    p.pull_request = branch ? this.pullRequest(name, branch) : null
    // A started item is answered on its own branch, which the forge must have; anything else on a backlog branch the Desk makes.
    const answerOn = found.answerOn?.own ? found.answerOn.branch : null
    return { ...p, can_answer: p.row.needs_human && !ended && this.canPublish(dir, found.forge, answerOn) }
  }

  private async inbox(): Promise<Api.InboxResponse> {
    const snapshot = this.threads.snapshot()
    const repos = await this.every<Api.InboxRepo>(
      "inbox",
      (r) => read.inbox(r),
      (repo, error) => ({ repo, commit: null, error, needs_human: [], proposed: [], fetched: read.NO_FETCH, threads: [] }),
      async (name, dir, one) => {
        for (const row of one.proposed) this.settle(name, dir, row)
        one.threads = snapshot.live(await this.repoHolds(name, dir)).filter((t) => t.status === "waiting" && t.holds.length > 0)
        one.fetched = await this.fetched(name, dir)
      },
    )
    return { repos, t3: snapshot.state, news: this.news.recent() }
  }

  /** T3 Code's live threads as last polled, with what each holds in every repository's records. */
  private async liveThreads(): Promise<Api.ThreadsResponse> {
    const snapshot = this.threads.snapshot()
    return { threads: snapshot.live(await this.holds()), t3: snapshot.state }
  }

  private async record(id: string): Promise<Api.RecordName> {
    checkId(id)
    for (const i of await this.indexes()) {
      const found = i.records.find((r) => r.id === id)
      if (found) return found
    }
    throw missing(`No repository served holds ${id}.`)
  }

  private async ties(thread: string | null): Promise<Api.TiesResponse> {
    if (!thread) throw bad("`thread` names no identity.")
    const ties = (await this.indexes()).flatMap((i) => i.ties.filter(([identity]) => identity === thread).map(([, t]) => t))
    return { thread, ties }
  }

  private async thread(id: string | null, full: boolean): Promise<Api.ThreadInfo> {
    // eslint-disable-next-line no-control-regex
    if (!id || id.length > IDENTITY_LENGTH || /[\u0000-\u001f\u007f-\u009f]/.test(id))
      throw bad(`A thread identity is 1 to ${IDENTITY_LENGTH} characters with no control character.`)
    const found = full ? await this.threads.infoFull(id) : await this.threads.info(id)
    if (!found) throw missing(`T3 Code knows no thread ${id}.`)
    return found
  }

  private async sidebar(): Promise<Api.SidebarResponse> {
    const repos = await this.every<Api.SideRepo>(
      "sidebar",
      async (r) => read.sideRepo(r, await read.missions(r, false).then((m) => m.missions)),
      (repo, error) => ({ repo, missions: [], error }),
    )
    // A thread at work on a mission that waits on a person counts against the mission.
    const waiting = new Set(this.threads.snapshot().threads.filter((t) => t.status === "waiting").map((t) => t.threadId))
    for (const m of repos.flatMap((r) => r.missions)) {
      const on = new Set([...m.threads, ...m.items.flatMap((i) => i.threads)].map((t) => t.identity))
      m.waiting += [...on].filter((identity) => waiting.has(identity)).length
    }
    return { repos }
  }

  private async launch(name: string): Promise<Api.LaunchResponse> {
    const dir = await this.whole(name)
    const motion = await this.read(name, dir, "motion", (r) => read.motion(r))
    const inbox = await this.read(name, dir, "inbox", (r) => read.inbox(r))
    for (const row of inbox.proposed) this.settle(name, dir, row)
    const snapshot = this.threads.snapshot()
    snapshot.join(motion.items.flatMap((item) => [item.holder, item.reviewer]))
    const threads_waiting = snapshot
      .live(await this.repoHolds(name, dir))
      .filter((t) => t.status === "waiting" && t.holds.length > 0)
      .map((t) => ({ identity: t.id, title: t.title }))
    const proposedRows = inbox.proposed.filter((x) => x.state === "proposed")
    const now = Date.now()
    const recent = (await this.history(name, dir).catch(() => [])).filter((e) => within(e.at, LAUNCH_DAYS, now))
    const times = await this.branchTimes(name, dir)
    const rank = (p: Api.Priority) => ["critical", "high", "medium", "low"].indexOf(p)
    const needing = inbox.needs_human.flatMap((g) => g.items).sort((a, b) => rank(a.priority) - rank(b.priority))
    const in_motion: Api.InMotion[] = await Promise.all(motion.items.map(async (item) => {
      const submits = recent.filter((e) => e.id === item.id && e.kind === "submitted").length
      const stage =
        item.status === "in_review"
          ? `in review ${Math.max(1, submits)}`
          : item.status === "changes_requested"
            ? "changes requested"
            : item.status === "approved"
              ? item.approval_note
                ? `approved, ${item.approval_note}`
                : "approved"
              : "building"
      const changed = item.branch ? (times[item.branch] ?? null) : null
      const last = recent.find((e) => e.id === item.id)?.at ?? null
      const at = last ?? changed
      const holder = item.status === "in_review" ? (item.reviewer ?? item.holder) : item.holder
      const title = holder ? (holder.thread?.title ?? (await this.threads.info(holder.identity))?.title ?? null) : null
      return {
        id: item.id,
        title: item.title,
        stage,
        age_seconds: at === null ? null : secondsSince(at, now),
        holder: holder ? { identity: holder.identity, title } : null,
        live: holder?.thread != null,
      }
    }))
    // Live first, then the most recently moved.
    in_motion.sort((a, b) => Number(b.live) - Number(a.live) || (a.age_seconds ?? Number.MAX_SAFE_INTEGER) - (b.age_seconds ?? Number.MAX_SAFE_INTEGER))
    return {
      ready: motion.ready.filter((x) => !x.needs_human).map((x) => ({ id: x.id, title: x.title, priority: x.priority })),
      waiting: needing.length + proposedRows.length + threads_waiting.length,
      threads_waiting,
      waiting_items: [...proposedRows.map((m) => ({ id: m.id, title: m.title })), ...needing.map((i) => ({ id: i.id, title: i.title }))].slice(0, 3),
      in_motion,
    }
  }

  private async historyRoute(name: string, days: string | null, ids: string | null): Promise<Api.HistoryResponse> {
    const dir = this.served(name)
    let events = await this.history(name, dir)
    if (days !== null) {
      if (!/^\d+$/.test(days)) throw bad(`\`${days}\` is not a number of days`)
      const now = Date.now()
      events = events.filter((e) => within(e.at, Number(days), now))
    }
    if (ids !== null) {
      const wanted = new Set(ids.split(","))
      events = events.filter((e) => wanted.has(e.id))
    }
    const records = new Map((await this.indexes()).flatMap((i) => i.records).filter((r) => r.repo === name).map((r) => [r.id, r]))
    for (const e of events) {
      const r = records.get(e.id)
      if (r) {
        e.record = r.kind
        e.title = r.title
      }
    }
    return { repo: name, events }
  }

  private async checksRoute(name: string, pr: string): Promise<Api.ChecksResponse> {
    if (!/^\d{1,9}$/.test(pr)) throw bad(`\`${pr}\` is not a pull request's number`)
    const dir = this.served(name)
    const key = `${name}\0${pr}`
    const kept = this.checks.get(key)
    if (kept && Date.now() - kept.at < CHECKS_KEPT) return kept.value
    const checks = await this.options.forge.checks(dir, Number(pr)).catch((e: Error) => {
      throw new Failure(500, e.message)
    })
    const value: Api.ChecksResponse = { state: checksState(checks), checks }
    for (const [k, v] of this.checks) if (Date.now() - v.at >= CHECKS_KEPT) this.checks.delete(k)
    if (this.checks.size < CHECKS_HELD) this.checks.set(key, { at: Date.now(), value })
    return value
  }

  private async roadmap(name: string): Promise<Api.RoadmapResponse> {
    const dir = await this.whole(name)
    return { repo: name, loose: await this.read(name, dir, "loose", (r) => read.loose(r)) }
  }

  private async proposed(): Promise<Api.ProposedResponse> {
    const repos = await this.every<Api.ProposedRepo>(
      "proposed",
      (r) => read.proposed(r),
      (repo, error) => ({ repo, commit: null, error, fetched: read.NO_FETCH, plans: [], changes: [] }),
      async (name, dir, one) => {
        for (const plan of one.plans) {
          const branch = plan.standing?.branch ?? plan.mission.branch
          plan.pull_request = branch ? this.pullRequest(name, branch) : null
          this.settle(name, dir, plan.mission)
        }
        for (const change of one.changes) change.pull_request = this.pullRequest(name, change.branch)
        one.fetched = await this.fetched(name, dir)
      },
    )
    return { repos }
  }

  private async motion(): Promise<Api.MotionResponse> {
    const snapshot = this.threads.snapshot()
    const repos = await this.every<Api.MotionRepo>(
      "motion",
      (r) => read.motion(r),
      (repo, error) => ({ repo, commit: null, error, fetched: read.NO_FETCH, items: [], missions: [], ready: [] }),
      async (name, dir, one) => {
        const times = await this.branchTimes(name, dir)
        for (const item of one.items) item.changed_at = item.branch ? (times[item.branch] ?? null) : null
        snapshot.join(one.items.flatMap((item) => [item.holder, item.reviewer]))
        snapshot.join(one.missions.map((m) => m.lead))
        for (const m of one.missions) this.settle(name, dir, m.mission)
        one.fetched = await this.fetched(name, dir)
      },
    )
    return { repos, t3: snapshot.state }
  }

  private async disputed(): Promise<Api.DisputedResponse> {
    const repos = await this.every<Api.DisputedRepo>(
      "disputed",
      (r) => read.disputed(r),
      (repo, error) => ({ repo, commit: null, error, fetched: read.NO_FETCH, rebuttals: [], plans: [], declined: [] }),
      async (name, dir, one) => {
        one.fetched = await this.fetched(name, dir)
        const describe = (s: Api.Side | null) => this.threads.describe(s)
        for (const x of one.rebuttals) {
          describe(x.implementer)
          describe(x.raised_by)
          for (const j of x.judged) describe(j.reviewer)
        }
        for (const p of one.plans) for (const x of p.reviews) describe(x.reviewer)
        for (const x of one.declined) {
          describe(x.raised_by)
          describe(x.planner)
        }
      },
    )
    return { repos, t3: this.threads.snapshot().state }
  }

  /** A file of the built app, or its index.html for a path that names none; 404 without an app. */
  private appFile(path: string): Response {
    const app = this.config.app
    if (!app) return json(404, { error: "No such route." })
    let rel: string
    try {
      rel = decodeURIComponent(path)
    } catch {
      rel = path
    }
    const file = normalize(join(app, rel))
    const inside = file === app || file.startsWith(app.endsWith(sep) ? app : app + sep)
    if (inside && existsSync(file) && statSync(file).isFile()) return new Response(Bun.file(file))
    return new Response(Bun.file(join(app, "index.html")), { headers: { "content-type": "text/html;charset=utf-8" } })
  }
}

/** Use the bound socket identity, never a request or forwarded header. */
export function serveDesk(desk: Desk, at: Config["listen"][number]) {
  return Bun.serve({ hostname: at.hostname, port: at.port, fetch: (request, server) => desk.handle(request, server.hostname ?? undefined) })
}

function required(v: string | null, key: string): string {
  if (v === null) throw bad(`Failed to deserialize query string: missing field \`${key}\``)
  return v
}

function json(status: number, body: unknown, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } })
}

/** Fetches every repository every `fetch_seconds`, from now until the process ends. */
export function keepFetching(desk: Desk): () => void {
  let stopped = false
  let timer: ReturnType<typeof setTimeout> | undefined
  const every = (desk.config.fetchSeconds || 300) * 1000
  const loop = async () => {
    if (stopped) return
    await desk.fetchAll().catch((e) => console.error(`atelier-server: fetching failed: ${e instanceof Error ? e.message : String(e)}`))
    if (!stopped) timer = setTimeout(loop, every)
  }
  void loop()
  return () => {
    stopped = true
    if (timer) clearTimeout(timer)
  }
}
