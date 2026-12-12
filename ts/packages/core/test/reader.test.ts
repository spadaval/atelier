import { afterEach, describe, expect, test } from "bun:test"
import { Effect } from "effect"
import { Work, openRepository, identity, checklist, parseConfig, parseItem, parseReview, unfencedLines } from "../src/index.ts"
import { Fixture, itemText, missionText } from "./fixture.ts"

const fixtures: Fixture[] = []
afterEach(() => {
  for (const f of fixtures.splice(0)) f.dispose()
})
function fixture(origin = false) {
  const f = origin ? Fixture.withOrigin() : new Fixture()
  fixtures.push(f)
  return f
}
async function work(f: Fixture, at?: string) {
  return new Work(await Effect.runPromise(openRepository(f.dir, at === undefined ? {} : { at })))
}
const entry = async (f: Fixture, id: string, caller = "someone") => (await work(f)).entry(id, caller)!

const IMPL = "impl-thread"
const REVIEWER = "review-thread"
const LEAD = "lead-thread"
const ticked = "## Goal\n\nDo it.\n\n## Ready for review\n\n- [x] It works.\n\n## Report\n\nIt works.\n"

describe("records", () => {
  test("a legacy Done when checklist reads, with wrapped lines, and Ready for review wins when both exist", () => {
    const body = "## Done when\n\n- [x] one\n  continues here\n- [ ] two\n```\n- [ ] fenced\n```\n"
    expect(checklist(body)).toEqual([
      { ticked: true, text: "one continues here" },
      { ticked: false, text: "two" },
    ])
    expect(checklist("## Done when\n\n- [ ] old\n\n## Ready for review\n\n- [x] new\n")).toEqual([{ ticked: true, text: "new" }])
  })

  test("a plain scalar that YAML would read as a number stays its text, as serde reads it, but for a numeric field", () => {
    const review = (commit: string) =>
      `---\nschema: atelier.review\nschema_version: 3\nround: 2\ncommit: ${commit}\nreviewers:\n- 1234\nmodel: null\nverdict: approve\ncreated_at: 2026-01-01T00:00:00Z\n---\nbody`
    for (const commit of ["0".repeat(40), "1234567e" + "0".repeat(32), "true"]) {
      const r = parseReview("x/reviews/2-abcd.md", review(commit))
      expect(r.commit).toBe(commit)
      expect(r.round).toBe(2)
      expect(r.reviewers).toEqual(["1234"])
    }
    expect(() => parseReview("x/reviews/2-abcd.md", review("a").replace("round: 2", "round: two"))).toThrow()
  })

  test("draft and ready read as open, and an unknown field is refused", () => {
    const text = (status: string, extra = "") =>
      `---\nschema: atelier.item\nschema_version: 3\nid: t-a\ntitle: A\nstatus: ${status}\nmission: null\nlabels: []\npriority: low\nblocked_by: []\nimplementers: []\ncreated_at: 2026-01-01T00:00:00Z${extra}\n---\nbody`
    expect(parseItem("x", text("draft")).status).toBe("open")
    expect(parseItem("x", text("ready")).writtenStatus).toBe("ready")
    expect(() => parseItem("x", text("open", "\nsurprise: 1"))).toThrow()
    expect(() => parseItem("x", text("shipped"))).toThrow()
  })

  test("a schema version is the integer 3, as the Rust tool reads it, in the configuration and in front matter", () => {
    const config = (version: string) => `${version}slug = "t"\nbase_branch = "main"\n`
    expect(parseConfig("c", config("schema_version = 3\n")).baseBranch).toBe("main")
    expect(parseConfig("c", config("schema_version = 3 # the format\n")).baseBranch).toBe("main")
    for (const v of ["3.0", "3e0", "4", '"3"']) expect(() => parseConfig("c", config(`schema_version = ${v}\n`))).toThrow()
    // A quoted key is the same key.
    for (const k of ['"schema_version"', "'schema_version'"]) {
      expect(parseConfig("c", config(`${k} = 3\n`)).baseBranch).toBe("main")
      for (const v of ["3.0", "3e0"]) expect(() => parseConfig("c", config(`${k} = ${v}\n`))).toThrow("schema version")
    }
    // Text inside a multi-line string is no key.
    expect(parseConfig("c", config(`schema_version = 3\nbranch_prefix = """\nschema_version = 3.0\n"""\n`)).baseBranch).toBe("main")
    expect(() => parseConfig("c", config(`branch_prefix = '''\nx\n'''\n"schema_version" = 3.0\n`))).toThrow("schema version")
    // An escaped key is the same key, and quotes in a comment open no string.
    expect(() => parseConfig("c", config(`"\\u0073chema_version" = 3.0\n`))).toThrow("schema version")
    expect(() => parseConfig("c", config(`# a """ in a comment\nschema_version = 3.0\n`))).toThrow("schema version")
    expect(parseConfig("c", config(`# a """ in a comment\nschema_version = 3 # and ''' here\n`)).baseBranch).toBe("main")
    // An escaped quote does not end a string.
    expect(() => parseConfig("c", config(`branch_prefix = "a\\"b"\nschema_version = 3.0\n`))).toThrow("schema version")
    // The Rust tool has no default for it.
    expect(() => parseConfig("c", config(""))).toThrow()
    const item = (version: string) =>
      `---\nschema: atelier.item\nschema_version: ${version}\nid: t-a\ntitle: A\nstatus: open\nmission: null\nlabels: []\npriority: low\nblocked_by: []\nimplementers: []\ncreated_at: 2026-01-01T00:00:00Z\n---\nbody`
    expect(parseItem("x", item("3")).id).toBe("t-a")
    for (const v of ["3.0", "3e0", "'3'"]) expect(() => parseItem("x", item(v))).toThrow()
  })

  test("a fence of tildes hides a heading until it closes", () => {
    const lines = unfencedLines("a\n~~~\n## no\n~~~~\nb\n").map((l) => l.text)
    expect(lines).toEqual(["a", "b"])
  })

  test("the caller's identity follows the harness variables in order", () => {
    expect(identity({ CLAUDE_CODE_SESSION_ID: "c", GROK_SESSION_ID: "g" })).toBe("c")
    expect(identity({ T3CODE_THREAD_ID: " " })).toBe("human")
    expect(identity({ T3CODE_THREAD_ID: "t", CODEX_SESSION_ID: "s", CODEX_THREAD_ID: "k" })).toBe("t/k")
  })
})

