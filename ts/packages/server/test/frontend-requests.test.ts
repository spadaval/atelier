// Every GET that T3 Code's frontend sends to this server, sent as its tunnel
// sends it, with the whole answer held: the status, the `Content-Length` the
// tunnel checks the body against, and the body, field by field. It was
// written before the Desk's web app, its POST routes and the listener beyond
// loopback were removed, so that a removal which changes an answer the
// frontend reads fails here. The list is "What the frontend calls" in mission
// atelier-w6hj's architecture.md.
//
// The server is `main.ts` in a process of its own, so nothing here imports
// the server's source. T3 Code and `gh` are stand-ins. An expected body is
// written out with the fixture's own commits, times and paths in it, so those
// are held too. The three values no fixture can know are AGE, SEEN and
// BUILT_FROM below.
import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { chmodSync, mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from "node:fs"
import { connect } from "node:net"
import { tmpdir } from "node:os"
import { basename, join } from "node:path"
import { Fixture, type ReviewSpec, reviewText } from "../../core/test/fixture.ts"
import { publishPrograms } from "./program-fixture.ts"
import { StandIn, thread } from "./t3-stand-in.ts"

const MAIN = join(import.meta.dir, "../src/main.ts")

/** Runs its arguments until its input closes, as it does when this process ends in any way: a run with `--bail`, as controls.ts makes, skips `afterAll`. */
const TETHERED = 'exec 3<&0; (cat <&3; kill -9 $$) >/dev/null 2>&1 & exec "$@" 3<&-'

/** Seconds since T3 Code was polled, or since an item last moved. */
const AGE = expect.any(Number)
/** When the server first saw a piece of news. */
const SEEN = expect.stringMatching(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/)
/** The commit of the checkout the server runs from. */
const BUILT_FROM = Bun.spawnSync(["git", "-C", import.meta.dir, "rev-parse", "HEAD"]).stdout.toString().trim()

/** The thread the records name as an item's holder. Its identity is written as T3 Code writes a delegated task's, which a query must encode. */
const HELD = "thread:delegated-task:command%3Amcp%3Ad19d7450/sub:1"
const LEAD = "thread:lead"
const REVIEWER = "thread:reviewer"
/** A thread T3 Code no longer lists, and still reads. */
const ENDED = "thread:ended"

/** Both may read directly. The server takes a request with no Origin for the first's, so a direct read here comes from the second. */
const APP = "t3code://app"
const WEB = "https://t3.example"

// ------------------------------------------------------------ the fixture

const plan = "## Why\n\nPots crack.\n\n## Outcome\n\nPots do not crack.\n\n## Success criteria\n\nTen whole pots.\n\n## Scope\n\nOne kiln.\n\n## Authority\n\nThe lead.\n"
const agreedPlan = `${plan}\n## Plan responses\n\n- 1-aaaa.1: declined: The kiln is never cold.\n`
const ticked = "## Goal\n\nDo it.\n\n## Ready for review\n\n- [x] It works.\n\n## Report\n\nIt works.\n"
const finding = "## Summary\n\nNearly.\n\n## Finding 1: It breaks when cold\n\nRecommendation: fix now\n\nA cold start throws.\n"
const asked = "## Goal\n\nAsk.\n\n## Decisions\n\n### Which glaze?\n\nAnswer by human: Blue.\n\n## Ready for review\n\n- [ ] Asked.\n"
const fireBody = (fixed: string) =>
  `## Goal\n\nFire it.\n\n## Ready for review\n\n- [x] It fires.\n- [x] It cools.\n\n## Scope\n\nThe door.\n\n## Decisions\n\n### Which door?\n\nAnswer by human: The left.\n\n## Report\n\nIt fires.\n\n### Responses\n\n- 1-bbbb.1: fixed in ${fixed}\n`

/** A fixture whose commits are a minute apart, the first of them three hours ago, so that no order depends on how fast the test runs. */
class Dated extends Fixture {
  static at = 0
  override git(...args: string[]): string {
    if (args[0] === "commit" || args[0] === "merge") Dated.at += 60
    const date = `${Dated.at} +0000`
    const p = Bun.spawnSync(["git", ...args], { cwd: this.dir, stdout: "pipe", stderr: "pipe", env: { ...process.env, GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date } })
    if (!p.success) throw new Error(`git ${args.join(" ")}: ${p.stderr.toString()}`)
    return p.stdout.toString().trim()
  }
  /** A review of `commit`, which this repository holds. */
  reviewOf(commit: string, record: string, name: string, spec: ReviewSpec): this {
    return this.write(`.atelier/${record}/reviews/${name}.md`, reviewText(spec).replace("a".repeat(40), commit))
  }
}

/**
 * Mission t-plan, agreed, with a document, an answered plan review, and an
 * amendment on a backlog branch that adds t-more. Its items: t-fire in its
 * second review, t-wait blocked by it, t-work being built, t-near approved
 * with a fix to make, t-done merged, t-asks waiting on a person and t-free
 * ready to start. Beside it: t-past, a done mission; t-next, a proposed one;
 * t-lone, an item in no mission; and a program.
 */
function build(f: Dated) {
  const drafted = f.mission("t-plan", { status: "draft", lead: LEAD, body: plan }).commit("Plan mission t-plan")
  const planReviewed = f
    .reviewOf(drafted, "missions/t-plan", "1-aaaa", { round: 1, reviewer: "thread:plan-reviewer", verdict: "changes", body: finding })
    .commit("Review the plan of t-plan, round 1: changes requested")
  const fire = { mission: "t-plan", title: "Fire the naïve kiln", labels: ["kiln"], priority: "high", blocked_by: ["t-done"] }
  const agreed = f
    .mission("t-plan", { lead: LEAD, body: agreedPlan })
    .write(".atelier/missions/t-plan/architecture.md", "# How the kiln is built\n\nBrick, naïvely.\n")
    .item("t-fire", fire)
    .item("t-wait", { mission: "t-plan", blocked_by: ["t-fire"] })
    .item("t-work", { mission: "t-plan" })
    .item("t-near", { mission: "t-plan" })
    .item("t-done", { mission: "t-plan" })
    .item("t-asks", { mission: "t-plan", labels: ["needs-human"], body: asked })
    .item("t-free", { mission: "t-plan" })
    .item("t-lone", { priority: "low" })
    .mission("t-past", { status: "done", body: plan })
    .commit("Merge t-plan: Mission t-plan")

  f.git("checkout", "-q", "-b", "t-done")
  const approvedDone = f.item("t-done", { mission: "t-plan", status: "approved", implementers: [ENDED], body: ticked }).commit("Approve t-done")
  f.git("checkout", "-q", "master")
  f.git("merge", "-q", "--no-ff", "-m", "Merge t-done: Do it\n\nAtelier-Merge: t-done", "t-done")
  const mergedDone = f.git("rev-parse", "HEAD")

  f.git("checkout", "-q", "-b", "t-fire")
  const submitted = f.item("t-fire", { ...fire, status: "in_review", implementers: [HELD], body: ticked }).commit("Submit t-fire")
  const reviewed = f
    .item("t-fire", { ...fire, status: "changes_requested", implementers: [HELD], body: ticked })
    .reviewOf(submitted, "items/t-fire", "1-bbbb", { round: 1, reviewer: "thread:first-reviewer", verdict: "changes", body: finding })
    .commit("Review t-fire, round 1: changes requested")
  const resubmitted = f.item("t-fire", { ...fire, status: "in_review", implementers: [HELD], body: fireBody(submitted) }).commit("Submit t-fire for round 2")
  const reviewing = f.reviewOf(resubmitted, "items/t-fire", "2-cccc", { round: 2, reviewer: REVIEWER }).commit("Take the review of t-fire")
  f.git("checkout", "-q", "master")

  const started = f.onBranch("t-work", (x) => x.item("t-work", { mission: "t-plan", status: "building", implementers: [ENDED] }))

  f.git("checkout", "-q", "-b", "t-near")
  const submittedNear = f.item("t-near", { mission: "t-plan", status: "in_review", implementers: [ENDED], body: ticked }).commit("Submit t-near")
  const approvedNear = f
    .item("t-near", { mission: "t-plan", status: "approved", implementers: [ENDED], body: ticked })
    .reviewOf(submittedNear, "items/t-near", "1-dddd", { round: 1, reviewer: REVIEWER, verdict: "conditional", body: finding })
    .commit("Review t-near, round 1: approved with conditions")
  f.git("checkout", "-q", "master")

  const amended = f.onBranch("backlog/amend-t-plan", (x) => x.mission("t-plan", { lead: LEAD, body: agreedPlan.replace("One kiln.", "Two kilns.") }).item("t-more", { mission: "t-plan" }))
  f.onBranch("t-next", (x) => x.mission("t-next", { status: "draft", body: plan }).item("t-then", { mission: "t-next" }))
  const base = publishPrograms(f)

  // The forge is a bare repository, which the server fetches. `origin` only names the project, and nothing fetches it.
  const bare = `${f.dir}-origin.git`
  f.git("init", "-q", "--bare", bare)
  f.git("remote", "add", "forge", bare)
  f.git("push", "-q", "forge", "--all")
  f.git("remote", "add", "origin", "https://forge.example/pots/kiln.git")
  return { drafted, planReviewed, agreed, approvedDone, mergedDone, submitted, reviewed, resubmitted, reviewing, started, submittedNear, approvedNear, amended, base }
}

function standIn(): StandIn {
  const t3 = new StandIn()
  t3.threads = [
    thread(HELD, "waiting", { pullRequests: [{ repository: "pots/kiln", number: 7, url: "https://forge.example/pots/kiln/pull/7", state: "OPEN" }] }),
    thread(LEAD),
    thread(REVIEWER, "running", { link: null }),
  ]
  t3.reads.set(HELD, {
    thread: { title: "Fire the kiln", status: "waiting", updatedAt: "2026-12-12T10:00:00.000Z", createdAt: "2026-12-12T09:00:00.000Z", parentThreadId: LEAD, model: "gpt-test", pendingRequestCount: 2 },
    recentRuns: [{ startedAt: "2026-12-12T09:30:00.000Z" }],
    items: [{ type: "assistant_message", text: "Which glaze?\nBlue or red." }],
  })
  t3.reads.set(ENDED, { thread: { title: "An ended thread", status: "completed", updatedAt: "2026-12-11T00:00:00.000Z", parentThreadId: null, model: "gpt-old" } })
  return t3
}

const cleanup: (() => unknown)[] = []
let f: Dated
let commits: ReturnType<typeof build>
/** The fixture's name, as the server serves it. */
let repo = ""
let port = 0

beforeAll(async () => {
  Dated.at = Math.floor(Date.now() / 1000) - 3 * 3600
  f = new Dated('schema_version = 3\nslug = "t"\nbase_branch = "master"\n\n[forge]\nprovider = "github"\nremote = "forge"\nci_workflow = "ci.yml"\n')
  cleanup.push(() => f.dispose())
  commits = build(f)
  repo = basename(f.dir)
  const t3 = standIn()
  cleanup.push(() => t3.dispose())
  const dir = mkdtempSync(join(tmpdir(), "frontend-requests-"))
  cleanup.push(() => rmSync(dir, { recursive: true, force: true }))

  const gh = join(dir, "gh")
  const pull = (number: number, state: string, headRefName: string) => ({ number, state, headRefName, url: `https://forge.example/pots/kiln/pull/${number}` })
  writeFileSync(gh, `#!/bin/sh\n[ "$1 $2" = "pr list" ] || exit 1\necho '${JSON.stringify([pull(3, "MERGED", "t-plan"), pull(7, "OPEN", "t-fire")])}'\n`)
  chmodSync(gh, 0o755)
  // As if it had last looked before t-plan merged and t-next was proposed, so its first look finds both.
  mkdirSync(join(dir, "state"))
  writeFileSync(join(dir, "state/news.json"), JSON.stringify({ seen: { [repo]: { proposed: [], agreed: ["t-past"] } }, events: [] }))
  const at = (name: string) => JSON.stringify(join(dir, name))
  writeFileSync(
    join(dir, "config.toml"),
    `caller = "human"
repos = [${JSON.stringify(f.dir)}]
fetch_seconds = 3600
state = ${at("state")}
data = ${at("data")}
cards_token_file = ${at("cards-token")}
gh = ${at("gh")}
listen = ["127.0.0.1:0"]
read_origins = ["${APP}", "${WEB}"]

[[program_repos]]
path = ${JSON.stringify(f.dir)}

[t3]
command = ${JSON.stringify(t3.command)}
url = "${t3.url}"
`,
  )
  const child = Bun.spawn(["sh", "-c", TETHERED, "sh", "bun", MAIN, "--config", join(dir, "config.toml")], { env: { ...process.env, XDG_CACHE_HOME: join(dir, "cache") }, stdin: "pipe", stdout: "ignore", stderr: "pipe" })
  cleanup.push(async () => {
    child.stdin.end()
    await child.exited
  })
  let log = ""
  void (async () => {
    for await (const part of child.stderr) log += new TextDecoder().decode(part)
  })()
  // Ready once it has fetched the forge, looked for news and polled T3 Code.
  for (let ready = false; !ready; await Bun.sleep(20)) {
    if (child.exitCode !== null) throw new Error(`the server ended: ${log}`)
    port = Number(/serving on http:\/\/127\.0\.0\.1:(\d+)\n/.exec(log)?.[1] ?? 0)
    if (!port) continue
    const { body } = await send("/api/inbox")
    ready = body.t3.reachable && body.news.length > 0
  }
}, 60_000)

afterAll(async () => {
  for (const c of cleanup.splice(0).reverse()) await c()
})

/**
 * Sends the bytes the frontend's tunnel sends and reads until the server
 * closes, as `requestBytes` and `deskResponse` in its
 * apps/web/src/atelier/tunnel.ts do. A direct read adds its Origin.
 */
async function send(path: string, origin?: string) {
  const head = [`GET ${path} HTTP/1.0`, `Host: 127.0.0.1:${port}`, "Accept: application/json", ...(origin ? [`Origin: ${origin}`] : []), "Connection: close", "\r\n"].join("\r\n")
  const parts: Buffer[] = []
  await new Promise<void>((resolve, reject) => {
    const socket = connect(port, "127.0.0.1", () => socket.write(head))
    socket.on("data", (part) => parts.push(Buffer.from(part))).on("error", reject).on("close", () => resolve())
  })
  const bytes = Buffer.concat(parts)
  const end = bytes.indexOf("\r\n\r\n")
  const [status = "", ...lines] = bytes.subarray(0, end).toString("latin1").split("\r\n")
  const header = (name: string) => lines.filter((l) => l.toLowerCase().startsWith(`${name}:`)).map((l) => l.slice(name.length + 1).trim())
  const body = bytes.subarray(end + 4)
  return {
    status: Number(/^HTTP\/1\.[01] (\d{3}) /.exec(status)?.[1]),
    /** Each `Content-Length` header, and what the one there is should say. */
    length: header("content-length"),
    byteLength: String(body.length),
    allowed: header("access-control-allow-origin"),
    body: JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(body)),
  }
}

