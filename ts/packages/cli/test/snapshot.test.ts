// `atelier snapshot`: where each kind of work is in it, what is never in it,
// and that it writes nothing and fetches nothing (atelier-vkxn). The private
// examples are put together from parts, since this repository's tracked files
// may not hold one (public-files.test.ts).
import { afterEach, expect, test } from "bun:test"
import { Effect } from "effect"
import { join } from "node:path"
import { type RepositorySnapshot, SNAPSHOT_CAPS } from "@atelier/core"
import { Fixture, FORGE, itemText, missionText, projectText } from "../../core/test/fixture.ts"
import { commitOn } from "../../core/test/harness.ts"
import { UsageError, run } from "../src/main.ts"
import { kinds } from "./private-details.ts"

const ROOT = join(import.meta.dir, "../../../..")

const fixtures: Fixture[] = []
afterEach(() => {
  for (const f of fixtures.splice(0)) f.dispose()
})
function fixture(...args: ConstructorParameters<typeof Fixture>): Fixture {
  const f = new Fixture(...args)
  fixtures.push(f)
  return f
}

const printed = async (dir: string, ...args: string[]) => {
  const { out, code } = await Effect.runPromise(run(["snapshot", "--repo", dir, ...args], { T3CODE_THREAD_ID: "me", ATELIER_TRUST_EXTENSIONS: "1" }))
  expect(code).toBe(0)
  return out
}
const read = async (dir: string, ...args: string[]): Promise<RepositorySnapshot> => JSON.parse(await printed(dir, ...args))
const ids = (list: { first: readonly { id: string }[] }) => list.first.map((x) => x.id)

/** Commits what `change` writes, dated the `n`th of November 2026. */
function on(f: Fixture, n: number, change: (f: Fixture) => void) {
  change(f)
  f.git("add", "-A")
  const env = { ...process.env, GIT_AUTHOR_DATE: day(n), GIT_COMMITTER_DATE: day(n) }
  expect(Bun.spawnSync(["git", "commit", "-q", "-m", "Change records"], { cwd: f.dir, env }).exitCode).toBe(0)
}
const day = (n: number) => `2026-11-${String(n).padStart(2, "0")}T00:00:00.000Z`

/** An open mission with an item in each status, a proposed mission, finished ones, and items of each kind outside a mission. */
function everything(): Fixture {
  const f = fixture()
  on(f, 1, (x) => {
    x.mission("t-m", { lead: "a-lead" }).mission("t-quiet")
    for (const id of ["t-open", "t-building", "t-review", "t-changes", "t-approved"]) x.item(id, { mission: "t-m", priority: "low" })
    x.item("t-done", { mission: "t-m", status: "done" }).item("t-dropped", { mission: "t-m", status: "dropped" })
    x.item("t-human", { labels: ["needs-human"], priority: "high" }).item("t-human-done", { labels: ["needs-human"], status: "done" })
    x.item("t-blocked", { blocked_by: ["t-open"] }).item("t-urgent", { priority: "critical" })
    x.item("t-deferred", { status: "done" }).review("t-deferred", "1-aaaa", { round: 1, reviewer: "r", verdict: "approve", body: "## Finding 1: Later\n\nRecommendation: defer\n\nx\n" })
  })
  for (const [n, id] of ["t-f1", "t-f2", "t-f3", "t-f4"].entries()) on(f, 2 + n, (x) => x.mission(id, { status: id === "t-f3" ? "dropped" : "done" }))
  // An edit of a finished mission does not finish it again.
  on(f, 7, (x) => x.mission("t-f1", { status: "done", body: "## Why\n\nBecause, corrected.\n" }))
  const branch = (n: number, name: string, change: (f: Fixture) => void) => {
    f.git("checkout", "-q", "-b", name)
    on(f, n, change)
    f.git("checkout", "-q", "master")
  }
  const started = (status: string) => ({ mission: "t-m", priority: "low", status, implementers: ["i"] })
  branch(10, "t-building", (x) => x.item("t-building", started("building")))
  branch(12, "t-review", (x) => x.item("t-review", started("in_review")).review("t-review", "1-aaaa", { round: 1, reviewer: "r", verdict: "changes" }).review("t-review", "2-bbbb", { round: 2, reviewer: "r" }))
  branch(10, "t-changes", (x) => x.item("t-changes", started("changes_requested")).review("t-changes", "1-aaaa", { round: 1, reviewer: "r", verdict: "changes" }))
  branch(10, "t-approved", (x) => x.item("t-approved", started("approved")).review("t-approved", "1-aaaa", { round: 1, reviewer: "r", verdict: "approve" }))
  branch(11, "t-plan", (x) => x.mission("t-plan").item("t-planned", { mission: "t-plan", labels: ["needs-human"] }))
  return f
}