describe("merged states", () => {
  test("a started record on the base landed with its branch, so it reads as done", async () => {
    const f = fixture()
    f.item("t-a", { status: "approved", implementers: [IMPL] }).commit()
    expect((await entry(f, "t-a")).status).toBe("done")
  })

  test("a historical revision reads alone, without branches", async () => {
    const f = fixture()
    const first = f.item("t-a").commit()
    f.item("t-a", { status: "dropped" }).commit()
    f.onBranch("t-b", (x) => x.item("t-b"))
    const then = await work(f, first)
    expect(then.view.branches).toBe(false)
    expect(then.entry("t-a", "x")!.status).toBe("open")
    expect(then.item("t-b")).toBeUndefined()
  })
})

describe("branch precedence", () => {
  test("the item's own unmerged branch supersedes the base's open copy", async () => {
    const f = fixture()
    f.item("t-a").commit()
    f.onBranch("t-a", (x) => x.item("t-a", { status: "building", implementers: [IMPL] }))
    const e = await entry(f, "t-a", IMPL)
    expect([e.status, e.source, e.holds]).toEqual(["building", "t-a", true])
  })

  test("a final copy on the base wins over any branch", async () => {
    const f = fixture()
    f.item("t-a", { status: "dropped" }).commit()
    f.onBranch("t-a", (x) => x.item("t-a", { status: "building", implementers: [IMPL] }))
    const w = await work(f)
    expect(w.entry("t-a", IMPL)!.status).toBe("dropped")
    expect(w.orient(IMPL).droppedWhileStarted.map((d) => d.id)).toEqual(["t-a"])
  })

  test("once its branch merged, the base's copy counts", async () => {
    const f = fixture()
    f.item("t-a").commit()
    f.onBranch("t-a", (x) => x.item("t-a", { status: "approved", implementers: [IMPL] }))
    f.merge("t-a")
    const e = await entry(f, "t-a")
    expect([e.status, e.source]).toEqual(["done", "base"])
  })

  test("a remote-tracking branch ahead of the local one is read, and named with its remote", async () => {
    const f = fixture(true)
    f.item("t-a").commit()
    f.git("push", "-q", "origin", "master")
    f.onBranch("t-a", (x) => x.item("t-a", { status: "building", implementers: [IMPL] }))
    f.git("push", "-q", "origin", "t-a")
    f.git("checkout", "-q", "t-a")
    f.item("t-a", { status: "in_review", implementers: [IMPL] }).commit()
    f.git("push", "-q", "origin", "t-a")
    f.git("reset", "-q", "--hard", "HEAD~1")
    f.git("checkout", "-q", "master")
    f.git("fetch", "-q", "origin")
    const e = await entry(f, "t-a", IMPL)
    expect([e.status, e.source]).toEqual(["in_review", "origin/t-a"])
  })

  test("on diverged branches a drop on the remote wins, else the local tip is read", async () => {
    const f = fixture(true)
    f.item("t-a").commit()
    f.git("push", "-q", "origin", "master")
    f.onBranch("t-a", (x) => x.item("t-a", { status: "building", implementers: [IMPL] }))
    f.git("push", "-q", "origin", "t-a")
    f.git("checkout", "-q", "-b", "other", "t-a")
    f.item("t-a", { status: "dropped", implementers: [IMPL], body: "## Report\n\nDropped: no longer needed\n" }).commit()
    f.git("push", "-q", "-f", "origin", "other:t-a")
    f.git("checkout", "-q", "t-a")
    f.item("t-a", { status: "in_review", implementers: [IMPL] }).commit()
    f.git("checkout", "-q", "master")
    f.git("fetch", "-q", "origin")
    expect((await entry(f, "t-a")).status).toBe("dropped")
  })

  test("the base read is the forge's tip unless the local base is strictly ahead", async () => {
    const f = fixture(true)
    f.item("t-a").commit()
    f.git("push", "-q", "origin", "master")
    f.git("reset", "-q", "--hard", "HEAD~1")
    f.git("fetch", "-q", "origin")
    expect((await work(f)).item("t-a")).toBeDefined()
  })
})

