// A controlled forge for tests: a `GhTransport` that answers the `gh`
// commands `GitHubForge` runs as GitHub would, over a local bare repository
// that stands for the repository on the forge. Nothing here reaches a
// network. Its merge writes a real merge commit of the pull request's head
// onto the bare repository's base, so catching up, deleting the branch and
// reading the merge back exercise real Git.
import type { CiRun, GhResult, GhTransport } from "@atelier/core"

export interface FakePull {
  readonly number: number
  readonly head: string
  readonly base: string
  state: "OPEN" | "CLOSED" | "MERGED"
  readonly title: string
  readonly body: string
  comments: string[]
  /** The head it merged at, which GitHub keeps as its head once merged. */
  mergedAt?: string
}

/** What the forge says instead of merging: GitHub's mergeStateStatus and reviewDecision. */
export interface Holdup {
  readonly mergeStateStatus: string
  readonly reviewDecision?: string
}

export class FakeGitHub {
  readonly host = "github.com"
  readonly slug = "t/t"
  readonly url = "https://github.com/t/t.git"
  readonly pulls: FakePull[] = []
  readonly runs: (CiRun & { branch: string; workflow: string })[] = []
  readonly calls: string[][] = []
  signedOut = false
  /** When set, the forge refuses to merge and says this. */
  holdup: Holdup | null = null
  /** When set, the runs cannot be read, with this error. */
  runsBroken: string | null = null
  /** Answers a merge with success but only queues it, as a merge queue or auto-merge does. */
  queued = false
  /** Merges, then answers with this failure, as a forge whose answer came too late. */
  lateAnswer = false
  /** Run each time the runs are read, before they are answered. */
  onRuns: (() => void) | null = null
  /** Run just after a merge is written, before it is answered. */
  afterMerge: (() => void) | null = null
  private nextRun = 1000

  constructor(readonly bare: string) {}

  git(...args: string[]): string {
    const p = Bun.spawnSync(["git", ...args], { cwd: this.bare, stdout: "pipe", stderr: "pipe" })
    if (!p.success) throw new Error(`git ${args.join(" ")}: ${p.stderr.toString()}`)
    return p.stdout.toString().trim()
  }

  tip(branch: string): string | null {
    const p = Bun.spawnSync(["git", "rev-parse", "--verify", "--quiet", `refs/heads/${branch}`], { cwd: this.bare, stdout: "pipe" })
    return p.success ? p.stdout.toString().trim() : null
  }

  /** Records a CI run of `workflow` on `sha` of `branch`. */
  run(branch: string, sha: string, status: string, conclusion: string | null, workflow = "ci.yml"): CiRun {
    const id = this.nextRun++
    const run = { id, headSha: sha, status, conclusion, url: `https://github.com/t/t/actions/runs/${id}`, createdAt: new Date(Date.UTC(2026, 0, 1, 0, 0, id - 1000)).toISOString(), branch, workflow }
    this.runs.push(run)
    return run
  }

  pullOf(branch: string): FakePull | undefined {
    return this.pulls.find((p) => p.head === branch && p.state === "OPEN")
  }

  /** Opens a pull request as another clone would have. */
  open(branch: string, base = "master"): FakePull {
    const p: FakePull = { number: this.pulls.length + 1, head: branch, base, state: "OPEN", title: branch, body: "", comments: [] }
    this.pulls.push(p)
    return p
  }

  /** Merges pull request `p` as the forge does: a merge commit of its head onto its base. */
  mergeNow(p: FakePull, message: string): string {
    const base = this.tip(p.base)!
    const head = this.tip(p.head)!
    const tree = this.git("merge-tree", "--write-tree", base, head)
    const commit = Bun.spawnSync(["git", "-c", "user.name=Forge", "-c", "user.email=forge@atelier.invalid", "commit-tree", tree.split("\n")[0]!, "-p", base, "-p", head, "-m", message], { cwd: this.bare, stdout: "pipe" }).stdout.toString().trim()
    this.git("update-ref", `refs/heads/${p.base}`, commit, base)
    p.state = "MERGED"
    p.mergedAt = head
    return commit
  }

