// The response types in desk/src/api/ are the contract between this service
// and its clients, the Desk app and the T3 Code fork. The service is
// typed against them, but a type check of the code cannot see a value that
// reaches JSON through a cast, a spread or `any`. This test reads every route
// the clients use from a repository with something on each page, and posts
// each kind of answer an action and a session give, then writes each JSON
// answer as a literal of its declared type, and type-checks that file:
// a missing field, a field of the wrong type, or a field the types do not
// declare (TypeScript's excess property check on literals) fails it.
import { afterAll, describe, expect, test } from "bun:test"
import { HUMAN, rollupChecks } from "@atelier/core"
import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { basename, join, resolve } from "node:path"
import { Fixture, itemText } from "../../core/test/fixture.ts"
import { FakeGitHub } from "../../delivery/test/fake-forge.ts"
import { parseConfig } from "../src/config.ts"
import type { LibraryRequest as ApiLibraryRequest } from "../src/api.ts"
import { type Forge, GitHubForge, forgeWrites } from "../src/forge.ts"
import { APP_HEADER, Desk } from "../src/server.ts"
import { publishPrograms } from "./program-fixture.ts"
import { LinkFixture } from "../../../examples/project-links/fixture.ts"
import { PrivateNotesFixture } from "../../../examples/private-notes/fixture.ts"
import { StandIn, thread } from "./t3-stand-in.ts"

// The served repository's forge is a bare remote reached as GitHub's; no URL reaches GitHub itself.
process.env.GIT_CONFIG_COUNT = "1"
process.env.GIT_CONFIG_KEY_0 = "url./nonexistent/github/.insteadOf"
process.env.GIT_CONFIG_VALUE_0 = "https://github.com/"

const TS = resolve(import.meta.dir, "../../..")
const API = resolve(TS, "packages/desk/src/api.ts")

const scratch: string[] = []
const fixtures: Fixture[] = []
const standIns: StandIn[] = []
afterAll(() => {
  for (const t of standIns.splice(0)) t.dispose()
  for (const f of fixtures.splice(0)) f.dispose()
  for (const dir of scratch.splice(0)) rmSync(dir, { recursive: true, force: true })
})

const plan = "## Why\n\nBecause.\n\n## Outcome\n\nDone.\n\n## Success criteria\n\nIt works.\n\n## Scope\n\nSmall.\n\n## Authority\n\nThe lead.\n"
const ticked = "## Goal\n\nDo it.\n\n## Ready for review\n\n- [x] It works.\n\n## Report\n\nIt works.\n"
const finding = "## Summary\n\nNearly.\n\n## Finding 1: It breaks on empty input\n\nRecommendation: fix now\n\nAn empty list throws.\n"

/**
 * A repository with something on every page: a mission with an item in
 * review, one blocked, one merged through its own branch and one readied by
 * the Rust tool's `ready`; an item waiting on a human; an item proposed on a
 * backlog branch; and a proposed plan with a review and a go-ahead.
 */