describe("proposals", () => {
  test("an item another branch adds is proposed, keeps its blockers, and cannot start", async () => {
    const f = fixture()
    f.item("t-b").commit()
    f.onBranch("backlog/ideas", (x) => x.item("t-new", { blocked_by: ["t-b"] }))
    const w = await work(f)
    const e = w.entry("t-new", "x")!
    expect([e.proposed, e.readiness, e.source]).toEqual([true, "proposed", "backlog/ideas"])
    expect(e.blockers).toEqual([{ id: "t-b", status: "open" }])
    const o = w.orient("x")
    expect(o.proposed.items.map((i) => i.id)).toEqual(["t-new"])
    expect(o.startable.map((i) => i.id)).toEqual(["t-b"])
  })

  test("a mission on its own unmerged branch is proposed and its items too", async () => {
    const f = fixture()
    f.onBranch("t-m", (x) => x.mission("t-m").item("t-i", { mission: "t-m" }))
    const w = await work(f)
    expect(w.summary("t-m")!.state).toBe("proposed")
    expect(w.entry("t-i", "x")!.proposed).toBe(true)
  })

  test("a change another branch makes to a base item is not read until it merges", async () => {
    const f = fixture()
    f.item("t-a", { priority: "low" }).commit()
    f.onBranch("backlog/bump", (x) => x.item("t-a", { priority: "critical" }))
    const e = await entry(f, "t-a")
    expect([e.priority, e.proposed]).toEqual(["low", false])
  })
})

