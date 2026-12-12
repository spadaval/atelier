// The forge, behind one typed interface that the Desk and delivery share, so
// neither they nor their tests depend on a live forge. Ported from
// crates/atelier-core/src/forge.rs.
//
// `GitHubForge` reaches GitHub through the `gh` CLI, as Atelier reaches Git
// through `git`: authentication is whatever `gh auth login` set up. It runs
// `gh` through a `GhTransport`, which a test replaces with a controlled one.
// It calls the REST API through `gh api` with fixed fields rather than
// parsing `gh run list`, whose output is `gh`'s own and changes between
// versions.
//
// Every answer is read strictly: an answer that does not have the fields a
// decision needs fails with `ForgeError`, and its callers treat that as a
// refusal or a wait, never as a pass.
import { Data } from "effect"

/** Why the forge could not answer. */
export class ForgeError extends Data.TaggedError("ForgeError")<{
  /** `missing`: no `gh` to run. `signed out`: `gh` is not signed in to the host. `unreachable`: anything else, quoted. */
  readonly reason: "missing" | "signed out" | "unreachable"
  readonly message: string
}> {}

/** One pull request as a forge lists it, for the Desk. */
export interface Listed {
  readonly number: number
  readonly url: string
  /** `OPEN`, `CLOSED` or `MERGED`. */
  readonly state: string
  readonly headRefName: string
}

/** One CI check on a pull request, for the Desk. */
export interface PullCheck {
  readonly name: string
  readonly state: string
}

/** A pull request, by number and web link. */
export interface PullRequest {
  readonly number: number
  readonly url: string
}

/** One run of the CI workflow. */
export interface CiRun {
  readonly id: number
  /** The commit it ran on. */
  readonly headSha: string
  /** `queued`, `in_progress`, `completed` and the like. */
  readonly status: string
  /** Set once completed: `success`, `failure`, `cancelled`, `timed_out`… */
  readonly conclusion: string | null
  readonly url: string
  /** RFC 3339; runs are ordered by the time it names. */
  readonly createdAt: string
}

/** Whether `run` passed. */
export const runPassed = (run: CiRun) => run.status === "completed" && run.conclusion === "success"
/** Whether `run` passed or failed. A cancelled run did neither: CI cancels a pull request's run when a newer commit is pushed. */
export const runFinished = (run: CiRun) => run.status === "completed" && run.conclusion !== "cancelled"
/** Whether `run` is still to finish. */
export const runRunning = (run: CiRun) => run.status !== "completed"

/**
 * Where a pull request stands for a merge, in GitHub's words: `state`
 * (`OPEN`, `MERGED`, `CLOSED`), `reviewDecision` (`REVIEW_REQUIRED`,
 * `CHANGES_REQUESTED`, `APPROVED`, or empty where no review is required),
 * `mergeStateStatus` (`BLOCKED` where a required review or check is missing,
 * `BEHIND` where the branch must be brought up to date with its base,
 * `DIRTY` where it conflicts, `UNKNOWN` while GitHub computes it, `CLEAN` and
 * others), and the head commit.
 */
export interface MergeState {
  readonly state: string
  readonly reviewDecision: string
  readonly mergeStateStatus: string
  readonly head: string
}

/** A repository on the forge: the host and `owner/repo`, and when every call on it ends. */
export interface ForgeRepository {
  readonly host: string
  readonly slug: string
  /** When set, a call still running then (milliseconds since the epoch) is ended and fails. */
  readonly deadline?: number
}

/**
 * The forge. The Desk reads pull requests and their checks from a checkout's
 * directory; delivery names the repository and acts on it.
 */