// ------------------------------------------------------ parts of the bodies

const CREATED = "2026-12-01T00:00:00Z"
const T3 = { reachable: true, age_seconds: AGE, error: null }
/** When the server fetched the forge, read where Git keeps it. */
const fetched = () => ({ remote: "forge", at: new Date(statSync(join(f.dir, ".git/FETCH_HEAD")).mtimeMs).toISOString(), error: null, every_seconds: 3600 })
/** When `commit` was made, as Git writes it. */
const madeAt = (commit: string) => f.git("show", "-s", "--format=%cI", commit)

/** An item's row: every field, as an open item that nothing holds has it, but for `more`. */
const row = (id: string, more: object = {}) => ({
  id,
  title: `Item ${id}`,
  status: "open",
  priority: "medium",
  labels: [],
  needs_human: false,
  startable: false,
  blockers: [],
  waiting_on: [],
  holder: null,
  reviewer: null,
  cannot_start: [],
  needs: [],
  branch: null,
  report_written: false,
  dropped: null,
  approved_at: null,
  started: false,
  waits_on_human: false,
  ended: null,
  next: null,
  decisions: [],
  proposal: null,
  ...more,
})
const next = (action: string, command: string, unmet: object[] = []) => ({ action, command, unmet })

const WAITS = "labelled needs-human: it waits on a human's answer"
const asks = row("t-asks", { labels: ["needs-human"], needs_human: true, cannot_start: [WAITS], waits_on_human: true, decisions: [{ by: "human", kind: "needs-human label", message: WAITS }] })
const fire = row("t-fire", {
  title: "Fire the naïve kiln",
  status: "in_review",
  priority: "high",
  labels: ["kiln"],
  blockers: [{ id: "t-done", status: "done" }],
  holder: HELD,
  reviewer: REVIEWER,
  branch: { merged: false, name: "t-fire" },
  report_written: true,
  started: true,
  next: next("review", "atelier review t-fire"),
})