describe("blockers and missions", () => {
  test("an item is blocked until each blocker is done, and a missing blocker blocks", async () => {
    const f = fixture()
    f.item("t-a", { blocked_by: ["t-b"] }).item("t-b").item("t-c", { blocked_by: ["t-gone"] }).commit()
    let w = await work(f)
    expect(w.entry("t-a", "x")!.readiness).toBe("blocked")
    expect(w.entry("t-c", "x")!.blockers).toEqual([{ id: "t-gone", status: null }])
    f.item("t-b", { status: "done" }).commit()
    w = await work(f)
    expect(w.entry("t-a", "x")!.readiness).toBe("startable")
  })

  test("items of a dropped, draft or missing mission cannot start", async () => {
    const f = fixture()
    f.mission("t-dropped", { status: "dropped" }).mission("t-draft", { status: "draft" }).mission("t-ok")
    f.item("t-a", { mission: "t-dropped" }).item("t-b", { mission: "t-draft" }).item("t-c", { mission: "t-none" }).item("t-d", { mission: "t-ok" })
    f.commit()
    const w = await work(f)
    expect(["t-a", "t-b", "t-c", "t-d"].map((id) => w.entry(id, "x")!.readiness)).toEqual([
      "mission inactive",
      "mission inactive",
      "mission inactive",
      "startable",
    ])
    expect(w.summary("t-draft")!.state).toBe("proposed")
  })

  test("a mission stop published on the forge's base counts before the local base has it", async () => {
    const f = fixture(true)
    f.mission("t-m").item("t-a", { mission: "t-m" }).commit()
    f.git("push", "-q", "origin", "master")
    f.git("checkout", "-q", "-b", "elsewhere")
    f.mission("t-m", { status: "dropped" }).commit()
    f.git("push", "-q", "origin", "elsewhere:master")
    f.git("checkout", "-q", "master")
    f.git("fetch", "-q", "origin")
    // Local master is behind the forge, so the forge's base is read anyway.
    expect((await entry(f, "t-a")).readiness).toBe("mission inactive")
  })

  test("a needs-human item waits on the human, as a decision, not as work", async () => {
    const f = fixture()
    f.item("t-q", { labels: ["needs-human"] }).commit()
    const w = await work(f)
    const e = w.entry("t-q", "x")!
    expect(e.readiness).toBe("needs human")
    expect(e.decisions.map((d) => d.by)).toEqual(["human"])
    expect(w.orient("x").waitingOnHuman.map((i) => i.id)).toEqual(["t-q"])
  })
})

describe("roles", () => {
  function inReview(f: Fixture, findings = "") {
    f.item("t-a").commit()
    f.onBranch("t-a", (x) =>
      x
        .item("t-a", { status: "in_review", implementers: [IMPL], body: ticked })
        .review("t-a", "1-abcd", { round: 1, reviewer: REVIEWER, body: findings || "## Summary\n\nok\n" }),
    )
  }

  test("the implementer holds a building item and is told what submit needs", async () => {
    const f = fixture()
    f.item("t-a").commit()
    f.onBranch("t-a", (x) => x.item("t-a", { status: "building", implementers: [IMPL] }))
    const o = (await work(f)).orient(IMPL)
    expect(o.held.map((e) => e.id)).toEqual(["t-a"])
    expect(o.held[0]!.next!.action).toBe("submit")
    expect(o.held[0]!.next!.unmet.map((c) => c.kind)).toEqual(["unticked", "no report"])
  })

  test("the reviewer holding this round's file is told its verdict, and a fix-now finding means changes", async () => {
    const f = fixture()
    inReview(f, "## Finding 1: Broken\n\nRecommendation: fix now\n\nIt breaks.\n")
    const o = (await work(f)).orient(REVIEWER)
    expect(o.reviewing.map((e) => [e.id, e.role, e.next?.action])).toEqual([["t-a", "reviewer", "verdict changes"]])
  })

  test("another thread may review an item in review, but its implementer may not", async () => {
    const f = fixture()
    f.item("t-a").commit()
    f.onBranch("t-a", (x) => x.item("t-a", { status: "in_review", implementers: ["old", IMPL], body: ticked }))
    const w = await work(f)
    expect(w.entry("t-a", "fresh")!.next?.action).toBe("review")
    expect(w.entry("t-a", "old")!.next?.action).toBe("take over")
    expect(w.entry("t-a", IMPL)!.next).toBeNull()
  })

  test("a mission's lead sees its items and may merge an approved one", async () => {
    const f = fixture()
    f.mission("t-m", { lead: LEAD }).item("t-a", { mission: "t-m" }).commit()
    f.onBranch("t-a", (x) =>
      x
        .item("t-a", { mission: "t-m", status: "approved", implementers: [IMPL], body: ticked })
        .review("t-a", "1-abcd", { round: 1, reviewer: REVIEWER, verdict: "approve" }),
    )
    const o = (await work(f)).orient(LEAD)
    expect(o.led.map((v) => v.mission.id)).toEqual(["t-m"])
    expect(o.led[0]!.items[0]!.next?.action).toBe("merge")
    expect(o.led[0]!.mission.state).toBe("in progress")
  })
})