test("shape: each kind of work is where the schema puts it", async () => {
  const f = everything()
  const s = await read(f.dir)
  const none = { open: 0, building: 0, in_review: 0, changes_requested: 0, approved: 0, done: 0, dropped: 0 }
  expect({ ...s, generated_at: "" }).toEqual({
    schema_version: 1,
    slug: "t",
    base_branch: "master",
    revision: f.git("rev-parse", "master"),
    view: "branches",
    generated_at: "",
    last_commit_at: day(12),
    incomplete: false,
    waiting_on_human: { total: 1, first: [{ id: "t-human", title: "Item t-human", priority: "high", mission: null }] },
    missions: {
      total: 3,
      first: [
        { id: "t-m", title: "Mission t-m", state: "in_progress", has_lead: true, items: { open: 1, building: 1, in_review: 1, changes_requested: 1, approved: 1, done: 1, dropped: 1 }, last_activity_at: day(12) },
        { id: "t-plan", title: "Mission t-plan", state: "proposed", has_lead: false, items: { ...none, open: 1 }, last_activity_at: day(11) },
        { id: "t-quiet", title: "Mission t-quiet", state: "open", has_lead: false, items: none, last_activity_at: day(1) },
      ],
    },
    finished_missions: {
      total: 4,
      first: [
        { id: "t-f4", title: "Mission t-f4", state: "done", finished_at: day(5) },
        { id: "t-f3", title: "Mission t-f3", state: "dropped", finished_at: day(4) },
        { id: "t-f2", title: "Mission t-f2", state: "done", finished_at: day(3) },
      ],
    },
    in_review: { total: 1, first: [{ id: "t-review", title: "Item t-review", priority: "low", mission: "t-m", round: 2 }] },
    startable: {
      total: 2,
      first: [
        { id: "t-urgent", title: "Item t-urgent", priority: "critical", mission: null },
        { id: "t-open", title: "Item t-open", priority: "low", mission: "t-m" },
      ],
    },
    counts: { open_in_no_mission: 3, blocked: 1, unsettled_deferred_findings: 1 },
  })
  expect(Math.abs(Date.now() - Date.parse(s.generated_at))).toBeLessThan(60_000)
})

test("shape: work on a branch counts as activity, and a merge of the base into it does not count for what it brings", async () => {
  const f = everything()
  f.git("checkout", "-q", "t-building")
  on(f, 14, (x) => x.write("src/x.ts", "export {}\n"))
  f.git("checkout", "-q", "master")
  on(f, 15, (x) => x.mission("t-quiet", { lead: "another" }))
  f.git("checkout", "-q", "t-building")
  f.git("merge", "-q", "--no-edit", "master")
  f.git("checkout", "-q", "master")
  const at = new Map((await read(f.dir)).missions.first.map((m) => [m.id, m.last_activity_at]))
  expect([at.get("t-plan"), at.get("t-quiet")]).toEqual([day(11), day(15)])
  // The merge itself is a commit on the item's own branch, made now.
  expect(Date.parse(at.get("t-m")!)).toBeGreaterThan(Date.parse(day(15)))
})

