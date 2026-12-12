// The forge, behind one typed interface, so the service and its tests never
// depend on a live forge. `GitHubForge` reads pull requests and CI with the
// configured `gh`, as the Rust service does (atelier_core::forge); a test
// passes its own `Forge`. Writing to the forge, pushing a record change and
// closing a stopped plan's pull request, is `ForgeWrites`: atelier-c63p
// defines it and tests the Desk's actions with a stand-in, and atelier-femt
// implements it on delivery's forge adapter. Until then `GitHubForge` has
// none, and the Desk refuses an action, changing nothing.

/** One pull request as a forge lists it. */
export interface Listed {
  readonly number: number
  readonly url: string
  /** `OPEN`, `CLOSED` or `MERGED`. */
  readonly state: string
  readonly headRefName: string
}

/** One CI check on a pull request. */
export interface Check {
  readonly name: string
  readonly state: string
}

/** What the Desk's actions write to the forge. */
export interface ForgeWrites {
  /**
   * Pushes the local branch `branch` of the clone `dir` to the same branch
   * on `remote`, never forcing: fails when the remote's branch moved since
   * the clone fetched it.
   */
  push(dir: string, remote: string, branch: string): Promise<void>
  /** Closes the open pull request whose head is `branch`, with `comment`; false when it has none. */
  closePullRequest(dir: string, branch: string, comment: string): Promise<boolean>
}

export interface Forge {
  /** How the Desk publishes an action; absent while it cannot (atelier-femt). */
  readonly writes?: ForgeWrites | undefined
  /** Up to `limit` pull requests of `state` (`all` or `open`), newest first. */
  listPullRequests(dir: string, state: "all" | "open", limit: number): Promise<Listed[]>
  /** The checks on pull request `number`. */
  checks(dir: string, number: number): Promise<Check[]>
}

/** Runs `argv` in `dir` with no terminal prompt, failing after `ms` milliseconds or on a non-zero exit. */
export async function bounded(argv: readonly string[], dir: string, ms: number, env: Record<string, string> = {}): Promise<string> {
  const p = Bun.spawn([...argv], {
    cwd: dir,
    stdin: "ignore",
    stdout: "pipe",
    stderr: "pipe",
    env: { ...process.env, GIT_TERMINAL_PROMPT: "0", GIT_SSH_COMMAND: process.env.GIT_SSH_COMMAND ?? "ssh -o BatchMode=yes", GH_PROMPT_DISABLED: "1", ...env },
  })
  let timedOut = false
  const timer = setTimeout(() => {
    timedOut = true
    p.kill()
  }, ms)
  try {
    const [out, err, code] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text(), p.exited])
    if (timedOut) throw new Error(`${argv[0]} ${argv[1] ?? ""} took longer than ${Math.round(ms / 1000)} seconds and was stopped`)
    if (code !== 0) throw new Error(`${argv.slice(0, 2).join(" ")} failed: ${err.trim() || `exit ${code}`}`)
    return out
  } finally {
    clearTimeout(timer)
  }
}

const GH_LIMIT = 15_000

/** GitHub, through the `gh` command the configuration names. Every value on its command line is a number or a constant. */
export class GitHubForge implements Forge {
  constructor(readonly gh: string) {}

  async listPullRequests(dir: string, state: "all" | "open", limit: number): Promise<Listed[]> {
    const out = await bounded([this.gh, "pr", "list", "--state", state, "--limit", String(Math.trunc(limit)), "--json", "number,url,state,headRefName"], dir, GH_LIMIT)
    const value = JSON.parse(out) as unknown
    if (!Array.isArray(value)) throw new Error("gh pr list gave no list")
    return value.flatMap((v) => {
      const r = v as Record<string, unknown>
      return typeof r.number === "number" && typeof r.url === "string" && typeof r.state === "string" && typeof r.headRefName === "string"
        ? [{ number: r.number, url: r.url, state: r.state, headRefName: r.headRefName }]
        : []
    })
  }

  async checks(dir: string, number: number): Promise<Check[]> {
    if (!Number.isInteger(number) || number < 0) throw new Error(`${number} is not a pull request's number`)
    const out = await bounded([this.gh, "pr", "view", String(number), "--json", "statusCheckRollup"], dir, GH_LIMIT)
    let value: unknown
    try {
      value = JSON.parse(out)
    } catch (e) {
      throw new Error(`gh gave no JSON: ${e instanceof Error ? e.message : String(e)}`)
    }
    return rollupChecks(value)
  }
}

/** The checks in `gh pr view --json statusCheckRollup`'s output. */
export function rollupChecks(value: unknown): Check[] {
  const listed = (value as { statusCheckRollup?: unknown })?.statusCheckRollup
  if (!Array.isArray(listed)) return []
  return listed.map((c) => {
    const r = (c ?? {}) as Record<string, unknown>
    const str = (v: unknown) => (typeof v === "string" && v !== "" ? v : undefined)
    return { name: str(r.name) ?? str(r.context) ?? "check", state: str(r.conclusion) ?? str(r.state) ?? str(r.status) ?? "UNKNOWN" }
  })
}

/** Where CI stands on a list of checks. */
export function checksState(checks: readonly Check[]): "passing" | "failing" | "pending" | "none" {
  if (!checks.length) return "none"
  if (checks.some((c) => ["FAILURE", "ERROR", "CANCELLED", "TIMED_OUT", "ACTION_REQUIRED"].includes(c.state))) return "failing"
  if (checks.every((c) => ["SUCCESS", "SKIPPED", "NEUTRAL"].includes(c.state))) return "passing"
  return "pending"
}