describe("decisions apart from readiness", () => {
  const conditional = "## Finding 1: Needs a test\n\nRecommendation: fix now\n\nAdd one.\n"

  test("a conditional approval with an unfixed condition is approved with a fix to make", async () => {
    const f = fixture()
    f.item("t-a").commit()
    f.onBranch("t-a", (x) =>
      x
        .item("t-a", { status: "approved", implementers: [IMPL], body: ticked })
        .review("t-a", "1-abcd", { round: 1, reviewer: REVIEWER, verdict: "conditional", body: conditional }),
    )
    const e = await entry(f, "t-a", IMPL)
    expect(e.fixes.map((c) => [c.kind, c.resolver, c.decision])).toEqual([["unfixed", "implementer", false]])
    expect(e.decisions).toEqual([])
    expect(e.next?.action).toBe("merge")
  })

  test("a condition answered not built waits on the lead's decision, which merge holds for", async () => {
    const f = fixture()
    f.item("t-a").commit()
    const body = ticked + "\n### Responses\n\n- 1-abcd.1: not built: larger than the change\n"
    f.onBranch("t-a", (x) =>
      x
        .item("t-a", { status: "approved", implementers: [IMPL], body })
        .review("t-a", "1-abcd", { round: 1, reviewer: REVIEWER, verdict: "conditional", body: conditional }),
    )
    const w = await work(f)
    const e = w.entry("t-a", IMPL)!
    expect(e.decisions.map((d) => [d.by, d.kind])).toEqual([["lead", "not built"]])
    expect(e.next!.unmet.filter((c) => c.decision).map((c) => c.kind)).toEqual(["waits on lead"])
    expect(w.disputes().notBuilt.map((n) => n.finding)).toEqual(["1-abcd.1"])
  })

  test("a rebutted condition goes back to review, and the third round asking for changes waits on a ruling", async () => {
    const f = fixture()
    f.item("t-a").item("t-b").commit()
    f.onBranch("t-a", (x) =>
      x
        .item("t-a", { status: "approved", implementers: [IMPL], body: ticked + "\n### Responses\n\n- 1-abcd.1: rebutted: the test exists\n" })
        .review("t-a", "1-abcd", { round: 1, reviewer: REVIEWER, verdict: "conditional", body: conditional }),
    )
    f.onBranch("t-b", (x) => {
      x.item("t-b", { status: "changes_requested", implementers: [IMPL], body: ticked })
      for (const round of [1, 2, 3])
        x.review("t-b", `${round}-r${round}`, { round, reviewer: `r${round}`, verdict: "changes", body: "## Finding 1: Still\n\nRecommendation: fix now\n\nx\n" })
    })
    const w = await work(f)
    const a = w.entry("t-a", IMPL)!
    expect(a.next?.action).toBe("submit")
    expect(a.decisions.map((d) => [d.by, d.kind])).toEqual([["reviewer", "condition rebutted"]])
    // t-b has no mission, so no lead: the human rules on it (atelier-6tem).
    expect(w.entry("t-b", IMPL)!.decisions.map((d) => [d.by, d.kind])).toEqual([["human", "round cap"]])
  })

  test("a later round carrying a finding as fixed closes it", async () => {
    const f = fixture()
    f.item("t-a").commit()
    f.onBranch("t-a", (x) =>
      x
        .item("t-a", { status: "in_review", implementers: [IMPL], body: ticked + "\n### Responses\n\n- 1-aaaa.1: fixed in abc123\n" })
        .review("t-a", "1-aaaa", { round: 1, reviewer: "r1", verdict: "changes", body: conditional })
        .review("t-a", "2-bbbb", { round: 2, reviewer: REVIEWER, body: "## Finding 1: Needs a test\n\nRecommendation: fix now\nWas: 1-aaaa.1\nNow: fixed\n" }),
    )
    expect((await entry(f, "t-a", REVIEWER)).next?.action).toBe("verdict approve")
  })
})