test("--at reads one revision alone, and says so", async () => {
  const f = everything()
  const s = await read(f.dir, "--at", "master")
  expect([s.view, s.revision, s.last_commit_at]).toEqual(["base", f.git("rev-parse", "master"), day(7)])
  expect(s.in_review).toEqual({ total: 0, first: [] })
  expect(s.missions.first.map((m) => [m.id, m.state, m.last_activity_at])).toEqual([["t-m", "open", day(1)], ["t-quiet", "open", day(1)]])
  // A CI checkout: one commit, no branch and no base named. What its history does not say is null.
  const ci = f.dir + "-wt-ci"
  Bun.spawnSync(["git", "init", "-q", ci])
  const git = (...args: string[]) => expect(Bun.spawnSync(["git", "-C", ci, ...args]).exitCode).toBe(0)
  git("fetch", "-q", "--depth=1", `file://${f.dir}`, "master")
  git("checkout", "-q", "--detach", "FETCH_HEAD")
  const c = await read(ci, "--at", "HEAD")
  expect(c.missions.first.map((m) => [m.id, m.last_activity_at])).toEqual([["t-m", null], ["t-quiet", null]])
  expect({ ...c, generated_at: "", missions: null, finished_missions: null }).toEqual({ ...s, generated_at: "", missions: null, finished_missions: null } as never)
})

test("incomplete says that a record did not read, on the base or on a branch", async () => {
  const f = fixture()
  f.item("t-a").commit()
  expect((await read(f.dir)).incomplete).toBe(false)
  f.onBranch("t-b", (x) => x.item("t-b", { extra: "surprise: 1" }))
  const onBranch = await read(f.dir)
  expect([onBranch.incomplete, ids(onBranch.startable)]).toEqual([true, ["t-a"]])
  expect((await read(f.dir, "--at", "master")).incomplete).toBe(false)
  f.mission("t-m", { status: "nonsense" }).commit()
  expect((await read(f.dir, "--at", "master")).incomplete).toBe(true)
})

// ------------------------------------------------------- nothing private

const HOST = ["box", "tail0", "ts", "net"].join(".")
const V4 = [100, 64, 0, 1].join(".")
const UUID = "0a1b2c3d-0000-4000-8000-00000000000f"
const THREAD = `thread:delegated-task:command%3Amcp%3A${UUID}`
/** One text with every private form, each with a part `LEAK` finds. */
const HOSTILE = `Fix ${["", "home", "carol", "notes"].join("/")} on ${HOST} at ${V4}, ~/carol, file:///carol, ${["C:", "carol"].join("\\")}, \\\\nas\\carol and ${THREAD}; keep /api/history`
const CLEAN = "Fix [path] on [host] at [address], [path], [path], [path], [path] and [thread]; keep /api/history"
const LEAK = /carol|tail0|100\.64|0a1b2c3d|nas|s3cret|HIDDEN/

/** `text` with its front matter's `field`, which it has, set to `value`. */
const having = (text: string, field: string, value: string) => {
  const out = text.replace(new RegExp(`^${field}: .*$`, "m"), () => `${field}: ${JSON.stringify(value)}`)
  expect(out).not.toBe(text)
  return out
}