/** A mission's row: every field, as an agreed mission with no item has it, but for `more`. */
const mission = (id: string, more: object = {}) => ({
  id,
  title: `Mission ${id}`,
  status: "open",
  state: "open",
  labels: [],
  lead: null,
  created_at: CREATED,
  in_progress: false,
  counts: [],
  waiting: [],
  branch: null,
  begun: false,
  ...more,
})
const planned = mission("t-plan", {
  lead: LEAD,
  in_progress: true,
  counts: [
    { status: "open", count: 4 },
    { status: "building", count: 1 },
    { status: "in_review", count: 1 },
    { status: "approved", count: 1 },
    { status: "done", count: 1 },
  ],
  waiting: ["t-asks"],
  begun: true,
})
const proposed = mission("t-next", { status: "draft", state: "proposed", counts: [{ status: "open", count: 1 }], branch: "t-next" })

/** A thread as an agent's `thread` joins it, from what the stand-in lists. */
const live = (id: string, status: string, link: string | null = `https://t3.example/threads/${encodeURIComponent(id)}`) => ({ title: `Thread ${id}`, status, provider: "codex", model: "gpt-test", link })
const agent = (identity: string, role: string, item: string | null, joined: object | null = null) => ({ identity, role, item, thread: joined })

const coldFinding = (name: string, more: object) => ({
  name,
  title: "It breaks when cold",
  recommendation: "fix_now",
  was: null,
  now: null,
  decided: null,
  settlement: null,
  text: "Recommendation: fix now\n\nA cold start throws.",
  deferred: false,
  ...more,
})