function repository(): Fixture {
  const f = new Fixture()
  fixtures.push(f)
  f.mission("t-m1", { lead: "lead", body: plan })
    .item("t-a1", { mission: "t-m1" })
    .item("t-b2", { mission: "t-m1", blocked_by: ["t-a1"] })
    .item("t-e5", { mission: "t-m1" })
    .item("t-h3", { labels: ["needs-human"], body: "## Goal\n\nAsk.\n\n## Decisions\n\n### Which colour?\n\nAnswer by human: Blue.\n\n## Ready for review\n\n- [ ] Asked.\n" })
    .commit("Plan t-m1")
  f.write(".atelier/items/t-r6/item.md", itemText("t-r6", { mission: "t-m1" }).replace("ready: null", "ready:\n  by: human\n  at: 2026-11-09T01:04:26.826682230Z")).commit("File t-r6")
  f.git("checkout", "-q", "-b", "t-e5")
  f.item("t-e5", { mission: "t-m1", status: "approved", implementers: ["impl"], body: ticked }).commit("Approve t-e5")
  f.git("checkout", "-q", "master")
  f.git("merge", "-q", "--no-ff", "-m", "Merge t-e5: Do it\n\nAtelier-Merge: t-e5", "t-e5")
  f.git("checkout", "-q", "-b", "t-a1")
  f.item("t-a1", { mission: "t-m1", status: "in_review", implementers: ["impl"], body: ticked }).commit("Submit t-a1")
  f.review("t-a1", "1-r1vw", { round: 1, reviewer: "rev", verdict: "changes", body: finding }).commit("Review t-a1")
  f.git("checkout", "-q", "master")
  f.onBranch("backlog/file-t-n5", (x) => x.item("t-n5", { mission: "t-m1" }))
  f.git("checkout", "-q", "-b", "t-p9")
  f.mission("t-p9", { status: "draft", body: plan }).item("t-q8", { mission: "t-p9" }).commit("Propose t-p9")
  const tip = f.git("rev-parse", "HEAD")
  f.mission("t-p9", { status: "draft", body: `${plan}\n## Authorization\n\n- Go-ahead from human for the plan at ${tip}, 2026-12-11T00:00:00Z: go\n` })
    .planReview("t-p9", "1-aaaa", { round: 1, reviewer: "rev1", verdict: "changes", body: finding })
    .commit("Review t-p9")
  f.git("checkout", "-q", "master")
  return f
}

const forge: Forge = { listPullRequests: async () => [], checks: async () => [] }

async function get(d: Desk, path: string): Promise<{ status: number; body: unknown }> {
  const r = await d.handle(new Request(`http://localhost${path}`, { headers: { host: "localhost:3780" } }), "127.0.0.1")
  return { status: r.status, body: await r.json() }
}

async function post(d: Desk, body: unknown, path = "/api/action"): Promise<{ status: number; body: unknown }> {
  const r = await d.handle(new Request(`http://localhost${path}`, { method: "POST", headers: { host: "localhost:3780", [APP_HEADER]: "1", "content-type": "application/json" }, body: JSON.stringify(body) }))
  return { status: r.status, body: await r.json() }
}

function temp(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  scratch.push(dir)
  return dir
}

/** Every route the clients read, with the type each answer has. */
function routes(repo: string): [string, string][] {
  const r = encodeURIComponent(repo)
  return [
    ["/api/repos", "ReposResponse"],
    ["/api/programs", "ProgramReposResponse"],
    [`/api/programs?repo=${r}`, "ProgramsResponse"],
    ["/api/embed", "EmbedResponse"],
    [`/api/repos/${r}/missions`, "MissionsResponse"],
    [`/api/repos/${r}/missions?done=true`, "MissionsResponse"],
    [`/api/repos/${r}/missions/t-m1`, "MissionPage"],
    [`/api/repos/${r}/missions/t-p9`, "MissionPage"],
    [`/api/repos/${r}/missions/t-m1/history`, "MissionHistoryResponse"],
    [`/api/repos/${r}/items/t-a1`, "ItemPage"],
    [`/api/repos/${r}/items/t-b2`, "ItemPage"],
    [`/api/repos/${r}/items/t-e5`, "ItemPage"],
    [`/api/repos/${r}/items/t-h3`, "ItemPage"],
    [`/api/repos/${r}/items/t-n5`, "ItemPage"],
    [`/api/repos/${r}/items/t-r6`, "ItemPage"],
    [`/api/repos/${r}/doc?path=.atelier/missions/t-m1/mission.md`, "DocResponse"],
    ["/api/records/t-a1", "RecordName"],
    ["/api/inbox", "InboxResponse"],
    ["/api/sidebar", "SidebarResponse"],
    ["/api/threads", "ThreadsResponse"],
    ["/api/ties?thread=impl", "TiesResponse"],
    [`/api/launch?repo=${r}`, "LaunchResponse"],
    [`/api/history?repo=${r}`, "HistoryResponse"],
    [`/api/history?repo=${r}&ids=t-a1,t-e5`, "HistoryResponse"],
    [`/api/roadmap?repo=${r}`, "RoadmapResponse"],
    ["/api/proposed", "ProposedResponse"],
    ["/api/motion", "MotionResponse"],
    ["/api/disputed", "DisputedResponse"],
    [`/api/repos/${r}/missions/t-x0`, "ApiError"],
  ]
}