test("nothing private: no free text of a record, a branch, the project or a remote carries a private detail out", async () => {
  const base = `backlog-${HOST}`
  // Everything free that atelier.ts holds.
  const f = fixture(
    projectText({ base, forge: FORGE, checks: [{ name: HOSTILE, run: HOSTILE }], components: [{ name: "c", dir: "c", description: HOSTILE, review: { guidance: HOSTILE } }] }),
  )
  f.git("branch", "-m", "master", base)
  f.git("config", "atelier.base", base)
  f.git("remote", "add", "origin", `https://carol:s3cret@github.com/acme/tool.git`)
  const body = `## Goal\n\nHIDDEN ${HOSTILE}\n\n## Ready for review\n\n- [x] HIDDEN\n\n## Report\n\nHIDDEN\n\n### Responses\n\n- 1-aaaa.1: rebutted: HIDDEN ${HOSTILE}\n`
  const free = { title: HOSTILE, implementers: [THREAD, HOSTILE], body }
  const item = (id: string, spec: object = {}) => having(having(having(itemText(id, { ...free, labels: [HOSTILE], ...spec }), "created_at", HOSTILE), "caused_by", HOSTILE), "trivial", HOSTILE)
  const mission = (id: string, spec: object = {}) => having(missionText(id, { title: HOSTILE, lead: THREAD, planners: [HOSTILE], body: `## Why\n\nHIDDEN\n\n## Plan responses\n\n- 1-aaaa.1: declined: HIDDEN\n`, ...spec }), "created_at", HOSTILE)
  const at = (kind: "items" | "missions", id: string) => `.atelier/${kind}/${id}/${kind === "items" ? "item" : "mission"}.md`
  const review = { round: 1, reviewer: HOSTILE, body: `## Summary\n\nHIDDEN\n\n## Finding 1: HIDDEN ${HOSTILE}\n\nRecommendation: defer\n\nHIDDEN\n` }
  f.write(at("missions", "t-m"), mission("t-m")).write(at("missions", "t-done"), mission("t-done", { status: "done" }))
  f.write(at("items", "t-a"), item("t-a", { mission: "t-m" })).write(at("items", "t-human"), item("t-human", { labels: ["needs-human", HOSTILE] })).write(at("items", "t-r"), item("t-r"))
  f.write(at("items", "t-d"), item("t-d", { status: "done" })).review("t-d", "1-aaaa", { ...review, verdict: "approve" })
  f.commit(HOSTILE)
  f.git("branch", "t-r")
  f.git("branch", "t-plan")
  commitOn(f, "t-r", { [at("items", "t-r")]: item("t-r", { status: "in_review" }) }, HOSTILE)
  commitOn(f, "t-plan", { [at("missions", "t-plan")]: mission("t-plan"), [at("items", "t-bad")]: item("t-bad", { extra: `surprise: ${JSON.stringify(HOSTILE)}` }) }, HOSTILE)

  const out = await printed(f.dir)
  const s: RepositorySnapshot = JSON.parse(out)
  // The hostile records are in it, or the search below proves nothing.
  const titles = [s.waiting_on_human, s.missions, s.finished_missions, s.in_review, s.startable].map((l) => l.first.map((x) => x.title))
  expect(titles).toEqual([[CLEAN], [CLEAN, CLEAN], [CLEAN], [CLEAN], [CLEAN]])
  expect([s.incomplete, s.counts.unsettled_deferred_findings, s.missions.first.every((m) => m.has_lead)]).toEqual([true, 1, true])
  expect([s.base_branch, s.forge_url]).toEqual(["[host]", "https://github.com/acme/tool"])
  expect(LEAK.exec(out)).toBeNull()
  expect(out.split("\n").flatMap(kinds)).toEqual([])
  expect(out).not.toContain(f.dir)
})

test("nothing private: forge_url is left out where the remote is no page on github.com", async () => {
  const f = fixture({ forge: FORGE })
  expect(await read(f.dir)).not.toHaveProperty("forge_url")
  f.git("remote", "add", "origin", f.dir + "-origin.git")
  for (const url of [f.dir + "-origin.git", `ssh://carol@${HOST}/acme/tool.git`, `git@${V4}:acme/tool.git`, "git@work:acme/tool.git"]) {
    f.git("remote", "set-url", "origin", url)
    expect(await read(f.dir)).not.toHaveProperty("forge_url")
  }
  f.git("remote", "set-url", "origin", "git@github.com:acme/tool.git")
  expect((await read(f.dir)).forge_url).toBe("https://github.com/acme/tool")
})

test("nothing private: this repository's snapshot passes the check on its tracked files and is under 20 KB", async () => {
  const out = await printed(ROOT, "--at", "HEAD")
  const s: RepositorySnapshot = JSON.parse(out)
  expect([s.slug, s.finished_missions.first.length]).toEqual(["atelier", 3])
  expect(out.split("\n").flatMap(kinds)).toEqual([])
  expect(Buffer.byteLength(out)).toBeLessThan(20_000)
})