describe("invalid data", () => {
  test("a record that does not read is reported, and every other record still reads", async () => {
    const f = fixture()
    f.item("t-good").item("t-bad", { extra: "surprise: yes" }).commit()
    f.write(".atelier/items/t-worse/item.md", "no front matter\n").commit()
    f.write(".atelier/items/t-review/item.md", "").item("t-review").write(".atelier/items/t-review/reviews/one.md", "x").commit()
    const w = await work(f)
    expect(w.items.map((i) => i.dir.item.id)).toEqual(["t-good"])
    expect(w.problems.map((p) => p.file).sort()).toEqual([
      ".atelier/items/t-bad/item.md",
      ".atelier/items/t-review/reviews/one.md",
      ".atelier/items/t-worse/item.md",
    ])
  })

  test("a malformed finding is a problem for its item, and a malformed response is shown, not fatal", async () => {
    const f = fixture()
    f.item("t-a").item("t-b").commit()
    f.onBranch("t-a", (x) =>
      x
        .item("t-a", { status: "in_review", implementers: [IMPL], body: ticked })
        .review("t-a", "1-abcd", { round: 1, reviewer: REVIEWER, body: "## Finding one: bad\n\nRecommendation: fix now\n" }),
    )
    f.onBranch("t-b", (x) => x.item("t-b", { status: "building", implementers: [IMPL], body: ticked + "\n### Responses\n\n- nonsense\n" }))
    const w = await work(f)
    expect(w.problems.map((p) => p.field)).toEqual(["## Finding one: bad"])
    expect(w.entry("t-b", IMPL)!.malformed.length).toBe(1)
    expect(w.entry("t-b", IMPL)!.next!.unmet.map((c) => c.kind)).toContain("malformed response")
  })
})

describe("regressions", () => {
  test("a branch holding a file name that is not UTF-8 is read (atelier-cpfn)", async () => {
    const f = fixture()
    f.item("t-a").commit()
    f.git("checkout", "-q", "-b", "t-a")
    f.item("t-a", { status: "building", implementers: [IMPL] })
    Bun.spawnSync(["sh", "-c", "printf x > \"$(printf 'bad\\377name')\""], { cwd: f.dir })
    f.commit()
    f.git("checkout", "-q", "master")
    expect((await entry(f, "t-a", IMPL)).status).toBe("building")
  })
})