export interface Forge {
  /** Up to `limit` pull requests of `state` (`all` or `open`) of the checkout at `dir`, newest first. */
  listPullRequests(dir: string, state: "all" | "open", limit: number): Promise<Listed[]>
  /** The checks on pull request `number` of the checkout at `dir`. */
  checks(dir: string, number: number): Promise<PullCheck[]>
  /** Fails unless `gh` is installed and signed in to the repository's host. */
  signedIn(repo: ForgeRepository): Promise<void>
  /** The open pull request from this repository's `branch` into `base`, if any. */
  openPullRequest(repo: ForgeRepository, branch: string, base: string): Promise<PullRequest | null>
  /** Opens a pull request from this repository's `branch` into `base`. */
  createPullRequest(repo: ForgeRepository, branch: string, base: string, title: string, body: string): Promise<PullRequest>
  /** The latest `pull_request` runs of `workflow` on pull requests from `branch`, on whichever commit each ran. */
  branchRuns(repo: ForgeRepository, workflow: string, branch: string): Promise<CiRun[]>
  /**
   * Merges pull request `number` as a merge commit of `head` onto its base,
   * with `subject` and `body` as the commit's message. The forge refuses when
   * its head is no longer `head`, and whenever the base's protection is not met.
   */
  mergePullRequest(repo: ForgeRepository, number: number, head: string, subject: string, body: string): Promise<void>
  /** Where pull request `number` stands for a merge. */
  mergeState(repo: ForgeRepository, number: number): Promise<MergeState>
  /** Closes pull request `number` with `comment`, and leaves its branch. */
  closePullRequest(repo: ForgeRepository, number: number, comment: string): Promise<void>
}

/** What one run of `gh` gave. */
export interface GhResult {
  readonly code: number
  readonly stdout: string
  readonly stderr: string
}

/**
 * Runs `gh` with `argv` in `cwd`, ending it after `timeoutMs`. Rejects with
 * a `ForgeError` when `gh` cannot be run or does not answer in time;
 * otherwise resolves with its exit status and output.
 */
export type GhTransport = (argv: readonly string[], options: { readonly cwd: string; readonly timeoutMs: number }) => Promise<GhResult>

/** The transport that runs the `gh` program at `gh`, with no terminal prompt. */
export function spawnGh(gh = "gh"): GhTransport {
  return async (argv, { cwd, timeoutMs }) => {
    let p: ReturnType<typeof Bun.spawn>
    try {
      p = Bun.spawn([gh, ...argv], {
        cwd,
        stdin: "ignore",
        stdout: "pipe",
        stderr: "pipe",
        env: { ...process.env, GH_PROMPT_DISABLED: "1", NO_COLOR: "1", GIT_TERMINAL_PROMPT: "0" },
      })
    } catch (e) {
      const m = e instanceof Error ? e.message : String(e)
      throw new ForgeError({ reason: /ENOENT|not found/i.test(m) ? "missing" : "unreachable", message: `cannot run ${gh}: ${m}` })
    }
    let timedOut = false
    const timer = setTimeout(() => {
      timedOut = true
      p.kill()
    }, Math.max(0, timeoutMs))
    try {
      const [stdout, stderr, code] = await Promise.all([new Response(p.stdout as ReadableStream).text(), new Response(p.stderr as ReadableStream).text(), p.exited])
      if (timedOut) throw new ForgeError({ reason: "unreachable", message: `gh ${argv[0] ?? ""} did not answer in time` })
      return { code, stdout, stderr }
    } finally {
      clearTimeout(timer)
    }
  }
}

/** How long one call to the forge may take when nothing sets a deadline. */
export const GH_TIMEOUT = 15_000

/**
 * GitHub, through `gh`. Every value on a command line is a number, a
 * constant, or a value passed as one argument, never through a shell.
 */
export class GitHubForge implements Forge {
  readonly transport: GhTransport
  /** `gh`: the path of the `gh` program to run, or a transport that stands for it. */
  constructor(gh: string | GhTransport = "gh") {
    this.transport = typeof gh === "string" ? spawnGh(gh) : gh
  }

  async listPullRequests(dir: string, state: "all" | "open", limit: number): Promise<Listed[]> {
    const out = await this.gh(dir, undefined, ["pr", "list", "--state", state, "--limit", String(Math.trunc(limit)), "--json", "number,url,state,headRefName"], "gh pr list")
    const value = json(out, "gh pr list")
    if (!Array.isArray(value)) throw new ForgeError({ reason: "unreachable", message: "gh pr list gave no list" })
    return value.flatMap((v) => {
      const r = v as Record<string, unknown>
      return typeof r.number === "number" && typeof r.url === "string" && typeof r.state === "string" && typeof r.headRefName === "string"
        ? [{ number: r.number, url: r.url, state: r.state, headRefName: r.headRefName }]
        : []
    })
  }

  async checks(dir: string, number: number): Promise<PullCheck[]> {
    if (!Number.isInteger(number) || number < 0) throw new ForgeError({ reason: "unreachable", message: `${number} is not a pull request's number` })
    const out = await this.gh(dir, undefined, ["pr", "view", String(number), "--json", "statusCheckRollup"], "gh pr view")
    return rollupChecks(json(out, "gh pr view"))
  }