test("the size has a bound under the receiver's 64 KiB, however many records there are and whatever they say", async () => {
  // As long as a directory's name may be, and as many bytes a character as JSON takes.
  const id = (kind: string, n: number) => `t-${kind}${n}`.padEnd(250, "z")
  const title = "\u{1f600}".repeat(5_000)
  const f = fixture()
  for (let n = 0; n < 20; n++) {
    f.mission(id("m", n), { title, lead: "l" }).mission(id("f", n), { title, status: "done" })
    f.item(id("a", n), { title, mission: id("m", n) }).item(id("h", n), { title, mission: id("m", n), labels: ["needs-human"] })
    f.item(id("r", n), { title, mission: id("m", n) })
  }
  f.commit()
  for (let n = 0; n < 12; n++) f.onBranch(id("r", n), (x) => x.item(id("r", n), { title, status: "in_review", mission: id("m", n) }))
  const out = await printed(f.dir)
  const s: RepositorySnapshot = JSON.parse(out)
  const lists = { waiting_on_human: s.waiting_on_human, missions: s.missions, finished_missions: s.finished_missions, in_review: s.in_review, startable: s.startable }
  expect(Object.fromEntries(Object.entries(lists).map(([k, l]) => [k, l.first.length]))).toEqual(SNAPSHOT_CAPS)
  expect([s.waiting_on_human.total, s.missions.total, s.finished_missions.total, s.in_review.total]).toEqual([20, 20, 20, 12])
  expect(Buffer.byteLength(out)).toBeLessThan(60_000)
}, 60_000)

// --------------------------------------------------------------- a read

test("it changes nothing in the repository, and takes no argument", async () => {
  const f = everything()
  const state = () => [f.git("for-each-ref"), f.git("status", "--porcelain"), f.git("config", "--local", "--list"), [...new Bun.Glob("**/*").scanSync({ cwd: join(f.dir, ".git"), dot: true })].sort()]
  const before = state()
  await printed(f.dir)
  await printed(f.dir, "--at", "t-review", "--json")
  expect(state()).toEqual(before)
  const r = await Effect.runPromise(Effect.result(run(["snapshot", "t-m", "--repo", f.dir], {})))
  expect(r._tag === "Failure" && r.failure instanceof UsageError).toBe(true)
})

test("it fetches nothing: a partial clone that lacks the records fails, and one that lacks only older texts is read, those of an open mission without effect", async () => {
  const f = fixture()
  on(f, 1, (x) => x.mission("t-m", { status: "done" }).mission("t-open"))
  const older = f.git("rev-parse", "HEAD:.atelier/missions/t-m/mission.md")
  on(f, 2, (x) => x.mission("t-m", { status: "done", body: "## Why\n\nCorrected.\n" }).mission("t-open", { body: "## Why\n\nCorrected.\n" }))
  f.git("config", "uploadpack.allowFilter", "true")
  const clone = f.dir + "-wt-partial"
  expect(Bun.spawnSync(["git", "clone", "-q", "--no-checkout", "--filter=blob:none", `file://${f.dir}`, clone]).exitCode).toBe(0)
  const lacking = () => Bun.spawnSync(["git", "-C", clone, "rev-list", "--objects", "--all", "--missing=print"]).stdout.toString().split("\n").filter((l) => l.startsWith("?")).length
  const ask = async (command: string) => (await Effect.runPromise(Effect.result(run([command, "--repo", clone], { ATELIER_TRUST_EXTENSIONS: "1" }))))._tag
  const all = lacking()
  expect([await ask("snapshot"), lacking()]).toEqual(["Failure", all])
  // `status` fetches what it reads: the records as they stand.
  expect([await ask("status"), lacking()]).toEqual(["Success", 2])
  expect((await read(clone)).finished_missions.first.map((m) => m.finished_at)).toEqual([day(2)])
  expect(lacking()).toBe(2)
  // With the finished mission's older text here, the open one's is not missed.
  expect(Bun.spawnSync(["git", "-C", clone, "cat-file", "-e", older]).exitCode).toBe(0)
  expect(lacking()).toBe(1)
  expect((await read(clone)).finished_missions.first.map((m) => m.finished_at)).toEqual([day(1)])
  expect(lacking()).toBe(1)
})