/** Type-checks `answers` as literals of their types; the compiler's output, empty when they hold. */
function typecheck(answers: { path: string; type: string; body: unknown }[]): string {
  const dir = temp("desk-contract-")
  const lines = [`import type * as Api from ${JSON.stringify(API)}`, ...answers.map((a, i) => `// ${a.path}\nexport const answer${i}: Api.${a.type} = ${JSON.stringify(a.body, null, 1)}`)]
  writeFileSync(join(dir, "answers.ts"), lines.join("\n\n") + "\n")
  writeFileSync(
    join(dir, "tsconfig.json"),
    JSON.stringify({ extends: join(TS, "tsconfig.json"), compilerOptions: { types: [], noEmit: true }, include: [], files: [join(dir, "answers.ts")] }),
  )
  const run = Bun.spawnSync([join(TS, "node_modules/.bin/tsc"), "-p", join(dir, "tsconfig.json")], { cwd: TS, stdout: "pipe", stderr: "pipe" })
  return (run.stdout.toString() + run.stderr.toString()).trim()
}

describe("the service's answers and desk/src/api/", () => {
  const privateTest = process.platform === "linux" ? test : test.skip
  privateTest("private requests and live literals match the independent client contract", async () => {
    const f = new PrivateNotesFixture()
    try {
      const d = new Desk(parseConfig({ caller: "human", private_notes_file: f.grants }, join(f.outside, "desk.toml")), { forge, builtFrom: "test" })
      const answers: { path: string; type: string; body: unknown }[] = []
      const send = async (input: unknown, type: string, status: number) => {
        answers.push({ path: "Private request", type: "PrivateNotesRequest", body: input })
        const r = await d.handle(new Request("http://localhost/api/private-notes", { method: "POST", headers: { host: "localhost", "content-type": "application/json" }, body: JSON.stringify(input) }), "127.0.0.1")
        expect(r.status).toBe(status)
        const body = await r.json()
        answers.push({ path: "Private response", type, body })
        return body
      }
      const proof = { root: f.radio, key: f.keys[0] }
      const result = await send({ op: "search", ...proof, query: "amber" }, "PrivateNotesSearchResponse", 200) as { hits: { path: string; digest: string }[] }
      await send({ op: "open", ...proof, path: result.hits[0]!.path, digest: result.hits[0]!.digest }, "PrivateNotesOpenResponse", 200)
      await send({ op: "search", ...proof, key: f.keys[1], query: "amber" }, "PrivateNotesFailure", 404)
      await send({ op: "search", ...proof, query: "\n" }, "PrivateNotesFailure", 400)
      await send({ op: "open", ...proof, path: "Absent.md", digest: "a".repeat(64) }, "PrivateNotesFailure", 409)
      expect(typecheck(answers)).toBe("")
    } finally { f.dispose() }
  }, 30000)

  test("Library requests and live response literals match the independent client contract", async () => {
    const f = new LinkFixture()
    try {
      const d = new Desk(parseConfig({ caller: "human", library_sources: f.sources }, join(f.outside, "desk.toml")), { forge, builtFrom: "test" })
      const address = "atelier://kite/docs/Power%20plan.md"
      const expectedCommit = f.git(f.radio, "rev-parse", "HEAD")
      const requests: ApiLibraryRequest[] = [
        { operation: "sources" }, { operation: "search", query: "spare", mode: "text" },
        { operation: "open", address, expectedCommit }, { operation: "follow", address, expectedCommit, href: "#dusk" },
        { operation: "backlinks", address }, { operation: "open", address: "atelier://unknown/Return.md" },
      ]
      const answers: { path: string; type: string; body: unknown }[] = requests.map((body) => ({ path: "Library request", type: "LibraryRequest", body }))
      for (const input of requests) {
        const r = await d.handle(new Request("http://localhost/api/library", { method: "POST", headers: { host: "localhost", "content-type": "application/json" }, body: JSON.stringify(input) }), "127.0.0.1")
        expect(r.status).toBe(200)
        const type = input.operation === "sources" ? "LibrarySourcesResponse" : ["search", "backlinks"].includes(input.operation) ? "LibraryScanResponse" : "LibraryDocumentResponse"
        answers.push({ path: "Library " + input.operation, type, body: await r.json() })
      }
      const refused = await d.handle(new Request("http://localhost/api/library", { headers: { host: "localhost" } }), "127.0.0.1")
      answers.push({ path: "Library transport refusal", type: "LibraryResponse", body: await refused.json() })
      expect(typecheck(answers)).toBe("")
    } finally { f.dispose() }
  }, 30000)

  test(
    "every route's answer is a value of its declared type, and a stop's answer and refusal too",
    async () => {
      const f = repository()
      publishPrograms(f)
      const repo = basename(f.dir)
      const d = new Desk(parseConfig({ caller: "human", repos: [f.dir], program_repos: [{ path: f.dir }], fetch_seconds: 0 }, "/nowhere/desk.toml"), { forge, builtFrom: "test" })
      const answers: { path: string; type: string; body: unknown }[] = []
      for (const [path, type] of routes(repo)) {
        const { status, body } = await get(d, path)
        expect([path, status]).toEqual([path, type === "ApiError" ? 404 : 200])
        answers.push({ path, type, body })
      }
      // A stop the service cannot publish (no forge remote) is refused with an answer, and a malformed action with an error.
      const refused = await post(d, { action: "stop", repo, id: "t-p9", reason: "Not now." })
      answers.push({ path: "POST /api/action stop", type: "ActionResponse", body: refused.body })
      const malformed = await post(d, { action: "stop", repo })
      answers.push({ path: "POST /api/action, no id", type: "ApiError", body: malformed.body })
      // The fixture reaches the fields a field-by-field check could miss.
      const page = answers.find((a) => a.path.endsWith("/items/t-r6"))!.body as { ready: unknown }
      expect(page.ready).toEqual({ by: "human", at: "2026-11-09T01:04:26.826682230Z" })
      expect(typecheck(answers)).toBe("")
    },
    120_000,
  )

  test(
    "an action done and one core refuses, a pull request's checks, a thread and a session are values of their declared types",
    async () => {
      // A served repository whose forge holds proposed plans t-p9, which the human reviewed, and t-p8, with its pull request open.
      const f = Fixture.withOrigin()
      fixtures.push(f)
      const gh = new FakeGitHub(f.dir + "-origin.git")
      f.git("remote", "set-url", "origin", gh.url)
      f.git("config", `url.${gh.bare}.insteadOf`, gh.url)
      f.mission("t-m1", { lead: "lead", body: plan }).commit("Plan t-m1")
      f.git("push", "-q", "origin", "master")
      f.onBranch("t-p9", (x) => x.mission("t-p9", { body: plan }).planReview("t-p9", "1-h1vw", { round: 1, reviewer: HUMAN, verdict: "approve" }))
      f.onBranch("t-p8", (x) => x.mission("t-p8", { body: plan }))
      f.git("push", "-q", "origin", "t-p9", "t-p8")
      f.git("fetch", "-q", "origin")
      gh.open("t-p8")
      // T3 Code knows one thread, and a project rooted at the repository.
      const t3 = new StandIn()
      standIns.push(t3)
      t3.threads = [thread("impl", "running", { pullRequests: [{ repository: "o/r", number: 7, url: "https://forge/7", state: "OPEN" }] })]
      const link = join(t3.dir, "checkout")
      symlinkSync(f.dir, link)
      t3.projects = [{ id: "p-repo", workspaceRoot: link, deletedAt: null }]
      const forge: Forge = {
        listPullRequests: async () => [],
        checks: async () => rollupChecks({ statusCheckRollup: [{ name: "ts", conclusion: "SUCCESS" }, { context: "extension", state: "PENDING" }] }),
        writes: forgeWrites(new GitHubForge(gh.transport)),
      }
      const config = parseConfig({ caller: "ada", repos: [f.dir], fetch_seconds: 0, state: temp("desk-state-"), t3: { command: t3.command, url: t3.url } }, "/nowhere/desk.toml")
      const d = new Desk(config, { forge, builtFrom: "test" })
      try {
        const repo = basename(f.dir)
        const answers: { path: string; type: string; body: unknown }[] = []
        const refused = await post(d, { action: "authorize", repo, id: "t-p9", commit: f.git("rev-parse", "t-p9"), direction: "Yes." })
        expect(refused.body).toMatchObject({ result: "refused", conditions: [{ kind: "refused", reason: "self review" }] })
        answers.push({ path: "POST /api/action authorize, refused by core", type: "ActionResponse", body: refused.body })
        const done = await post(d, { action: "stop", repo, id: "t-p8", reason: "Not now." })
        expect(done.body).toMatchObject({ result: "done" })
        answers.push({ path: "POST /api/action stop, done", type: "ActionResponse", body: done.body })
        for (const [path, type] of [
          [`/api/checks?repo=${encodeURIComponent(repo)}&pr=1`, "ChecksResponse"],
          ["/api/thread?id=impl", "ThreadInfo"],
          ["/api/thread?id=impl&full=1", "ThreadInfo"],
        ] as const) {
          const { status, body } = await get(d, path)
          expect([path, status]).toEqual([path, 200])
          answers.push({ path, type, body })
        }
        const session = await post(d, { repo, mission: "t-m1" }, "/api/sessions")
        expect(session.body).toMatchObject({ result: "started" })
        answers.push({ path: "POST /api/sessions, started", type: "SessionResponse", body: session.body })
        const sessionRefused = await post(d, { repo, mission: "t-x0" }, "/api/sessions")
        answers.push({ path: "POST /api/sessions, unknown mission", type: "ApiError", body: sessionRefused.body })
        expect(typecheck(answers)).toBe("")
      } finally {
        await d.threads.close()
      }
    },
    120_000,
  )

  test(
    "a field the types do not declare, one they declare missing, and one of the wrong type each fail",
    async () => {
      const f = repository()
      const d = new Desk(parseConfig({ caller: "human", repos: [f.dir], fetch_seconds: 0 }, "/nowhere/desk.toml"), { forge, builtFrom: "test" })
      const page = (await get(d, `/api/repos/${encodeURIComponent(basename(f.dir))}/items/t-a1`)).body as { row: Record<string, unknown> }
      const extra = { ...page, row: { ...page.row, guessed: true } }
      const { started: _, ...rest } = page.row
      const missing = { ...page, row: rest }
      const wrong = { ...page, row: { ...page.row, started: "yes" } }
      const out = typecheck([
        { path: "extra", type: "ItemPage", body: extra },
        { path: "missing", type: "ItemPage", body: missing },
        { path: "wrong", type: "ItemPage", body: wrong },
      ])
      expect(out).toContain("'\"guessed\"' does not exist in type 'ItemRow'")
      expect(out).toContain("Property 'started' is missing")
      expect(out).toContain("Type 'string' is not assignable to type 'boolean'")
    },
    120_000,
  )
})