  async signedIn(repo: ForgeRepository): Promise<void> {
    await this.gh(".", repo, ["auth", "status", "--hostname", repo.host], "gh auth status")
  }

  async openPullRequest(repo: ForgeRepository, branch: string, base: string): Promise<PullRequest | null> {
    const owner = repo.slug.split("/")[0]!
    const value = await this.api(repo, "GET", `repos/${repo.slug}/pulls`, [["head", `${owner}:${branch}`], ["base", base], ["state", "open"]])
    if (!Array.isArray(value)) throw new ForgeError({ reason: "unreachable", message: `GitHub's pull requests answer for ${branch} is not a list` })
    if (!value.length) return null
    return pull(value[0], `the open pull request of ${branch}`)
  }

  async createPullRequest(repo: ForgeRepository, branch: string, base: string, title: string, body: string): Promise<PullRequest> {
    const value = await this.api(repo, "POST", `repos/${repo.slug}/pulls`, [["title", title], ["head", branch], ["base", base], ["body", body]])
    return pull(value, `the pull request opened for ${branch}`)
  }

  async branchRuns(repo: ForgeRepository, workflow: string, branch: string): Promise<CiRun[]> {
    const value = (await this.api(repo, "GET", `repos/${repo.slug}/actions/workflows/${workflow}/runs`, [["branch", branch], ["event", "pull_request"], ["per_page", "50"]])) as { workflow_runs?: unknown }
    if (!Array.isArray(value?.workflow_runs)) throw new ForgeError({ reason: "unreachable", message: "GitHub's workflow runs answer has no workflow_runs list" })
    return value.workflow_runs.map((r) => ciRun(r))
  }

  async mergePullRequest(repo: ForgeRepository, number: number, head: string, subject: string, body: string): Promise<void> {
    await this.gh(".", repo, ["pr", "merge", String(number), "--repo", `${repo.host}/${repo.slug}`, "--merge", "--match-head-commit", head, "--subject", subject, "--body", body], "gh pr merge")
  }

  async mergeState(repo: ForgeRepository, number: number): Promise<MergeState> {
    const out = await this.gh(".", repo, ["pr", "view", String(number), "--repo", `${repo.host}/${repo.slug}`, "--json", "state,reviewDecision,mergeStateStatus,headRefOid"], "gh pr view")
    const v = json(out, "gh pr view") as Record<string, unknown>
    const text = (key: string, required: boolean) => {
      const x = v?.[key]
      if (typeof x === "string") return x
      if ((x === null || x === undefined) && !required) return ""
      throw new ForgeError({ reason: "unreachable", message: `gh pr view gave no ${key} for pull request #${number}` })
    }
    return { state: text("state", true), reviewDecision: text("reviewDecision", false), mergeStateStatus: text("mergeStateStatus", true), head: text("headRefOid", true) }
  }

  async closePullRequest(repo: ForgeRepository, number: number, comment: string): Promise<void> {
    await this.gh(".", repo, ["pr", "close", String(number), "--repo", `${repo.host}/${repo.slug}`, "--comment", comment], "gh pr close")
  }

  /** Calls the REST API: a GET sends `fields` as query parameters, a POST as its JSON body. */
  private async api(repo: ForgeRepository, method: "GET" | "POST", path: string, fields: readonly (readonly [string, string])[]): Promise<unknown> {
    const argv = ["api", "--hostname", repo.host, "-X", method, path, ...fields.flatMap(([k, v]) => ["-f", `${k}=${v}`])]
    return json(await this.gh(".", repo, argv, `gh api ${path}`), `gh api ${path}`)
  }