  readonly transport: GhTransport = async (argv) => {
    this.calls.push([...argv])
    const ok = (value: unknown): GhResult => ({ code: 0, stdout: JSON.stringify(value), stderr: "" })
    const fail = (stderr: string, code = 1): GhResult => ({ code, stdout: "", stderr })
    const flag = (name: string) => argv[argv.indexOf(name) + 1]!
    const fields = Object.fromEntries(argv.flatMap((a, i) => (argv[i - 1] === "-f" ? [[a.slice(0, a.indexOf("=")), a.slice(a.indexOf("=") + 1)]] : [])))
    if (this.signedOut) return fail("You are not logged into any GitHub hosts. To log in, run: gh auth login", argv[0] === "auth" ? 1 : 4)
    if (argv[0] === "auth") return { code: 0, stdout: "", stderr: "Logged in" }
    if (argv[0] === "api") {
      const method = flag("-X")
      const path = argv[5]!
      if (path === `repos/${this.slug}/pulls` && method === "GET") {
        const [owner, branch] = fields.head!.split(":")
        if (owner !== "t") return ok([])
        return ok(this.pulls.filter((p) => p.head === branch && p.base === fields.base && p.state === "OPEN").map((p) => ({ number: p.number, html_url: `https://github.com/t/t/pull/${p.number}` })))
      }
      if (path === `repos/${this.slug}/pulls` && method === "POST") {
        if (!this.tip(fields.head!)) return fail(`gh: Validation Failed: head ${fields.head} does not exist (HTTP 422)`)
        const p: FakePull = { number: this.pulls.length + 1, head: fields.head!, base: fields.base!, state: "OPEN", title: fields.title!, body: fields.body!, comments: [] }
        this.pulls.push(p)
        return ok({ number: p.number, html_url: `https://github.com/t/t/pull/${p.number}` })
      }
      const runs = path.match(/^repos\/t\/t\/actions\/workflows\/([^/]+)\/runs$/)
      if (runs && method === "GET") {
        this.onRuns?.()
        if (this.runsBroken) return fail(this.runsBroken)
        return ok({
          workflow_runs: this.runs
            .filter((r) => r.branch === fields.branch && r.workflow === runs[1])
            .map((r) => ({ id: r.id, head_sha: r.headSha, status: r.status, conclusion: r.conclusion, html_url: r.url, created_at: r.createdAt })),
        })
      }
      return fail(`gh: Not Found (HTTP 404): ${method} ${path}`)
    }
    if (argv[0] === "pr") {
      const p = this.pulls.find((x) => x.number === Number(argv[2]))
      if (!p) return fail(`GraphQL: Could not resolve to a PullRequest with the number of ${argv[2]}.`)
      if (argv[1] === "view") {
        const head = p.mergedAt ?? this.tip(p.head) ?? ""
        return ok({ state: p.state, reviewDecision: this.holdup?.reviewDecision ?? "", mergeStateStatus: p.state === "OPEN" ? (this.holdup?.mergeStateStatus ?? "CLEAN") : "UNKNOWN", headRefOid: head })
      }
      if (argv[1] === "close") {
        p.state = "CLOSED"
        p.comments.push(flag("--comment"))
        return { code: 0, stdout: "", stderr: "" }
      }
      if (argv[1] === "merge") {
        if (p.state !== "OPEN") return fail(`Pull request #${p.number} is not open`)
        if (this.tip(p.head) !== flag("--match-head-commit")) return fail("GraphQL: Head branch was modified. Review and try the merge again. (mergePullRequest)")
        if (this.holdup) return fail(`X Pull request #${p.number} is not mergeable: the base branch policy prohibits the merge.`)
        if (this.queued) return { code: 0, stdout: "", stderr: `! Pull request #${p.number} will be added to the merge queue for master when ready` }
        this.mergeNow(p, `${flag("--subject")}\n\n${flag("--body")}`)
        this.afterMerge?.()
        if (this.lateAnswer) return fail("gh pr merge did not answer in time")
        return { code: 0, stdout: "", stderr: "" }
      }
    }
    return fail(`unknown command: gh ${argv.join(" ")}`)
  }
}