describe("round 1 review findings", () => {
  test("a sibling reviewer's draft of the same round closes nothing for this reviewer (1-pw2x.1)", async () => {
    const f = fixture()
    f.item("t-a").commit()
    f.onBranch("t-a", (x) =>
      x
        .item("t-a", { status: "in_review", implementers: [IMPL], body: ticked })
        .review("t-a", "1-aaaa", { round: 1, reviewer: "r1", verdict: "changes", body: "## Finding 1: Broken\n\nRecommendation: fix now\n\nx\n" })
        .review("t-a", "2-bbbb", { round: 2, reviewer: "mine" })
        .review("t-a", "2-cccc", { round: 2, reviewer: "sibling", body: "## Finding 1: Broken\n\nRecommendation: fix now\nWas: 1-aaaa.1\nNow: fixed\n" }),
    )
    const w = await work(f)
    const mine = w.entry("t-a", "mine")!
    expect(mine.next?.action).toBe("verdict approve")
    expect(mine.next?.unmet.map((c) => [c.kind, "finding" in c ? c.finding : ""])).toEqual([["open finding", "1-aaaa.1"]])
    // The sibling that carried it as fixed sees it closed.
    expect(w.entry("t-a", "sibling")!.next?.unmet).toEqual([])
  })

  test("a dropped item whose review does not read is a problem, not a failed orientation (1-pw2x.2)", async () => {
    const f = fixture()
    f.item("t-a").item("t-good").commit()
    f.onBranch("t-a", (x) =>
      x
        .item("t-a", { status: "dropped", implementers: [IMPL], body: "## Report\n\nDropped: not needed\n" })
        .review("t-a", "1-abcd", { round: 1, reviewer: REVIEWER, body: "## Finding one: Broken\n\nRecommendation: fix now\n" }),
    )
    const o = (await work(f)).orient("someone")
    expect(o.startable.map((e) => e.id)).toEqual(["t-good"])
    expect(o.problems.map((p) => p.field)).toEqual(["## Finding one: Broken"])
  })

  test("submit and merge are printed without an ID; start and review with one (1-pw2x.3)", async () => {
    const f = fixture()
    f.item("t-open").item("t-a").item("t-b").item("t-c").commit()
    f.onBranch("t-a", (x) => x.item("t-a", { status: "building", implementers: [IMPL] }))
    f.onBranch("t-b", (x) =>
      x.item("t-b", { status: "approved", implementers: [IMPL], body: ticked }).review("t-b", "1-abcd", { round: 1, reviewer: REVIEWER, verdict: "approve" }),
    )
    f.onBranch("t-c", (x) => x.item("t-c", { status: "in_review", implementers: [IMPL], body: ticked }))
    const w = await work(f)
    expect(w.entry("t-open", IMPL)!.next?.command).toBe("atelier start t-open")
    expect(w.entry("t-a", IMPL)!.next?.command).toBe("atelier submit")
    expect(w.entry("t-b", IMPL)!.next?.command).toBe("atelier merge")
    expect(w.entry("t-c", "fresh")!.next?.command).toBe("atelier review t-c")
  })

  test("a duplicate front matter key makes the record a problem (1-pw2x.4)", async () => {
    const f = fixture()
    f.item("t-good").item("t-status", { extra: "status: dropped" }).item("t-title", { extra: 'title: "Again"' }).commit()
    f.mission("t-m", { lead: "a" }).write(".atelier/missions/t-m/mission.md", missionDup()).commit()
    const w = await work(f)
    expect(w.items.map((i) => i.dir.item.id)).toEqual(["t-good"])
    expect(w.problems.map((p) => p.file).sort()).toEqual([
      ".atelier/items/t-status/item.md",
      ".atelier/items/t-title/item.md",
      ".atelier/missions/t-m/mission.md",
    ])
  })

  test("a conditional plan review makes its mission a problem, as Rust's check finds it", async () => {
    const f = fixture()
    f.mission("t-m", { lead: "a" }).planReview("t-m", "1-cond", { round: 1, reviewer: "r", verdict: "conditional" }).commit()
    const w = await work(f)
    expect(w.problems.map((p) => [p.file, p.field])).toEqual([[".atelier/missions/t-m/reviews/1-cond.md", "verdict"]])
  })

  test("an item with no mission key reads as in no mission (1-pw2x.5)", async () => {
    const f = fixture()
    f.write(".atelier/items/t-a/item.md", itemText("t-a").replace("mission: null\n", "")).commit()
    const e = await entry(f, "t-a")
    expect([e.mission, e.readiness]).toEqual([null, "startable"])
  })

  test("a plan dropped on its branch proposes none of its items (1-pw2x.6)", async () => {
    const f = fixture()
    f.item("t-base").commit()
    f.onBranch("t-m", (x) => x.mission("t-m", { status: "dropped" }).item("t-a", { mission: "t-m" }))
    const w = await work(f)
    const o = w.orient("x")
    expect(o.proposed).toEqual({ items: [], missions: [] })
    expect(w.withdrawn).toEqual(["t-a"])
    expect(w.item("t-a")).toBeUndefined()
  })
})

function missionDup() {
  return missionText("t-m").replace("labels: []\n", "labels: []\nlabels: []\n")
}
