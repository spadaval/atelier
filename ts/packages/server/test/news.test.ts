// News of a proposed or merged plan: kept in `<state>/news.json`, sent through `[notify]`, never told on a first look and
// never told twice across a restart. Ported from the Rust `news.rs` test,
// and run through the Desk over real Git repositories.
import { afterEach, describe, expect, test } from "bun:test"
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Fixture } from "../../core/test/fixture.ts"
import type * as Api from "../src/api.ts"
import { parseConfig } from "../src/config.ts"
import type { Forge } from "../src/forge.ts"
import { News, type Seen } from "../src/news.ts"
import { Desk } from "../src/server.ts"

const cleanup: (() => void)[] = []
afterEach(() => {
  for (const c of cleanup.splice(0)) c()
})

function temp(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  cleanup.push(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}

/** A `[notify] command` that appends how many arguments it got, and those, to `sent`, one line each time. */
const notifier = (sent: string) => ["sh", "-c", `printf '%s|%s|%s\\n' "$#" "$1" "$2" >> '${sent}'`, "notify"]
const lines = (sent: string) => {
  try {
    return readFileSync(sent, "utf8").trim().split("\n").filter(Boolean)
  } catch {
    return []
  }
}
const seen = (id: string, proposed: boolean, agreed: boolean): Seen => ({ id, title: `Mission ${id}`, proposed, agreed })

describe("news", () => {
  test("a plan is news when proposed and when merged, and never twice", async () => {
    const dir = temp("news-")
    const path = join(dir, "news.json")
    const sent = join(dir, "sent")
    let news = new News(path, notifier(sent))
    // The first look remembers and tells nothing.
    expect(await news.observe("demo", [seen("demo-old1", true, false)])).toEqual([])
    const proposed = await news.observe("demo", [seen("demo-old1", true, false), seen("demo-new1", true, false)])
    expect(proposed).toEqual([{ repo: "demo", mission: "demo-new1", title: "Mission demo-new1", kind: "proposed", at: expect.any(String) }])
    // A restart reads what was seen.
    news = new News(path, notifier(sent))
    expect(await news.observe("demo", [seen("demo-old1", true, false), seen("demo-new1", true, false)])).toEqual([])
    const merged = await news.observe("demo", [seen("demo-old1", true, false), seen("demo-new1", false, true)])
    expect(merged.map((e) => [e.mission, e.kind])).toEqual([["demo-new1", "merged"]])
    // A plan that leaves the proposed without merging is no news.
    expect(await news.observe("demo", [seen("demo-new1", false, true)])).toEqual([])
    // A plan proposed and merged between two looks is news that it merged, as is one merged while the Desk was down.
    const quick = await news.observe("demo", [seen("demo-new1", false, true), seen("demo-new2", false, true)])
    expect(quick.map((e) => [e.mission, e.kind])).toEqual([["demo-new2", "merged"]])
    expect(news.recent().map((e) => [e.mission, e.kind])).toEqual([
      ["demo-new2", "merged"],
      ["demo-new1", "merged"],
      ["demo-new1", "proposed"],
    ])
    // The command gets a title and a line of text, and no third argument.
    expect(lines(sent)).toEqual([
      "2|Plan proposed: Mission demo-new1|Mission demo-new1 in demo is proposed and under plan review. It merges once two reviewers have given a verdict and its planner has answered their findings.",
      "2|Plan merged: Mission demo-new1|Mission demo-new1 in demo has merged: its plan is agreed and its items can start.",
      "2|Plan merged: Mission demo-new2|Mission demo-new2 in demo has merged: its plan is agreed and its items can start.",
    ])
    // The file holds each repository's proposed and agreed IDs, sorted, and the events newest first.
    const kept = JSON.parse(readFileSync(path, "utf8"))
    expect(kept.seen).toEqual({ demo: { proposed: [], agreed: ["demo-new1", "demo-new2"] } })
    expect(kept.events.map((e: { mission: string }) => e.mission)).toEqual(["demo-new2", "demo-new1", "demo-new1"])
  })

  test("a repository named like an object's own keys is observed, told and kept like any other", async () => {
    for (const repo of ["constructor", "toString", "__proto__"]) {
      const dir = temp("news-")
      const path = join(dir, "news.json")
      let news = new News(path, null)
      expect(await news.observe(repo, [seen("t-m1", true, false)])).toEqual([])
      expect((await news.observe(repo, [seen("t-m1", true, false), seen("t-m2", true, false)])).map((e) => [e.mission, e.kind])).toEqual([["t-m2", "proposed"]])
      news = new News(path, null)
      expect(await news.observe(repo, [seen("t-m1", true, false), seen("t-m2", true, false)])).toEqual([])
      expect((await news.observe(repo, [seen("t-m1", true, false), seen("t-m2", false, true)])).map((e) => [e.mission, e.kind])).toEqual([["t-m2", "merged"]])
      const kept = JSON.parse(readFileSync(path, "utf8"))
      expect(Object.keys(kept.seen)).toEqual([repo])
      expect(kept.seen[repo]).toEqual({ proposed: ["t-m1"], agreed: ["t-m2"] })
    }
  })

  test("a news.json from an earlier build, with a link in each event, is read, told of nothing twice, and written back without them", async () => {
    const dir = temp("news-")
    const path = join(dir, "news.json")
    const sent = join(dir, "sent")
    const old = { repo: "demo", mission: "demo-p1", title: "Mission demo-p1", kind: "proposed", at: "2026-12-26T09:00:00.000Z" }
    writeFileSync(path, JSON.stringify({ seen: { demo: { proposed: ["demo-p1"], agreed: [] } }, events: [{ ...old, link: "http://desk:3780/r/demo/mission/demo-p1" }] }))
    const news = new News(path, notifier(sent))
    expect(news.recent()).toEqual([old as Api.NewsEvent])
    expect(await news.observe("demo", [seen("demo-p1", true, false)])).toEqual([])
    expect(lines(sent)).toEqual([])
    await news.observe("demo", [seen("demo-p1", false, true)])
    expect(lines(sent)).toHaveLength(1)
    const written = JSON.parse(readFileSync(path, "utf8")).events
    expect(written).toEqual([{ ...old, kind: "merged", at: expect.any(String) }, old])
  })

  test("a notify command that fails is logged, and the news stays", async () => {
    const news = new News(null, ["sh", "-c", "echo mail is down >&2; exit 3"])
    const logged: string[] = []
    const error = console.error
    console.error = (...a: unknown[]) => void logged.push(a.join(" "))
    try {
      await news.observe("demo", [])
      expect(await news.observe("demo", [seen("demo-p1", true, false)])).toHaveLength(1)
    } finally {
      console.error = error
    }
    expect(logged).toEqual(["atelier-server: the notify command failed for demo demo-p1: mail is down"])
    expect(news.recent()).toHaveLength(1)
  })
})

describe("the Desk's news", () => {
  const forge: Forge = { listPullRequests: async () => [], checks: async () => [] }

  function fixture(): Fixture {
    const f = new Fixture()
    cleanup.push(() => f.dispose())
    f.mission("t-m1", { lead: "lead" }).commit("Plan t-m1")
    return f
  }

  function desk(f: Fixture, state: string, sent: string): Desk {
    return new Desk(parseConfig({ caller: "human", repos: [f.dir], fetch_seconds: 0, state, notify: { command: notifier(sent) } }, "/nowhere/desk.toml"), { forge, builtFrom: "test" })
  }

  async function news(d: Desk) {
    const inbox = (await (await d.handle(new Request("http://localhost/api/inbox", { headers: { host: "localhost" } }))).json()) as { news: { mission: string; kind: string }[] }
    return inbox.news.map((e) => [e.mission, e.kind])
  }

  test("starting tells nothing, a proposal and its merge are told once each, and a restart tells nothing twice", async () => {
    const f = fixture()
    const state = temp("desk-state-")
    const sent = join(state, "sent")
    let d = desk(f, state, sent)
    await d.fetchAll()
    expect(await news(d)).toEqual([])
    f.git("checkout", "-q", "-b", "t-p9")
    f.mission("t-p9", { status: "draft" }).commit("Propose t-p9")
    f.git("checkout", "-q", "master")
    await d.fetchAll()
    await d.fetchAll()
    expect(await news(d)).toEqual([["t-p9", "proposed"]])
    expect(lines(sent)).toHaveLength(1)

    d = desk(f, state, sent)
    await d.fetchAll()
    expect(lines(sent)).toHaveLength(1)
    expect(await news(d)).toEqual([["t-p9", "proposed"]])

    f.merge("t-p9")
    await d.fetchAll()
    expect(await news(d)).toEqual([
      ["t-p9", "merged"],
      ["t-p9", "proposed"],
    ])
    expect(lines(sent)).toHaveLength(2)
  })

  test("a repository with a record that does not read is not looked at, so the record reading again is no news", async () => {
    const f = fixture()
    const state = temp("desk-state-")
    const sent = join(state, "sent")
    const d = desk(f, state, sent)
    await d.fetchAll()
    const good = readFileSync(join(f.dir, ".atelier/missions/t-m1/mission.md"), "utf8")
    f.write(".atelier/missions/t-m1/mission.md", "---\nnot: a record\n---\n").commit("Break t-m1")
    await d.fetchAll()
    f.write(".atelier/missions/t-m1/mission.md", good).commit("Mend t-m1")
    await d.fetchAll()
    expect(await news(d)).toEqual([])
    expect(lines(sent)).toEqual([])
  })
})