const event = (commit: string, kind: string, id: string, subject: string, more: object = {}) => ({
  commit,
  at: madeAt(commit),
  kind,
  id,
  record: "item",
  title: `Item ${id}`,
  round: null,
  verdict: null,
  subject,
  ...more,
})
const FIRE = { title: "Fire the naïve kiln" }
const fireEvents = () => [
  event(commits.resubmitted, "submitted", "t-fire", "Submit t-fire for round 2", FIRE),
  event(commits.reviewed, "review", "t-fire", "Review t-fire, round 1: changes requested", { ...FIRE, round: 1, verdict: "changes requested" }),
  event(commits.submitted, "submitted", "t-fire", "Submit t-fire", FIRE),
  event(commits.mergedDone, "merged", "t-done", "Merge t-done: Do it"),
]

const action = (commit: string, id: string, word: string, subject: string) => ({
  timestamp: new Date(madeAt(commit)).toISOString().replace(".000Z", "Z"),
  commit: commit.slice(0, 12),
  id,
  action: word,
  thread: null,
  detail: [subject],
  skips: [],
  skipped_by: null,
})

// ------------------------------------------------------------ the requests

/** What a request's path names, by the name the list gives it. */
const fill = (path: string) =>
  path
    .replace("<repo>", encodeURIComponent(repo))
    .replace("<identity>", encodeURIComponent(HELD))
    .replace("<commit>", () => commits.agreed)