  /** Runs `gh`, telling a signed-out `gh` from other failures, and returns its output. */
  private async gh(cwd: string, repo: ForgeRepository | undefined, argv: readonly string[], what: string): Promise<string> {
    const timeoutMs = repo?.deadline === undefined ? GH_TIMEOUT : Math.max(0, repo.deadline - Date.now())
    if (timeoutMs <= 0) throw new ForgeError({ reason: "unreachable", message: `${what} was not asked: its time ran out` })
    let r: GhResult
    try {
      r = await this.transport(argv, { cwd, timeoutMs })
    } catch (e) {
      if (e instanceof ForgeError) throw e
      throw new ForgeError({ reason: "unreachable", message: `${what}: ${e instanceof Error ? e.message : String(e)}` })
    }
    if (r.code === 0) return r.stdout
    // gh exits 4 when it needs a sign-in; `gh auth status` exits 1 and names `gh auth login`.
    if (r.code === 4 || r.stderr.includes("gh auth login")) throw new ForgeError({ reason: "signed out", message: `gh is not signed in${repo ? ` to ${repo.host}` : ""}: run gh auth login` })
    const message = r.stderr
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean)
      .join(" ")
    throw new ForgeError({ reason: "unreachable", message: message || `${what} exited ${r.code}` })
  }
}

function json(text: string, what: string): unknown {
  try {
    return JSON.parse(text)
  } catch (e) {
    throw new ForgeError({ reason: "unreachable", message: `${what} returned unreadable JSON: ${e instanceof Error ? e.message : String(e)}` })
  }
}

function pull(value: unknown, what: string): PullRequest {
  const v = value as Record<string, unknown> | null
  if (typeof v?.number !== "number" || !Number.isInteger(v.number)) throw new ForgeError({ reason: "unreachable", message: `GitHub gave no number for ${what}` })
  return { number: v.number, url: typeof v.html_url === "string" ? v.html_url : "" }
}

/** One run as GitHub gives it; a run without the fields a judgment needs fails, rather than being dropped, so it cannot hide a failure. */
function ciRun(value: unknown): CiRun {
  const r = (value ?? {}) as Record<string, unknown>
  // Its time orders it among the runs that count, so a run without one could hide a later failure behind an earlier success.
  const created = typeof r.created_at === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/.test(r.created_at) && !Number.isNaN(Date.parse(r.created_at))
  if (typeof r.id !== "number" || typeof r.head_sha !== "string" || typeof r.status !== "string" || !(r.conclusion === null || r.conclusion === undefined || typeof r.conclusion === "string") || !created)
    throw new ForgeError({ reason: "unreachable", message: `GitHub listed a workflow run without its id, head_sha, status, conclusion or a readable created_at` })
  return {
    id: r.id,
    headSha: r.head_sha,
    status: r.status,
    conclusion: typeof r.conclusion === "string" ? r.conclusion : null,
    url: typeof r.html_url === "string" ? r.html_url : "",
    createdAt: r.created_at as string,
  }
}

/** The checks in `gh pr view --json statusCheckRollup`'s output. */
export function rollupChecks(value: unknown): PullCheck[] {
  const listed = (value as { statusCheckRollup?: unknown })?.statusCheckRollup
  if (!Array.isArray(listed)) return []
  return listed.map((c) => {
    const r = (c ?? {}) as Record<string, unknown>
    const str = (v: unknown) => (typeof v === "string" && v !== "" ? v : undefined)
    return { name: str(r.name) ?? str(r.context) ?? "check", state: str(r.conclusion) ?? str(r.state) ?? str(r.status) ?? "UNKNOWN" }
  })
}

/**
 * The host and `owner/repo` a GitHub remote URL names: `git@host:o/r.git`,
 * `ssh://git@host/o/r.git` or `https://host/o/r`. Anything else, such as a
 * local path, names none.
 */
export function githubRepository(url: string): { host: string; slug: string } | null {
  let rest = url
  const scheme = url.indexOf("://")
  if (scheme >= 0) {
    if (!["https", "http", "ssh", "git"].includes(url.slice(0, scheme))) return null
    rest = url.slice(scheme + 3)
  } else if (url.startsWith("/") || url.startsWith(".")) return null
  const at = rest.lastIndexOf("@")
  if (at >= 0) rest = rest.slice(at + 1)
  const sep = rest.search(/[:/]/)
  if (sep < 0) return null
  const host = rest.slice(0, sep)
  let path = rest.slice(sep + 1)
  // `host:port/path` in an ssh:// URL.
  const slash = path.indexOf("/")
  if (slash > 0 && /^[0-9]+$/.test(path.slice(0, slash))) path = path.slice(slash + 1)
  path = path.replace(/^\/+|\/+$/g, "")
  if (path.endsWith(".git")) path = path.slice(0, -4)
  const parts = path.split("/")
  if (parts.length !== 2 || !host || !parts[0] || !parts[1]) return null
  return { host, slug: `${parts[0]}/${parts[1]}` }
}