/** Each request in the list's order, whether a direct read from an allowed origin may have its answer, and its body. */
const requests: readonly (readonly [path: string, direct: boolean, body: () => object])[] = [
  [
    "/api/repos",
    true,
    () => ({
      repos: [{ name: repo, path: f.git("rev-parse", "--show-toplevel"), slug: "t", identity: "forge.example/pots/kiln", base: "master", base_tip: commits.base, in_progress: 1, proposed: 1, waiting: 1, error: null, fetched: fetched() }],
      built_from: BUILT_FROM,
      caller: "human",
    }),
  ],
  [
    "/api/inbox",
    true,
    () => ({
      repos: [
        {
          repo,
          commit: commits.base,
          error: null,
          needs_human: [{ mission: "t-plan", mission_title: "Mission t-plan", items: [asks] }],
          proposed: [proposed],
          fetched: fetched(),
          threads: [
            {
              id: HELD,
              title: `Thread ${HELD}`,
              status: "waiting",
              provider: "codex",
              model: "gpt-test",
              parent: null,
              pull_requests: [{ repository: "pots/kiln", number: 7, url: "https://forge.example/pots/kiln/pull/7", state: "OPEN" }],
              link: `https://t3.example/threads/${encodeURIComponent(HELD)}`,
              updated_at: "2026-12-12T10:00:00.000Z",
              holds: [{ repo, kind: "item", id: "t-fire", role: "implementer" }],
            },
          ],
        },
      ],
      t3: T3,
      news: [
        {
          repo,
          mission: "t-plan",
          title: "Mission t-plan",
          kind: "merged",
          at: SEEN,
          link: `/r/${repo}/mission/t-plan`, // atelier-ey7h removes this line.
        },
        {
          repo,
          mission: "t-next",
          title: "Mission t-next",
          kind: "proposed",
          at: SEEN,
          link: `/r/${repo}/mission/t-next`, // atelier-ey7h removes this line.
        },
      ],
    }),
  ],
  [
    "/api/sidebar",
    true,
    () => {
      const item = (id: string, status: string, threads: object[] = [], title = `Item ${id}`) => ({ id, title, status, threads })
      const as = (role: string, identity: string) => ({ identity, role })
      return {
        repos: [
          {
            repo,
            missions: [
              { id: "t-next", title: "Mission t-next", state: "proposed", done: 0, total: 1, waiting: 0, threads: [as("planner", "planner")], items: [item("t-then", "open")] },
              {
                id: "t-plan",
                title: "Mission t-plan",
                state: "in_progress",
                done: 1,
                total: 8,
                // t-asks, and the holder of t-fire, whose thread waits.
                waiting: 2,
                threads: [as("planner", "planner"), as("lead", LEAD), as("reviewer", "thread:plan-reviewer")],
                items: [
                  item("t-asks", "open"),
                  item("t-free", "open"),
                  item("t-more", "open"),
                  item("t-wait", "open"),
                  item("t-work", "building", [as("implementer", ENDED)]),
                  item("t-fire", "in_review", [as("implementer", HELD), as("reviewer", "thread:first-reviewer"), as("reviewer", REVIEWER)], "Fire the naïve kiln"),
                  item("t-near", "approved", [as("implementer", ENDED), as("reviewer", REVIEWER)]),
                  item("t-done", "done", [as("implementer", ENDED)]),
                ],
              },
            ],
          },
        ],
      }
    },
  ],
  [
    "/api/launch?repo=<repo>",
    true,
    () => ({
      ready: [
        { id: "t-free", title: "Item t-free", priority: "medium" },
        { id: "t-lone", title: "Item t-lone", priority: "low" },
      ],
      waiting: 3,
      threads_waiting: [{ identity: HELD, title: `Thread ${HELD}` }],
      waiting_items: [
        { id: "t-next", title: "Mission t-next" },
        { id: "t-asks", title: "Item t-asks" },
      ],
      in_motion: [
        { id: "t-fire", title: "Fire the naïve kiln", stage: "in review 2", age_seconds: AGE, holder: { identity: REVIEWER, title: `Thread ${REVIEWER}` }, live: true },
        { id: "t-near", title: "Item t-near", stage: "approved, 1 fix to make", age_seconds: AGE, holder: { identity: ENDED, title: "An ended thread" }, live: false },
        { id: "t-work", title: "Item t-work", stage: "building", age_seconds: AGE, holder: { identity: ENDED, title: "An ended thread" }, live: false },
      ],
    }),
  ],
  ["/api/roadmap?repo=<repo>", true, () => ({ repo, loose: [row("t-lone", { priority: "low", startable: true, next: next("start", "atelier start t-lone") })] })],
  [
    "/api/history?repo=<repo>&days=7",
    true,
    () => {
      const MISSION = { record: "mission", title: "Mission t-plan" }
      return {
        repo,
        events: [
          event(commits.approvedNear, "review", "t-near", "Review t-near, round 1: approved with conditions", { round: 1, verdict: "approved with conditions" }),
          event(commits.submittedNear, "submitted", "t-near", "Submit t-near"),
          ...fireEvents(),
          event(commits.agreed, "merged", "t-plan", "Merge t-plan: Mission t-plan", MISSION),
          event(commits.planReviewed, "plan_review", "t-plan", "Review the plan of t-plan, round 1: changes requested", { ...MISSION, round: 1, verdict: "changes requested" }),
          event(commits.drafted, "planned", "t-plan", "Plan mission t-plan", MISSION),
        ],
      }
    },
  ],
  ["/api/history?repo=<repo>&ids=t-fire,t-done", true, () => ({ repo, events: fireEvents() })],
  ["/api/repos/<repo>/missions", true, () => ({ commit: commits.base, missions: [proposed, planned], loose: 1, fetched: fetched() })],
  [
    "/api/repos/<repo>/missions/t-plan",
    true,
    () => {
      const unmerged = "t-more is proposed on backlog/amend-t-plan: it starts once that branch merges"
      const blocked = "blocked by t-fire, which is in review"
      return {
        commit: commits.base,
        mission: planned,
        sections: [
          { heading: "Why", markdown: "Pots crack." },
          { heading: "Outcome", markdown: "Pots do not crack." },
          { heading: "Success criteria", markdown: "Ten whole pots." },
          { heading: "Scope", markdown: "One kiln." },
          { heading: "Authority", markdown: "The lead." },
        ],
        dropped: null,
        read_at: commits.base,
        pull_request: { number: 3, url: "https://forge.example/pots/kiln/pull/3", state: "MERGED" },
        round: { round: 1, reviews: [{ name: "1-aaaa", reviewer: "thread:plan-reviewer", model: null, verdict: "changes" }] },
        stop_on: null,
        can_stop: true, // atelier-ey7h removes this line.
        stop_commands: [
          "atelier start --backlog stop-t-plan",
          'atelier drop t-plan --reason "<why>"',
          'git commit -m "Drop t-plan" .atelier/missions/t-plan/mission.md',
          "atelier submit",
          "atelier merge",
        ],
        documents: [{ path: ".atelier/missions/t-plan/architecture.md", title: "How the kiln is built" }],
        items: [
          asks,
          row("t-free", { startable: true, next: next("start", "atelier start t-free") }),
          row("t-more", {
            cannot_start: [unmerged],
            branch: { merged: false, name: "backlog/amend-t-plan" },
            next: next("start", "atelier start t-more", [{ kind: "refused", resolver: "planner", decision: false, message: unmerged, reason: "proposed" }]),
            proposal: { branch: "backlog/amend-t-plan", reason: unmerged },
          }),
          row("t-wait", {
            blockers: [{ id: "t-fire", status: "in_review" }],
            waiting_on: ["t-fire"],
            cannot_start: [blocked],
            next: next("start", "atelier start t-wait", [{ kind: "blocked", resolver: "blocker", decision: false, message: blocked }]),
          }),
          row("t-work", {
            status: "building",
            holder: ENDED,
            needs: ["unticked: It works.", "the Report is not written"],
            branch: { merged: false, name: "t-work" },
            started: true,
            next: next("take over", "atelier start t-work"),
          }),
          fire,
          row("t-near", {
            status: "approved",
            approval_note: "1 fix to make",
            holder: ENDED,
            needs: ["condition 1-dddd.1 has no fix yet: It breaks when cold"],
            branch: { merged: false, name: "t-near" },
            report_written: true,
            approved_at: madeAt(commits.approvedNear),
            started: true,
            next: next("take over", "atelier start t-near"),
          }),
          row("t-done", {
            status: "done",
            holder: ENDED,
            branch: { merged: true, name: "t-done" },
            report_written: true,
            ended: { how: "merged", commit: commits.mergedDone, branch: "t-done" },
          }),
        ],
        plan_reviews: [
          {
            name: "1-aaaa",
            round: 1,
            commit: commits.drafted,
            reviewers: ["thread:plan-reviewer"],
            model: null,
            verdict: "changes",
            created_at: CREATED,
            findings: [coldFinding("1-aaaa.1", { open: false, answer: { kind: "declined", reason: "The kiln is never cold." } })],
            changed_since: [
              ...["t-asks", "t-done", "t-fire", "t-free", "t-near", "t-wait", "t-work"].map((id) => `.atelier/items/${id}/item.md`),
              ".atelier/missions/t-plan/architecture.md",
              ".atelier/missions/t-plan/mission.md",
            ],
          },
        ],
        plan_changes: [
          {
            branch: "backlog/amend-t-plan",
            amendment: true,
            round: 2,
            reviews: [],
            counted: 0,
            required: 1,
            fixed: 0,
            declined: [],
            unanswered: [],
            changed: [],
            ready: false,
            head: commits.amended,
            requirements: [
              {
                kind: "refused",
                resolver: "reviewer",
                decision: false,
                message: "the amendment of t-plan's plan on backlog/amend-t-plan has no independent verdict: a thread that is not its lead, a planner or the human runs atelier review t-plan --branch backlog/amend-t-plan",
                reason: "too few plan reviews",
              },
            ],
          },
        ],
        threads: [
          agent("planner", "planner", null),
          agent(LEAD, "lead", null, live(LEAD, "running")),
          agent("thread:plan-reviewer", "reviewer", null),
          agent("human", "decider", "t-asks"),
          agent(ENDED, "implementer", "t-work"),
          agent(HELD, "implementer", "t-fire", live(HELD, "waiting")),
          agent("thread:first-reviewer", "reviewer", "t-fire"),
          agent(REVIEWER, "reviewer", "t-fire", live(REVIEWER, "running", null)),
          agent("human", "decider", "t-fire"),
          agent(ENDED, "implementer", "t-near"),
          agent(REVIEWER, "reviewer", "t-near", live(REVIEWER, "running", null)),
          agent(ENDED, "implementer", "t-done"),
        ],
        t3: T3,
        fetched: fetched(),
      }
    },
  ],
  [
    "/api/repos/<repo>/missions/t-plan/history",
    false,
    () => ({
      commit: commits.base,
      actions: [
        action(commits.drafted, "t-plan", "plan", "Plan mission t-plan"),
        action(commits.planReviewed, "t-plan", "review", "Review the plan of t-plan, round 1: changes requested"),
        ...["t-asks", "t-done", "t-fire", "t-free", "t-near", "t-plan", "t-wait", "t-work"].map((id) => action(commits.agreed, id, "merge", "Merge t-plan: Mission t-plan")),
        action(commits.approvedDone, "t-done", "approve", "Approve t-done"),
        action(commits.submitted, "t-fire", "submit", "Submit t-fire"),
        action(commits.reviewed, "t-fire", "review", "Review t-fire, round 1: changes requested"),
        action(commits.resubmitted, "t-fire", "submit", "Submit t-fire for round 2"),
        action(commits.reviewing, "t-fire", "take", "Take the review of t-fire"),
        action(commits.started, "t-work", "change", "Change on t-work"),
        action(commits.submittedNear, "t-near", "submit", "Submit t-near"),
        action(commits.approvedNear, "t-near", "review", "Review t-near, round 1: approved with conditions"),
        ...["t-more", "t-plan"].map((id) => action(commits.amended, id, "change", "Change on backlog/amend-t-plan")),
      ],
      passed_over: [],
      fetched: fetched(),
    }),
  ],
  [
    "/api/repos/<repo>/doc?path=.atelier/missions/t-plan/architecture.md&at=<commit>",
    false,
    () => ({ commit: commits.agreed, path: ".atelier/missions/t-plan/architecture.md", markdown: "# How the kiln is built\n\nBrick, naïvely.\n" }),
  ],
  [
    "/api/repos/<repo>/items/t-fire",
    true,
    () => ({
      commit: commits.base,
      row: fire,
      mission: "t-plan",
      blocked_by: ["t-done"],
      implementers: [HELD],
      ready: null,
      trivial: null,
      caused_by: null,
      created_at: CREATED,
      read_from: "branch",
      body: `\n${fireBody(commits.submitted)}`,
      goal: "Fire it.",
      scope: "The door.",
      report: `It fires.\n\n### Responses\n\n- 1-bbbb.1: fixed in ${commits.submitted}`,
      done_when: [
        { ticked: true, text: "It fires." },
        { ticked: true, text: "It cools." },
      ],
      decisions: [{ item: "t-fire", question: "Which door?", finding: null, answer: { by: "human", text: "The left." }, outcome: null }],
      responses: [{ kind: "fixed", finding: "1-bbbb.1", commit: commits.submitted }],
      reviews: [
        {
          name: "1-bbbb",
          round: 1,
          commit: commits.submitted,
          reviewers: ["thread:first-reviewer"],
          model: null,
          verdict: "changes",
          created_at: CREATED,
          findings: [coldFinding("1-bbbb.1", { open: true })],
          changed_since: null,
        },
        { name: "2-cccc", round: 2, commit: commits.resubmitted, reviewers: [REVIEWER], model: null, verdict: null, created_at: CREATED, findings: [], changed_since: null },
      ],
      unsettled: [],
      threads: [
        agent(HELD, "implementer", null, live(HELD, "waiting")),
        agent("thread:first-reviewer", "reviewer", null),
        agent(REVIEWER, "reviewer", null, live(REVIEWER, "running", null)),
        agent("human", "decider", null),
      ],
      t3: T3,
      fetched: fetched(),
      pull_request: { number: 7, url: "https://forge.example/pots/kiln/pull/7", state: "OPEN" },
      can_answer: false, // atelier-ey7h removes this line.
    }),
  ],
  ["/api/records/t-fire", true, () => ({ repo, kind: "item", id: "t-fire", title: "Fire the naïve kiln", status: "in_review" })],
  [
    "/api/thread?id=<identity>&full=1",
    true,
    () => ({
      id: HELD,
      title: "Fire the kiln",
      status: "waiting",
      updated_at: "2026-12-12T10:00:00.000Z",
      parent: LEAD,
      model: "gpt-test",
      live: true,
      started_at: "2026-12-12T09:30:00.000Z",
      last_line: "Which glaze?",
      pending_requests: 2,
    }),
  ],
  ["/api/ties?thread=<identity>", true, () => ({ thread: HELD, ties: [{ repo, kind: "item", id: "t-fire", title: "Fire the naïve kiln", status: "in_review", role: "implementer", current: true }] })],
  ["/api/programs", false, () => ({ repos: [repo] })],
  [
    "/api/programs?repo=<repo>",
    false,
    () => ({
      repo,
      commit: commits.base,
      enabled: true,
      incomplete: false,
      programs: [
        {
          id: "p-search",
          status: "paused",
          title: "Find a sample",
          direction: "Faster search",
          currentFocus: "Measure indexing",
          rationale: "Waiting on samples",
          outcome: null,
          missions: [{ repo: "org/catalog", id: "cat-m1" }],
          questions: [{ id: "q-time", status: "open", title: "How long?", outcome: null }],
          experiments: [{ id: "e-index", status: "planned", title: "Try indexing", hypothesis: "Fewer scans", questionId: "q-time", outcome: null }],
          decisions: [{ id: "d-test", status: "decided", title: "What to measure?", questionId: "q-time", experimentIds: ["e-index"], outcome: "Measure cold starts", supersededBy: null }],
        },
      ],
    }),
  ],
  ["/api/repos/<repo>/missions?done=true", false, () => ({ commit: commits.base, missions: [mission("t-past", { status: "done", state: "done" })], loose: 0, fetched: fetched() })],
]

describe("the eighteen requests of the T3 frontend", () => {
  test.each(requests)("GET %s", async (path, direct, body) => {
    const tunnelled = await send(fill(path))
    expect(tunnelled.status).toBe(200)
    expect(tunnelled.length).toEqual([tunnelled.byteLength])
    expect(tunnelled.body).toStrictEqual(body())
    // The desktop app reads some of them directly, where there is no tunnel.
    const read = await send(fill(path), WEB)
    expect(read.status).toBe(200)
    expect(read.allowed).toEqual(direct ? [WEB] : [])
  })
})

describe("refusals, which carry the length and an error the frontend shows", () => {
  test.each([
    // What every route that is removed answers from then on.
    ["a path under /api/ that no route has", "/api/nothing", "No such route."],
    ["a record the repository does not hold", "/api/repos/<repo>/items/t-none", "No item t-none is on the base or on a branch."],
  ])("%s", async (_, path, error) => {
    const r = await send(fill(path))
    expect(r.status).toBe(404)
    expect(r.length).toEqual([r.byteLength])
    expect(r.body).toStrictEqual({ error })
  })
})
